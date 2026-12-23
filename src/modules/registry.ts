import {
  checkCatalog,
  checkManifest,
  checkWithdrawal,
} from "../../scripts/registry/wire.mjs";
import { REGISTRY_URL, type RegistryPlatform } from "./registryPlatform";
import type {
  JournalEntry,
  JournalSnapshot,
  JournalSource,
  RegistryIssue,
  ToolEntry,
  ToolKind,
  ToolRegistry,
  ToolSnapshot,
  Vocabulary,
} from "./registryTypes";
import { createRuleRegistry } from "./feeds/ruleRegistry";
import type { FeedRule } from "./feeds/ruleWire";

const day = 24 * 60 * 60 * 1000;
const retryDelay = 60 * 60 * 1000;
const initialDelay = 30_000;
const kinds = ["taxonomy", "journals", "connectors", "skills"] as const;
type Kind = (typeof kinds)[number];
type FileInfo = { path: string; bytes: number; sha256: string };
type Manifest = {
  schemaVersion: number;
  revision: string;
  generatedAt: string;
  minPluginVersion: string;
  files: Record<Kind, FileInfo>;
};
type Package = {
  manifest: Manifest;
  shards: Record<Kind, string>;
  checkedAt?: string;
};
type RawTool =
  | (Omit<Extract<ToolEntry, { status: "active" | "degraded" }>, "tasks"> & {
      tasks: string[];
      minPluginVersion: string;
      artifact?: unknown;
      license?: string;
      statusReason?: string;
      affected?: string[];
    })
  | Extract<ToolEntry, { status: "deprecated" | "withdrawn" }>;
type Catalog = {
  taxonomy: Record<"disciplines" | "topics" | "tasks" | "agents", Vocabulary>;
  journals: (JournalEntry & { minPluginVersion: string })[];
  connectors: RawTool[];
  skills: RawTool[];
};
type Current = {
  origin: "bundled" | "cache" | "remote";
  pack: Package;
  data: Catalog;
};
type Withdrawn = Extract<ToolEntry, { status: "withdrawn" }>;
type Withdrawals = {
  journals: JournalSource[];
  connectors: Withdrawn[];
  skills: Withdrawn[];
};

export interface CommunityRegistry extends ToolRegistry {
  snapshot(kind: ToolKind): Promise<ToolSnapshot>;
  snapshot(kind: "journals"): Promise<JournalSnapshot>;
  /** Catalog screens may finish before the separate RSS check settles. */
  refresh(trigger: "enter" | "manual", waitFor?: "catalog"): Promise<void>;
  /** Read a detached binding for this exact official URL. Never fetch. */
  feedRule(sourceId: string, officialUrl: string): Promise<FeedRule | null>;
  onFeedRuleChange(
    sourceId: string,
    officialUrl: string,
    listener: () => void,
  ): () => void;
  start(): Promise<void>;
  stop(): void;
}

class RegistryError extends Error {
  constructor(readonly issue: RegistryIssue) {
    super(issue);
  }
}
function compatible(required: string, version: string) {
  const actual = version.split("-")[0].split(".").map(Number);
  const minimum = required.split(".").map(Number);
  const index = minimum.findIndex((n, i) => n !== actual[i]);
  return index === -1 || minimum[index] < actual[index];
}
function manifestCheck(m: Manifest, version: string) {
  if (typeof m?.schemaVersion === "number" && m.schemaVersion !== 1)
    throw new RegistryError("incompatible");
  checkManifest(m);
  if (!Number.isFinite(Date.parse(m.generatedAt)))
    throw new RegistryError("invalid");
  if (!compatible(m.minPluginVersion, version))
    throw new RegistryError("incompatible");
  for (const kind of kinds)
    if (m.files[kind].bytes > 8 * 1024 * 1024)
      throw new RegistryError("invalid");
}
function parseCatalog(shards: Package["shards"]) {
  const catalog = Object.fromEntries(
    kinds.map((k) => [k, JSON.parse(shards[k])]),
  ) as Catalog;
  checkCatalog(catalog);
  return catalog;
}

