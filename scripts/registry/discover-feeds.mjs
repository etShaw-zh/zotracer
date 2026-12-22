// Offline only: join an S3.8 report, manually reviewed homepages and an
// optional disposable Zotero run. Neither candidate URLs nor HTML are fetched.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { discoverySample } from "./discovery-sample.mjs";
import { suggestJournal, normalizeIssn, titleKey } from "./candidates.mjs";
import { readJournalInventory } from "./catalog.mjs";
import { readDiscoveryRules, discoverPage } from "./discovery-rules.mjs";

const present = (value) => typeof value === "string" && value.trim().length > 0;
const scopes = new Set(["all", "topic", "online-first", "current-issue"]);
const validId = (value) =>
  present(value) &&
  value.length <= 100 &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

function inventoryIndex(journals) {
  const urls = new Map(),
    homes = new Map(),
    ids = new Map();
  for (const journal of journals) {
    const home = journal.homepage.replace(/\/$/, "");
    if (!homes.has(home)) homes.set(home, []);
    homes.get(home).push(journal);
    for (const source of journal.sources) {
      const record = { journal, source };
      ids.set(source.sourceId, record);
      for (const url of [
        source.officialUrl,
        source.adaptedUrl,
        ...(source.aliases ?? []),
      ])
        if (url) urls.set(new URL(url).href, record);
    }
  }
  return { urls, ids, homes };
}

function sameJournal(candidate, journal) {
  const known = [journal.issn, journal.eissn]
    .map(normalizeIssn)
    .filter(Boolean);
  const incoming = (candidate.issns ?? []).map(normalizeIssn).filter(Boolean);
  if (
    candidate.current?.length &&
    !candidate.current.some((j) => j.journalId === journal.journalId)
  )
    return false;
  if (known.length && incoming.length)
    return incoming.some((id) => known.includes(id));
  return [journal.title, ...(journal.aliases ?? [])].some(
    (t) => titleKey(t) === titleKey(candidate.title),
  );
}

function pilotResult(report, source, proof) {
  if (!report) return { status: "needs-pilot" };
  const rows = report.feeds.filter(
    (r) => r.id === source.sourceId || r.feedUrl === source.feedUrl,
  );
  if (!rows.length) return { status: "needs-pilot" };
  const [r] = rows;
  const failed = { status: "failed" };
  if (
    report.mode !== "--discovery" ||
    !present(report.version) ||
    report.complete !== true ||
    report.failure ||
    rows.length !== 1 ||
    r.id !== source.sourceId ||
    r.feedUrl !== source.feedUrl ||
    r.failed ||
    r.stage !== "review" ||
    !present(r.checkedAt) ||
    !Number.isFinite(Date.parse(r.checkedAt)) ||
    !Number.isSafeInteger(r.second) ||
    r.second < 1 ||
    r.first !== r.second ||
    r.candidates !== r.second ||
    ![
      "stableIds",
      "deduplicated",
      "matched",
      "sameTitlesAndLinks",
      "unreadPreserved",
    ].every((k) => r[k] === true)
  )
    return failed;
  const common = [
    "title",
    "url",
    "authors",
    "date",
    "abstract",
    "doi",
    "journal",
  ];
  const pilot = {
    version: report.version,
    checkedAt: r.checkedAt,
    items: r.second,
  };
  for (const key of ["native", "radar"]) {
    const fields =
      key === "native" ? [...common, "volume", "issue", "pages"] : common;
    const values = r[key];
    if (
      values?.title !== r.second ||
      values?.url !== r.second ||
      fields.some(
        (k) =>
          !Number.isInteger(values[k]) || values[k] < 0 || values[k] > r.second,
      )
    )
      return failed;
    pilot[key] = Object.fromEntries(fields.map((k) => [k, values[k]]));
  }
  // Preview is independent of native refresh. A public article must also
  // have been checked manually against the sample actually seen in this run.
  pilot.sampleUrl = discoverySample(source.feedUrl, [{ url: r.sampleUrl }]);
  if (Number.isInteger(r.preview) && r.preview >= 0) pilot.preview = r.preview;
  const confirmed =
    pilot.sampleUrl &&
    proof.articleVerified === true &&
    proof.sampleUrl === pilot.sampleUrl;
  return { pilot, status: confirmed ? "verified" : "needs-article" };
}

// A publisher may list several formats. Only the reviewed catalog can say
// that two of these URLs represent the same subscription.
function groupLinks(links, catalog) {
  const groups = new Map();
  for (const link of links) {
    const known = catalog.urls.get(link.feedUrl)?.source;
    const key =
      known && known.adaptedUrl !== link.feedUrl
        ? known.sourceId
        : link.feedUrl;
    const first = groups.get(key);
    if (!first) groups.set(key, { ...link });
    else if (link.feedUrl === known.officialUrl) {
      groups.set(key, {
        ...link,
        aliases: [first.feedUrl, ...(first.aliases ?? [])],
      });
    } else (first.aliases ??= []).push(link.feedUrl);
  }
  return groups.values();
}

