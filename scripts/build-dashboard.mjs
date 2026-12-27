// Builds the dashboard window into one bundle in the original load order.
// Every source is an ES module under src/dashboard; the entry imports them in
// order and calls install/attach shims or start() where the module needs the
// controller to exist first.
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { agentPrompts } from "../site/scripts/guide.mjs";

/** Window order. `attach`/`install` modules are mounted by generated shims. */
export const DASHBOARD_ENTRIES = [
  { module: "src/dashboard/l10n.mjs" },
  { module: "src/dashboard/model.mjs" },
  { module: "src/dashboard/report-model.mjs" },
  { module: "src/dashboard/activity-log.mjs" },
  { module: "src/dashboard/interactions.mjs", install: true },
  { module: "src/dashboard/sidebar.mjs", attach: true },
  { module: "src/dashboard/insights.mjs" },
  { module: "src/dashboard/ai-client.mjs" },
  { module: "src/dashboard/ai-config.mjs", attach: true },
  { module: "src/dashboard/radar.mjs", attach: true },
  { module: "src/dashboard/settings.mjs", attach: true },
  { module: "src/dashboard/feedback.mjs", attach: true },
  { module: "src/dashboard/share.mjs", attach: true },
  { module: "src/dashboard/reports.mjs", attach: true },
  { module: "src/dashboard/page-help.mjs", attach: true },
  { module: "src/dashboard/page-tour.mjs", attach: true },
  { module: "src/dashboard/onboarding.mjs", attach: true },
  { start: true },
];

export const DASHBOARD_MODULES = DASHBOARD_ENTRIES.filter(
  (entry) => entry.module,
).map((entry) => entry.module);

const CONTROLLER = "src/dashboard/activity-log.mjs";

// Keep a static snapshot for direct dashboard imports and offline use.
// Avoid rewriting it on every development rebuild, which would retrigger serve.
export function syncAgentPrompts(root) {
  const guide = readFileSync(join(root, "doc/mcp.md"), "utf8");
  const prompts = {};
  for (const lang of ["en", "zh"]) {
    prompts[lang] = Object.fromEntries(
      agentPrompts(guide, lang).map(({ id, text }) => [id, text]),
    );
  }
  const target = join(root, "src/dashboard/agent-prompts.json");
  const data = JSON.stringify(prompts, null, 2) + "\n";
  if (!existsSync(target) || readFileSync(target, "utf8") !== data)
    writeFileSync(target, data);
}

export async function buildDashboardBundle({
  root = process.cwd(),
  outfile,
} = {}) {
  if (!outfile) throw new Error("Dashboard bundle outfile is required");
  syncAgentPrompts(root);
  const work = mkdtempSync(join(tmpdir(), "zt-dashboard-"));
  try {
    const imports = [];
    let sequence = 0;
    for (const entry of DASHBOARD_ENTRIES) {
      const controller = join(root, CONTROLLER);
      if (entry.start) {
        const shim = `start-${++sequence}.js`;
        writeFileSync(
          join(work, shim),
          `import { start } from ${JSON.stringify(controller)};\nstart();\n`,
        );
        imports.push(`import "./${shim}";`);
        continue;
      }
      const module = join(root, entry.module);
      if (entry.attach) {
        const shim = `attach-${++sequence}.js`;
        writeFileSync(
          join(work, shim),
          `import api from ${JSON.stringify(module)};\nimport controller from ${JSON.stringify(controller)};\napi.attach(controller, globalThis.Zotero, globalThis.window);\n`,
        );
        imports.push(`import "./${shim}";`);
      } else if (entry.install) {
        const shim = `install-${++sequence}.js`;
        writeFileSync(
          join(work, shim),
          `import { install } from ${JSON.stringify(module)};\nimport controller from ${JSON.stringify(controller)};\ninstall(controller);\n`,
        );
        imports.push(`import "./${shim}";`);
      } else {
        imports.push(`import ${JSON.stringify(module)};`);
      }
    }
    await build({
      stdin: {
        contents: imports.join("\n") + "\n",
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
  return { code: readFileSync(outfile, "utf8"), outfile };
}
