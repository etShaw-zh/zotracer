// Builds the dashboard window scripts into one deterministic bundle.
//
// The window still ships classic scripts that rely on load order and shared
// globals. Concatenating them in that order inside one function keeps the
// shared top-level scope while giving the build a single entry to evolve
// toward real modules. The `module` shadow makes each UMD wrapper take its
// browser branch even though esbuild recognises the CommonJS syntax.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { transform } from "esbuild";

export const DASHBOARD_SCRIPTS = [
  "dashboard-l10n.js",
  "dashboard-model.js",
  "dashboard-report-model.js",
  "activityLog.js",
  "dashboard-interactions.js",
  "dashboard-sidebar.js",
  "dashboard-discovery-model.js",
  "dashboard-insights.js",
  "dashboard-ai-client.js",
  "dashboard-ai-config.js",
  "dashboard-discovery.js",
  "dashboard-telemetry.js",
  "dashboard-settings.js",
  "dashboard-feedback.js",
  "dashboard-share.js",
  "dashboard-reports.js",
  "dashboard-onboarding.js",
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
  const wrapped = `(() => {\nconst module = undefined;\n${source}\n})();\n`;
  const { code } = await transform(wrapped, {
    loader: "js",
    format: "iife",
    target: "firefox115",
    legalComments: "none",
  });
  mkdirSync(dirname(outfile), { recursive: true });
  writeFileSync(outfile, code);
  return { source, code, outfile };
}
