import type { RegistryPlatform } from "../registryPlatform";
import type { JournalEntry } from "../registryTypes";
import {
  checkRuleManifest,
  checkRulePayload,
  checkRuleV2Manifest,
  checkRuleV2Payload,
  checkRuleWithdrawals,
  type FeedRule,
  type RuleManifest,
  type RuleV2Manifest,
  type RuleV2Platform,
} from "./ruleWire.ts";

type Catalog = {
  sha256: string;
  journals: readonly JournalEntry[];
};
type Pack = {
  manifest: RuleManifest;
  text: string;
  checkedAt: string;
};
type V2Record = {
  platform: string;
  versions: Record<string, number>;
  withdrawn: string[];
  file: RuleV2Platform["file"];
  text: string;
  generatedAt: string;
  journalsSha256: string;
};
type V2Cache = {
  schemaVersion: 1;
  checkedAt: string;
  records: Record<string, V2Record>;
};
type V2State = {
  records: Map<string, V2Record>;
  entries: Map<string, FeedRule>;
};
const indexLimit = 64 * 1024;
type Withdrawals = { adapters: string[]; sources: string[] };

function ledger(value: Withdrawals) {
  checkRuleWithdrawals(value.adapters);
  if (
    Object.keys(value).length !== 2 ||
    !Array.isArray(value.sources) ||
    !value.sources.every(
      (id) => typeof id === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id),
    )
  ) {
    throw Error("Invalid RSS withdrawal record");
  }
  return value;
}

function validPlatform(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 64 &&
    /^[a-z][a-z0-9-]*$/.test(value)
  );
}

function recordManifest(record: V2Record): RuleV2Manifest {
  return checkRuleV2Manifest({
    schemaVersion: 2,
    minEngineVersion: 2,
    generatedAt: record.generatedAt,
    journalsSha256: record.journalsSha256,
    withdrawn: record.withdrawn,
    platforms: {
      [record.platform]: {
        platform: record.platform,
        versions: record.versions,
        withdrawn: record.withdrawn,
        file: record.file,
      },
    },
  });
}

function checkV2Cache(value: unknown): V2Cache {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 3 ||
    !Object.hasOwn(value, "schemaVersion") ||
    !Object.hasOwn(value, "checkedAt") ||
    !Object.hasOwn(value, "records") ||
    (value as V2Cache).schemaVersion !== 1 ||
    typeof (value as V2Cache).checkedAt !== "string" ||
    new Date((value as V2Cache).checkedAt).toISOString() !==
      (value as V2Cache).checkedAt
  )
    throw Error("Invalid RSS v2 cache");
  const records = (value as V2Cache).records;
  if (
    !records ||
    typeof records !== "object" ||
    Array.isArray(records) ||
    Object.keys(records).length > 64
  )
    throw Error("Invalid RSS v2 cache");
  for (const [name, record] of Object.entries(records)) {
    if (
      !validPlatform(name) ||
      !record ||
      typeof record !== "object" ||
      Array.isArray(record) ||
      Object.keys(record).length !== 7 ||
      record.platform !== name ||
      typeof record.text !== "string" ||
      typeof record.generatedAt !== "string" ||
      typeof record.journalsSha256 !== "string"
    )
      throw Error("Invalid RSS v2 cache");
    recordManifest(record);
  }
  return value as V2Cache;
}

