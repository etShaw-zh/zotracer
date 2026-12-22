const test = require("node:test");
const assert = require("node:assert/strict");
const {
  data,
  json,
  loadRegistry,
  pack,
  setup,
  url,
} = require("./helpers/registry-platform.cjs");
const { toolFiles } = require("./helpers/tool-files.cjs");
const { toolPanel } = require("./helpers/tool-panel.cjs");
test.before(loadRegistry);

// Use real package validation and projection. Only the external platform,
// client files, preferences and window are in memory.
function clients(t, registry) {
  const { write, load, reads, stored, effects, disk } = toolFiles();
  write(
    ".codex/config.toml",
    '[mcp_servers.primary]\ncommand="npx"\nargs=["example-library"]\n[mcp_servers.primary.env]\nAPI_KEY="PRIVATE"',
  );
  write(
    ".claude.json",
    json({
      mcpServers: {
        library: { command: "npx", args: ["example-library"] },
        archive: { command: "npx", args: ["example-archive"] },
        "Example Library": { command: "custom" },
      },
    }),
  );
  const skill = (source) =>
    "---\nname: Example Writing\nsource: " +
    source +
    "\nresourcePath: skills/writing\n---\nPRIVATE";
  for (const dir of [".codex/skills/ref", ".claude/skills/ref"])
    write(dir + "/SKILL.md", skill(data.skills[0].source));
  write(
    ".claude/skills/edit/SKILL.md",
    skill("https://code.test/editors/academic"),
  );
  write(".codex/skills/local/SKILL.md", "---\nname: Zotero\n---");
  write(".codex/skills/unrelated/SKILL.md", "---\nname: Example Writing\n---");
  const denied = Object.assign(new Error("PRIVATE"), { code: "EACCES" });
  write(".cursor/mcp.json", denied);
  write(".cursor/skills/blocked/SKILL.md", denied);
  const inventory = load(registry);
  inventory.saveScope("skills", [
    { client: "gemini-cli", enabled: false, extra: [] },
  ]);
  const prefs = t.mock.method(stored, "set");
  const initial = [...disk],
    scope = [...stored];
  t.after(() => {
    assert.deepEqual([...disk], initial);
    assert.deepEqual([...stored], scope);
    assert.equal(prefs.mock.callCount(), 0);
    assert.deepEqual(effects, []);
    registry.stop();
  });
  return { inventory, reads };
}

async function openPage(t, inventory, kind) {
  const { bindToolList } = await import("../src/dashboard/tool-list.mjs");
  const panel = toolPanel(kind);
  panel.ui.refreshConnectors = t.mock.fn();
  const page = bindToolList(panel.ui, inventory, kind);
  await page.enter();
  t.after(() => page.leave());
  // A tab change may schedule projection and refresh without returning
  // their promises. All mock platform operations resolve as microtasks.
  async function tab(name) {
    await panel.find("tool-" + name).click();
    await new Promise(setImmediate);
  }
  return { ...panel, page, tab };
}

