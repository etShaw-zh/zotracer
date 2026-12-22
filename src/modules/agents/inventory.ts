import type { Client } from "../mcpConfig";
import { isMcpAgent } from "../db/mcp";
import { agentClients, detectClient } from "./clients";
import { inventoryFiles } from "./files";
import { projectCatalog, type CatalogTool, type ToolRegistry } from "./catalog";
import { scanServers, serverIdentity } from "./mcpServers";
import { academicScope, scanSkills } from "./skills";
import {
  type InventoryFiles,
  type LocalInstance,
  type ScanIssue,
  projectSource,
  resourcePath,
  safeText,
  scanIssue,
} from "./types";

type Kind = "skills" | "connectors";
type Choice = "include" | "exclude" | "auto";
type Scope = { client: Client; enabled: boolean; extra: string[] };

const prefix = "extensions.zotero.zotracer.tools.";
const skillKey = (source?: string, path?: string) =>
  source && path ? JSON.stringify([source, path]) : undefined;

async function normalizeCatalog(
  files: InventoryFiles,
  kind: Kind,
  catalog: CatalogTool[],
) {
  const seen = new Set<string>();
  const rows = await Promise.all(
    catalog.map(async (item) => {
      const id = safeText(item.id);
      // Display filters are stricter than the catalog schema. A blocked
      // label must not roll back valid withdrawals in the same snapshot.
      if (!id) return;
      const name = safeText(item.name) || id;
      if (seen.has(id)) throw new Error("Invalid catalog entry");
      seen.add(id);
      const source = projectSource(item.source);
      const path = resourcePath(item.resourcePath);
      const identity =
        kind === "skills"
          ? skillKey(source, path)
          : await serverIdentity(files, item.target || "");
      return {
        identity,
        minimalRetirement:
          kind === "connectors" &&
          item.target === undefined &&
          (item.status === "withdrawn" || item.status === "deprecated") &&
          !!source &&
          (item.resourcePath === undefined || !!path),
        data: {
          id: "catalog:" + id,
          communityId: id,
          name,
          source,
          resourcePath: path,
          clients: item.clients?.filter(isMcpAgent) ?? [],
          description: safeText(item.description),
          tasks: item.tasks
            ?.map((task) => ({
              id: safeText(task.id),
              label: safeText(task.label),
            }))
            .filter((task) => task.id && task.label),
          status: item.status,
          statusReason: safeText(item.statusReason),
          affected: safeText(item.affected),
          version: safeText(item.version),
          reason: safeText(item.reason),
          maintainer: safeText(item.maintainer),
          verified: safeText(item.verified),
          permissions: safeText(item.permissions),
          dependencies: safeText(item.dependencies),
        },
      };
    }),
  );
  return rows.filter((item) => item !== undefined);
}
type Catalog = Awaited<ReturnType<typeof normalizeCatalog>>;