// Only subscription matching may borrow newer, reviewed aliases from the XPI.
// A different journal, scope or endpoint must never inherit those addresses.
function aliasKey(journal: JournalEntry, source: JournalSource) {
  return JSON.stringify([
    journal.journalId,
    journal.homepage,
    source.sourceId,
    source.scope,
    source.officialUrl,
    source.adaptedUrl,
  ]);
}

function indexAliases(data: Catalog, version: string) {
  const aliases = new Map<string, readonly string[]>();
  for (const journal of data.journals) {
    if (!compatible(journal.minPluginVersion, version)) continue;
    for (const source of journal.sources) {
      if (source.status === "active" || source.status === "degraded")
        aliases.set(aliasKey(journal, source), source.aliases ?? []);
    }
  }
  return aliases;
}

// Valid catalogs from different releases can still disagree on who owns a URL.
// Reserve all addresses in the selected catalog before importing any aliases.
function addressOwners(data: Catalog) {
  const owners = new Map<string, string>();
  for (const { sources } of data.journals) {
    for (const source of sources) {
      for (const url of [
        source.officialUrl,
        source.adaptedUrl,
        ...(source.aliases ?? []),
      ])
        if (url) owners.set(new URL(url).href, source.sourceId);
    }
  }
  return owners;
}

function mergeWithdrawals(known: Withdrawals, data: Catalog): Withdrawals {
  function merge<T extends { status: string }>(
    prior: T[],
    entries: T[],
    key: (item: T) => string,
  ) {
    const byId = new Map(prior.map((item) => [key(item), item]));
    for (const item of entries)
      if (item.status === "withdrawn") byId.set(key(item), item);
    return Array.from(byId.values());
  }
  const retired = (entries: RawTool[]) =>
    entries.filter((item): item is Withdrawn => item.status === "withdrawn");
  return {
    journals: merge(
      known.journals,
      data.journals.flatMap((j) => j.sources),
      (s) => s.sourceId,
    ),
    skills: merge(known.skills, retired(data.skills), (t) => t.id),
    connectors: merge(known.connectors, retired(data.connectors), (t) => t.id),
  };
}

// Only return the view contract. Installation metadata and mutable cache objects
// must not cross the window boundary.
function toolsForWindow(
  data: Catalog,
  kind: ToolKind,
  withdrawals: Withdrawals,
  platform: RegistryPlatform,
) {
  const tasks = new Map(data.taxonomy.tasks.entries.map((t) => [t.id, t.name]));
  const locale = platform.locale();
  const entries = new Map<string, ToolEntry>();
  for (const tool of data[kind]) {
    if (tool.status === "withdrawn" || tool.status === "deprecated") {
      entries.set(tool.id, tool);
      continue;
    }
    if (!compatible(tool.minPluginVersion, platform.version)) continue;
    const { artifact, license, minPluginVersion, tasks: ids, ...view } = tool;
    const labels = ids.map((id) => {
      const name = tasks.get(id)!;
      return { id, label: name[locale] ?? name["en-US"] };
    });
    entries.set(tool.id, { ...view, tasks: labels } as ToolEntry);
  }
  for (const retired of withdrawals[kind]) entries.set(retired.id, retired);
  return Array.from(entries.values());
}

