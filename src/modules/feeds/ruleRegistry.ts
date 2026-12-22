import type { RegistryPlatform } from "../registryPlatform";
import type { JournalEntry } from "../registryTypes";
import {
  checkRuleManifest,
  checkRulePayload,
  checkRuleWithdrawals,
  type FeedRule,
  type RuleManifest,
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
  }

  async function initialize(catalog?: Catalog) {
    try {
      saved = await platform.read("rule-withdrawals");
      if (saved !== undefined) merge(ledger(JSON.parse(saved)));
      const raw = await platform.read("rules");
      ready = saved !== undefined;
      if (raw === undefined) {
        ready = true;
        return;
      }
      const pack = JSON.parse(raw);
      if (Object.hasOwn(pack, "withdrawn")) {
        merge(ledger(pack.withdrawn));
        ready = true;
        await record([]);
        return;
      }
      // A normal cache must never be reactivated without its ledger.
      if (!ready) return;
      const manifest = checkRuleManifest(pack.manifest);
      if (
        typeof pack.text !== "string" ||
        platform.encode(JSON.stringify(manifest)).byteLength > indexLimit ||
        typeof pack.checkedAt !== "string" ||
        new Date(pack.checkedAt).toISOString() !== pack.checkedAt
      )
        return;
      await verify(manifest.file, platform.encode(pack.text));
      await record(manifest.withdrawn);
      pending = pack;
      if (catalog) matchCached(catalog);
    } catch {
      // An unreadable safety record disables only the optional RSS rules.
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
      if (!alive() || current?.manifest.journalsSha256 !== sha256) return null;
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
