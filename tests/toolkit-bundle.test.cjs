const assert = require("node:assert/strict");
const { test } = require("node:test");
const { build } = require("esbuild");

for (const environment of ["production", "development"]) {
  test(`${environment} bundle excludes toolkit protocol bridges`, async () => {
    const result = await build({
      entryPoints: ["src/index.ts"],
      bundle: true,
      write: false,
      target: "firefox115",
      define: { __env__: JSON.stringify(environment) },
    });
    const bundle = result.outputFiles[0].text;
    for (const protocol of ["zotero://plugin", "zotero://ztoolkit-debug"]) {
      assert.equal(
        bundle.includes(protocol),
        false,
        `${protocol} must not ship in the plugin`,
      );
    }
  });
}
