/** @typedef {import("../../src/modules/registryTypes").ToolEntry} ToolEntry */
const tools = {
  connectors: require("../../registry/fixtures/tools/connectors.json"),
  skills: require("../../registry/fixtures/tools/skills.json"),
};

/**
 * A deterministic, offline provider for the S4 inventory and dashboard tests.
 * Each refresh consumes one outcome, e.g. fixtureRegistry("previous", "offline", "remote").
 * @param {"bundled"|"empty"|"previous"|"none"|"remote"} [initial]
 * @param {...("offline"|"remote")} outcomes
 * @returns {import("../../src/modules/registryTypes").ToolRegistry}
 */
function fixtureRegistry(initial = "bundled", ...outcomes) {
  const listeners = new Set();
  let state = initial;
  let offline = false;
  return {
    async snapshot(kind) {
      if (state === "none")
        return { origin: "none", issue: offline ? "offline" : "unavailable" };
      const previous = state === "previous";
      const entries =
        state === "empty" ? [] : global.structuredClone(tools[kind]);
      if (previous) entries[0].version = "1.0.0";
      return {
        origin: previous ? "cache" : state === "remote" ? "remote" : "bundled",
        revision: previous ? "r1" : "r2",
        checkedAt: previous
          ? "2026-12-20T13:00:00Z"
          : state === "remote"
            ? "2026-12-21T13:00:00Z"
            : null,
        // JSON imports widen discriminants to string. The contract test
        // separately type-checks the literals against ToolEntry.
        entries: /** @type {ToolEntry[]} */ (entries),
        ...(offline ? { issue: "offline" } : {}),
      };
    },
    async refresh() {
      offline = outcomes.shift() === "offline";
      if (!offline) state = "remote";
      for (const listener of listeners) listener();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

module.exports = { fixtureRegistry };
