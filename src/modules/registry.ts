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
  let withdrawn: Withdrawals = { journals: [], connectors: [], skills: [] };
  let storedWithdrawals: string | undefined;
  let withdrawalsReady = false;
  const listeners = new Set<() => void>();
  let stopped = false,
    started = false;
  let loading: Promise<void> | undefined, inFlight: Promise<void> | undefined;
  let cancelTimer: (() => void) | undefined,
    unobserve: (() => void) | undefined;
  let retryAt = 0;
  let manual = false;
  const active = () => !stopped && (manual || platform.autoUpdate());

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
    if (text === storedWithdrawals) return;
    await platform.write("withdrawals", text, () => !stopped);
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
          current ??= local;
          withdrawn = mergeWithdrawals(withdrawn, local.data);
        }
      } catch (error) {
        if (!current)
          issue = error instanceof RegistryError ? error.issue : "invalid";
      }
    }
    if (current) issue = undefined;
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
      const retired = new Map(
        withdrawn.journals.map((source) => [source.sourceId, source]),
      );
      const entries = data.journals
        .filter((j) => compatible(j.minPluginVersion, platform.version))
        .map((j) => ({
          ...j,
          sources: j.sources.map(
            (source) => retired.get(source.sourceId) ?? source,
          ),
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
    if (active()) current = { origin: "remote", pack, data };
  }

  function dueIn() {
    const now = platform.now();
    const checked = Date.parse(current?.pack.checkedAt ?? "");
    return Math.max(0, retryAt - now, checked <= now ? checked + day - now : 0);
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
    schedule();
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        /* A closing window cannot block other readers. */
      }
    }
  }
  async function refresh(trigger: "enter" | "manual") {
    await ready();
    if (stopped) return;
    if (inFlight) {
      if (trigger === "manual") manual = true;
      return inFlight;
    }
    if (trigger === "enter" && (!platform.autoUpdate() || dueIn() > 0)) {
      schedule();
      return;
    }
    manual = trigger === "manual";
    inFlight = check().finally(() => {
      inFlight = undefined;
      manual = false;
    });
    return inFlight;
  }
  return {
    snapshot,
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
      cancelTimer?.();
      unobserve?.();
      platform.cancel();
    },
  };
}
