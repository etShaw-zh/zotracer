const test = require("node:test");
const assert = require("node:assert/strict");
const {
  data,
  loadRegistry,
  pack,
  setup,
  url,
} = require("./helpers/registry-platform.cjs");
const { toolFiles } = require("./helpers/tool-files.cjs");
const { loadTS } = require("./helpers/sqlite.cjs");
const { structuredClone } = globalThis;

test.before(loadRegistry);
const { sourceId, scope, adaptedUrl } = data.journals[0].sources[0];
const { id, source, resourcePath } = data.skills[0];

// Use the actual registry and native metadata reader. Only the host Feed API,
// registry transport and agent files are in memory.
async function setupServices(t) {
  const env = setup({ auto: false });
  const { registry } = env;
  const files = toolFiles();
  files.write(
    ".codex/config.toml",
    '[mcp_servers.papers]\ncommand="npx"\nargs=["example-library"]',
  );
  files.write(
    ".claude/skills/paper/SKILL.md",
    `---\nname: Example Writing\nsource: ${source}\nresourcePath: ${resourcePath}\n---`,
  );
  const tools = files.load(registry);
  t.after(() => {
    registry.stop();
    assert.deepEqual(files.effects, []);
    assert.equal(files.stored.size, 0);
  });
  await registry.start();
  await tools.scan("skills");

  const feeds = [],
    updates = [];
  class Feed {
    constructor({ name, url }) {
      Object.assign(this, { name, url });
    }
    async saveTx() {
      this.libraryID = 41 + feeds.length;
      feeds.push(this);
    }
    async updateFeed() {
      updates.push(this.libraryID);
      this.lastCheckError = updates.length === 1 ? "HTTP 503" : null;
    }
  }
  const host = {
    Feed,
    isMac: true,
    version: "10.0.11",
    Libraries: {
      getAll: () =>
        feeds.map(({ libraryID }) => ({ libraryID, libraryType: "feed" })),
    },
    Feeds: {
      getAll: () => feeds,
      get: (id) => feeds.find((feed) => feed.libraryID === id),
    },
  };
  const cache = new Map();
  const load = (name) =>
    loadTS("src/modules/" + name + ".ts", { Zotero: host, URL }, cache);
  const directory = load("journalSources").createJournalSources(registry);
  const subscriptions = load("journalSubscriptions").createJournalSubscriptions(
    registry,
    {
      selectedFeedIds: async () => [12],
    },
  );
  const submit = () => subscriptions.subscribe(sourceId, adaptedUrl);
  const row = async () =>
    (await directory.read())
      .filter()
      .rows.find((r) => r.source.sourceId === sourceId);
  return {
    env,
    files,
    tools,
    submit,
    row,
    subscriptions,
    feeds,
    updates,
    host,
  };
}

test("tool rescans and catalog updates neither retry a failed subscription nor change its radar selection", async (t) => {
  const { env, files, tools, submit, row, subscriptions, feeds, updates } =
    await setupServices(t);
  const reads = files.reads.length;
  const [a, b] = await Promise.all([submit(), submit()]);
  assert.equal(a.status, "refresh-failed");
  assert.deepEqual(a, b);
  assert.equal(a.selection, "excluded");
  assert.ok((await row()).matches[0].updateFailed);
  assert.equal(files.reads.length, reads);

  const scan = await tools.scan("connectors");
  assert.equal(scan.local[0].communityId, data.connectors[0].id);
  assert.ok(files.reads.length > reads);
  assert.deepEqual(env.calls, []);
  const before = files.reads.length;
  const refreshed = await tools.view("skills", true);
  assert.equal(refreshed.catalog[0].version, "2.0.0");
  assert.equal((await row()).matches[0].libraryId, a.libraryId);
  assert.deepEqual(updates, [a.libraryId]);

  const retry = () => subscriptions.retry(sourceId, a.libraryId);
  for (const result of await Promise.all([retry(), retry()])) {
    assert.equal(result.status, "refreshed");
    assert.equal(result.libraryId, a.libraryId);
    assert.equal(result.selection, "excluded");
  }
  assert.equal((await row()).matches[0].updateFailed, false);
  assert.equal(feeds.length, 1);
  assert.deepEqual(updates, [a.libraryId, a.libraryId]);
  assert.equal(files.reads.length, before);
  assert.deepEqual(env.calls, [
    url + "manifest.json",
    url + env.remote.manifest.files.skills.path,
  ]);
});

test("a Skills refresh withdrawing a journal during the pre-save recheck blocks creation and keeps local skills", async (t) => {
  const { env, files, tools, submit, row, feeds, updates, host } =
    await setupServices(t);
  const journal = structuredClone(data.journals[0]);
  const withdrawn = { status: "withdrawn", statusReason: "Retired" };
  journal.sources[0] = { sourceId, scope, ...withdrawn };
  env.remote = pack(
    {
      journals: [journal],
      skills: [{ id, source, resourcePath, ...withdrawn }],
    },
    2,
  );
  const reads = files.reads.length;
  const prior = await tools.view("skills");
  assert.equal(prior.local[0].status, "active");

  const nativeRead = host.Feeds.getAll;
  let calls = 0;
  host.Feeds.getAll = async () => {
    // The first window has reserved the URL. Another window updates the
    // catalog before the final native metadata check completes.
    if (++calls === 2) await tools.view("skills", true);
    return nativeRead();
  };

  assert.equal((await submit()).status, "unavailable");
  assert.equal(await row(), undefined);
  assert.equal(feeds.length, 0);
  assert.deepEqual(updates, []);
  const current = await tools.view("skills");
  assert.equal(current.catalog.length, 0);
  assert.equal(current.local[0].status, "withdrawn");
  assert.deepEqual(current.local[0].instances, prior.local[0].instances);
  assert.equal(files.reads.length, reads);
});