for (const kind of ["connectors", "skills"]) {
  const entry = data[kind][0];
  test(
    kind + ": two dashboards share a first scan and both render the results",
    async (t) => {
      const env = setup({ auto: false });
      const { inventory, reads } = clients(t, env.registry);
      const [a, b] = await Promise.all([
        openPage(t, inventory, kind),
        openPage(t, inventory, kind),
      ]);
      assert.ok(a.find("tool-row"));
      assert.equal(a.text(), b.text());
      const count = reads.length;
      assert.ok(count > 0);
      await a.find("tool-rescan").click();
      assert.equal(reads.length, count * 2);
      await Promise.all([a.tab("discover"), b.tab("discover")]);
      assert.ok(a.find("tool-row"));
      assert.equal(a.text(), b.text());
      assert.equal(env.calls.length, 0);
    },
  );

  test(
    kind +
      ": entering Discover during a rescan sees an earlier withdrawal from Journal Radar",
    async (t) => {
      const env = setup({ auto: false });
      const { inventory, reads } = clients(t, env.registry);
      const { find, tab, text } = await openPage(t, inventory, kind);
      const started = Promise.withResolvers();
      const finish = Promise.withResolvers();
      const snapshot = env.registry.snapshot;
      t.mock.method(
        env.registry,
        "snapshot",
        async (k) => {
          const old = await snapshot(k);
          started.resolve();
          await finish.promise;
          return old;
        },
        { times: 1 },
      );
      const rescanning = find("tool-rescan").click();
      await started.promise;
      const before = reads.length;
      env.remote = pack({ [kind]: [] }, 2);
      await env.registry.refresh("manual");
      await tab("discover");
      const stale = find("tool-row");
      finish.resolve();
      await rescanning;
      assert.ok(!stale, "must not flash the old recommendation while busy");
      assert.match(text(), /No recommendations yet/);
      assert.equal(reads.length, before);
      assert.equal(env.calls.length, 2);
    },
  );

  test(
    kind +
      ": Mine rescans offline and Discover distinguishes missing and empty snapshots",
    async (t) => {
      for (const bundled of [undefined, json(pack({ [kind]: [] }))]) {
        const env = setup({ auto: false, files: { bundled } });
        env.offline = true;
        await env.registry.start();
        const { inventory, reads } = clients(t, env.registry);
        const { find, text, tab } = await openPage(t, inventory, kind);
        const first = await inventory.view(kind);
        assert.ok(first.local.length);
        const n = reads.length;
        await find("tool-rescan").click();
        assert.ok(reads.length > n);
        assert.deepEqual((await inventory.view(kind)).local, first.local);
        const snapshot = await env.registry.snapshot(kind);
        assert.equal(snapshot.origin, bundled ? "bundled" : "none");
        if (bundled) assert.deepEqual(snapshot.entries, []);
        await tab("discover");
        assert.match(
          text(),
          bundled ? /No recommendations yet/ : /no local copy/,
        );
        assert.deepEqual(env.calls, []);
      }
    },
  );

  test(
    kind +
      ": verified sources keep namesakes separate and preserve each local instance",
    async (t) => {
      const other = {
        ...entry,
        id: "other-item",
        source: "https://code.test/editors/academic",
        ...(kind === "connectors" ? { target: "npm:example-archive" } : {}),
      };
      const env = setup({
        files: { bundled: json(pack({ [kind]: [entry, other] })) },
      });
      const { inventory } = clients(t, env.registry);
      const { catalog, local } = await inventory.scan(kind);
      assert.equal(catalog.length, 2);
      const [a, b] = catalog;
      assert.equal(a.name, b.name);
      assert.notEqual(a.source, b.source);
      assert.notEqual(a.communityId, b.communityId);
      assert.equal(a.instances.length, 2);
      assert.equal(b.instances.length, 1);
      assert.equal(new Set(a.instances.map((i) => i.instanceId)).size, 2);
      assert.equal(a.shared, kind === "skills");
      assert.ok(
        local.some((row) => row.name === entry.name && !row.communityId),
      );
      const match = local.find((row) => row.communityId === entry.id);
      assert.notEqual(match.id, a.id);
      assert.deepEqual(match.instances, a.instances);
      assert.deepEqual(env.calls, []);
    },
  );

  test(
    kind +
      ": concurrent catalog checks reuse one download and never rescan local tools",
    async (t) => {
      const env = setup();
      await env.registry.start();
      const { inventory, reads } = clients(t, env.registry);
      await inventory.open(kind);
      const n = reads.length;
      const changed = t.mock.fn();
      const off = inventory.onChange(changed);
      env.remote = pack({ [kind]: [{ ...entry, version: "2.2.0" }] }, 2);
      const [fresh] = await Promise.all([
        inventory.view(kind, true),
        inventory.checkCatalog(),
        env.registry.refresh("manual"),
      ]);
      assert.equal(changed.mock.callCount(), 1);
      off();
      assert.equal(fresh.catalog[0].version, "2.2.0");
      assert.equal(reads.length, n);
      const rescanned = await inventory.scan(kind);
      assert.ok(reads.length > n);
      assert.ok(
        rescanned.clients.find((c) => c.client === "gemini-cli").skipped,
      );
      assert.deepEqual(env.calls, [
        url + "manifest.json",
        url + env.remote.manifest.files[kind].path,
      ]);
    },
  );

  test(
    kind +
      ": returning to Discover reflects withdrawals from another window even when checks are throttled",
    async (t) => {
      const env = setup();
      await env.registry.start();
      const { inventory, reads } = clients(t, env.registry);
      const { tab, text } = await openPage(t, inventory, kind);
      const before = reads.length;
      const retired = {
        id: entry.id,
        source: entry.source,
        ...(entry.resourcePath ? { resourcePath: entry.resourcePath } : {}),
        status: "withdrawn",
        statusReason: "Removed during review",
      };
      env.remote = pack({ [kind]: [retired] }, 2);
      await env.registry.refresh("manual");
      const requests = env.calls.length;
      await tab("discover");
      assert.match(text(), /No recommendations yet/);
      assert.ok(!text().includes(entry.recommendation));
      await tab("mine");
      assert.match(text(), /Removed during review/);
      assert.equal(env.calls.length, requests);
      assert.equal(reads.length, before);
    },
  );

  test(
    kind +
      ": an update during snapshot projection cannot reinstate a withdrawn tool",
    async (t) => {
      const env = setup({ auto: false });
      const { inventory, reads } = clients(t, env.registry);
      const { tab, text } = await openPage(t, inventory, kind);
      const before = reads.length;
      const started = Promise.withResolvers(),
        finish = Promise.withResolvers();
      const snapshot = env.registry.snapshot;
      t.mock.method(
        env.registry,
        "snapshot",
        async (k) => {
          const stale = await snapshot(k);
          started.resolve();
          await finish.promise;
          return stale;
        },
        { times: 1 },
      );
      const opening = tab("discover");
      await started.promise;
      env.remote = pack({ [kind]: [] }, 2);
      await env.registry.refresh("manual");
      finish.resolve();
      await opening;
      assert.match(text(), /No recommendations yet/);
      assert.equal(reads.length, before);
      assert.equal(env.calls.length, 2);
    },
  );

  test(
    kind +
      ": a filtered display label cannot discard a valid withdrawal in the same snapshot",
    async (t) => {
      const env = setup();
      const { inventory } = clients(t, env.registry);
      await inventory.scan(kind);
      const retired = {
        id: entry.id,
        source: entry.source,
        ...(entry.resourcePath ? { resourcePath: entry.resourcePath } : {}),
        status: "withdrawn",
        statusReason: "Retired by maintainer",
      };
      const other = {
        ...entry,
        id: "other-tool",
        source: "https://code.test/editors/academic",
        name: "Research https://lab.test/private",
        ...(kind === "connectors" ? { target: "npm:other-tool" } : {}),
      };
      const filtered = {
        ...other,
        id: "s".repeat(64),
        source: "https://code.test/tools/third",
        ...(kind === "connectors" ? { target: "npm:third-tool" } : {}),
      };
      env.remote = pack({ [kind]: [retired, other, filtered] }, 2);
      const fresh = await inventory.view(kind, true);
      assert.equal((await env.registry.snapshot(kind)).origin, "remote");
      assert.equal(fresh.offline, false);
      assert.equal(fresh.catalog.length, 1);
      assert.equal(fresh.catalog[0].name, "other-tool");
      assert.equal(
        fresh.local.find((row) => row.communityId === entry.id).status,
        "withdrawn",
      );
      assert.doesNotMatch(JSON.stringify(fresh), /lab\.test|s{64}/);
    },
  );

  test(
    kind +
      ": withdrawal hides recommendations through a bad delta, outage and cache rollback",
    async (t) => {
      const env = setup();
      const { inventory } = clients(t, env.registry);
      const prior = await inventory.scan(kind);
      const local = prior.local.find((row) => row.communityId === entry.id);
      const retired = {
        id: entry.id,
        source: entry.source,
        ...(entry.resourcePath ? { resourcePath: entry.resourcePath } : {}),
        status: "withdrawn",
        statusReason: "Retired by maintainer",
      };
      env.remote = pack({ [kind]: [retired] }, 2);
      const view = await inventory.view(kind, true);
      const match = view.local.find((row) => row.id === local.id);
      assert.equal(match.statusReason, retired.statusReason);
      assert.deepEqual(match.instances, local.instances);
      assert.equal(view.catalog.length, 0);
      const cache = env.files.cache;
      env.remote = pack({}, 3);
      env.remote.shards[kind] += "bad";
      for (const issue of ["invalid", "offline"]) {
        env.offline = issue === "offline";
        const failed = await inventory.view(kind, true);
        assert.equal((await env.registry.snapshot(kind)).issue, issue);
        assert.equal(failed.offline, true);
        assert.deepEqual(failed.local, view.local);
        assert.equal(failed.catalog.length, 0);
        assert.equal(env.files.cache, cache);
      }
      const { registry } = setup({ files: { ...env.files, cache: "broken" } });
      const fallback = await registry.snapshot(kind);
      assert.equal(fallback.origin, "bundled");
      assert.equal(fallback.entries[0].status, "withdrawn");
      const restarted = await clients(t, registry).inventory.scan(kind);
      assert.equal(restarted.catalog.length, 0);
      assert.ok(restarted.local.some((row) => row.id === local.id));
    },
  );

  test(
    kind +
      ": denied clients leave recommendations and tracking available without exporting inventory",
    async (t) => {
      const env = setup({ auto: false });
      await env.registry.start();
      const { inventory, reads } = clients(t, env.registry);
      const refresh = t.mock.method(env.registry, "refresh");
      const snapshot = t.mock.method(env.registry, "snapshot");
      env.remote = pack({ [kind]: [{ ...entry, version: "2.2.0" }] }, 2);
      const { find, ui, text, page, tab } = await openPage(t, inventory, kind);
      const n = reads.length;
      if (kind === "skills") assert.match(text(), /Zotero/);
      const inspect = ui.refreshConnectors.mock;
      await tab("discover");
      await find("tool-rescan").click();
      assert.match(text(), /Access denied/);
      assert.ok(text().includes(entry.recommendation));
      assert.equal((await env.registry.snapshot(kind)).origin, "remote");
      assert.equal(reads.length, n);
      assert.equal(inspect.callCount(), 0);
      await tab("mine");
      if (kind === "connectors") {
        const tracking = ui.byId("mcp-tracking");
        tracking.open = true;
        tracking.events.toggle();
        assert.equal(inspect.callCount(), 1);
      }
      const current = await inventory.view(kind);
      assert.ok(
        current.clients
          .find((c) => c.client === "cursor")
          .issues.includes("permission"),
      );
      assert.ok(current.local.some((row) => row.communityId === entry.id));
      assert.deepEqual(env.calls, [
        url + "manifest.json",
        url + env.remote.manifest.files[kind].path,
      ]);
      assert.doesNotMatch(
        JSON.stringify([text(), current, env.files.cache]),
        /PRIVATE|privateUser|API_KEY/,
      );
      assert.deepEqual(
        refresh.mock.calls.map((c) => [...c.arguments]),
        [["enter"], ["manual"]],
      );
      for (const call of snapshot.mock.calls)
        assert.deepEqual([...call.arguments], [kind]);
      await tab("discover");
      page.leave();
      const count = snapshot.mock.callCount();
      await env.registry.refresh("manual");
      await new Promise(setImmediate);
      assert.equal(snapshot.mock.callCount(), count);
      assert.equal(reads.length, n);
    },
  );
}
