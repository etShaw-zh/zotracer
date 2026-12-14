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
import model from "../src/dashboard/model.mjs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const siteSrcDir = join(rootDir, "site");
const outDir = join(rootDir, "dist", "site");

const STYLE_FILES = [
  "tokens.css",
  "base.css",
  "hero.css",
  "sections.css",
  "responsive.css",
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
assertI18nParity(en, zh);

const indexTemplatePath = join(siteSrcDir, "index.html");
ensureExists(indexTemplatePath);
const html = readFileSync(indexTemplatePath, "utf8").replace(
  /\{\{>\s*([a-zA-Z0-9_-]+)\s*\}\}/g,
  (_match, name) => {
    const partialPath = join(siteSrcDir, "partials", `${name}.html`);
    ensureExists(partialPath);
    return readFileSync(partialPath, "utf8").trimEnd();
  },
);

const DICTS = { en, zh };

// Every language ships as its own static page so the served HTML already
// matches the URL: no English flash for Chinese visitors and each language
// stays independently indexable.
const PAGES = [
  {
    lang: "en",
    htmlLang: "en",
    ogLocale: "en_US",
    file: "index.html",
    path: "/",
  },
  {
    lang: "zh",
    htmlLang: "zh-CN",
    ogLocale: "zh_CN",
    file: "zh.html",
    path: "/zh.html",
  },
];

function renderPage(page) {
  const dict = DICTS[page.lang];
  let out = html;

  out = out.replace(/\{\{t:([a-zA-Z0-9_]+)\}\}/g, (_match, key) => {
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
  out = out.replaceAll("{{HTML_LANG}}", page.htmlLang);
  out = out.replaceAll("{{OG_LOCALE}}", page.ogLocale);
  out = out.replaceAll("{{CANONICAL}}", SITE_ORIGIN + page.path);
  out = out.replaceAll("{{STYLES_VERSION}}", assetVersions.styles);
  out = out.replaceAll("{{APP_VERSION}}", assetVersions.app);

  const unresolved = out.match(/\{\{[^}]+\}\}/);
  if (unresolved) {
    throw new Error(
      `Unresolved template placeholder in ${page.file}: ${unresolved[0]}`,
    );
  }
  return out;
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

const assetVersions = {
  styles: assetVersion(cssBundle),
  app: assetVersion(jsBundle),
};

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

for (const page of PAGES) {
  writeFileSync(join(outDir, page.file), renderPage(page), "utf8");
}
writeFileSync(join(outDir, "styles.css"), `${cssBundle}\n`, "utf8");
writeFileSync(join(outDir, "app.js"), jsBundle, "utf8");

copyChecked(
  join(rootDir, "addon", "content", "icons", "zotracer-mark.svg"),
  join(outDir, "assets", "zotracer-mark.svg"),
);
await copyImage(
  join(rootDir, "doc", "imgs", "social-preview.jpg"),
  join(outDir, "assets", "social-preview.jpg"),
);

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
