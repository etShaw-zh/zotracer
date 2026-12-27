import skillFingerprints from "../../components/skill-fingerprints.json";
import type { McpAgent } from "./db/mcp";
import type { ConnectorFiles } from "./mcpFiles";
import {
  bundledDefinitions,
  validateDefinitions,
  type McpDefinitions,
} from "./researchDefinitions";
import { skillVersion, type SkillBundle } from "./researchSetup";
import { syncSkillCopies, validateSkill } from "./researchSkillUpdate";
import { skillFingerprint } from "./skillInstallations";
import {
  components,
  download,
  extraSkillId,
  InvalidDownload,
  manifest,
  maxBytes,
  maxSkills,
  newer,
  primarySkill,
  release,
  skillRelease,
  stable,
  verifyPayload,
  type Component,
  type Manifest,
  type Release,
  type SkillInfo,
  type SkillRelease,
} from "./researchUpdateFeed";

const day = 24 * 60 * 60 * 1000;
const historyLimit = 64;
type UpdateFailure = "download" | "busy" | "io" | "unavailable";
const prefix = "extensions.zotero.zotracer.research.updates.";
const get = (name: string) => Zotero.Prefs.get(prefix + name, true);
const set = (name: string, value: string) =>
  Zotero.Prefs.set(prefix + name, value, true);
type Mode = "manual" | "notify" | "auto";
const mode = (value: unknown): Mode =>
  value === "manual" || value === "auto" ? value : "notify";
type Row = {
  version: string;
  bundled: string;
  latest: string;
  mode: Mode;
  external: boolean;
  canRevert: boolean;
  modified: boolean;
  status:
    | "idle"
    | "current"
    | "available"
    | "updating"
    | "installed"
    | "restored"
    | "failed"
    | "incompatible"
    | "unpublished"
    | "modified";
};
type SkillRow = Row & SkillInfo & { id: string };
type State = Record<Component, Row> & {
  skills: SkillRow[];
  checking: boolean;
  checkedAt: number;
  error: "" | "network" | "invalid" | "unpublished";
};
type Options = {
  files: () => ConnectorFiles;
  builtinSkill: () => Promise<SkillBundle>;
  clients: () => McpAgent[];
  active: () => boolean;
  pairing: () => boolean;
  onSkillChanged?: (id: string, bundle: SkillBundle) => Promise<boolean>;
  fetch?: typeof download;
  now?: () => number;
};
function row(kind: string, version: string): Row {
  return {
    version,
    bundled: version,
    latest: "",
    mode: mode(get(kind + ".mode")),
    external: false,
    canRevert: false,
    modified: false,
    status: "idle",
  };
}
function builtIn(value: string): value is Component {
  return components.includes(value as Component);
}
type Validated =
  | { kind: "mcp"; value: McpDefinitions }
  | { kind: "skill"; value: SkillBundle };
async function validate(
  kind: string,
  meta: Release,
  text: string,
): Promise<Validated> {
  const data = await verifyPayload(
    kind === "mcp" ? "mcp" : "skill",
    meta,
    text,
  );
  return kind === "mcp"
    ? { kind, value: validateDefinitions(data) }
    : {
        kind: "skill",
        value: await validateSkill(
          data,
          kind === "skill" ? primarySkill : kind,
        ),
      };
}

// Persist one verified package per component, never paths or executable files.
// Calls in flight keep their snapshot, subsequent calls use the new one.
export class ResearchUpdates {
  private state: State = {
    checking: false,
    checkedAt: 0,
    error: "",
    skills: [],
    skill: row("skill", skillVersion),
    mcp: row("mcp", bundledDefinitions.version),
  };
  private listeners = new Set<(state: State) => void>();
  private releases: Manifest = {};
  private cache = new Map<string, string>();
  private downloaded = new Map<string, SkillBundle>();
  private timer?: ReturnType<typeof setTimeout>;
  private controller?: AbortController;
  private stopped = false;
  private started = false;
  private working = false;
  private changing = false;
  private currentSkill?: SkillBundle;
  private currentMcp = bundledDefinitions;
  private now: () => number;
  readonly ready: Promise<void>;

