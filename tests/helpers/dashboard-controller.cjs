// Builds the ESM dashboard controller into an IIFE for the window tests.
// Fresh module state comes from re-running the script in a new VM context.
const esbuild = require("esbuild");

let cached;
async function controllerScript() {
  if (!cached) {
    const result = await esbuild.build({
      entryPoints: ["src/dashboard/activity-log.mjs"],
      bundle: true,
      format: "iife",
      globalName: "ZoTracerActivityModule",
      target: "esnext",
      write: false,
      logLevel: "silent",
    });
    cached = result.outputFiles[0].text;
  }
  return cached;
}

module.exports = { controllerScript };
