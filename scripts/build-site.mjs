import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { buildProjectRegistry } from "./build-registry.mjs";
import { buildSiteResources } from "./registry/site-resources.mjs";
import { buildCommunityTasks } from "./registry/community-tasks.mjs";
import { buildVerificationManifest } from "./registry/verification-targets.mjs";
import { renderGuideBody } from "../site/scripts/guide.mjs";
import sharp from "sharp";
import model from "../src/dashboard/model.mjs";
import l10n from "../src/dashboard/l10n.mjs";
import { medalThresholds } from "../src/dashboard/report-model.mjs";
import { emblems } from "../src/dashboard/recap-art.mjs";
import { sampleYear } from "../site/scripts/sample-year.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const siteSrcDir = join(rootDir, "site");
const outDir = join(rootDir, "dist", "site");

const STYLE_FILES = [
  "tokens.css",
  "base.css",
  "hero.css",
  "sections.css",
  "year-in-review.css",
  "annual-medals.css",
  "recap-video.css",
  "responsive.css",
  "guide.css",
  "resources.css",
];

const SCRIPT_FILES = ["particles.js", "sections.js", "main.js"];

const SITE_ORIGIN = "https://zotracer.xiaojianjun.cn";

function ensureExists(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`Missing required site asset: ${filePath}`);
  }
}

