const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS, Connection } = require("./helpers/sqlite.cjs");

function fixture(t) {
  const db = new Connection();
  t.after(() => db.closeDatabase());
  db.sqlite.exec(`
CREATE TABLE items (itemID INTEGER PRIMARY KEY, libraryID, itemTypeID, dateAdded TEXT);
CREATE TABLE itemTypes (itemTypeID TEXT PRIMARY KEY, typeName);
INSERT INTO itemTypes VALUES ('journalArticle','journalArticle'),('conferencePaper','conferencePaper'),('preprint','preprint'),('note','note'),('attachment','attachment'),('annotation','annotation');
CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY);
CREATE TABLE itemNotes (itemID INTEGER PRIMARY KEY, title, parentItemID);
`);
  const store = new Map(),
    excluded = new Set();
  let writes = 0,
    allow = true;
  class Item {
    constructor(itemType) {
      this.itemType = itemType;
      this.libraryID = 1;
      this.fields = {};
      this.creators = [];
      this.tags = [];
      this.parentID = false;
      this.dateAdded = "2020-05-01";
    }
    setField(k, v) {
      this.fields[k] = v;
    }
    getField(k) {
      return this.fields[k] || "";
    }
    getCreatorsJSON() {
      return this.creators;
    }
    setCreators(c) {
      this.creators = c;
    }
    children(kind) {
      return Array.from(store.values()).filter(
        (child) => child.itemType === kind && child.parentID === this.id,
      );
    }
    getAttachments() {
      return this.children("attachment").map((i) => i.id);
    }
    getAnnotations() {
      return this.children("annotation");
    }
    getNotes() {
      return this.children("note").map((i) => i.id);
    }
    getNote() {
      return this.note;
    }
    getNoteTitle() {
      return this.note.split(/<\/h2>|<\/p>/)[0].replace(/<[^>]*>/g, "");
    }
    setNote(html) {
      this.note = html;
    }
    isNote() {
      return this.itemType === "note";
    }
    isAnnotation() {
      return this.itemType === "annotation";
    }
    isAttachment() {
      return this.itemType === "attachment";
    }
    isPDFAttachment() {
      return this.isAttachment() && !this.epub;
    }
    isFileAttachment() {
      return this.isAttachment();
    }
    isRegularItem() {
      return ["journalArticle", "conferencePaper", "preprint"].includes(
        this.itemType,
      );
    }
    get attachmentText() {
      return this.unavailable
        ? Promise.reject(new Error("private/path.pdf"))
        : Promise.resolve(this.body);
    }
    addTag(tag) {
      this.tags.push(tag);
    }
    async saveTx() {
      assert.equal(this.id, undefined, "only new items are allowed");
      writes++;
      await new Promise((resolve) => setImmediate(resolve));
      add(this);
      return this.id;
    }
  }
  function add(item) {
    item.id = store.size + 1;
    item.key ||= String(item.id).padStart(8, "Z");
    store.set(item.id, item);
    db.sqlite
      .prepare("INSERT INTO items VALUES(?,?,?,?)")
      .run(item.id, item.libraryID, item.itemType, item.dateAdded);
    if (item.deleted)
      db.sqlite.prepare("INSERT INTO deletedItems VALUES(?)").run(item.id);
    if (item.isNote())
      db.sqlite
        .prepare("INSERT INTO itemNotes VALUES(?,?,?)")
        .run(item.id, item.getNoteTitle(), item.parentID || null);
    return item;
  }
  function paper(key, title, extra = {}) {
    const item = Object.assign(new Item("journalArticle"), { key, ...extra });
    item.setField("title", title);
    return add(item);
  }
  function child(type, parent, extra) {
    return add(
      Object.assign(new Item(type), {
        parentID: parent?.id || false,
        ...extra,
      }),
    );
  }
  class Search {
    constructor({ libraryID }) {
      this.libraryID = libraryID;
    }
    addCondition(field, operator, value) {
      Object.assign(this, { field, operator, value });
    }
    async search() {
      assert.equal(this.libraryID, 1);
      return Array.from(store.values())
        .filter((item) => {
          if (this.field === "note" && !item.isNote()) return false;
          const value =
            this.field === "note"
              ? item.note
              : this.field === "quicksearch-fields"
                ? item.getField("title")
                : item.getField(this.field);
          return this.operator === "is"
            ? value === this.value
            : value.toLowerCase().includes(this.value.toLowerCase());
        })
        .map((item) => item.id);
    }
  }
  const Zotero = {
    DB: db,
    Item,
    Search,
    Libraries: { userLibraryID: 1 },
    Items: {
      getAsync: async (ids) => ids.map((i) => store.get(i)).reverse(),
      getByLibraryAndKeyAsync: async (_lib, key) =>
        Array.from(store.values()).find((item) => item.key === key),
      loadDataTypes: async () => {},
    },
  };
  const ctx = {
    libraryID: 1,
    allowed: (item) => !excluded.has(item.key),
    check() {
      if (!allow) throw new Error("revoked");
    },
  };
  const { libraryTools } = loadTS("src/modules/researchLibrary.ts", {
    Zotero,
    URL,
  });
  const tools = new Map(libraryTools.map((tool) => [tool.name, tool]));
  const run = async (name, args = {}) =>
    JSON.parse(JSON.stringify(await tools.get(name).run(args, ctx)));
  return {
    tools,
    run,
    paper,
    child,
    store,
    excluded,
    ctx,
    writes: () => writes,
    revoke: () => {
      allow = false;
    },
    byKey: (key) => Array.from(store.values()).find((i) => i.key === key),
  };
}

