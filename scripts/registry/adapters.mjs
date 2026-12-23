import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { validator } from "./schema.mjs";
import { sources, springerReplay } from "../../services/feeds/sources.mjs";
import { normalizeFeed } from "../../src/modules/feeds/normalize.ts";

const samples = fileURLToPath(
  new URL("../../services/feeds/fixtures/", import.meta.url),
);

function directory(path) {
  if (!lstatSync(path).isDirectory())
    throw Error(path + " must be a directory");
  return path;
}

function read(folder, name) {
  const path = join(folder, name);
  const file = lstatSync(path);
  if (!file.isFile() || file.size > 8 * 1024 * 1024)
    throw Error(name + " must be a bounded regular file");
  return readFileSync(path, "utf8");
}

export function readAdapters(root) {
  const folder = join(root, "adapters");
  const rules = [],
    withdrawn = [];
  if (existsSync(folder)) {
    const check = validator("adapter");
    for (const name of readdirSync(directory(folder)).sort()) {
      if (!name.endsWith(".json"))
        throw Error("Unexpected adapter file " + name);
      const rule = JSON.parse(read(folder, name));
      if (!check(rule) || name !== rule.id + ".json")
        throw Error(
          name +
            " invalid adapter " +
            (check.errors?.[0].dataPath ?? "identity"),
        );
      if (rule.status === "withdrawn") withdrawn.push(rule.id);
      else {
        if (!read(root, rule.evidence + ".md").includes(rule.id))
          throw Error(name + " missing adapter evidence");
        rules.push(rule);
      }
    }
  }
  return { rules, withdrawn };
}

// A pilot binding does not imply permission to distribute it. Keep the
// template order stable, and never filter out permanent withdrawals.
export function releaseAdapters(root, { rules, withdrawn }) {
  const file = "rss-release.json";
  if (!rules.length && !withdrawn.length && !existsSync(join(root, file)))
    return { rules: [], withdrawn };
  const ids = JSON.parse(read(root, file));
  if (!Array.isArray(ids)) throw Error(file + " must list source IDs");
  const pending = new Set(ids);
  if (pending.size !== ids.length)
    throw Error(file + " contains duplicate IDs");
  const released = [];
  for (const rule of rules) {
    const bindings = rule.bindings.filter((b) => pending.delete(b.sourceId));
    if (bindings.length) released.push({ ...rule, bindings });
  }
  if (pending.size) throw Error(file + " references an unbound source");
  return { rules: released, withdrawn };
}

// The legacy v1 index only carries templates compatible with its engine.
// New protocol v2 templates are published separately under /rss/v2/.
export function v1Release(released) {
  return {
    rules: released.rules.filter((rule) => rule.schemaVersion === 1),
    withdrawn: released.withdrawn,
  };
}

// Apply the same checks against the PR base and the last deployed artifact.
// A withdrawn template is a permanent ID reservation, not an executable rule.
export function checkAdapterContinuity(previous, next) {
  for (const id of previous.withdrawn)
    if (!next.withdrawn.includes(id)) throw Error(id + " was withdrawn");
  for (const old of previous.rules) {
    if (next.withdrawn.includes(old.id)) continue;
    const current = next.rules.find((r) => r.id === old.id);
    if (!current) throw Error(old.id + " removed without withdrawal");
    if (
      current.version < old.version ||
      (current.version === old.version && !isDeepStrictEqual(old, current))
    )
      throw Error(old.id + " changed without increasing the version");
  }
}

// Replay only synthetic XML. The v1 journal shard has no Frontiers DOI code,
// so compare it with independent reviewed evidence before varying the sample.
// A single-journal exception must pass its own fixture without substitution.
export function replayAdapters(root, bindings) {
  function example(name) {
    const fixtures = directory(join(root, "fixtures"));
    return read(directory(join(fixtures, "adapters")), name);
  }
  let codes;
  for (const [id, { source, rule }] of bindings) {
    const { exception, parameters } = rule.bindings.find(
      (b) => b.sourceId === id,
    );
    const frontiers = rule.platform === "frontiers";
    if (frontiers) {
      codes ??= JSON.parse(example("frontiers-codes.json"));
      if (codes[id] !== parameters.journalCode)
        throw Error(id + " has no reviewed DOI code match");
    }
    let xml;
    if (exception) xml = example(exception.example + ".xml");
    else {
      xml = read(samples, rule.example + ".xml");
      if (frontiers) {
        const original = sources[0];
        xml = xml
          .replaceAll(original.journal, () => source.journal)
          .replaceAll(original.homepage, source.homepage)
          .replaceAll(original.code + ".", source.code + ".");
      } else {
        const original = springerReplay.sourceId.split("-")[1];
        xml = xml.replaceAll(
          "10.1007/s" + original + "-",
          "10.1007/s" + parameters.journalId + "-",
        );
      }
    }
    const result = normalizeFeed(source, xml, rule);
    if (
      !result?.items.length ||
      result.dateMeaning !== (exception?.date ?? rule.fields.date).meaning
    )
      throw Error(id + " rejected its adapter example");
  }
}
