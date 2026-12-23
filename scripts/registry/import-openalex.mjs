// Explicit maintainer action. No imports from the registry build or the plugin.
import {
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { compareSources } from "./openalex-candidates.mjs";
import { createCandidateStore } from "./candidate-store.mjs";

const fields = [
  "id",
  "type",
  "display_name",
  "issn",
  "issn_l",
  "homepage_url",
  "host_organization",
  "host_organization_name",
  "topics",
  "topic_share",
];
const usage =
  "Use --input FILE_OR_DIRECTORY or --online --batch NAME (--subfield 3304 | --publisher P123) [--per-page 50] [--max-pages 1] [--resume] [--store-batch NAME]";

function projectSource(item) {
  const source = Object.fromEntries(
    fields
      .filter((key) => Object.hasOwn(item, key))
      .map((key) => [key, item[key]]),
  );
  for (const key of ["topics", "topic_share"]) {
    if (!Array.isArray(source[key])) continue;
    source[key] = source[key]
      .filter(Boolean)
      .map(({ id, display_name, subfield }) => ({
        ...(id && { id }),
        ...(display_name && { display_name }),
        ...(subfield?.id && { subfield: { id: subfield.id } }),
      }));
  }
  return source;
}

function optionsFor(args) {
  const string = { type: "string" };
  let options;
  try {
    options = parseArgs({
      args,
      options: {
        input: string,
        online: { type: "boolean" },
        batch: string,
        resume: { type: "boolean" },
        subfield: string,
        publisher: string,
        "per-page": string,
        "max-pages": string,
        "store-batch": string,
      },
    }).values;
  } catch {
    throw new Error(usage);
  }
  const { input, online, batch, resume, subfield, publisher } = options;
  const storeBatch = options["store-batch"];
  if (storeBatch != null && !/^[a-zA-Z0-9_-]{1,64}$/.test(storeBatch))
    throw new Error(usage);
  if (
    input &&
    Object.keys(options).every(
      (key) => key === "input" || key === "store-batch",
    )
  )
    return { input, storeBatch };
  if (
    input != null ||
    !online ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(batch ?? "") ||
    (!subfield && !publisher) ||
    (subfield != null && !/^\d{4}$/.test(subfield)) ||
    (publisher != null && !/^P[1-9]\d*$/.test(publisher))
  )
    throw new Error(usage);
  function limit(value) {
    if (!/^(?:[1-9]\d?|100)$/.test(value)) throw new Error("Expected 1 to 100");
    return Number(value);
  }
  const filters = ["type:journal"];
  if (subfield) filters.push("topics.subfield.id:" + subfield);
  if (publisher) filters.push("host_organization_lineage:" + publisher);
  return {
    batch,
    resume,
    filter: filters.join(","),
    perPage: limit(options["per-page"] ?? 50),
    maxPages: limit(options["max-pages"] ?? 1),
    storeBatch,
  };
}

function read(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new Error("Cannot read OpenAlex JSON");
  }
}

function checkpoint(root, batch) {
  let directory = root;
  for (const name of ["logs", "openalex", batch]) {
    directory = join(directory, name);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (!lstatSync(directory).isDirectory())
      throw new Error("Invalid checkpoint directory");
  }
  return directory;
}

const pageName = (n) => String(n).padStart(6, "0") + ".json";

// Publish one complete page at a time. Never replace another run's page.
function save(directory, number, page) {
  const file = join(directory, pageName(number));
  const temp = file + "." + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify(page), { flag: "wx", mode: 0o600 });
  try {
    linkSync(temp, file);
  } finally {
    unlinkSync(temp);
  }
}

async function request(url, { apiKey, fetch, wait }) {
  const headers = apiKey ? { Authorization: "Bearer " + apiKey } : {};
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      if (response.ok) return await response.json();
    } catch {
      throw new Error("OpenAlex request failed or returned invalid JSON");
    }
    await response.body?.cancel();
    const status = response.status;
    const retry = response.headers.get("retry-after");
    const delay = /^\d+$/.test(retry)
      ? Number(retry) * 1000
      : Date.parse(retry) - Date.now();
    if (attempt >= 2 || (status !== 429 && status < 500) || delay > 30000)
      throw new Error("OpenAlex HTTP " + status + ". Retry later.");
    await wait(Math.max(1000 * 2 ** attempt, delay || 0));
  }
}

function validatePage(page) {
  if (
    !Array.isArray(page?.results) ||
    page.results.some(
      (item) => !item || typeof item !== "object" || Array.isArray(item),
    )
  )
    throw new Error("Invalid OpenAlex results");
}

