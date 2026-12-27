const { test, before } = require("node:test");
const assert = require("node:assert/strict");

let dialogs, identities, model;
before(async () => {
  dialogs = await import("../src/dashboard/ranking-dialog.mjs");
  identities = await import("../src/dashboard/ranking-identities.mjs");
  model = await import("../src/dashboard/model.mjs");
});

function node(tag, className = "", textContent = "") {
  const events = {};
  return {
    tag,
    className,
    textContent,
    value: "",
    children: [],
    classList: { add() {} },
    setAttribute(key, value) {
      this[key] = value;
    },
    append(...items) {
      this.children.push(...items);
    },
    replaceChildren(...items) {
      this.children = items;
    },
    addEventListener(key, fn) {
      events[key] = fn;
    },
    focus() {},
    expand() {
      this.open = true;
      events.toggle();
    },
    click() {
      assert.ok(!this.disabled);
      events.click();
    },
    change(value) {
      assert.ok(!this.disabled);
      if (this.type === "checkbox") this.checked = value;
      else this.value = value;
      events[this.type === "search" ? "input" : "change"]();
    },
    all() {
      return [this, ...this.children.flatMap((c) => c.all())];
    },
    find(key) {
      return this.all().find(
        (n) => n.className === key || n.tag === key || n.textContent === key,
      );
    },
  };
}

function fixture(kind, rows) {
  const papers = rows.map((row, i) => ({
    libraryId: 1,
    articleId: i + 1,
    articleKey: "PAPER00" + i,
    title: "Paper " + (i + 1),
    ...row,
  }));
  const prefs = {
    get() {
      return this.raw;
    },
    set(key, value, global) {
      assert.equal(
        key,
        "extensions.zotero.zotracer.dashboard.rankingIdentities",
      );
      assert.equal(global, true);
      if (this.fail) throw new Error("private preference details");
      this.raw = value;
    },
  };
  const f = {
    prefs,
    redraws: 0,
    dialog(title) {
      f.title = title;
      return (f.panel = node("section"));
    },
    closeModal() {
      f.panel = null;
    },
    ranks() {
      f.index = identities.rankingIndex(
        papers,
        identities.readRankingChoices(prefs),
      );
      return model.rankEntities(papers, papers, kind, f.index);
    },
    openTools(mode) {
      const ranks = f.ranks();
      ui.openRankingDialog(
        kind,
        {
          mode,
          articleIDs: ranks
            .filter((r) => r.unresolved)
            .flatMap((r) => r.articleIDs),
        },
        f.index,
      );
      return f.panel;
    },
    open(match) {
      const row = node("div");
      dialogs.appendIdentityAction(
        ui,
        row,
        node("div"),
        kind,
        f.ranks().find(match),
        f.index,
      );
      row.find("button").click();
      return f.panel;
    },
  };
  const ui = {
    node,
    renderRankings() {
      f.redraws++;
    },
    openRankingDialog(...args) {
      dialogs.openRankingDialog(ui, f, ...args);
    },
  };
  return f;
}

const authors = [
  { authors: [{ name: "张明" }] },
  { authors: [{ name: "Ming Zhang", orcid: "0000-0001" }] },
  { authors: [{ name: "Other", orcid: "0000-0002" }] },
];
const checkbox = (panel, name) =>
  panel
    .all()
    .find((n) => n.tag === "label" && n.find(name))
    ?.find("input");

test("search by ORCID, link names, choose the displayed name and undo the link", () => {
  const f = fixture("authors", authors);
  const panel = f.open((r) => r.title === "张明");
  const search = panel.find("identity-search");
  const save = panel.find("Save");
  assert.ok(save.disabled);
  search.change("0000-0001");
  assert.ok(!checkbox(panel, "Other"));
  assert.ok(checkbox(panel, "张明").disabled);
  checkbox(panel, "Ming Zhang").change(true);
  search.change(" OTHER ");
  assert.ok(checkbox(panel, "Ming Zhang").checked);
  assert.ok(checkbox(panel, "Other").disabled);
  const primary = panel.find("select");
  primary.change(primary.find("Ming Zhang").value);
  save.click();
  assert.equal(f.panel, null);
  assert.equal(f.redraws, 1);
  const manage = f.open((r) => r.title === "Ming Zhang" && r.articles === 2);
  assert.equal(f.title, "Manage links");
  manage.find("Unlink all names").click();
  manage.find("Save").click();
  assert.equal(f.ranks().length, 3);
});

test("journal review shows each reason, previews an ISSN match and allows restoring a pending choice", () => {
  const f = fixture(
    "journals",
    [
      { id: 1, identifiers: ["03785955"] },
      { id: 2, identifiers: ["20493630"] },
      { id: 3, identityStatus: "unresolved" },
      {
        id: 4,
        identityStatus: "conflict",
        sourceIssn: "0378-5955",
        sourceEissn: "2049-3630",
      },
    ].map((j) => ({ journal: { name: "Journal", ...j } })),
  );
  const panel = f.open((r) => r.unresolved);
  const [first, second] = panel
    .all()
    .filter((n) => n.className === "identity-paper");
  assert.ok(first.find("No valid ISSN"));
  assert.ok(second.find("The ISSNs on this item point to different journals."));
  first.find("select").change("03785955");
  assert.match(first.find("identity-example").textContent, /Paper 1/);
  second.find("select").change("separate");
  panel.find("Save").click();
  assert.equal(model.countRankedEntities(f.ranks()), 3);
  const manage = f.open((r) => r.id === 1);
  assert.equal(f.title, "Change selection");
  assert.equal(manage.find("select").value, "03785955");
  manage.find("select").change("");
  manage.find("Save").click();
  assert.deepEqual(f.ranks().find((r) => r.unresolved).articleIDs, ["1:3"]);
});

