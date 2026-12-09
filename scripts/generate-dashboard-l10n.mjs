// Regenerates addon/content/dashboard-l10n.js from addon/locale/*/dashboard.ftl.
//
// The embedded tables keep the dashboard readable when Fluent is unavailable
// (tests, a locale file that failed to load) and when the user overrides the
// interface language, so every shipped locale needs its own table. Run with:
//   npm run l10n
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const localeDir = join(root, "addon/locale");
const target = join(root, "addon/content/dashboard-l10n.js");

// en-US is the fallback table and keeps its historical constant name.
const constantName = (locale) =>
  locale === "en-US" ? "FALLBACK" : locale.split("-")[0].toUpperCase();

function parseMessages(locale) {
  const source = readFileSync(join(localeDir, locale, "dashboard.ftl"), "utf8");
  const entries = [];
  for (const line of source.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const match = /^([a-z0-9-]+) = (.*)$/.exec(line);
    if (!match) throw new Error(`${locale}: unsupported line "${line}"`);
    entries.push([match[1], match[2]]);
  }
  return entries;
}

const locales = readdirSync(localeDir)
  .filter((name) => {
    const dir = join(localeDir, name);
    return (
      statSync(dir).isDirectory() && readdirSync(dir).includes("dashboard.ftl")
    );
  })
  .sort((a, b) => {
    const rank = (locale) =>
      locale === "en-US" ? 0 : locale === "zh-CN" ? 1 : 2;
    return rank(a) - rank(b) || a.localeCompare(b);
  });

if (!locales.includes("en-US"))
  throw new Error("addon/locale/en-US is required");

const names = new Map();
for (const locale of locales) {
  const name = constantName(locale);
  if ([...names.values()].includes(name))
    throw new Error(`constant ${name} is already used by another locale`);
  names.set(locale, name);
}

const reference = parseMessages("en-US").map(([id]) => id);
const tables = locales.map((locale) => {
  const entries = parseMessages(locale);
  const ids = entries.map(([id]) => id);
  const missing = reference.filter((id) => !ids.includes(id));
  const extra = ids.filter((id) => !reference.includes(id));
  if (missing.length || extra.length)
    throw new Error(
      `${locale}: ${missing.length} missing (${missing.slice(0, 5).join(", ")}) and ${extra.length} unexpected keys (${extra.slice(0, 5).join(", ")})`,
    );
  const rows = entries.map(
    ([id, value]) => `    ${JSON.stringify(id)}: ${JSON.stringify(value)},`,
  );
  return `  const ${names.get(locale)} = {\n${rows.join("\n")}\n  };`;
});

const source = readFileSync(target, "utf8").split("\n");
const fallbackIndex = source.findIndex(
  (line) => line === "  const FALLBACK = {",
);
// Everything after the tables is stable, so the tail is anchored on the first
// line that follows the TABLES declaration; the declaration itself is rewritten
// below and may be formatted over several lines.
const tailIndex = source.findIndex((line) =>
  line.startsWith("  const stripNamespace"),
);
if (fallbackIndex < 0 || tailIndex < 0)
  throw new Error(
    "addon/content/dashboard-l10n.js no longer has the expected shape",
  );

const head = source.slice(0, fallbackIndex).join("\n");
const tail = source.slice(tailIndex).join("\n");
const tablesLine = `  const TABLES = { ${locales
  .map((locale) => `${JSON.stringify(locale)}: ${names.get(locale)}`)
  .join(", ")} };`;

writeFileSync(target, [head, tables.join("\n"), tablesLine, tail].join("\n"));
console.log(
  `Wrote ${locales.length} tables (${reference.length} messages each): ${locales.join(", ")}`,
);