  constructor(private options: Options) {
    this.now = options.now ?? Date.now;
    this.ready = this.restore();
  }
  get definitions() {
    return this.currentMcp;
  }
  get synchronizing() {
    return this.changing;
  }
  get skill() {
    return this.currentSkill;
  }
  getSkill(id: string) {
    return id === primarySkill ? this.currentSkill : this.downloaded.get(id);
  }
  // Only the packaged skill and verified component cache supply fingerprints.
  // Never learn a version from a personal installation or a remote index.
  async skillVersions(id: string, remember = false) {
    if (id !== primarySkill && !extraSkillId(id))
      throw new Error("Invalid skill ID");
    const key = id + ".versions";
    const history = new Map<string, string>();
    const raw = get(key);
    if (typeof raw === "string" && raw.length < 8192) {
      try {
        const items = JSON.parse(raw);
        if (Array.isArray(items) && items.length <= historyLimit)
          for (const item of items) {
            if (
              Array.isArray(item) &&
              item.length === 2 &&
              typeof item[0] === "string" &&
              /^[a-f0-9]{64}$/.test(item[0]) &&
              typeof item[1] === "string" &&
              stable.test(item[1])
            )
              history.set(item[0], item[1]);
          }
      } catch {
        // Broken history leaves unmatched copies protected.
      }
    }
    const include = async (bundle: SkillBundle, version: string) => {
      if (id !== bundle.frontmatter.name) throw new Error("Mismatched skill");
      const hash = await skillFingerprint(bundle);
      history.delete(hash);
      history.set(hash, version);
    };
    const current = this.getSkill(id);
    const version = this.component(id === primarySkill ? "skill" : id).version;
    if (id === primarySkill)
      await include(await this.options.builtinSkill(), skillVersion);
    if (current) await include(current, version);
    if (remember && !this.stopped && history.size) {
      const value = JSON.stringify([...history].slice(-historyLimit));
      if (value !== raw) set(key, value);
    }
    // Personal skill folders survive profile changes and XPI upgrades.
    // Fill gaps only after saving, so bundled history never displaces a
    // verified download or overrides the active version of identical files.
    if (id === primarySkill) {
      for (const [release, hash] of Object.entries(skillFingerprints)) {
        if (!history.has(hash)) history.set(hash, release);
      }
    }
    return history;
  }
  private component(id: string): Row {
    if (builtIn(id)) return this.state[id];
    const skill = this.state.skills.find((item) => item.id === id);
    if (!skill) throw new Error("Unknown component");
    return skill;
  }
  getState(): State {
    return {
      ...this.state,
      skill: { ...this.state.skill },
      mcp: { ...this.state.mcp },
      skills: this.state.skills.map((item) => ({
        ...item,
        name: { ...item.name },
        description: { ...item.description },
      })),
    };
  }
  subscribe(listener: (state: State) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private publish() {
    if (this.stopped) return;
    for (const listener of this.listeners) {
      try {
        listener(this.getState());
      } catch {
        this.listeners.delete(listener);
      }
    }
  }
  private path(files: ConnectorFiles, kind: string) {
    if (!builtIn(kind) && !extraSkillId(kind))
      throw new Error("Invalid skill ID");
    return files.join(
      files.profile,
      "zotracer-research",
      "updates",
      kind + ".json",
    );
  }
  private apply(
    kind: string,
    version: string,
    data?: Validated,
    modified = false,
  ) {
    if (!builtIn(kind)) {
      if (data?.kind !== "skill") throw new Error("No bundled skill");
      this.downloaded.set(kind, data.value);
    } else if (kind === "skill")
      this.currentSkill = data?.kind === "skill" ? data.value : undefined;
    else
      this.currentMcp = data?.kind === "mcp" ? data.value : bundledDefinitions;
    Object.assign(this.component(kind), {
      version,
      external: !!data,
      canRevert: builtIn(kind) && !!data,
      modified,
    });
  }
  private describeSkill(id: string, { name, description }: SkillRelease) {
    const existing = this.state.skills.find((item) => item.id === id);
    if (existing) {
      Object.assign(existing, { name, description });
      return existing;
    }
    const added = { ...row(id, ""), id, name, description };
    this.state.skills.push(added);
    return added;
  }
  // Cache membership is independent of the last remote index. A removed
  // listing or temporary 404 must not make an installed skill unmanageable.
  private cachedIds(): string[] {
    try {
      const ids = JSON.parse(String(get("downloaded") || "[]"));
      if (Array.isArray(ids) && ids.length <= maxSkills)
        return [...new Set<string>(ids.filter(extraSkillId))];
    } catch {
      /* Ignore corrupt local metadata, never interpret it as a path. */
    }
    return [];
  }
  private async restore() {
    // No network in the startup path. A missing or damaged local cache cannot
    // prevent the bundled tools or the rest of ZoTracer from starting.
    for (const kind of [...components, ...this.cachedIds()]) {
      if (this.stopped) return;
      let row: Row | undefined = builtIn(kind) ? this.state[kind] : undefined;
      try {
        const files = this.options.files();
        const text = await files.read(this.path(files, kind));
        if (text === undefined) continue;
        this.cache.set(kind, text);
        const saved = JSON.parse(text);
        const meta = row ? release(saved.release) : skillRelease(saved.release);
        if (row && !newer(meta.version, row.bundled)) continue;
        const data = await validate(kind, meta, saved.text);
        if (this.stopped) return;
        if (!row) row = this.describeSkill(kind, meta as SkillRelease);
        this.apply(kind, meta.version, data, saved.modified === true);
        row.status = row.modified ? "modified" : "idle";
      } catch {
        if (row) row.status = "failed";
      }
    }
    this.restoreIndex("last");
    this.restoreIndex("lastSkills");
    this.publish();
  }
  private restoreIndex(key: "last" | "lastSkills") {
    try {
      const raw = get(key);
      if (typeof raw !== "string" || !raw) return;
      const last = JSON.parse(raw);
      if (
        !Number.isSafeInteger(last.at) ||
        last.at <= 0 ||
        last.at > this.now()
      )
        return;
      const targets =
        key === "lastSkills"
          ? ["skill"]
          : Array.isArray(last.targets)
            ? last.targets.filter(
                (id: string) => builtIn(id) || extraSkillId(id),
              )
            : [];
      if (!targets.length) return;
      this.describe(last.index === null ? {} : manifest(last.index), targets);
      if (key === "last") this.state.checkedAt = last.at;
      this.state.error = last.index === null ? "unpublished" : "";
    } catch {
      /* Ignore a stale index, the next check fetches it again. */
    }
  }
  private describe(index: Manifest, targets: readonly string[]) {
    const ids: string[] = components.filter((id) => targets.includes(id));
    if (targets.some((id) => id !== "mcp")) {
      this.releases.skills = index.skills;
      this.state.skills = this.state.skills.filter(
        ({ id, version }) => !!version || !!index.skills?.[id],
      );
      for (const [id, info] of Object.entries(index.skills ?? {}))
        this.describeSkill(id, info);
      ids.push(...this.state.skills.map((item) => item.id));
    }
    for (const kind of ids) {
      if (builtIn(kind)) this.releases[kind] = index[kind];
      const next = builtIn(kind) ? index[kind] : index.skills?.[kind],
        row = this.component(kind);
      row.latest = next?.version ?? "";
      row.status = !next
        ? "unpublished"
        : row.version && !newer(next.version, row.version)
          ? "current"
          : next.api !== 1
            ? "incompatible"
            : "available";
    }
  }
  // Entry points are serialized. Automatic checks are idle unless the user
  // uses the connector or has explicitly opted into component checks.
  start() {
    if (this.stopped || this.started) return;
    this.started = true;
    void this.ready.then(() => this.schedule());
  }
  private automaticTargets() {
    return [
      ...components,
      ...this.state.skills
        .filter((item) => !!item.version)
        .map((item) => item.id),
    ].filter(
      (k) =>
        this.component(k).mode !== "manual" &&
        (this.options.active() || get(k + ".mode") === this.component(k).mode),
    );
  }
  schedule() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.started || this.stopped || this.working) return;
    if (!this.automaticTargets().length) return;
    const last = Number(get("attempt")) || 0;
    const elapsed = this.now() - last;
    const delay =
      last > 0 && elapsed >= 0 && elapsed < day ? day - elapsed : 15000;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!this.stopped)
        void this.execute(() => this.refresh(this.automaticTargets())).catch(
          () => {},
        );
    }, delay);
  }
  stop() {
    this.stopped = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.controller?.abort();
    this.listeners.clear();
  }
  private async execute<T>(work: () => Promise<T>) {
    await this.ready;
    if (this.stopped || this.working) throw new Error("Updater unavailable");
    this.working = true;
    try {
      return await work();
    } finally {
      this.working = false;
      this.publish();
      this.schedule();
    }
  }
  async setMode(kind: string, next: Mode) {
    if (!this.component(kind).version)
      throw new Error("Download the skill first");
    if (mode(next) !== next) throw new Error("Invalid mode");
    return this.execute(async () => {
      set(kind + ".mode", next);
      this.component(kind).mode = next;
      if (next !== "manual") await this.refresh(this.automaticTargets());
    });
  }
  check() {
    return this.execute(() =>
      this.refresh([...components, ...this.downloaded.keys()]),
    );
  }
  checkSkills() {
    return this.execute(() => this.refresh(["skill"], false));
  }
  install(kind: string, { syncClients = true } = {}) {
    this.component(kind);
    return this.execute(() => this.update(kind, false, syncClients));
  }
  revert(kind: Component) {
    if (!builtIn(kind)) throw new Error("No built-in version");
    return this.execute(() => this.update(kind, true));
  }
  private async read(path: string, limit: number) {
    const control = new (Zotero.getMainWindow().AbortController)();
    this.controller = control;
    const timeout = setTimeout(() => control.abort(), 15000);
    try {
      const text = await (this.options.fetch ?? download)(
        path,
        limit,
        control.signal,
      );
      if (control.signal.aborted || this.stopped) throw new Error("Stopped");
      if (text !== null && text.length > limit) throw new InvalidDownload();
      return text;
    } finally {
      clearTimeout(timeout);
      this.controller = undefined;
    }
  }
  private async refresh(targets: readonly string[], automatic = true) {
    if (!targets.length) return;
    this.state.checking = true;
    this.state.error = "";
    this.publish();
    try {
      if (automatic) set("attempt", String(this.now()));
      const raw = await this.read("manifest.json", 8192);
      const at = this.now();
      let releases: Manifest;
      try {
        releases = raw === null ? {} : manifest(raw);
      } catch {
        throw new InvalidDownload();
      }
      this.describe(releases, targets);
      if (raw === null) this.state.error = "unpublished";
      if (!automatic) {
        // Refreshing the Skills view does not advance the MCP check timestamp
        // or displace an earlier MCP update that the user can still install.
        set("lastSkills", JSON.stringify({ at, index: raw }));
        return;
      }
      this.state.checkedAt = at;
      set("last", JSON.stringify({ at, index: raw, targets }));
      if (targets.includes("skill") && get("lastSkills")) set("lastSkills", "");
      for (const kind of targets) {
        if (
          !this.stopped &&
          this.component(kind).mode === "auto" &&
          this.component(kind).status === "available"
        )
          await this.update(kind, false);
      }
    } catch (error) {
      this.state.error =
        error instanceof InvalidDownload ? "invalid" : "network";
    } finally {
      this.state.checking = false;
    }
  }
  private async update(
    kind: string,
    reset: boolean,
    syncClients = true,
  ): Promise<UpdateFailure | undefined> {
    const row = this.component(kind),
      meta = builtIn(kind) ? this.releases[kind] : this.releases.skills?.[kind];
    if (
      reset
        ? !row.canRevert
        : !meta ||
          meta.api !== 1 ||
          (row.version && !newer(meta.version, row.version))
    )
      throw new Error("No applicable release");
    row.status = "updating";
    this.publish();
    let failure: UpdateFailure = "download";
    try {
      let data: Validated | undefined;
      let payload: string | undefined;
      if (!reset && meta) {
        const text = await this.read(
          (builtIn(kind) ? kind : "skills/" + kind) +
            "/" +
            meta.version +
            ".json",
          maxBytes,
        );
        if (!text) throw new Error("No published file");
        data = await validate(kind, meta, text);
        payload = text;
      }
      if (this.stopped || this.options.pairing()) {
        failure = this.stopped ? "unavailable" : "busy";
        throw new Error("Connector is busy");
      }
      failure = "io";
      this.changing = true;
      // Keep the previous version recognizable even after it is replaced
      // or reverted. Only the pair digest and version are retained.
      if (kind !== "mcp" && row.version)
        await this.skillVersions(kind === "skill" ? primarySkill : kind, true);
      const files = this.options.files();
      const path = this.path(files, kind);
      let sync: Awaited<ReturnType<typeof syncSkillCopies>> | undefined;
      let bundle = data?.kind === "skill" ? data.value : undefined;
      if (kind === "skill") {
        const builtin = await this.options.builtinSkill();
        if (this.stopped) throw new Error("Stopped");
        bundle ??= builtin;
        sync = await syncSkillCopies(
          files,
          this.options.clients(),
          this.currentSkill ?? builtin,
          bundle,
        );
      }
      const modified = sync?.modified ?? false;
      const value = data
        ? JSON.stringify({ release: meta, text: payload, modified })
        : undefined;
      const old = this.cache.get(kind);
      let written = false;
      try {
        if (this.stopped) throw new Error("Stopped");
        await files.write(path, value, old);
        written = true;
        if (this.stopped) throw new Error("Stopped");
        if (!builtIn(kind) && !row.version) {
          const ids = [...this.downloaded.keys(), kind];
          if (ids.length > maxSkills) throw new Error("Too many cached skills");
          set("downloaded", JSON.stringify(ids));
        }
        if (reset) {
          set(kind + ".mode", "manual");
          row.mode = "manual";
        }
      } catch (error) {
        try {
          if (written) await files.write(path, old, value);
        } finally {
          await sync?.rollback();
        }
        throw error;
      }
      if (value === undefined) this.cache.delete(kind);
      else this.cache.set(kind, value);
      this.apply(kind, reset ? row.bundled : meta!.version, data, modified);
      if (syncClients && bundle && this.options.onSkillChanged) {
        // Managed installations are independent destinations. A user edit or
        // a failed destination cannot invalidate an already verified package.
        try {
          if (
            await this.options.onSkillChanged(
              kind === "skill" ? primarySkill : kind,
              bundle,
            )
          )
            row.modified = true;
        } catch {
          row.modified = true;
        }
      }
      row.status = reset ? "restored" : row.modified ? "modified" : "installed";
    } catch {
      row.status = "failed";
      return this.stopped ? "unavailable" : failure;
    } finally {
      this.changing = false;
      this.publish();
    }
  }
}