function proposal(link, candidate, review, catalog, wrongHome) {
  const known = catalog.urls.get(link.feedUrl);
  const proofs = (review?.sources ?? []).filter(
    (p) =>
      p.feedUrl === link.feedUrl ||
      (known && known.source.aliases?.includes(p.feedUrl)),
  );
  const [proof] = proofs;
  const sourceId = known?.source.sourceId ?? proof?.sourceId;
  const source = { ...link, sourceId, status: "needs-homepage" };
  if (
    wrongHome ||
    proofs.length > 1 ||
    (known &&
      (!sameJournal(candidate, known.journal) ||
        ["withdrawn", "deprecated"].includes(known.source.status) ||
        known.source.adaptedUrl === link.feedUrl ||
        (proof?.sourceId && proof.sourceId !== sourceId) ||
        (proof?.scope && proof.scope !== known.source.scope))) ||
    (!known && catalog.ids.has(sourceId))
  )
    source.status = "conflict";
  else if (review) source.status = "needs-scope";
  return { source, proof };
}

function finish({ source, proof, entry, candidate }, report, disciplines) {
  if (
    source.status !== "needs-scope" ||
    !scopes.has(proof?.scope) ||
    !present(proof.scopeEvidence)
  )
    return;
  source.scope = proof.scope;
  source.scopeEvidence = proof.scopeEvidence;
  source.submission = {
    title: entry.title,
    homepage: entry.homepage,
    feedUrl: source.feedUrl,
    scope: source.scope,
  };
  const issn =
    normalizeIssn(candidate.issnL) ?? normalizeIssn(candidate.issns?.[0]);
  if (issn) source.submission.issn = issn;
  source.suggestion = suggestJournal(
    source.submission,
    {
      results: [
        {
          id: candidate.id,
          display_name: candidate.title,
          issn: candidate.issns,
          issn_l: candidate.issnL,
          topics: candidate.topics?.map((t) => ({
            subfield: { id: t.subfield },
          })),
        },
      ],
    },
    disciplines,
  );
  if (!validId(source.sourceId)) {
    source.status = "needs-id";
    return;
  }
  Object.assign(source, pilotResult(report, source, proof));
}

export function discoverFeeds(
  { candidates, reviews = [], report },
  inventory = readJournalInventory(),
  rules = readDiscoveryRules(),
) {
  if (
    !Array.isArray(candidates) ||
    !Array.isArray(reviews) ||
    (report && !Array.isArray(report.feeds))
  )
    throw Error(
      "Expected an OpenAlex comparison, review array and optional pilot report",
    );
  const reviewed = new Map();
  for (const review of reviews) {
    if (
      !present(review?.id) ||
      !present(review.homepage) ||
      reviewed.has(review.id) ||
      (review.sources !== undefined && !Array.isArray(review.sources))
    )
      throw Error("Invalid or repeated homepage review");
    reviewed.set(review.id, review);
  }
  const catalog = inventoryIndex(inventory.journals);
  const summary = {
    candidates: candidates.length,
    platformHits: 0,
    discoveredAddresses: 0,
    pilotPassed: 0,
    verifiedSources: 0,
  };
  const pending = [];
  const addresses = new Map(),
    ids = new Map();
  function reserve(index, key, source) {
    if (!key) return;
    const prior = index.get(key);
    if (prior) prior.status = source.status = "conflict";
    else index.set(key, source);
  }
  const journals = candidates.map((candidate) => {
    const { id, title, decision } = candidate;
    const review = reviewed.get(id);
    const entry = { id, title, sources: [] };
    if (
      !/^https:\/\/openalex\.org\/S\d+$/.test(id) ||
      !present(title) ||
      !["new", "matched", "changed", "incomplete"].includes(decision)
    ) {
      entry.reason =
        decision === "conflict" ? "identity-conflict" : "needs-identity";
      return entry;
    }
    const homepage = review?.homepage ?? candidate.homepage;
    const { platform, ruleId, version, links } = discoverPage(
      homepage,
      review?.html,
      rules,
    );
    if (!platform) {
      entry.reason = "unsupported-homepage";
      return entry;
    }
    summary.platformHits++;
    Object.assign(entry, { homepage, platform, ruleId, version });
    if (!links.length) entry.reason = "needs-link";
    const owners = catalog.homes.get(homepage.replace(/\/$/, ""));
    const wrongHome = owners && !owners.some((j) => sameJournal(candidate, j));
    for (const link of groupLinks(links, catalog)) {
      const { source, proof } = proposal(
        link,
        candidate,
        review,
        catalog,
        wrongHome,
      );
      reserve(addresses, source.feedUrl, source);
      for (const alias of source.aliases ?? [])
        reserve(addresses, alias, source);
      reserve(ids, source.sourceId, source);
      entry.sources.push(source);
      pending.push({ source, proof, entry, candidate });
    }
    return entry;
  });
  // A later candidate can collide with an earlier one. Resolve all identities
  // before handing any address back to the four-field submission helper.
  for (const item of pending) {
    const { source } = item;
    finish(item, report, inventory.taxonomy.disciplines);
    if (source.pilot) summary.pilotPassed++;
    if (source.status === "verified") summary.verifiedSources++;
  }
  summary.discoveredAddresses = addresses.size;
  return { summary, journals };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const file = { type: "string" };
    const { values } = parseArgs({
      options: { input: file, reviews: file, report: file },
    });
    if (!values.input)
      throw Error(
        "Use --input candidates.json [--reviews reviews.json] [--report report.json]",
      );
    const read = (path) =>
      JSON.parse(readFileSync(path === "-" ? 0 : path, "utf8"));
    const result = discoverFeeds({
      candidates: read(values.input).candidates,
      reviews: values.reviews && read(values.reviews),
      report: values.report && read(values.report),
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(
      error instanceof SyntaxError ? "Invalid discovery JSON" : error.message,
    );
    process.exitCode = 1;
  }
}
