const path = require("node:path");
const { createHash } = require("node:crypto");
const { loadTS } = require("./sqlite.cjs");
const digest = async (s) => createHash("sha256").update(s).digest("hex");
function toolFiles() {
  const disk = new Map();
  const effects = [],
    reads = [];
  const forbidden = (...args) => effects.push(args);
  const files = {
    home: "/privateUser",
    win: false,
    mac: true,
    join: path.posix.join,
    env: () => "",
    exists: async (file) =>
      disk.has(file) || [...disk.keys()].some((x) => x.startsWith(file + "/")),
    realPath: async (file) =>
      file.replace("/.claude/skills/ref", "/.codex/skills/ref"),
    children: async (dir) => {
      reads.push(dir);
      return [
        ...new Set(
          [...disk.keys()]
            .filter((file) => file.startsWith(dir + "/"))
            .map(
              (file) => dir + "/" + file.slice(dir.length + 1).split("/")[0],
            ),
        ),
      ];
    },
    read: async (file) => {
      reads.push(file);
      const data = disk.get(file);
      if (data instanceof Error) throw data;
      return data;
    },
    write: forbidden,
    script: forbidden,
    getMcpToken: forbidden,
    digest,
  };
  const stored = new Map();
  const prefs = { get: (k) => stored.get(k), set: (k, v) => stored.set(k, v) };
  const load = (registry) => {
    const { ToolInventory } = loadTS("src/modules/agents/inventory.ts", {
      URL,
      fetch: forbidden,
      console: { log: forbidden, error: forbidden, warn: forbidden },
      ztoolkit: { log: forbidden },
    });
    return new ToolInventory(files, registry, prefs);
  };
  const write = (name, data) => disk.set(files.join(files.home, name), data);
  return { load, write, stored, effects, reads, disk, files };
}
module.exports = { toolFiles, digest };