test("library tools enforce read/write scope and paginate recent papers after exclusions", async (t) => {
  const { run, paper, tools, excluded } = fixture(t);
  assert.equal(tools.size, 12);
  for (const [name, tool] of tools) {
    assert.equal(tool.permission, name.startsWith("save_") ? "write" : "read");
    assert.equal(tool.inputSchema.additionalProperties, false);
  }
  paper("ITEM0001", "Learning key", { dateAdded: "2024-01-01" });
  paper("ITEM0002", "Learning key", { dateAdded: "2023-01-01" });
  paper("ITEM0003", "Learning hidden", { dateAdded: "2026-01-01" });
  paper("ITEM0004", "Learning group", { libraryID: 5 });
  paper("ITEM0005", "Learning deleted", { deleted: true });
  excluded.add("ITEM0003");
  const first = await run("search_papers", { limit: 1 });
  assert.deepEqual(first.itemKeys, ["ITEM0001"]);
  assert.equal(first.data.nextOffset, 1);
  const next = await run("search_papers", {
    limit: 1,
    offset: first.data.nextOffset,
  });
  assert.deepEqual(next.itemKeys, ["ITEM0002"]);
  assert.equal(next.data.nextOffset, null);
  const page = await run("search_papers", { query: "Learning" });
  assert.deepEqual(page.itemKeys, ["ITEM0001", "ITEM0002"]);
  assert.equal(page.resultCount, 2);
  for (const itemKey of [
    "ITEM0003",
    "ITEM0004",
    "ITEM0005",
    "NOTFOUND",
    "../abc",
  ])
    await assert.rejects(run("get_paper", { itemKey }));
  await assert.rejects(run("search_papers", { limit: 26 }));
});

test("PDF selection and annotation reads enforce parent chain and return bounded text", async (t) => {
  const { run, paper, child, excluded } = fixture(t);
  const item = paper("ARTICLE1", "Read");
  item.setField("url", "file:///private/path.pdf");
  const itemKey = item.key;
  const pdf = child("attachment", item, { body: "abcdef" });
  const other = child("attachment", paper("OTHER111", "Other"), {
    body: "secret",
  });
  const blocked = child("attachment", item, { body: "blocked" });
  excluded.add(blocked.key);
  child("annotation", pdf, {
    annotationText: "abc",
    annotationComment: "check",
    annotationPageLabel: "iii",
  });
  child("annotation", pdf, { annotationText: "secret", deleted: true });
  child("annotation", blocked, { annotationText: "secret" });
  const details = await run("get_paper", { itemKey });
  assert.equal(details.data.pdfs.length, 1);
  assert.equal(details.data.url, "");
  const read = await run("read_pdf", {
    itemKey,
    attachmentKey: pdf.key,
    offset: 1,
    limit: 3,
  });
  assert.equal(read.data.text, "bcd");
  assert.equal(read.data.nextOffset, 4);
  assert.deepEqual(read.itemKeys, [itemKey]);
  const annotations = await run("get_annotations", { itemKey });
  assert.equal(annotations.resultCount, 1);
  assert.equal(annotations.data.items[0].pageLabel, "iii");
  assert.deepEqual(annotations.itemKeys, [itemKey]);
  for (const attachmentKey of [other.key, blocked.key])
    await assert.rejects(
      run("read_pdf", { itemKey, attachmentKey }),
      /matching PDF/,
    );
  pdf.unavailable = true;
  await assert.rejects(
    run("read_pdf", { itemKey }),
    (error) =>
      error.message.includes("OCR") && !error.message.includes("private"),
  );
});

