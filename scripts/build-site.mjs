import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import model from "../src/dashboard/model.mjs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

function copyChecked(srcPath, destPath) {
  ensureExists(srcPath);
  mkdirSync(dirname(destPath), { recursive: true });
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
let html = readFileSync(indexTemplatePath, "utf8");

html = html.replace(/\{\{>\s*([a-zA-Z0-9_-]+)\s*\}\}/g, (_match, name) => {
  const partialPath = join(siteSrcDir, "partials", `${name}.html`);
  ensureExists(partialPath);
  return readFileSync(partialPath, "utf8").trimEnd();
});

html = html.replace(/\{\{t:([a-zA-Z0-9_]+)\}\}/g, (_match, key) => {
  if (!(key in en)) {
    throw new Error(`Missing i18n key "${key}" in site/content/en.json`);
  }
  return escapeHtml(en[key]);
});

html = html.replace(/\{\{json:([a-zA-Z0-9_]+)\}\}/g, (_match, key) => {
  if (!(key in en)) {
    throw new Error(`Missing i18n key "${key}" in site/content/en.json`);
  }
  return JSON.stringify(en[key]);
});

html = html.replaceAll("{{VERSION}}", escapeHtml(version));

const unresolved = html.match(/\{\{[^}]+\}\}/);
if (unresolved) {
  throw new Error(`Unresolved template placeholder: ${unresolved[0]}`);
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

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

writeFileSync(join(outDir, "index.html"), html, "utf8");
writeFileSync(join(outDir, "styles.css"), `${cssBundle}\n`, "utf8");
writeFileSync(join(outDir, "app.js"), jsBundle, "utf8");

copyChecked(
  join(rootDir, "addon", "content", "icons", "zotracer-mark.svg"),
  join(outDir, "assets", "zotracer-mark.svg"),
);
copyChecked(
  join(rootDir, "doc", "imgs", "social-preview.jpg"),
  join(outDir, "assets", "social-preview.jpg"),
);

for (const key of Object.keys(media.shots || {})) {
  for (const file of [`${key}.png`, `${key}-zhCN.png`]) {
    copyChecked(
      join(rootDir, "doc", "imgs", "readme", file),
      join(outDir, "assets", "screenshots", file),
    );
  }
}

for (const badge of media.badges || []) {
  copyChecked(
    join(rootDir, "addon", "content", "badges", badge),
    join(outDir, "assets", "badges", badge),
  );
}

writeFileSync(join(outDir, "CNAME"), "zotracer.xiaojianjun.cn\n", "utf8");
writeFileSync(join(outDir, ".nojekyll"), "", "utf8");

console.log(`Built ZoTracer site v${version} -> ${outDir}`);
