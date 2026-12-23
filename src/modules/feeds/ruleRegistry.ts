import type { RegistryPlatform } from "../registryPlatform";
import type { JournalEntry } from "../registryTypes";
import {
  checkRuleManifest,
  checkRulePayload,
  checkRuleV2Manifest,
  checkRuleV2Payload,
  checkRuleVersions,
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
  return value as V2Cache;
}

function checkV2Record(name: string, record: V2Record) {
  if (
    !validPlatform(name) ||
    !record ||
    typeof record !== "object" ||
    Array.isArray(record) ||
    Object.keys(record).length !== 7 ||
    record.platform !== name ||
    typeof record.text !== "string"
  )
    throw Error("Invalid RSS v2 platform cache");
  recordManifest(record);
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
  // A higher version may remove just one source. Persist the highest verified
  // version of each template independently of both caches so the other
  // protocol cannot revive that binding after a damaged shard or rollback.
  const versions = new Map<string, number>();
  let savedVersions: string | undefined;
  let saved: string | undefined;
  let ready = false;

  function rememberVersions(accepted: Record<string, number>) {
    for (const [id, version] of Object.entries(accepted))
      if ((versions.get(id) ?? 0) < version) versions.set(id, version);
  }

  async function saveVersions() {
    if (!versions.size) return;
    const text = JSON.stringify(Object.fromEntries(versions));
    if (text === savedVersions) return;
    await platform.write("rule-versions", text, () => true);
    savedVersions = text;
  }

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

  // Both protocols publish the same binding set for each adapter version.
  // Do not allow either one to add or drop a source without a version bump.
  function checkBindings(
    incoming: Map<string, FeedRule>,
    offered: Record<string, number>,
  ) {
    for (const prior of [current, currentV2]) {
      if (!prior) continue;
      const shared = new Set<string>();
      for (const [id, rule] of prior.entries) {
        if (offered[rule.adapterId] !== rule.version) continue;
        shared.add(rule.adapterId);
        if (incoming.get(id)?.adapterId !== rule.adapterId)
          throw Error("Removed RSS binding without version increase");
      }
      for (const [id, rule] of incoming)
        if (
          shared.has(rule.adapterId) &&
          prior.entries.get(id)?.adapterId !== rule.adapterId
        )
          throw Error("Added RSS binding without version increase");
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
    checkBindings(entries, pack.manifest.versions);
    return { ...pack, entries };
  }

  function platformRules(record: V2Record, catalog: Catalog) {
    const entries = checkRuleV2Payload(
      JSON.parse(record.text),
      recordManifest(record),
      record.platform,
      catalog.journals,
    );
    checkBindings(entries, record.versions);
    return entries;
  }

  function selectV2(records: Map<string, V2Record>, catalog: Catalog) {
    const entries = new Map<string, FeedRule>();
    const valid = new Map<string, V2Record>();
    for (const [name, record] of records) {
      if (record.journalsSha256 !== catalog.sha256) continue;
      try {
        const platformEntries = platformRules(record, catalog);
        for (const sourceId of platformEntries.keys())
          if (entries.has(sourceId)) throw Error("Duplicate v2 binding");
        for (const [sourceId, rule] of platformEntries)
          entries.set(sourceId, rule);
        rememberVersions(record.versions);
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
        rememberVersions(pack.manifest.versions);
      } catch {
        // Discard invalid bindings. The next check can replace this batch.
      }
    }
    if (
      pendingV2 &&
      Object.values(pendingV2.records).some(
        (entry) => entry.journalsSha256 === catalog.sha256,
      )
    ) {
      const pendingCache = pendingV2;
      pendingV2 = undefined;
      const records = new Map(Object.entries(pendingCache.records));
      selectV2(records, catalog);
    }
  }

  async function readCache(key: "rules" | "rules-v2") {
    try {
      const raw = await platform.read(key);
      return raw === undefined ? undefined : JSON.parse(raw);
    } catch (error) {
      // Without a ledger we must distinguish a first run from damaged storage.
      if (saved === undefined) throw error;
      return undefined;
    }
  }

  async function initialize(catalog?: Catalog) {
    try {
      saved = await platform.read("rule-withdrawals");
      if (saved !== undefined) merge(ledger(JSON.parse(saved)));
      savedVersions = await platform.read("rule-versions");
      if (savedVersions !== undefined) {
        const previous = JSON.parse(savedVersions);
        checkRuleVersions(previous);
        rememberVersions(previous);
      }
      const pack = await readCache("rules");
      const rawV2 = await readCache("rules-v2");
      const recovery = pack && Object.hasOwn(pack, "withdrawn");
      if (recovery) {
        merge(ledger(pack.withdrawn));
        await record([]);
      } else if (
        saved === undefined &&
        (pack !== undefined ||
          rawV2 !== undefined ||
          savedVersions !== undefined)
      ) {
        // Neither protocol's cache is safe without its withdrawal history.
        return;
      }
      ready = true;
      if (pack && !recovery) {
        try {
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
        } catch {
          // A damaged v1 batch does not invalidate independent v2 records.
        }
      }
      if (rawV2 !== undefined) {
        const cache = checkV2Cache(rawV2);
        for (const [name, cacheRecord] of Object.entries(cache.records)) {
          try {
            checkV2Record(name, cacheRecord);
            await verify(cacheRecord.file, platform.encode(cacheRecord.text));
            await record(cacheRecord.withdrawn);
          } catch {
            delete cache.records[name];
          }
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
    const previous =
      currentV2?.catalogSha256 === catalog.sha256
        ? currentV2.records
        : new Map<string, V2Record>();
    const next = new Map(previous);
    let changed = false;
    for (const [name, prior] of previous) {
      if (Object.keys(prior.versions).every((id) => withdrawn.has(id))) {
        next.delete(name);
        changed = true;
      }
    }
    for (const [name, entry] of Object.entries(manifest.platforms)) {
      const prior = previous.get(name);
      if (prior && manifest.generatedAt < prior.generatedAt) continue;
      let regression = false;
      if (prior) {
        for (const [id, version] of Object.entries(prior.versions)) {
          const upcoming = entry.versions[id];
          if (upcoming === undefined && !withdrawn.has(id)) {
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
        platformRules(record, catalog);
        next.set(name, record);
        if (
          !prior ||
          prior.generatedAt !== manifest.generatedAt ||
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
        pendingV2 = undefined;
        selectV2(next, catalog);
        notifyRules();
      }
    } else if (!currentV2) {
      selectV2(next, catalog);
    }
    // Retry a failed version write even if the verified bytes were reused.
    await saveVersions();
  }

  async function updateV1() {
    const bytes = await fetchPart("rss/manifest.json", indexLimit);
    if (!active()) return;
    const manifest = checkRuleManifest(JSON.parse(platform.decode(bytes)));
    await record(manifest.withdrawn);
    if (!active()) return;
    const catalog = catalogNow();
    const prior = current?.manifest;
    if (
      !catalog ||
      manifest.journalsSha256 !== catalog.sha256 ||
      (prior &&
        (manifest.generatedAt < prior.generatedAt ||
          Object.entries(manifest.versions).some(
            ([id, version]) => version < prior.versions[id],
          )))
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
      rememberVersions(manifest.versions);
      notifyRules();
      await saveVersions();
    }
  }

  async function update() {
    if (!ready) throw Error("RSS safety record unavailable");
    try {
      await updateV1();
    } finally {
      // Keep v1's retry signal, but always check the independent v2 index,
      // including its withdrawals, even if the v1 server is unavailable.
      const catalog = catalogNow();
      if (active() && catalog) await updateV2(catalog);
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
      if (!alive() || !ready || retired.has(sourceId)) return null;
      for (const match of [
        currentV2?.catalogSha256 === sha256 && currentV2.entries.get(sourceId),
        current?.manifest.journalsSha256 === sha256 &&
          current.entries.get(sourceId),
      ]) {
        if (
          match &&
          match.source.url === url &&
          versions.get(match.adapterId) === match.version &&
          !withdrawn.has(match.adapterId)
        )
          return JSON.parse(JSON.stringify(match));
      }
      return null;
    },
  };
}
