// Builds the dashboard window into one bundle in the original load order.
//
// Converted modules under src/dashboard are real ES modules. The remaining
// classic scripts are concatenated per contiguous run inside an IIFE; the
// entry imports each run and module in window order. Modules that attach to
// the controller on load get a generated shim so the call still happens at
// the same point in the sequence.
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

/** Window order. `attach` modules are mounted by a generated entry shim. */
export const DASHBOARD_ENTRIES = [
  { script: "dashboard-l10n.js" },
  { module: "src/dashboard/model.mjs" },
  { module: "src/dashboard/report-model.mjs" },
  { module: "src/dashboard/activity-log.mjs" },
  { module: "src/dashboard/interactions.mjs", install: true },
  { module: "src/dashboard/sidebar.mjs", attach: true },
  { module: "src/dashboard/discovery-model.mjs" },
  { module: "src/dashboard/insights.mjs" },
  { module: "src/dashboard/ai-client.mjs" },
  { module: "src/dashboard/ai-config.mjs", attach: true },
  { module: "src/dashboard/discovery.mjs", attach: true },
  { module: "src/dashboard/telemetry.mjs", attach: true },
  { module: "src/dashboard/settings.mjs", attach: true },
  { module: "src/dashboard/feedback.mjs", attach: true },
  { module: "src/dashboard/share.mjs", attach: true },
  { module: "src/dashboard/reports.mjs", attach: true },
  { module: "src/dashboard/onboarding.mjs", attach: true },
  { start: true },
];

/** Classic sources still in the package; the build strips them from the XPI. */
export const DASHBOARD_SCRIPTS = DASHBOARD_ENTRIES.filter(
  (entry) => entry.script,
).map((entry) => entry.script);

/** Converted ES modules imported by the entry. */
export const DASHBOARD_MODULES = DASHBOARD_ENTRIES.filter(
  (entry) => entry.module,
).map((entry) => entry.module);

const CONTROLLER = "src/dashboard/activity-log.mjs";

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
  const work = mkdtempSync(join(tmpdir(), "zt-dashboard-"));
  try {
    const imports = [];
    let segment = [];
    let sequence = 0;
    const flush = () => {
      if (!segment.length) return;
      const name = `legacy-${++sequence}.js`;
      // The inner `module` shadow makes each UMD wrapper take its browser
      // branch even though esbuild recognises the CommonJS syntax.
      writeFileSync(
        join(work, name),
        `(() => {\nconst module = undefined;\n${segment.join("\n")}\n})();\n`,
      );
      imports.push(`import "./${name}";`);
      segment = [];
    };
    for (const entry of DASHBOARD_ENTRIES) {
      if (entry.start) {
        flush();
        const shim = `start-${++sequence}.js`;
        writeFileSync(
          join(work, shim),
          `import { start } from ${JSON.stringify(join(root, CONTROLLER))};\nstart();\n`,
        );
        imports.push(`import "./${shim}";`);
        continue;
      }
      if (entry.script) {
        segment.push(
          readFileSync(join(root, "addon/content", entry.script), "utf8"),
        );
        continue;
      }
      flush();
      const module = join(root, entry.module);
      const controller = join(root, CONTROLLER);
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
    flush();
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
  mkdirSync(dirname(outfile), { recursive: true });
  return {
    source: dashboardSource(root),
    code: readFileSync(outfile, "utf8"),
    outfile,
  };
}