export function createRegistry(platform: RegistryPlatform): CommunityRegistry {
  let current: Current | undefined, issue: RegistryIssue | undefined;
  let bundledAliases: ReturnType<typeof indexAliases> | undefined;
  let bundledAt = 0;
  let withdrawn: Withdrawals = { journals: [], connectors: [], skills: [] };
  let storedWithdrawals: string | undefined;
  let withdrawalsReady = false;
  const listeners = new Set<() => void>();
  const ruleListeners = new Set<() => void>();
  let stopped = false,
    started = false;
  let loading: Promise<void> | undefined;
  let inFlight: Promise<void> | undefined;
  let ruleFlight: Promise<void> | undefined;
  let cancelTimer: (() => void) | undefined,
    unobserve: (() => void) | undefined;
  let retryAt = 0;
  let manual = false;
  const active = () => !stopped && (manual || platform.autoUpdate());

  const rules = createRuleRegistry(
    platform,
    fetchPart,
    verify,
    active,
    () => !stopped,
    ruleCatalog,
    notifyRules,
  );
  function notifyRules() {
    for (const observe of ruleListeners) {
      try {
        observe();
      } catch {
        // A closing dashboard must not interrupt a safety write.
      }
    }
  }
  function feedRuleNow(sourceId: string, officialUrl: string) {
    if (!current || withdrawn.journals.some((s) => s.sourceId === sourceId))
      return null;
    const entry = current.data.journals.find((j) =>
      j.sources.some((s) => s.sourceId === sourceId),
    );
    if (!entry || !compatible(entry.minPluginVersion, platform.version))
      return null;
    return rules.lookup(
      current.pack.manifest.files.journals.sha256,
      sourceId,
      officialUrl,
    );
  }
  function ruleCatalog() {
    if (current)
      return {
        sha256: current.pack.manifest.files.journals.sha256,
        journals: current.data.journals,
      };
  }

  async function verify(info: FileInfo, bytes: Uint8Array) {
    if (
      info.bytes !== bytes.byteLength ||
      (await platform.digest(bytes)) !== info.sha256
    )
      throw new RegistryError("invalid");
  }
  async function readLocal(origin: "cache" | "bundled") {
    const raw = await platform.read(origin);
    if (!raw) return;
    const pack: Package = JSON.parse(raw);
    manifestCheck(pack.manifest, platform.version);
    if (origin === "cache") {
      if (
        typeof pack.checkedAt !== "string" ||
        new Date(pack.checkedAt).toISOString() !== pack.checkedAt
      )
        throw new RegistryError("invalid");
    } else delete pack.checkedAt;
    for (const kind of kinds) {
      const text = pack.shards[kind];
      if (typeof text !== "string") throw new RegistryError("invalid");
      await verify(pack.manifest.files[kind], platform.encode(text));
    }
    return { origin, pack, data: parseCatalog(pack.shards) };
  }
  async function persistWithdrawals() {
    if (
      !withdrawn.journals.length &&
      !withdrawn.skills.length &&
      !withdrawn.connectors.length
    )
      return;
    const text = JSON.stringify(withdrawn);
    if (text === storedWithdrawals || stopped) return;
    // Finish an accepted withdrawal even if shutdown cancels the catalog
    // update between the temporary write and its atomic rename.
    try {
      await platform.write("withdrawals", text, () => true);
    } catch (error) {
      // A v1 storage failure must not make a known retired binding usable
      // from the previous rule cache on the next offline start.
      await rules.retireSources(withdrawn.journals.map((s) => s.sourceId));
      throw error;
    }
    if (!stopped) storedWithdrawals = text;
  }

  async function initialize() {
    try {
      storedWithdrawals = await platform.read("withdrawals");
      if (storedWithdrawals !== undefined) {
        const records: Withdrawals = JSON.parse(storedWithdrawals);
        for (const kind of ["journals", "skills", "connectors"] as const) {
          if (!Array.isArray(records[kind])) throw new RegistryError("invalid");
          for (const item of records[kind]) checkWithdrawal(kind, item);
        }
        withdrawn = records;
      }
      withdrawalsReady = true;
    } catch {
      // Never silently forget a safety record on a failed profile read.
      issue = "unavailable";
      return;
    }
    for (const origin of ["cache", "bundled"] as const) {
      if (stopped) return;
      try {
        const local = await readLocal(origin);
        if (stopped) return;
        if (local) {
          if (origin === "bundled" && current?.origin === "cache") {
            bundledAt = Date.parse(local.pack.manifest.generatedAt);
            if (bundledAt > Date.parse(current.pack.manifest.generatedAt))
              bundledAliases = indexAliases(local.data, platform.version);
          }
          current ??= local;
          withdrawn = mergeWithdrawals(withdrawn, local.data);
        }
      } catch (error) {
        if (!current)
          issue = error instanceof RegistryError ? error.issue : "invalid";
      }
    }
    if (current) issue = undefined;
    if (!stopped) await rules.initialize(ruleCatalog());
    // An offline plugin upgrade may be the only opportunity to learn about
    // a withdrawal before an older XPI is installed again.
    if (started && !stopped) {
      try {
        await persistWithdrawals();
      } catch {
        issue = "unavailable";
      }
    }
  }
  const ready = () => (loading ??= initialize());

  async function snapshot(kind: ToolKind): Promise<ToolSnapshot>;
  async function snapshot(kind: "journals"): Promise<JournalSnapshot>;
  async function snapshot(kind: ToolKind | "journals") {
    await ready();
    if (!current)
      return { origin: "none" as const, issue: issue ?? "unavailable" };
    const { origin, data, pack } = current;
    const info = {
      origin,
      revision: pack.manifest.revision,
      checkedAt: pack.checkedAt ?? null,
      ...(issue ? { issue } : {}),
    };
    if (kind === "journals") {
      // Keep the cache and its RSS binding digest intact. A current remote
      // publication (including an alias withdrawal) always wins.
      const owners =
        bundledAliases && bundledAt > Date.parse(pack.manifest.generatedAt)
          ? addressOwners(data)
          : undefined;
      const retired = new Map(
        withdrawn.journals.map((source) => [source.sourceId, source]),
      );
      const entries = data.journals
        .filter((j) => compatible(j.minPluginVersion, platform.version))
        .map((j) => ({
          ...j,
          sources: j.sources.map((source) => {
            const withdrawnSource = retired.get(source.sourceId);
            if (withdrawnSource) return withdrawnSource;
            if (!owners || !["active", "degraded"].includes(source.status))
              return source;
            const reviewed = bundledAliases?.get(aliasKey(j, source));
            if (!reviewed || (!reviewed.length && !source.aliases))
              return source;
            const aliases = reviewed.filter((url) => {
              const owner = owners.get(new URL(url).href);
              return !owner || owner === source.sourceId;
            });
            return { ...source, aliases };
          }),
        }));
      const { disciplines, topics } = data.taxonomy;
      return JSON.parse(
        JSON.stringify({ ...info, entries, taxonomy: { disciplines, topics } }),
      );
    }
    return JSON.parse(
      JSON.stringify({
        ...info,
        entries: toolsForWindow(data, kind, withdrawn, platform),
      }),
    );
  }

  async function fetchPart(path: string, limit: number) {
    if (!active()) throw new RegistryError("unavailable");
    try {
      const bytes = await platform.fetch(REGISTRY_URL + path, limit);
      if (bytes.byteLength > limit) throw new RangeError();
      return bytes;
    } catch (error) {
      throw new RegistryError(
        error instanceof RangeError ? "invalid" : "offline",
      );
    }
  }

  async function update() {
    if (!withdrawalsReady) {
      await initialize();
      if (!withdrawalsReady) throw new RegistryError("unavailable");
    }
    const manifest: Manifest = JSON.parse(
      platform.decode(await fetchPart("manifest.json", 64 * 1024)),
    );
    manifestCheck(manifest, platform.version);
    const previous = current?.pack;
    const same = previous?.manifest.revision === manifest.revision;
    if (previous) {
      const prior = previous.manifest;
      if (
        (!same || current?.origin !== "bundled") &&
        Date.parse(manifest.generatedAt) < Date.parse(prior.generatedAt)
      )
        throw new RegistryError("invalid");
      if (
        same &&
        (prior.minPluginVersion !== manifest.minPluginVersion ||
          kinds.some((k) => prior.files[k].sha256 !== manifest.files[k].sha256))
      )
        throw new RegistryError("invalid");
    }
    const shards = {} as Package["shards"];
    for (const kind of kinds) {
      if (!active()) return;
      const file = manifest.files[kind];
      if (previous && previous.manifest.files[kind].sha256 === file.sha256) {
        if (previous.manifest.files[kind].bytes !== file.bytes)
          throw new RegistryError("invalid");
        shards[kind] = previous.shards[kind];
      } else {
        const bytes = await fetchPart(file.path, file.bytes);
        await verify(file, bytes);
        shards[kind] = platform.decode(bytes);
      }
    }
    if (!active()) return;
    const data = same ? current!.data : parseCatalog(shards);
    const pack = {
      manifest,
      shards,
      checkedAt: new Date(platform.now()).toISOString(),
    };
    try {
      // A known withdrawal takes effect even when disk space runs out.
      // Keep the old catalog active until both files have been persisted.
      withdrawn = mergeWithdrawals(withdrawn, data);
      await persistWithdrawals();
      if (!active()) return;
      await platform.write("cache", JSON.stringify(pack), active);
    } catch {
      throw new RegistryError("unavailable");
    }
    if (active()) {
      current = { origin: "remote", pack, data };
      rules.matchCached(ruleCatalog()!);
    }
  }

  function dueIn() {
    const now = platform.now();
    if (retryAt) return Math.max(0, retryAt - now);
    if (!current) return 0;
    const checked = Math.min(
      Date.parse(current.pack.checkedAt ?? ""),
      Date.parse(
        rules.checkedAt(current.pack.manifest.files.journals.sha256) ?? "",
      ),
    );
    return checked <= now ? Math.max(0, checked + day - now) : 0;
  }
  function schedule() {
    cancelTimer?.();
    cancelTimer = undefined;
    if (stopped || !started || !platform.autoUpdate()) return;
    cancelTimer = platform.setTimer(() => {
      void refresh("enter");
    }, dueIn() || initialDelay);
  }
  async function check() {
    try {
      await update();
      if (!active()) return;
      retryAt = 0;
      issue = undefined;
    } catch (error) {
      if (!active()) return;
      issue = error instanceof RegistryError ? error.issue : "invalid";
      retryAt = platform.now() + retryDelay;
    }
    if (stopped) return;
    // Announce v1 immediately. RSS errors must never change its issue or
    // withhold new entries from catalog and tool readers.
    notifyRules();
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        /* A closing window cannot block other readers. */
      }
    }
  }
  async function checkRules() {
    if (active() && current) {
      try {
        await rules.update();
      } catch {
        if (active()) retryAt = platform.now() + retryDelay;
      }
    }
  }

  // Coalesce each download independently. A slow rules server must not
  // prevent the next explicit catalog refresh after v1 is already visible.
  async function refresh(trigger: "enter" | "manual", waitFor?: "catalog") {
    await ready();
    if (stopped) return;
    if (trigger === "manual") manual = true;
    else if (
      !inFlight &&
      (!platform.autoUpdate() || ruleFlight || dueIn() > 0)
    ) {
      if (!ruleFlight) schedule();
      return waitFor === "catalog" ? undefined : ruleFlight;
    }
    inFlight ??= check().finally(() => {
      inFlight = undefined;
    });
    await inFlight;
    if (stopped) return;
    ruleFlight ??= checkRules().finally(() => {
      ruleFlight = undefined;
      if (!inFlight) manual = false;
      schedule();
    });
    if (waitFor !== "catalog") await ruleFlight;
  }
  return {
    snapshot,
    async feedRule(sourceId, officialUrl) {
      await ready();
      return feedRuleNow(sourceId, officialUrl);
    },
    // Only expanded sources subscribe. A rules-only update must not
    // invalidate a tools page, a library index or an unrelated preview.
    onFeedRuleChange(sourceId, officialUrl, listener) {
      const read = () => JSON.stringify(feedRuleNow(sourceId, officialUrl));
      let previous = read();
      const observe = () => {
        const next = read();
        if (next === previous) return;
        previous = next;
        listener();
      };
      if (!stopped) ruleListeners.add(observe);
      return () => {
        ruleListeners.delete(observe);
      };
    },
    refresh,
    onChange(listener) {
      if (!stopped) listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async start() {
      if (started || stopped) return;
      started = true;
      await ready();
      if (stopped) return;
      unobserve = platform.observeAutoUpdate(schedule);
      schedule();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      listeners.clear();
      ruleListeners.clear();
      cancelTimer?.();
      unobserve?.();
      platform.cancel();
    },
  };
}