test("a failed preference write keeps the draft visible and cancellation leaves the ranks alone", () => {
  const f = fixture("authors", authors);
  const panel = f.open((r) => r.title === "张明");
  checkbox(panel, "Ming Zhang").change(true);
  f.prefs.fail = true;
  panel.find("Save").click();
  assert.equal(f.panel, panel);
  const error = panel.find("identity-error");
  assert.equal(error.hidden, false);
  assert.doesNotMatch(error.textContent, /private/);
  assert.ok(checkbox(panel, "Ming Zhang").checked);
  panel.find("Cancel").click();
  assert.equal(f.panel, null);
  assert.equal(f.redraws, 0);
  assert.equal(f.prefs.raw, undefined);
});

const batchRows = [
  { id: 1, identifiers: ["03785955"] },
  { id: 2, identifiers: ["20493630"] },
  { id: 1, identifiers: ["03785955"] },
  { id: 4, identityStatus: "unresolved" },
  { id: 5, identityStatus: "unresolved" },
].map((journal) => ({ journal: { name: "Journal", ...journal } }));

test("batch selection can exclude a paper without changing it or creating an implicit rule", () => {
  const f = fixture("journals", batchRows);
  const panel = f.openTools("batch");
  assert.equal(panel.all().filter((node) => node.tag === "select").length, 1);
  assert.ok(panel.find("Save").disabled);
  assert.ok(
    panel.find("journal-suggestion").children[0].textContent.includes("2 of 3"),
  );
  panel.find("Use suggestion").click();
  const remember = panel.find("journal-check journal-remember").find("input");
  assert.equal(remember.checked, false);
  remember.change(true);
  panel.find("details").expand();
  const check = panel.find("journal-check").find("input");
  check.change(false);
  assert.equal(remember.checked, false);
  assert.equal(remember.disabled, true);
  panel.find("Save").click();
  assert.deepEqual(f.ranks().find((r) => r.unresolved).articleIDs, ["1:4"]);
  assert.equal(f.index.journalRules().length, 0);
});
test("a rule can be created, changed, overridden, reset and deleted without losing other records", () => {
  const f = fixture("journals", batchRows);
  const panel = f.open((r) => r.unresolved);
  panel.find("select").change("20493630");
  panel.find("journal-check journal-remember").find("input").change(true);
  panel.find("Save").click();
  assert.equal(f.ranks().find((r) => r.id === 2).articles, 3);
  let rules = f.openTools("rules");
  assert.ok(rules.find("Matching papers · 2"));
  rules.find("select").change("03785955");
  rules.find("Save").click();
  assert.equal(f.ranks().find((r) => r.id === 1).articles, 4);
  const individual = f.open((r) => r.id === 1);
  individual.find("select").change("");
  individual.find("Save").click();
  assert.equal(f.ranks().find((r) => r.unresolved).articles, 2);
  const pending = f.openTools("batch");
  pending.find("select").change("inherit");
  pending.find("Save").click();
  assert.equal(f.ranks().find((r) => r.id === 1).articles, 4);
  rules = f.openTools("rules");
  rules.find("Delete rule").click();
  rules.find("Undo deletion").click();
  assert.equal(rules.find("Save").disabled, true);
  rules.find("Delete rule").click();
  rules.find("Save").click();
  assert.equal(f.ranks().find((r) => r.unresolved).articles, 2);
  assert.equal(f.index.journalRules().length, 0);
});

test("bulk suggestions fill unselected groups, retaining explicit choices and excluding ISSN conflicts", () => {
  const other = batchRows.map(({ journal: j }) => ({
    journal: {
      ...j,
      name: "Another",
      id: j.id + 10,
      identifiers: j.identifiers?.map((n) =>
        n === "03785955" ? "14764687" : "00280836",
      ),
    },
  }));
  const conflict = {
    journal: {
      name: "Journal",
      id: 33,
      identityStatus: "conflict",
      sourceIssn: "0378-5955",
      sourceEissn: "2049-3630",
    },
  };
  const f = fixture("journals", [...batchRows, ...other, conflict]);
  const panel = f.openTools("batch");
  const cards = panel.all().filter((n) => n.className === "identity-paper");
  const [first, second] = cards
    .filter((n) => n.find("journal-suggestion"))
    .map((n) => n.find("select"));
  const last = cards.find((n) => n.find("Paper 11")).find("select");
  const explicit = first.children[2].value;
  first.change(explicit);
  panel.find("journal-tool journal-proposals").click();
  assert.equal(first.value, explicit);
  assert.ok(second.value);
  assert.equal(last.value, "");
  assert.equal(f.prefs.raw, undefined);
  panel.find("Save").click();
  assert.deepEqual(f.ranks().find((r) => r.unresolved).articleIDs, ["1:11"]);
  assert.equal(f.index.journalRules().length, 0);
});