// Validate the saved chain as well as the newly fetched cursors. Invalid
// responses must not advance the checkpoint or silently finish a batch.
function advance(page, cursor, filter, perPage, seen) {
  validatePage(page);
  const meta = page.meta;
  if (
    !cursor ||
    meta?.version !== 1 ||
    meta?.cursor !== cursor ||
    meta.filter !== filter ||
    meta.perPage !== perPage ||
    !Number.isFinite(Date.parse(meta.collectedAt))
  )
    throw new Error("Invalid checkpoint provenance");
  seen.add(cursor);
  const next = meta.next_cursor;
  if (
    next !== null &&
    (typeof next !== "string" || !next.trim() || seen.has(next))
  )
    throw new Error("Invalid or repeated OpenAlex cursor");
  return next;
}

function restore(directory, seen, filter, perPage) {
  const files = readdirSync(directory)
    .filter((file) => file.endsWith(".json"))
    .sort();
  if (!files.length) throw new Error("Empty checkpoint");
  let cursor = "*";
  const pages = files.map((file, i) => {
    const path = join(directory, file);
    if (file !== pageName(i + 1) || !lstatSync(path).isFile())
      throw new Error("Invalid checkpoint sequence");
    const page = read(path);
    if (i === 0 && filter === undefined) {
      filter = page?.meta?.filter;
      perPage = page?.meta?.perPage;
      if (!filter || !Number.isInteger(perPage))
        throw new Error("Invalid checkpoint query");
    }
    cursor = advance(page, cursor, filter, perPage, seen);
    return page;
  });
  return { pages, cursor };
}

export async function readOpenAlexPages(
  args,
  {
    root = process.cwd(),
    apiKey = process.env.OPENALEX_API_KEY,
    fetch = globalThis.fetch,
    wait = setTimeout,
  } = {},
) {
  const { input, batch, resume, filter, perPage, maxPages } = optionsFor(args);
  const seen = new Set();
  if (input) {
    if (lstatSync(input).isDirectory()) return restore(input, seen).pages;
    const raw = read(input);
    const pages = Array.isArray(raw) ? raw : [raw];
    if (!pages.length) throw new Error("Expected OpenAlex pages");
    pages.forEach(validatePage);
    return pages;
  }
  const directory = checkpoint(root, batch);
  if (!resume && readdirSync(directory).some((file) => file.endsWith(".json")))
    throw new Error("Batch exists. Use --resume or a new name.");
  let { pages, cursor } = resume
    ? restore(directory, seen, filter, perPage)
    : { pages: [], cursor: "*" };

  for (let count = 0; count < maxPages && cursor; count++) {
    if (cursor !== "*" && !apiKey)
      throw new Error(
        "Set OPENALEX_API_KEY and use --resume for additional pages",
      );
    const url = new URL("https://api.openalex.org/sources");
    url.search = new URLSearchParams({
      filter,
      per_page: perPage,
      cursor,
      select: fields.join(","),
    });
    const data = await request(url, { apiKey, fetch, wait });
    validatePage(data);
    const page = {
      meta: {
        version: 1,
        perPage,
        cursor,
        next_cursor: data.meta?.next_cursor,
        collectedAt: new Date().toISOString(),
        filter,
      },
      results: data.results.map(projectSource),
    };
    cursor = advance(page, cursor, filter, perPage, seen);
    save(directory, pages.length + 1, page);
    pages.push(page);
  }
  return pages;
}

export function saveOpenAlexBatch(
  args,
  pages,
  { root = process.cwd(), inventory, templateVersion } = {},
) {
  const { storeBatch } = optionsFor(args);
  if (!storeBatch) return null;
  const store = createCandidateStore({ root });
  return store.importOpenAlexBatch(storeBatch, pages, {
    ...(inventory ? { inventory } : {}),
    ...(templateVersion != null ? { templateVersion } : {}),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  readOpenAlexPages(process.argv.slice(2))
    .then((pages) => {
      const report = compareSources(pages);
      const stored = saveOpenAlexBatch(process.argv.slice(2), pages);
      console.log(
        JSON.stringify(
          stored
            ? {
                ...report,
                stored: {
                  batchName: stored.batch.batchName,
                  status: stored.batch.status,
                  processedCandidates: stored.batch.processedCandidates,
                  mergeSummary: stored.batch.mergeSummary,
                  replayed: stored.replayed,
                },
              }
            : report,
          null,
          2,
        ),
      );
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