test("find and read personal notes without leaking hidden ancestors or returning embedded editor data", async (t) => {
  const { run, paper, child, excluded } = fixture(t);
  const item = paper("ARTICLE2", "Paper");
  const body = '<p><img src="file:///private">Idea &amp; thing</p>';
  const note = child("note", item, { note: body });
  child("note", item, { note: "<p>Idea #2</p>" });
  const blocked = paper("HIDDEN11", "Paper");
  excluded.add(blocked.key);
  const hiddenNote = child("note", blocked, { note: body });
  const standalone = child("note", null, { note: "<p>Idea #3</p>" });
  const result = await run("find_related_notes", { query: "Idea" });
  assert.deepEqual(result.itemKeys, [item.key]);
  assert.equal(result.resultCount, 3);
  await assert.rejects(run("get_notes", { itemKey: hiddenNote.key }));
  const notes = await run("get_notes", { itemKey: item.key, limit: 1 });
  assert.equal(notes.data.items[0].content, "Idea & thing");
  assert.deepEqual((await run("get_notes", { itemKey: note.key })).itemKeys, [
    item.key,
  ]);
  assert.deepEqual(
    (await run("get_notes", { itemKey: standalone.key })).itemKeys,
    [],
  );
});

test("only one concurrent paper save succeeds, title conflicts require review, DOI is normalized", async (t) => {
  const { run, writes, byKey } = fixture(t);
  const args = {
    title: "Sample",
    doi: "https://doi.org/10.1234/AB12",
    authors: ["Doe, Jane", "张三"],
    date: "2024",
    publicationTitle: "Journal",
  };
  const [first, second] = await Promise.all([
    run("save_paper", args),
    run("save_paper", args),
  ]);
  assert.equal(first.data.status, "created");
  assert.equal(second.data.status, "existing");
  assert.equal(first.data.itemKey, second.data.itemKey);
  const entry = byKey(first.data.itemKey);
  assert.equal(entry.getField("DOI"), "10.1234/ab12");
  assert.equal(entry.creators[0].firstName, "Jane");
  assert.equal(entry.creators[1].name, "张三");
  assert.equal(
    (await run("check_duplicates", { doi: "doi:10.1234/ab12" })).data.items[0]
      .matchedBy,
    "doi",
  );
  assert.equal(
    (await run("save_paper", { title: "Sample", doi: "10.1234/else" })).data
      .status,
    "review",
  );
  await assert.rejects(
    run("save_paper", { title: "Other", url: "javascript:alert(1)" }),
  );
  await assert.rejects(run("save_paper", { title: "Test", doi: "oops" }));
  assert.equal(writes(), 1);
});

test("new child and standalone notes escape text, verify sources, and do not overwrite duplicate titles", async (t) => {
  const { run, writes, paper, excluded, byKey } = fixture(t);
  const item = paper("PAPER001", "Origin");
  const other = paper("PAPER002", "<img src=x>Research");
  const input = {
    title: "Question",
    content: '<img src=x onerror="bad"> & [trap](javascript:evil)\nthought',
    itemKey: item.key,
    sourceKeys: [other.key, other.key],
  };
  const response = await run("save_research_question", input);
  const note = byKey(response.data.noteKey);
  assert.equal(note.parentID, item.id);
  assert.deepEqual(note.tags, ["ZoTracer/Question"]);
  assert.deepEqual(response.itemKeys, [item.key]);
  assert.equal(note.note.match(/<a /g).length, 1);
  assert.match(note.note, /href="zotero:\/\/select\/library\/items\/PAPER002"/);
  assert.doesNotMatch(note.note, /<img|href="javascript/);
  assert.match(note.note, /&lt;img/);
  assert.equal(
    (await run("save_research_question", input)).data.status,
    "existing",
  );
  await assert.rejects(
    run("save_note", { ...input, content: "Revised" }),
    /already exists/,
  );
  const cross = await run("save_literature_synthesis", {
    title: "Summary",
    content: "A vs B",
    sourceKeys: [item.key, other.key],
  });
  assert.deepEqual(cross.itemKeys, []);
  assert.deepEqual(cross.data.sourceKeys, [item.key, other.key]);
  excluded.add(other.key);
  await assert.rejects(run("save_research_idea", { ...input, title: "Idea" }));
  assert.equal(writes(), 2);
});

test("revocation before insert prevents both writes even after validation", async (t) => {
  const { run, revoke, writes } = fixture(t);
  revoke();
  await assert.rejects(run("save_paper", { title: "Before" }), /revoked/);
  await assert.rejects(
    run("save_note", { title: "Before", content: "Content" }),
    /revoked/,
  );
  assert.equal(writes(), 0);
});

test("paper imports preserve preprint and conference venues and never create an arbitrary Zotero type", async (t) => {
  const { run, writes, byKey } = fixture(t);
  for (const [itemType, field] of [
    ["preprint", "repository"],
    ["conferencePaper", "proceedingsTitle"],
  ]) {
    const result = await run("save_paper", {
      title: "Study " + itemType,
      itemType,
      publicationTitle: "Research venue",
    });
    const entry = byKey(result.data.itemKey);
    assert.equal(entry.itemType, itemType);
    assert.equal(entry.getField(field), "Research venue");
  }
  await assert.rejects(
    run("save_paper", { itemType: "attachment", title: "New item" }),
    /Unsupported/,
  );
  assert.equal(writes(), 2);
});
