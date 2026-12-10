// Builds the dashboard window scripts into one deterministic bundle.
//
// Converted modules live under src/dashboard and are real ES modules. The
// remaining classic scripts rely on load order and shared globals; they are
// concatenated in that order inside one IIFE, and the entry imports the ESM
// modules before them. This keeps the window working while files move over
// one at a time.
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build } from "esbuild";

/** Classic scripts, in window load order. */
export const DASHBOARD_SCRIPTS = [
  "dashboard-l10n.js",
  "dashboard-model.js",
  "activityLog.js",
  "dashboard-interactions.js",
  "dashboard-sidebar.js",
  "dashboard-insights.js",
  "dashboard-ai-config.js",
  "dashboard-discovery.js",
  "dashboard-telemetry.js",
  "dashboard-settings.js",
  "dashboard-feedback.js",
  "dashboard-share.js",
  "dashboard-reports.js",
  "dashboard-onboarding.js",
];

/** Converted ES modules, evaluated before the classic scripts. */
export const DASHBOARD_MODULES = [
  "src/dashboard/report-model.mjs",
  "src/dashboard/discovery-model.mjs",
  "src/dashboard/ai-client.mjs",
];

export function dashboardSource(root = process.cwd()) {
  return DASHBOARD_SCRIPTS.map((name) =>
    readFileSync(join(root, "addon/content", name), "utf8"),
  ).join("\n");
}

export async function buildDashboardBundle({
  root = process.cwd(),
  outfile,
} = {}) {
  if (!outfile) throw new Error("Dashboard bundle outfile is required");
  const source = dashboardSource(root);
  const work = mkdtempSync(join(tmpdir(), "zt-dashboard-"));
  try {
    // The inner `module` shadow makes each UMD wrapper take its browser branch
    // even though esbuild recognises the CommonJS syntax in the file.
    writeFileSync(
      join(work, "legacy.js"),
      `(() => {\nconst module = undefined;\n${source}\n})();\n`,
    );
    const entry = DASHBOARD_MODULES.map(
      (name) => `import ${JSON.stringify(join(root, name))};`,
    ).join("\n");
    await build({
      stdin: {
        contents: `${entry}\nimport "./legacy.js";\n`,
        resolveDir: work,
        sourcefile: "dashboard-entry.js",
        loader: "js",
      },
      bundle: true,
      format: "iife",
      target: "firefox115",
      legalComments: "none",
      outfile,
      logLevel: "silent",
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  mkdirSync(dirname(outfile), { recursive: true });
  return { source, code: readFileSync(outfile, "utf8"), outfile };
}