async function groupInstances(
  files: InventoryFiles,
  kind: Kind,
  instances: LocalInstance[],
) {
  const groups = new Map<string, LocalInstance[]>();
  // A content match is a hint, never identity. Two clients can see the
  // same physical file without there being another copy on disk.
  const firstFile = new Map<string, string>();
  const copies = new Set<string>();
  for (const item of instances) {
    if (item.contentId && item.physicalId) {
      const other = firstFile.get(item.contentId);
      if (other && other !== item.physicalId) copies.add(item.contentId);
      else firstFile.set(item.contentId, item.physicalId);
    }
    const evidence =
      kind === "skills"
        ? skillKey(item.source, item.resourcePath)
        : item.identity;
    const key = evidence ?? item.physicalId ?? item.id;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return Promise.all(
    Array.from(groups, async ([key, group]) => {
      const first = group[0];
      const seen = new Set<string>();
      const shared = new Set<string>();
      for (const { physicalId } of group) {
        if (!physicalId) continue;
        if (seen.has(physicalId)) shared.add(physicalId);
        seen.add(physicalId);
      }
      return {
        key,
        id: "local:" + (await files.digest(kind + ":" + key)),
        name: first.name,
        description: first.description,
        source: first.source,
        resourcePath: first.resourcePath,
        shared: shared.size > 0,
        duplicate: group.some(
          (item) => item.contentId && copies.has(item.contentId),
        ),
        // Keep identity evidence local. Expose the instance ID and display fields only.
        instances: group.map(
          ({
            physicalId,
            contentId,
            plugin,
            id,
            client,
            scope,
            name,
            description,
            version,
            transport,
            disabled,
            runtimeMissing,
          }) => ({
            shared: !!physicalId && shared.has(physicalId),
            duplicate: !!contentId && copies.has(contentId),
            plugin,
            instanceId: id,
            client,
            scope,
            name,
            description,
            version,
            transport,
            disabled,
            runtimeMissing,
          }),
        ),
      };
    }),
  );
}
type Groups = Awaited<ReturnType<typeof groupInstances>>;

function localScope(instances: Groups[number]["instances"]) {
  // The first alias need not have the most informative metadata.
  const scopes = instances.map(({ name, description }) =>
    academicScope(name, description || ""),
  );
  if (scopes.includes("academic")) return "academic";
  return scopes.includes("pending") ? "pending" : "other";
}

type Detection = Awaited<ReturnType<typeof detectClient>>;
type ClientState = Pick<Detection, "client"> &
  Partial<Detection> & {
    skipped?: boolean;
    issues: ScanIssue[];
  };
type Snapshot = { clients: ClientState[]; groups: Groups; scannedAt: number };

export class ToolInventory {
  private snapshots = new Map<Kind, Snapshot>();
  // A minimal retirement may omit the target. Remember only confirmed
  // associations for this scan scope, never inferred names or raw endpoints.
  private connectorMatches = new Map<
    string,
    { key: string; source: string; resourcePath: string }
  >();
  private catalogs = new Map<Kind, Catalog>();
  private scans = new Map<
    Kind,
    {
      readers: Array<() => boolean>;
      result: ReturnType<ToolInventory["collect"]>;
    }
  >();

  constructor(
    private adapter?: InventoryFiles,
    private catalog?: ToolRegistry,
    private prefs: Pick<typeof Zotero.Prefs, "get" | "set"> = Zotero.Prefs,
  ) {}

  private files() {
    return this.adapter ?? inventoryFiles();
  }

  private read(key: string) {
    try {
      const value = JSON.parse(
        String(this.prefs.get(prefix + key, true) || "{}"),
      );
      if (value && typeof value === "object" && !Array.isArray(value))
        return value;
    } catch {
      // Never log preferences containing personal directories.
    }
    return undefined;
  }

  private validPath(kind: Kind, path: string) {
    const { home, win } = this.files();
    if (
      typeof path !== "string" ||
      path.length > 2048 ||
      /\p{Cc}|[\\/]\.\.?([\\/]|$)/u.test(path)
    )
      return false;
    if (!(win ? /^[a-z]:[\\/][^\\/]/i : /^\/[^/]/).test(path)) return false;
    const clean = (s: string) =>
      s
        .replace(/[\\/]+$/, "")
        .replace(/\\/g, "/")
        .toLowerCase();
    if (clean(path) === clean(home)) return false;
    return kind === "skills" || /\.(toml|jsonc?|ya?ml)$/i.test(path);
  }

  scope(kind: Kind, scanning = false): Scope[] {
    const settings = this.read("scope");
    if (!settings && scanning) throw new Error("Invalid scope");
    return agentClients.map((client) => {
      const paths = settings?.[client]?.[kind];
      return {
        client,
        enabled: !!settings && settings[client]?.enabled !== false,
        extra: Array.isArray(paths)
          ? paths.slice(0, 8).filter((p) => this.validPath(kind, p))
          : [],
      };
    });
  }

  saveScope(kind: Kind, rows: Scope[]) {
    const settings = this.read("scope") ?? {};
    if (kind !== "skills" && kind !== "connectors")
      throw new Error("Invalid view");
    for (const { client, enabled, extra } of rows) {
      if (
        !isMcpAgent(client) ||
        typeof enabled !== "boolean" ||
        !Array.isArray(extra) ||
        extra.length > 8 ||
        !extra.every((p) => this.validPath(kind, p))
      )
        throw new Error("Invalid scope");
      settings[client] = {
        ...settings[client],
        enabled,
        [kind]: [...new Set(extra)],
      };
    }
    this.prefs.set(prefix + "scope", JSON.stringify(settings), true);
    this.snapshots.clear();
    this.connectorMatches.clear();
    this.scans.clear();
  }

  setChoice(id: string, choice: Choice) {
    if (
      !this.snapshots.get("skills")?.groups.some((group) => group.id === id) ||
      !["include", "exclude", "auto"].includes(choice)
    )
      throw new Error("Invalid choice");
    const choices = this.read("skillChoices") ?? {};
    if (choice === "auto") delete choices[id];
    else choices[id] = choice;
    this.prefs.set(prefix + "skillChoices", JSON.stringify(choices), true);
  }

  open(kind: Kind, cancelled: () => boolean = () => false) {
    return this.snapshots.has(kind)
      ? this.view(kind, false, cancelled)
      : this.scan(kind, cancelled);
  }

  onChange(listener: () => void) {
    return this.catalog?.onChange(listener);
  }

  checkCatalog() {
    return this.catalog?.refresh("enter");
  }

  async scan(kind: Kind, stopped: () => boolean = () => false) {
    if (stopped()) return;
    // Dashboard windows share a scope. Only abandon a scan when the scope
    // changes or every window waiting for that scan has left the page.
    let scan = this.scans.get(kind);
    if (scan && !scan.readers.every((left) => left())) {
      scan.readers.push(stopped);
    } else {
      const readers = [stopped];
      const cancelled = () =>
        this.scans.get(kind)?.readers !== readers ||
        readers.every((left) => left());
      scan = {
        readers,
        result: Promise.resolve().then(() => this.collect(kind, cancelled)),
      };
      this.scans.set(kind, scan);
    }
    try {
      const result = await scan.result;
      return stopped() ? undefined : result;
    } finally {
      if (this.scans.get(kind) === scan) this.scans.delete(kind);
    }
  }

  private async collect(kind: Kind, cancelled: () => boolean) {
    if (cancelled()) return;
    const files = this.files();
    const results = await Promise.all(
      this.scope(kind, true).map(async ({ client, enabled, extra }) => {
        if (!enabled || cancelled())
          return {
            state: { client, skipped: true, issues: [] },
            instances: [],
          };
        try {
          const info = await detectClient(files, client);
          const result =
            kind === "skills"
              ? await scanSkills(files, client, extra, cancelled, info.detected)
              : await scanServers(files, client, extra, cancelled);
          return {
            state: {
              ...info,
              detected: info.detected || result.instances.length > 0,
              issues: result.issues,
            },
            instances: result.instances,
          };
        } catch (error) {
          return {
            state: { client, issues: [scanIssue(error)] },
            instances: [],
          };
        }
      }),
    );
    if (cancelled()) return;
    const groups = await groupInstances(
      files,
      kind,
      results.flatMap((r) => r.instances),
    );
    if (cancelled()) return;
    const snapshot = {
      clients: results.map((r) => r.state),
      groups,
      scannedAt: Date.now(),
    };
    const result = await this.project(kind, snapshot, false, cancelled);
    if (cancelled()) return;
    this.snapshots.set(kind, snapshot);
    return result;
  }

  async view(
    kind: Kind,
    refresh = false,
    cancelled: () => boolean = () => false,
  ) {
    return this.project(kind, this.snapshots.get(kind), refresh, cancelled);
  }

  private async project(
    kind: Kind,
    snapshot: Snapshot | undefined,
    refresh: boolean,
    cancelled: () => boolean,
  ) {
    let offline = false;
    let unavailable = false;
    if (this.catalog) {
      if (refresh) {
        try {
          await this.catalog.refresh("manual");
        } catch {
          offline = true;
        }
      }
      if (cancelled()) return;
      try {
        const projection = projectCatalog(await this.catalog.snapshot(kind));
        const next = await normalizeCatalog(
          this.files(),
          kind,
          projection.entries,
        );
        if (cancelled()) return;
        this.catalogs.set(kind, next);
        unavailable = projection.unavailable;
        offline = !unavailable && (offline || projection.offline);
      } catch {
        unavailable = !this.catalogs.has(kind);
        offline = !unavailable;
      }
    }
    if (cancelled()) return;
    const catalog = this.catalogs.get(kind) ?? [];
    const choices = this.read("skillChoices") ?? {};
    // Ambiguous catalog evidence must not assign an arbitrary community ID.
    const matches = new Map<string, Catalog[number] | null>();
    for (const item of catalog) {
      let identity = item.identity;
      if (item.minimalRetirement) {
        const previous = this.connectorMatches.get(item.data.communityId);
        if (
          previous &&
          previous.source === item.data.source &&
          previous.resourcePath === item.data.resourcePath
        )
          identity = previous.key;
      }
      if (identity) matches.set(identity, matches.has(identity) ? null : item);
    }
    if (kind === "connectors") this.connectorMatches.clear();
    const local = (snapshot?.groups ?? []).map(({ key, ...group }) => {
      const match = matches.get(key)?.data;
      if (kind === "connectors" && match?.source)
        this.connectorMatches.set(match.communityId, {
          key,
          source: match.source,
          resourcePath: match.resourcePath,
        });
      const choice = choices[group.id];
      const classification =
        kind !== "skills"
          ? undefined
          : choice === "include"
            ? "included"
            : choice === "exclude"
              ? "excluded"
              : match
                ? "academic"
                : localScope(group.instances);
      return {
        ...group,
        communityId: match?.communityId,
        status: match?.status,
        statusReason: match?.statusReason,
        affected: match?.affected,
        classification,
        description: group.description || match?.description,
        source: group.source || match?.source,
      };
    });
    const byCommunityId = new Map(
      local.filter((r) => r.communityId).map((r) => [r.communityId, r]),
    );
    return {
      clients: snapshot?.clients ?? [],
      scannedAt: snapshot?.scannedAt,
      local,
      offline,
      unavailable,
      canRefresh: !!this.catalog,
      catalog: catalog
        .filter(
          ({ data }) => data.status === "active" || data.status === "degraded",
        )
        .map(({ data }) => {
          const row = byCommunityId.get(data.communityId);
          return {
            ...data,
            instances: row?.instances ?? [],
            shared: row?.shared ?? false,
            duplicate: row?.duplicate ?? false,
          };
        }),
    };
  }
}
