import { rm } from "node:fs/promises";
import { join } from "node:path";
import { defineConfig } from "zotero-plugin-scaffold";
import pkg from "./package.json";
import {
  buildDashboardBundle,
  DASHBOARD_SCRIPTS,
} from "./scripts/build-dashboard.mjs";

export default defineConfig({
  source: ["src", "addon"],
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

  build: {
    assets: ["addon/**/*.*"],
    // The dashboard scripts ship as one bundle; the individual sources stay
    // in the repository for editing and tests but are removed from the build.
    hooks: {
      "build:copyAssets": async (ctx) => {
        await Promise.all(
          DASHBOARD_SCRIPTS.map((name) =>
            rm(join(ctx.dist, "addon/content", name), { force: true }),
          ),
        );
      },
      "build:bundle": async (ctx) => {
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