function readJson(filePath) {
  ensureExists(filePath);
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function assertI18nParity(en, zh) {
  const enKeys = Object.keys(en).sort();
  const zhKeys = Object.keys(zh).sort();
  const missingInZh = enKeys.filter((k) => !(k in zh));
  const missingInEn = zhKeys.filter((k) => !(k in en));
  if (missingInZh.length > 0 || missingInEn.length > 0) {
    throw new Error(
      `i18n key mismatch (missing in zh: [${missingInZh.join(", ")}], missing in en: [${missingInEn.join(", ")}])`,
    );
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Browsers only re-fetch a bundle when its URL changes, so the query
// string is tied to the bundle content: a new build that changes a bundle
// gets a new URL, while an unchanged bundle keeps its cached copy.
function assetVersion(content) {
  return createHash("sha256").update(content).digest("hex").slice(0, 10);
}

function copyChecked(srcPath, destPath) {
  ensureExists(srcPath);
  mkdirSync(dirname(destPath), { recursive: true });
  cpSync(srcPath, destPath);
}

// Screenshots and badges are flat UI artwork, so a 256-colour palette with
// dithering cuts them by roughly 70% without a visible difference. Re-encoding
// losslessly gains nothing here: the sources are already well compressed.
const PNG_OPTIONS = { palette: true, quality: 80, dither: 1, effort: 10 };
const JPEG_OPTIONS = { quality: 82, mozjpeg: true };
const imageStats = { count: 0, before: 0, after: 0 };

async function copyImage(srcPath, destPath) {
  ensureExists(srcPath);
  mkdirSync(dirname(destPath), { recursive: true });

  const ext = extname(destPath).toLowerCase();
  const before = statSync(srcPath).size;
  const pipeline =
    ext === ".png"
      ? sharp(srcPath).png(PNG_OPTIONS)
      : ext === ".jpg" || ext === ".jpeg"
        ? sharp(srcPath).jpeg(JPEG_OPTIONS)
        : null;

  if (pipeline) {
    const buffer = await pipeline.toBuffer();
    // Never ship a file larger than the source.
    if (buffer.length < before) {
      writeFileSync(destPath, buffer);
      imageStats.count += 1;
      imageStats.before += before;
      imageStats.after += buffer.length;
      return;
    }
  }
  cpSync(srcPath, destPath);
}

const pkg = readJson(join(rootDir, "package.json"));
const version = String(pkg.version || "0.0.0").trim();

const en = readJson(join(siteSrcDir, "content", "en.json"));
const zh = readJson(join(siteSrcDir, "content", "zh.json"));
const media = readJson(join(siteSrcDir, "content", "media.json"));

// Reuse just the reader's strings and award cutoffs, without shipping all
// eight dashboard dictionaries or any Zotero-specific code to the browser.
function addRecapLabels(dict, locale) {
  const labels = l10n.tables[locale];
  for (const [key, text] of Object.entries(labels)) {
    if (
      !/^(recap-|report-kpi-|ranking-dimension-|category-(annotations|notes)$)/.test(
        key,
      )
    )
      continue;
    dict[key] = key.startsWith("recap-rule-")
      ? text.replace(/\{\s*\$(\w+)\s*\}/g, (_, name) => {
          if (!Object.hasOwn(medalThresholds, name))
            throw new Error("Unknown medal threshold: " + name);
          return String(medalThresholds[name]);
        })
      : text;
  }
}
addRecapLabels(en, "en-US");
addRecapLabels(zh, "zh-CN");
assertI18nParity(en, zh);

const indexTemplatePath = join(siteSrcDir, "index.html");
ensureExists(indexTemplatePath);
function loadTemplate(path, parents = []) {
  if (parents.includes(path)) throw new Error("Circular site partial: " + path);
  return readFileSync(path, "utf8").replace(
    /\{\{>\s*([a-zA-Z0-9_-]+)\s*\}\}/g,
    (_match, name) =>
      loadTemplate(join(siteSrcDir, "partials", name + ".html"), [
        ...parents,
        path,
      ]).trimEnd(),
  );
}
// Render every medal in the plugin's award order, keeping the sample winner
// loaded for the reader and the exported film even before the row is visible.
const sample = sampleYear();
const winner = sample.movie.emblem;
const annualButtons = Object.entries(emblems)
  .map(([id, art]) => {
    const selected = id === winner;
    const name = `{{t:recap-name-${id}}}`;
    return `<button type="button" data-medal="${id}" aria-pressed="${selected}" title="${name}">
      <img ${selected ? 'id="year-emblem"' : 'loading="lazy"'} src="./assets/${art}" width="84" height="84" alt="${name}" />
    </button>`;
  })
  .join("\n");
const html = loadTemplate(indexTemplatePath)
  .replace("{{ANNUAL_MEDALS}}", annualButtons)
  .replace("{{SAMPLE_MEDAL_NAME}}", `{{t:recap-name-${winner}}}`)
  .replace("{{SAMPLE_MEDAL_RULE}}", `{{t:recap-rule-${winner}}}`);
const guideTemplate = loadTemplate(join(siteSrcDir, "guide.html"));
const resourcesTemplate = loadTemplate(join(siteSrcDir, "resources.html"));

const DICTS = { en, zh };

// Every language ships as its own static page so the served HTML already
// matches the URL: no English flash for Chinese visitors and each language
// stays independently indexable.
const PAGES = [
  {
    lang: "en",
    htmlLang: "en",
    ogLocale: "en_US",
    socialImage: "social-preview.jpg",
    promoLandscape: "promo-landscape-en",
    promoPortrait: "promo-portrait-en",
    file: "index.html",
    guide: "guide.html",
    guideSource: "guide.md",
    resources: "resources.html",
    path: "/",
  },
  {
    lang: "zh",
    htmlLang: "zh-CN",
    ogLocale: "zh_CN",
    socialImage: "social-preview-zhCN.jpg",
    promoLandscape: "promo-landscape",
    promoPortrait: "promo-portrait",
    file: "zh.html",
    guide: "guide-zh.html",
    guideSource: "guide-zhCN.md",
    resources: "resources-zh.html",
    path: "/zh.html",
  },
];
for (const page of PAGES) {
  const other = PAGES.find((item) => item.lang !== page.lang);
  page.otherGuide = other.guide;
  page.otherResources = other.resources;
  page.home = page.file;
}

function renderPage(page, template = html) {
  const dict = DICTS[page.lang];
  let out = template;

  out = out.replace(/\{\{t:([a-zA-Z0-9_-]+)\}\}/g, (_match, key) => {
    if (!(key in dict)) {
      throw new Error(
        `Missing i18n key "${key}" in site/content/${page.lang}.json`,
      );
    }
    return escapeHtml(dict[key]);
  });

  out = out.replace(/\{\{json:([a-zA-Z0-9_]+)\}\}/g, (_match, key) => {
    if (!(key in dict)) {
      throw new Error(
        `Missing i18n key "${key}" in site/content/${page.lang}.json`,
      );
    }
    return JSON.stringify(dict[key]);
  });

  out = out.replace(/\{\{shot:([a-zA-Z0-9_-]+)\}\}/g, (_match, key) => {
    const spec = (media.shots || {})[key];
    if (!spec || !spec[page.lang]) {
      throw new Error(
        `Missing screenshot "${key}" for "${page.lang}" in site/content/media.json`,
      );
    }
    return escapeHtml(spec[page.lang]);
  });

  out = out.replaceAll("{{VERSION}}", escapeHtml(version));
  out = out.replaceAll("{{LANG}}", page.lang);
  out = out.replaceAll("{{HOME}}", page.home ?? page.file);
  out = out.replaceAll("{{GUIDE}}", page.guide);
  out = out.replaceAll("{{RESOURCES}}", page.resources);
  out = out.replaceAll(
    "{{OTHER_RESOURCES}}",
    page.otherResources ?? page.resources,
  );
  out = out.replaceAll("{{RESOURCES_PAYLOAD}}", page.resourcesPayload ?? "");
  out = out.replaceAll("{{RESOURCES_VERSION}}", assetVersions.resources);
  out = out.replaceAll("{{HTML_LANG}}", page.htmlLang);
  out = out.replaceAll("{{OG_LOCALE}}", page.ogLocale);
  out = out.replaceAll("{{PROMO_LANDSCAPE}}", page.promoLandscape);
  out = out.replaceAll("{{PROMO_PORTRAIT}}", page.promoPortrait);
  out = out.replaceAll(
    "{{SOCIAL_IMAGE}}",
    SITE_ORIGIN + "/assets/" + page.socialImage,
  );
  out = out.replaceAll("{{CANONICAL}}", SITE_ORIGIN + page.path);
  out = out.replaceAll("{{STYLES_VERSION}}", assetVersions.styles);
  out = out.replaceAll("{{APP_VERSION}}", assetVersions.app);
  out = out.replaceAll("{{YEAR_VERSION}}", assetVersions.year);

  const unresolved = out.match(/\{\{[^}]+\}\}/);
  if (unresolved) {
    throw new Error(
      `Unresolved template placeholder in ${page.file}: ${unresolved[0]}`,
    );
  }
  return out;
}

// The README and website share the same guide. Build its contents list from
// the task headings so changes to the Markdown need no template edits.
function renderGuide(page) {
  const other = PAGES.find((p) => p.lang !== page.lang);
  const { body, nav } = renderGuideBody(
    readFileSync(join(rootDir, "doc", page.guideSource), "utf8"),
  );
  const template = guideTemplate
    .replaceAll("{{HOME}}", page.file)
    .replaceAll("{{OTHER_GUIDE}}", other.guide)
    .replace("{{GUIDE_NAV}}", () => nav)
    .replace("{{GUIDE_BODY}}", () => body);
  return renderPage(
    { ...page, file: page.guide, path: "/" + page.guide },
    template,
  );
}

const cssBundle = STYLE_FILES.map((file) => {
  const cssPath = join(siteSrcDir, "styles", file);
  ensureExists(cssPath);
  return readFileSync(cssPath, "utf8").trimEnd();
}).join("\n\n");

const thresholds = Object.fromEntries(
  model.milestones([]).map((badge) => [badge.id, badge.thresholds]),
);
const payload = {
  thresholds,
  sample,
  version,
  media,
  i18n: { en, zh },
};

const jsParts = SCRIPT_FILES.map((file) => {
  const jsPath = join(siteSrcDir, "scripts", file);
  ensureExists(jsPath);
  return readFileSync(jsPath, "utf8").trimEnd();
}).join("\n\n");

const jsBundle = `window.__ZOTRACER_SITE__ = ${JSON.stringify(payload)};\n${jsParts}\n`;

const yearBundle = (
  await build({
    entryPoints: [join(siteSrcDir, "scripts", "year-in-review.mjs")],
    bundle: true,
    write: false,
    format: "iife",
    target: "es2022",
    minify: true,
  })
).outputFiles[0].contents;

const resourcesBundle = (
  await build({
    entryPoints: [join(siteSrcDir, "scripts", "resources.mjs")],
    bundle: true,
    write: false,
    format: "iife",
    target: "es2022",
    minify: true,
  })
).outputFiles[0].contents;

const assetVersions = {
  styles: assetVersion(cssBundle),
  app: assetVersion(jsBundle),
  year: assetVersion(yearBundle),
  resources: assetVersion(resourcesBundle),
};

function renderResources(page) {
  const dict = DICTS[page.lang];
  const i18n = {};
  for (const [key, value] of Object.entries(dict))
    if (key.startsWith("res")) i18n[key] = value;
  const data = {
    lang: page.lang,
    guide: page.guide,
    i18n,
    config: {
      ...siteResources,
      base: "./registry/",
      tasksUrl: "./community/tasks.json",
    },
  };
  const resourcesPayload = JSON.stringify(data)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  return renderPage(
    {
      ...page,
      file: page.resources,
      path: "/" + page.resources,
      home: page.file,
      resourcesPayload,
    },
    resourcesTemplate,
  );
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
// Both independent indexes and all retained shards go into this Pages upload.
buildProjectRegistry(join(outDir, "registry"));
const siteResources = buildSiteResources(join(rootDir, "registry"));
const buildNow = new Date();

for (const page of PAGES) {
  writeFileSync(join(outDir, page.file), renderPage(page), "utf8");
  writeFileSync(join(outDir, page.guide), renderGuide(page), "utf8");
  writeFileSync(join(outDir, page.resources), renderResources(page), "utf8");
}
mkdirSync(join(outDir, "community"), { recursive: true });
writeFileSync(
  join(outDir, "community", "tasks.json"),
  JSON.stringify(
    buildCommunityTasks({ root: join(rootDir, "registry"), now: buildNow }),
  ) + "\n",
  "utf8",
);
writeFileSync(
  join(outDir, "community", "verification.json"),
  JSON.stringify(
    buildVerificationManifest({
      root: join(rootDir, "registry"),
      now: buildNow,
    }),
  ) + "\n",
  "utf8",
);
writeFileSync(join(outDir, "styles.css"), `${cssBundle}\n`, "utf8");
writeFileSync(join(outDir, "app.js"), jsBundle, "utf8");
writeFileSync(join(outDir, "year.js"), yearBundle);
writeFileSync(join(outDir, "resources.js"), resourcesBundle);

function copyMedia(file) {
  copyChecked(join(siteSrcDir, "media", file), join(outDir, "media", file));
}

for (const { promoLandscape, promoPortrait } of PAGES) {
  for (const name of [promoLandscape, promoPortrait]) {
    copyMedia(`${name}.mp4`);
    copyMedia(`${name}.jpg`);
  }
}
copyMedia("promo-en.vtt");

for (const art of Object.values(emblems)) {
  await copyImage(
    join(rootDir, "addon", "content", art),
    join(outDir, "assets", art),
  );
}
for (const asset of [
  "audio/recap-24.ogg",
  "audio/recap-28.ogg",
  "audio/recap-28.aac",
  "lib/recap-encoder.wasm",
]) {
  copyChecked(join(rootDir, "addon", "content", asset), join(outDir, asset));
}

copyChecked(
  join(rootDir, "addon", "content", "icons", "zotracer-mark.svg"),
  join(outDir, "assets", "zotracer-mark.svg"),
);
for (const { socialImage } of PAGES) {
  await copyImage(
    join(rootDir, "doc", "imgs", socialImage),
    join(outDir, "assets", socialImage),
  );
}

for (const key of Object.keys(media.shots || {})) {
  for (const file of [`${key}.png`, `${key}-zhCN.png`]) {
    await copyImage(
      join(rootDir, "doc", "imgs", "readme", file),
      join(outDir, "assets", "screenshots", file),
    );
  }
}

for (const badge of media.badges || []) {
  await copyImage(
    join(rootDir, "addon", "content", "badges", badge),
    join(outDir, "assets", "badges", badge),
  );
}

writeFileSync(join(outDir, "CNAME"), "zotracer.xiaojianjun.cn\n", "utf8");
writeFileSync(join(outDir, ".nojekyll"), "", "utf8");

if (imageStats.count > 0) {
  const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;
  console.log(
    `Optimised ${imageStats.count} images: ${kb(imageStats.before)} -> ${kb(imageStats.after)}`,
  );
}

console.log(`Built ZoTracer site v${version} -> ${outDir}`);
