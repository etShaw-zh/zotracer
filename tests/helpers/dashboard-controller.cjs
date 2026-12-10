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

let l10nCached;
async function l10nScript() {
  if (!l10nCached) {
    const result = await esbuild.build({
      entryPoints: ["src/dashboard/l10n.mjs"],
      bundle: true,
      format: "iife",
      globalName: "ZoTracerL10nModule",
      target: "esnext",
      write: false,
      logLevel: "silent",
    });
    l10nCached = result.outputFiles[0].text;
  }
  return l10nCached;
}

module.exports = { controllerScript, l10nScript };