export function createRuleRegistry(
  platform: RegistryPlatform,
  fetchPart: (path: string, limit: number) => Promise<Uint8Array>,
  verify: (file: RuleManifest["file"], bytes: Uint8Array) => Promise<void>,
  active: () => boolean,
  alive: () => boolean,
  catalogNow: () => Catalog | undefined,
  notifyRules: () => void,
) {
  let current: (Pack & { entries: Map<string, FeedRule> }) | undefined;
  let pending: Pack | undefined;
  let currentV2: (V2State & { catalogSha256: string }) | undefined;
  let pendingV2: V2Cache | undefined;
  const withdrawn = new Set<string>();
  const retired = new Set<string>();
  let saved: string | undefined;
  let ready = false;

  // Commit the monotone safety record before attempting any new shard. A
  // verified index may arrive before the catalog or outlive a broken file.
  function merge({ adapters, sources }: Withdrawals) {
    for (const id of adapters) withdrawn.add(id);
    for (const id of sources) retired.add(id);
  }

  // A v1 retirement and an RSS index can arrive while the other is
  // writing. Serialize both so an older write can never erase the newer one.
  let writing = Promise.resolve();
  function record(adapters: string[], sources: string[] = []) {
    const before = withdrawn.size + retired.size;
    merge({ adapters, sources });
    if (!alive()) return Promise.resolve();
    if (before !== withdrawn.size + retired.size) notifyRules();
    const commit = writing.then(saveLedger);
    writing = commit.catch(() => {});
    return commit;
  }

  async function saveLedger() {
    const state = {
      adapters: [...withdrawn].sort(),
      sources: [...retired].sort(),
    };
    const text = JSON.stringify(state);
    if (text === saved) return;
    // Once accepted, finish this safety write even if shutdown starts
    // between writing the temporary file and the atomic rename.
    try {
      await platform.write("rule-withdrawals", text, () => true);
      saved = text;
    } catch (error) {
      saved = undefined;
      // If only the ledger is unwritable, replace the stale cache with a
      // recovery record. Never commit an active batch ahead of its ledger.
      if (withdrawn.size || retired.size)
        await platform.write(
          "rules",
          JSON.stringify({ withdrawn: state }),
          () => true,
        );
      throw error;
    }
  }

  function select(pack: Pack, catalog: Catalog) {
    if (pack.manifest.journalsSha256 !== catalog.sha256)
      throw Error("RSS catalog mismatch");
    const entries = checkRulePayload(
      JSON.parse(pack.text),
      pack.manifest,
      catalog.journals,
    );
    return { ...pack, entries };
  }

  function selectV2(records: Map<string, V2Record>, catalog: Catalog) {
    const entries = new Map<string, FeedRule>();
    const valid = new Map<string, V2Record>();
    for (const [name, record] of records) {
      if (record.journalsSha256 !== catalog.sha256) continue;
      try {
        const manifest = recordManifest(record);
        const platformEntries = checkRuleV2Payload(
          JSON.parse(record.text),
          manifest,
          name,
          catalog.journals,
        );
        for (const [sourceId, rule] of platformEntries) {
          if (entries.has(sourceId)) throw Error("Duplicate v2 binding");
          entries.set(sourceId, rule);
        }
        valid.set(name, record);
      } catch {
        // Only this platform is unavailable; other platforms and v1 remain.
      }
    }
    currentV2 = {
      records: valid,
      entries,
      catalogSha256: catalog.sha256,
    };
  }

  function matchCached(catalog: Catalog) {
    if (pending?.manifest.journalsSha256 === catalog.sha256) {
      const pack = pending;
      pending = undefined;
      try {
        current = select(pack, catalog);
      } catch {
        // Discard invalid bindings. The next check can replace this batch.
      }
    }
    if (pendingV2) {
      const pendingCache = pendingV2;
      pendingV2 = undefined;
      const records = new Map(Object.entries(pendingCache.records));
      selectV2(records, catalog);
    }
  }

  async function initialize(catalog?: Catalog) {
    try {
      saved = await platform.read("rule-withdrawals");
      if (saved !== undefined) merge(ledger(JSON.parse(saved)));
      const raw = await platform.read("rules");
      ready = saved !== undefined;
      if (raw === undefined) {
        ready = true;
      } else {
        const pack = JSON.parse(raw);
        if (Object.hasOwn(pack, "withdrawn")) {
          merge(ledger(pack.withdrawn));
          ready = true;
          await record([]);
        } else if (ready) {
          // A normal cache must never be reactivated without its ledger.
          const manifest = checkRuleManifest(pack.manifest);
          if (
            typeof pack.text === "string" &&
            platform.encode(JSON.stringify(manifest)).byteLength <=
              indexLimit &&
            typeof pack.checkedAt === "string" &&
            new Date(pack.checkedAt).toISOString() === pack.checkedAt
          ) {
            await verify(manifest.file, platform.encode(pack.text));
            await record(manifest.withdrawn);
            pending = pack;
          }
        }
      }
      const rawV2 = await platform.read("rules-v2");
      if (rawV2 !== undefined) {
        const cache = checkV2Cache(JSON.parse(rawV2));
        for (const cacheRecord of Object.values(cache.records)) {
          await verify(cacheRecord.file, platform.encode(cacheRecord.text));
          await record(cacheRecord.withdrawn);
        }
        pendingV2 = cache;
      }
    } catch {
      // An unreadable safety record disables only the optional RSS rules.
    }
    if (catalog) matchCached(catalog);
  }

  function union(values: string[]) {
    return [...new Set(values)].sort();
  }

  async function updateV2(catalog: Catalog) {
    if (!ready) return;
    let manifest: RuleV2Manifest;
    try {
      const bytes = await fetchPart("rss/v2/manifest.json", indexLimit);
      if (!active()) return;
      manifest = checkRuleV2Manifest(JSON.parse(platform.decode(bytes)));
    } catch {
      return;
    }
    const allWithdrawn = union([
      ...manifest.withdrawn,
      ...Object.values(manifest.platforms).flatMap((entry) => entry.withdrawn),
    ]);
    await record(allWithdrawn);
    if (!active() || manifest.journalsSha256 !== catalog.sha256) return;
    if (
      currentV2 &&
      manifest.journalsSha256 === currentV2.catalogSha256 &&
      manifest.generatedAt <
        union(
          Object.values(currentV2.records).map((record) => record.generatedAt),
        ).at(-1)!
    )
      return;
    const previous = new Map(currentV2?.records ?? []);
    const next = new Map(previous);
    let changed = false;
    for (const [name, entry] of Object.entries(manifest.platforms)) {
      const prior = previous.get(name);
      let regression = false;
      if (prior) {
        for (const [id, version] of Object.entries(prior.versions)) {
          const upcoming = entry.versions[id];
          if (upcoming === undefined && !allWithdrawn.includes(id)) {
            regression = true;
            break;
          }
          if (upcoming !== undefined && upcoming < version) {
            regression = true;
            break;
          }
        }
      }
      if (regression) continue;
      let text: string | undefined;
      if (
        prior &&
        prior.file.path === entry.file.path &&
        prior.file.sha256 === entry.file.sha256 &&
        prior.file.bytes === entry.file.bytes
      )
        text = prior.text;
      try {
        if (text === undefined) {
          const bytes = await fetchPart(entry.file.path, entry.file.bytes);
          if (!active()) return;
          await verify(entry.file, bytes);
          text = platform.decode(bytes);
        }
        const recordWithdrawn = union([...allWithdrawn, ...entry.withdrawn]);
        const record: V2Record = {
          platform: name,
          versions: entry.versions,
          withdrawn: recordWithdrawn,
          file: entry.file,
          text,
          generatedAt: manifest.generatedAt,
          journalsSha256: manifest.journalsSha256,
        };
        const single = recordManifest(record);
        checkRuleV2Payload(JSON.parse(text), single, name, catalog.journals);
        next.set(name, record);
        if (
          !prior ||
          prior.file.sha256 !== entry.file.sha256 ||
          prior.text !== text ||
          JSON.stringify(prior.versions) !== JSON.stringify(entry.versions) ||
          JSON.stringify(prior.withdrawn) !== JSON.stringify(recordWithdrawn)
        )
          changed = true;
      } catch {
        // Keep the last verified copy of this platform, still filtered by the
        // merged withdrawal ledger. Other platforms continue updating.
      }
    }
    if (
      currentV2 &&
      [...previous.keys()].some(
        (name) => !(name in manifest.platforms) && !next.has(name),
      )
    )
      changed = true;
    if (changed && active()) {
      const cache: V2Cache = {
        schemaVersion: 1,
        checkedAt: new Date(platform.now()).toISOString(),
        records: Object.fromEntries(next),
      };
      const stillMatches = () =>
        active() &&
        saved !== undefined &&
        catalogNow()?.sha256 === catalog.sha256;
      if (!stillMatches()) throw Error("Catalog changed during RSS v2 update");
      await platform.write("rules-v2", JSON.stringify(cache), stillMatches);
      if (stillMatches()) {
        selectV2(next, catalog);
        notifyRules();
      }
    } else if (!currentV2) {
      selectV2(next, catalog);
    }
  }

  async function update() {
    if (!ready) throw Error("RSS safety record unavailable");
    const bytes = await fetchPart("rss/manifest.json", indexLimit);
    if (!active()) return;
    const manifest = checkRuleManifest(JSON.parse(platform.decode(bytes)));
    await record(manifest.withdrawn);
    if (!active()) return;
    const catalog = catalogNow();
    if (
      !catalog ||
      manifest.journalsSha256 !== catalog.sha256 ||
      (current && manifest.generatedAt < current.manifest.generatedAt)
    )
      throw Error("RSS catalog mismatch or stale index");
    const { file } = manifest;
    let text: string;
    if (current?.manifest.file.sha256 === file.sha256) {
      if (current.manifest.file.bytes !== file.bytes)
        throw Error("Invalid RSS file size");
      text = current.text;
    } else {
      const bytes = await fetchPart(file.path, file.bytes);
      await verify(file, bytes);
      text = platform.decode(bytes);
    }
    if (!active()) return;
    const pack = {
      manifest,
      text,
      checkedAt: new Date(platform.now()).toISOString(),
    };
    const validated = select(pack, catalog);
    const stillMatches = () =>
      active() &&
      saved !== undefined &&
      catalogNow()?.sha256 === catalog.sha256;
    if (!stillMatches()) throw Error("Catalog changed during RSS update");
    await platform.write("rules", JSON.stringify(pack), stillMatches);
    if (stillMatches()) {
      pending = undefined;
      current = validated;
      notifyRules();
    }
    try {
      await updateV2(catalog);
    } catch {
      // A v2 issue never removes the compatible v1 rules or other platforms.
    }
  }

  return {
    initialize,
    update,
    matchCached,
    async retireSources(ids: string[]) {
      if (ready && ids.length) await record([], ids);
    },
    checkedAt(sha256: string) {
      return current?.manifest.journalsSha256 === sha256
        ? current.checkedAt
        : undefined;
    },
    lookup(sha256: string, sourceId: string, url: string): FeedRule | null {
      if (!alive()) return null;
      if (currentV2?.catalogSha256 === sha256) {
        const match = currentV2.entries.get(sourceId);
        if (
          match &&
          match.source.url === url &&
          !retired.has(sourceId) &&
          !withdrawn.has(match.adapterId)
        )
          return JSON.parse(JSON.stringify(match));
      }
      if (current?.manifest.journalsSha256 !== sha256) return null;
      const match = current.entries.get(sourceId);
      if (
        !match ||
        match.source.url !== url ||
        retired.has(sourceId) ||
        withdrawn.has(match.adapterId)
      )
        return null;
      return JSON.parse(JSON.stringify(match));
    },
  };
}
