const { cpSync, mkdirSync } = require("node:fs");
const { join, resolve } = require("node:path");

// Keep the real catalog and adapters, but let each test own its tasks and targets.
function createCommunityRegistry(work) {
  const root = join(work, "registry");
  const source = resolve("registry");
  cpSync(source, root, {
    recursive: true,
    filter: (path) => path !== join(source, "community"),
  });
  for (const directory of ["tasks", "verification"])
    mkdirSync(join(root, "community", directory), { recursive: true });
  return root;
}

module.exports = { createCommunityRegistry };
