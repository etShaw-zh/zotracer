import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { defineConfig } from "zotero-plugin-scaffold";
import pkg from "./package.json";
import { buildDashboardBundle } from "./scripts/build-dashboard.mjs";
import { buildResearchSkill } from "./scripts/build-research.mjs";
import { formatReleaseNotes } from "./scripts/release-notes.mjs";

export default defineConfig({
  source: ["src", "addon", "skills/zotracer-research", "components"],
  dist: "build",
  name: pkg.config.addonName,
  id: pkg.config.addonID,
  namespace: pkg.config.addonRef,
  updateURL: `https://github.com/{{owner}}/{{repo}}/releases/download/release/${
    pkg.version.includes("-") ? "update-beta.json" : "update.json"
  }`,
  xpiDownloadLink:
    "https://github.com/{{owner}}/{{repo}}/releases/download/v{{version}}/{{xpiName}}.xpi",

  // Opening the browser toolbox on every `npm start` keeps the parent-process
  // debugger attached and is the main reason a dev instance runs hot. Hot
  // reload works without it; opt back in with ZOTRACER_DEVTOOLS=1.
  server: {
    devtools: process.env.ZOTRACER_DEVTOOLS === "1",
  },

  release: {
    changelog: ({ version }) => formatReleaseNotes(version),
  },

  build: {
    assets: ["addon/**/*.*"],
    // The dashboard scripts ship as one bundle built from src/dashboard.
    hooks: {
      "build:bundle": async (ctx) => {
        await buildResearchSkill(join(ctx.dist, "addon/content"));
        await copyFile(
          "scripts/mcp-activity.cjs",
          join(ctx.dist, "addon/content/mcp-activity.cjs"),
        );
        await buildDashboardBundle({
          root: process.cwd(),
          outfile: join(ctx.dist, "addon/content/dashboard.bundle.js"),
        });
      },
    },
    define: {
      ...pkg.config,
      author: pkg.author,
      description: pkg.description,
      homepage: pkg.homepage,
      buildVersion: pkg.version,
      buildTime: "{{buildTime}}",
    },
    esbuildOptions: [
      {
        entryPoints: ["src/index.ts"],
        define: {
          __env__: `"${process.env.NODE_ENV}"`,
        },
        bundle: true,
        target: "firefox115",
        outfile: `build/addon/content/scripts/${pkg.config.addonRef}.js`,
      },
      // Dashboard styles are split by view under src/styles and
      // bundled back into the single stylesheet the window loads.
      {
        entryPoints: ["src/styles/dashboard.css"],
        bundle: true,
        target: "firefox115",
        outfile: "build/addon/content/dashboard.css",
      },
    ],
  },

  // If you need to see a more detailed log, uncomment the following line:
  // logLevel: "trace",
});
