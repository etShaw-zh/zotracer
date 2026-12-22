import { config } from "../../package.json";
import { excludedItemKeys, filterMembers } from "./collectionScope";
import { readSubscriptionSources } from "./subscriptions";
import { scanRadarSources, safeRadarURL } from "./radarSources";
import {
  buildRadarProfile,
  radarFeedAliases,
  radarTitleAlias,
  rankRadar,
  regroupRadarCopies,
} from "./radarEngine";
import {
  radarPreview,
  radarRequestCount,
  runRadarAI,
  type RadarAIInput,
} from "./radarAI";
import type { RadarRepository } from "./db/radar";
import type { AIUsageEvent } from "./aiStorage";
import {
  radarDefaults,
  type RadarFeedback,
  type RadarEntry,
  type RadarPaper,
  type RadarRun,
  type RadarSettings,
} from "./radarTypes";
// @ts-ignore Shared with the dashboard model settings
import { validateEndpoint } from "../dashboard/insights.mjs";
// @ts-ignore Shared with the background annotation worker
import { createTrackedRequest } from "../dashboard/ai-client.mjs";

// A previous issue can supply a native candidate during a feed outage.
// Supplemented fields require a current binding and a usable snapshot.
function nativeCopy(paper: RadarPaper) {
  if (!paper.supplement) return paper;
  const { supplement, ...copy } = paper;
  for (const field of supplement.fields) {
    if (field === "authors") copy.authors = [];
    else copy[field] = "";
  }
  return copy;
}

const approvalVersion = 2;
type Destination = {
  provider: string;
  endpoint: string;
  model: string;
  approvalVersion?: number;
};
type Account = {
  recordAIUsage(event: AIUsageEvent): Promise<unknown>;
  getAIKey(provider: string, endpoint: string): Promise<string>;
};
type Store = <T>(
  work: (repository: RadarRepository) => Promise<T>,
) => Promise<T>;
const prefix = config.prefsPrefix + ".dashboard.";
const session = () => (Zotero as any).ZoTracer?.ResearchNavigation?.aiSession;
const pad = (n: number) => String(n).padStart(2, "0");
function localDay(now: Date) {
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join(
    "-",
  );
}

// The most recent local slot is the only one to catch up. Use calendar
// arithmetic across DST boundaries and keep the slot separate from run time.
export function radarDue(settings: RadarSettings, last: string, now: Date) {
  if (settings.frequency === "manual") return "";
  const [hour, minute] = settings.time.split(":").map(Number);
  const slot = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    hour,
    minute,
  );
  if (slot > now) slot.setDate(slot.getDate() - 1);
  if (settings.frequency === "weekdays") {
    while (slot.getDay() === 0 || slot.getDay() === 6)
      slot.setDate(slot.getDate() - 1);
  }
  const day = localDay(slot);
  return +slot >= settings.enabledAt && day > last ? day : "";
}

function words(values: string[], count = 30, width = 80) {
  if (!Array.isArray(values)) throw new Error("settings");
  return [
    ...new Set(
      values.map((v) => String(v).trim().slice(0, width)).filter(Boolean),
    ),
  ].slice(0, count);
}
function within(n: number, min: number, max: number) {
  if (!Number.isInteger(n) || n < min || n > max) throw new Error("settings");
  return n;
}
function destination(): Destination | null {
  try {
    const raw =
      session()?.read() ?? Zotero.Prefs.get(prefix + "aiConfiguration", true);
    const saved = JSON.parse(String(raw));
    const { endpoint, model } = saved.profiles?.[saved.provider] || saved;
    if (
      typeof saved.provider !== "string" ||
      !saved.provider ||
      typeof model !== "string" ||
      !model.trim() ||
      model.length > 200
    )
      return null;
    return {
      provider: saved.provider,
      model: model.trim(),
      endpoint: validateEndpoint(endpoint),
    };
  } catch {
    return null;
  }
}
const same = (a: Destination | null, b: Destination | null) =>
  !!a &&
  !!b &&
  a.provider === b.provider &&
  a.model === b.model &&
  a.endpoint === b.endpoint;
function approved(settings: RadarSettings, target: Destination | null) {
  return (
    settings.approvalVersion === approvalVersion &&
    same(target, {
      provider: settings.approvedProvider,
      model: settings.approvedModel,
      endpoint: settings.approvedEndpoint,
    })
  );
}
export function radarSettings(
  input: RadarSettings,
  previous: RadarSettings,
  target: Destination | null,
  approval: Destination | null,
  now: number,
): RadarSettings {
  if (
    !["manual", "daily", "weekdays"].includes(input.frequency) ||
    !["local", "auto", "confirm"].includes(input.mode) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)
  )
    throw new Error("settings");
  const profileEdits: RadarSettings["profileEdits"] = {};
  for (const key of [
    "core",
    "recent",
    "emerging",
    "methods",
    "representatives",
  ] as const) {
    const field = input.profileEdits?.[key];
    if (field !== undefined) {
      profileEdits[key] =
        key === "representatives"
          ? words(field, 8, 450)
          : words(field, 12, 180);
    }
  }
  const result: RadarSettings = {
    ...radarDefaults,
    frequency: input.frequency,
    time: input.time,
    enabledAt:
      input.frequency === "manual"
        ? 0
        : previous.frequency === input.frequency &&
            previous.time === input.time &&
            previous.enabledAt
          ? previous.enabledAt
          : now,
    feedIds:
      input.feedIds === null
        ? null
        : [
            ...new Set(
              input.feedIds.map((n) => within(n, 1, Number.MAX_SAFE_INTEGER)),
            ),
          ].sort((a, b) => a - b),
    days: within(input.days, 7, 90),
    limit: within(input.limit, 1, 5),
    aiLimit: within(input.aiLimit, 20, 40),
    profileEdits,
    profileCache: previous.profileCache,
    mode: input.mode,
    notify: input.notify === true,
    pinned: words(input.pinned),
    muted: words(input.muted),
  };
  if (result.feedIds?.length === 0) throw new Error("feeds");
  if (result.mode === "auto") {
    // Profile edits can retain an existing grant, but cannot issue or renew one.
    if (!approval && previous.mode === "auto") {
      result.approvedEndpoint = previous.approvedEndpoint;
      result.approvedProvider = previous.approvedProvider;
      result.approvedModel = previous.approvedModel;
      result.approvalVersion = previous.approvalVersion;
      return result;
    }
    if (
      !target ||
      approval?.approvalVersion !== approvalVersion ||
      !same(target, approval)
    )
      throw new Error("approval");
    result.approvalVersion = approvalVersion;
    result.approvedEndpoint = target.endpoint;
    result.approvedProvider = target.provider;
    result.approvedModel = target.model;
  }
  return result;
}

function reportLanguage() {
  const language = String(
    Zotero.Prefs.get(prefix + "language", true) || "auto",
  );
  return language === "auto" ? Zotero.locale || "en-US" : language;
}

function profileScope(settings: RadarSettings, excluded: string) {
  return Zotero.Utilities.Internal.md5(
    JSON.stringify([
      Zotero.Libraries.userLibraryID,
      excluded,
      settings.days,
      settings.pinned,
      settings.muted,
    ]),
  );
}
function cached(settings: RadarSettings, scope: string, now: number) {
  const cache = settings.profileCache;
  const age = now - (cache?.profile.updatedAt || 0);
  return cache?.scope === scope && age >= 0 && age < 7 * 86400000
    ? cache.profile
    : undefined;
}
function aiInput(
  run: RadarRun,
  candidates: RadarEntry[],
  settings: RadarSettings,
): RadarAIInput {
  return {
    candidates,
    profile: run.profile,
    pinned: settings.pinned,
    muted: settings.muted,
    locale: reportLanguage(),
    limit: settings.limit,
    aiLimit: settings.aiLimit,
  };
}

// Key the local result cache by the actual disclosed fields and their local
// bindings, without keeping a second copy of hundreds of RSS abstracts.
function fingerprint(input: RadarAIInput) {
  return Zotero.Utilities.Internal.md5(
    JSON.stringify([
      approvalVersion,
      radarPreview(input),
      input.candidates.map((e) => [
        e.id,
        e.references.map((r) => [r.libraryId, r.key]),
      ]),
    ]),
  );
}

function reusableGuide(
  previous: RadarRun,
  input: RadarAIInput,
  target: Destination,
) {
  const context = previous.aiContext;
  return (
    previous.aiStatus === "done" &&
    context &&
    previous.model === target.model &&
    context.provider === target.provider &&
    context.endpoint === target.endpoint &&
    context.language === input.locale &&
    context.limit === input.limit &&
    context.aiLimit === input.aiLimit &&
    context.fingerprint === fingerprint(input)
  );
}

export class RadarService {
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;
  private stopped = false;
  private revision = 0;
  private failures = 0;
  private lastError = "";
  private preview?: {
    id: string;
    token: number;
    target: Destination;
    run: RadarRun;
    input: RadarAIInput;
    excluded: string;
  };
  private serial = 0;
  constructor(
    private store: Store,
    private account: Account,
    private changed: () => void,
  ) {}

  start() {
    this.stopped = false;
    this.arm(5000);
  }
  stop() {
    this.stopped = true;
    this.revision++;
    this.preview = undefined;
    clearTimeout(this.timer);
  }
  private arm(delay: number) {
    clearTimeout(this.timer);
    if (!this.stopped) this.timer = setTimeout(() => void this.tick(), delay);
  }
  private async tick() {
    const revision = this.revision;
    let delay = 60000;
    try {
      if (this.running || this.stopped) return;
      const settings = await this.store((r) => r.settings());
      if (!settings.enabledAt || settings.frequency === "manual") {
        delay = 0;
        return;
      }
      const last = await this.store((r) => r.lastScheduled());
      if (this.running || this.stopped || revision !== this.revision) return;
      const slot = radarDue(settings, last, new Date());
      if (slot) await this.run(slot);
      this.failures = 0;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : "failed";
      delay = Math.min(60, 5 * 2 ** Math.min(4, this.failures++)) * 60000;
    } finally {
      if (delay && !this.stopped && revision === this.revision) this.arm(delay);
    }
  }
  async configure(input: RadarSettings, approval: Destination | null = null) {
    if (this.running) throw new Error("busy");
    const settings = await this.store(async (r) => {
      const value = radarSettings(
        input,
        await r.settings(),
        destination(),
        approval,
        Date.now(),
      );
      await r.saveSettings(value);
      return value;
    });
    this.revision++;
    this.lastError = "";
    this.preview = undefined;
    this.arm(1000);
    return settings;
  }
  // Journal Radar needs only the saved scope, even when a preview is pending.
  selectedFeedIds(): Promise<number[] | null> {
    return this.store(async (r) => (await r.settings()).feedIds);
  }
  async overview() {
    const [metadata, settings, history, feedback] = await Promise.all([
      readSubscriptionSources(),
      this.store((r) => r.settings()),
      this.list(0),
      this.store((r) => r.feedbackMap()),
    ]);
    const target = destination();
    return {
      sources: metadata.sources.map(({ libraryId, name }) => ({
        libraryId,
        name,
      })),
      issues: metadata.issues.length,
      history,
      settings,
      feedback,
      target: target && { ...target, approvalVersion },
      approvalNeeded: settings.mode === "auto" && !approved(settings, target),
      busy: this.running,
      error: this.lastError,
    };
  }
  list(offset: number) {
    return this.store((r) => r.list(30, offset));
  }
  get(id: string) {
    return this.store((r) => r.get(id));
  }
  async markRead(id: string) {
    if (!/^daily-\d{4}-\d{2}-\d{2}$/.test(id)) throw new Error("unavailable");
    await this.store((r) => r.markRead(id));
    this.changed();
  }
  async remove(id: string) {
    if (this.running) throw new Error("busy");
    if (this.preview?.id === id) this.preview = undefined;
    await this.store((r) => r.remove(id));
    this.changed();
  }
  async feedback(runId: string, id: string, value: RadarFeedback | null) {
    if (this.running) throw new Error("busy");
    await this.store((r) => r.feedback(runId, id, value));
    this.preview = undefined;
  }
  url(url: string, doi: string) {
    return safeRadarURL(url, doi);
  }
  // The generated fields and manual overrides are stored separately. A weekly
  // rebuild, or a change of collection scope, never overwrites user edits.
  async profile(force = false) {
    const [settings, excluded] = await Promise.all([
      this.store((r) => r.settings()),
      excludedItemKeys(),
    ]);
    const scope = profileScope(settings, excluded);
    const now = Date.now();
    const recent = cached(settings, scope, now);
    if (recent && !force) return recent;
    if (this.running || this.stopped) throw new Error("busy");
    this.running = true;
    this.preview = undefined;
    try {
      const cancelled = () => this.stopped || Zotero.closing;
      const [scan, signals, ctx] = await Promise.all([
        scanRadarSources([], {}, now, cancelled),
        this.store((r) =>
          r.signals(Zotero.Libraries.userLibraryID, excluded, now),
        ),
        this.store((r) => r.context()),
      ]);
      if (cancelled()) throw new Error("stopped");
      const profile = buildRadarProfile(
        filterMembers(scan.library, excluded),
        signals,
        settings,
        ctx.useful,
        now,
      );
      await this.store((r) =>
        r.saveSettings({ ...settings, profileCache: { scope, profile } }),
      );
      return profile;
    } finally {
      this.running = false;
    }
  }

  // Reopen a pending issue using its original window and the current library
  // exclusions. Keep just the eligible identities on disk. A confirmation
  // authorizes a single in-memory snapshot, never a subsequent re-scan.
  async prepare(id: string) {
    if (this.running || this.stopped) throw new Error("busy");
    const target = destination();
    if (!target) throw new Error("model");
    this.running = true;
    this.preview = undefined;
    try {
      const [run, settings] = await Promise.all([
        this.get(id),
        this.store((r) => r.settings()),
      ]);
      if (!run || settings.mode === "local" || run.aiStatus === "done")
        throw new Error("unavailable");
      const { input, excluded } = await this.collect(
        settings,
        run.day,
        run,
        true,
      );
      if (!input.candidates.length) throw new Error("unavailable");
      return this.stage(run, input, target, excluded);
    } finally {
      this.running = false;
    }
  }
  private stage(
    run: RadarRun,
    input: RadarAIInput,
    target: Destination,
    excluded: string,
  ) {
    const token = ++this.serial;
    run.profile = input.profile;
    const content = radarPreview(input);
    this.preview = { id: run.id, token, target, run, input, excluded };
    return { token, target, content, requests: radarRequestCount(input) };
  }
  private async analyze(
    run: RadarRun,
    input: RadarAIInput,
    target: Destination,
    excluded: string,
  ) {
    const { endpoint, model, provider } = target;
    const key = session()
      ? await session().readKey(provider, endpoint)
      : await this.account.getAIKey(provider, endpoint);
    if (!key && !endpoint.startsWith("http:")) throw new Error("model");
    if (typeof key !== "string" || key.length > 4096 || /[\r\n]/.test(key))
      throw new Error("model");
    const request = createTrackedRequest(
      (method: string, url: string, opts: any) => {
        if (this.stopped || !same(target, destination()))
          throw new Error("approval");
        return Zotero.HTTP.request(method as any, url, opts);
      },
      (event: AIUsageEvent) =>
        this.stopped ? Promise.resolve() : this.account.recordAIUsage(event),
      { ...target, kind: "generation" },
    );
    const result = await runRadarAI(input, async (messages) => {
      if (
        this.stopped ||
        Zotero.closing ||
        !same(target, destination()) ||
        (await excludedItemKeys()) !== excluded
      )
        throw new Error("approval");
      const response = await request("POST", endpoint, {
        body: JSON.stringify({ model, messages }),
        headers: {
          "Content-Type": "application/json",
          ...(key ? { Authorization: "Bearer " + key } : {}),
        },
        responseType: "json",
        timeout: 90000,
        logBodyLength: 0,
        debug: false,
        errorDelayMax: 0,
      });
      if (response.status < 200 || response.status >= 300)
        throw new Error("failed");
      return response.response?.choices?.[0]?.message?.content;
    });
    run.items = result.items;
    run.digest = result.digest;
    run.aiStatus = "done";
    run.model = model;
    run.aiContext = {
      provider,
      endpoint,
      language: input.locale,
      limit: input.limit,
      aiLimit: input.aiLimit,
      fingerprint: fingerprint(input),
    };
  }
  async confirm(id: string, token: number) {
    if (this.running || this.stopped) throw new Error("busy");
    const preview = this.preview;
    this.preview = undefined;
    if (
      !preview ||
      preview.id !== id ||
      preview.token !== token ||
      !same(preview.target, destination()) ||
      preview.input.locale !== reportLanguage()
    )
      throw new Error("approval");
    this.running = true;
    try {
      const { run, input, target, excluded } = preview;
      await this.analyze(run, input, target, excluded);
      if (this.stopped) throw new Error("stopped");
      await this.store((r) => r.update(run));
      this.changed();
      return run;
    } finally {
      this.running = false;
    }
  }
  refresh(preview = false) {
    return this.run("", preview);
  }
  private async collect(
    settings: RadarSettings,
    day: string,
    previous: RadarRun | null,
    preview = false,
    scheduled = false,
  ) {
    const now = Date.now();
    const cancelled = () => this.stopped || Zotero.closing;
    const [ctx, metadata, excluded] = await Promise.all([
      this.store((r) => r.context(previous?.id)),
      readSubscriptionSources(cancelled),
      excludedItemKeys(),
    ]);
    if (
      scheduled &&
      day !== radarDue(settings, ctx.lastScheduled, new Date(now))
    )
      throw new Error("stale");
    const sources = metadata.sources.filter(
      (s) =>
        (settings.feedIds === null || settings.feedIds.includes(s.libraryId)) &&
        (!preview ||
          !previous?.initialCursors ||
          Object.hasOwn(previous.initialCursors, s.libraryId)),
    );
    if (!sources.length)
      throw new Error(metadata.issues.length ? "source" : "feeds");
    const initialCursors = { ...previous?.initialCursors };
    for (const source of sources)
      initialCursors[source.libraryId] ??= ctx.cursors[source.libraryId] || 0;
    // A feed's first seven-day window must not shrink between scans of one issue.
    const windowOpenedAt =
      previous?.windowOpenedAt ?? previous?.createdAt ?? now;
    const scan = await scanRadarSources(
      sources,
      initialCursors,
      preview && previous ? previous.createdAt : now,
      cancelled,
      windowOpenedAt,
      (Zotero as any).ZoTracer?.JournalSources,
      preview, // Reopening the AI confirmation may only consult the local cache.
    );
    if (!scan.scanned) throw new Error("source");
    if (cancelled()) throw new Error("stopped");
    const signals = await this.store((r) =>
      r.signals(Zotero.Libraries.userLibraryID, excluded, now),
    );
    const owned = scan.library;
    scan.library = filterMembers(owned, excluded);
    const seen = new Set(ctx.seen);
    const sourceIds = new Set(sources.map((s) => s.libraryId));
    const papers = new Map(scan.candidates.map((p) => [p.itemId, p]));
    const prior = [...(previous?.items || []), ...(previous?.shortlist || [])];
    for (const entry of prior) {
      if (
        !sourceIds.has(entry.paper.libraryId) ||
        ctx.feedback[entry.id] === "dismiss"
      )
        continue;
      if (ctx.feedback[entry.id] === "useful") {
        seen.delete(entry.id);
        seen.delete(radarTitleAlias(entry.paper));
        for (const alias of radarFeedAliases(entry.paper)) seen.delete(alias);
      }
      if (!papers.has(entry.paper.itemId))
        papers.set(entry.paper.itemId, nativeCopy(entry.paper));
    }
    scan.candidates = regroupRadarCopies([...papers.values()], prior);
    const useful = ctx.useful.filter(
      (p) => !previous?.items.some((e) => e.paper.itemId === p.itemId),
    );
    const ranked = rankRadar(scan, signals, settings, seen, useful, now, owned);
    const scope = profileScope(settings, excluded);
    let saved = cached(settings, scope, now);
    // Never resubmit a cached representative after its source was removed
    // or retitled. Explicitly entered titles are independent of the cache.
    if (saved?.representatives?.length) {
      const titles = new Set(scan.library.map((p) => p.title.slice(0, 450)));
      if (saved.representatives.some((title) => !titles.has(title)))
        saved = undefined;
    }
    const generated = saved || ranked.profile;
    if (!saved) {
      settings.profileCache = { scope, profile: generated };
      await this.store((r) => r.saveSettings(settings));
    }
    const allowed =
      preview && previous
        ? new Set(previous.candidateIds ?? previous.shortlist.map((e) => e.id))
        : null;
    const candidates = ranked.candidates
      .filter((e) => !allowed || allowed.has(e.id))
      .sort((a, b) => a.id.localeCompare(b.id));
    const run: RadarRun = {
      id: "daily-" + day,
      day,
      initialCursors,
      windowOpenedAt,
      createdAt: now,
      scheduled,
      feedCount: scan.scanned,
      total: papers.size,
      eligible: ranked.eligible,
      failed: scan.failed,
      profile: { ...generated, ...settings.profileEdits },
      candidateIds: candidates.map((e) => e.id),
      shortlist: ranked.shortlist,
      items: ranked.shortlist.slice(0, settings.limit),
      aiStatus: "local",
    };
    return {
      run,
      input: aiInput(run, candidates, settings),
      excluded,
      cursors: { ...ctx.cursors, ...scan.cursors },
    };
  }
  private async run(slot: string, preview = false) {
    if (this.running || this.stopped) throw new Error("busy");
    this.running = true;
    this.preview = undefined;
    const revision = this.revision;
    const cancelled = () =>
      this.stopped || Zotero.closing || revision !== this.revision;
    try {
      const day = slot || localDay(new Date());
      const [settings, previous] = await Promise.all([
        this.store((r) => r.settings()),
        this.get("daily-" + day),
      ]);
      const { run, input, excluded, cursors } = await this.collect(
        settings,
        day,
        previous,
        false,
        !!slot,
      );
      if (cancelled()) throw new Error("stopped");
      const target = settings.mode === "local" ? null : destination();
      if (previous && target && reusableGuide(previous, input, target)) {
        const byId = new Map(input.candidates.map((e) => [e.id, e.paper]));
        run.items = previous.items.map((e) => ({
          ...e,
          paper: byId.get(e.id)!,
        }));
        run.aiStatus = "done";
        run.aiContext = previous.aiContext;
        run.model = previous.model;
        run.digest = previous.digest;
      } else if (input.candidates.length && settings.mode !== "local") {
        run.aiStatus = "pending";
        if (settings.mode === "auto") {
          if (!target || !approved(settings, target)) run.aiStatus = "approval";
          else {
            try {
              await this.analyze(run, input, target, excluded);
            } catch {
              run.aiStatus = "failed";
            }
          }
        }
      }
      if (cancelled()) throw new Error("stopped");
      const notify = !!slot && settings.notify && run.items.length > 0;
      await this.store(async (r) => {
        await r.save(run, cursors, notify);
        if (!settings.enabledAt && settings.frequency !== "manual") {
          await r.saveSettings({ ...settings, enabledAt: run.createdAt });
          this.arm(60000);
        }
      });
      this.lastError = "";
      this.changed();
      // The dashboard is about to show this exact scan for approval. Do not
      // reread the full library or save the preview in the issue snapshot.
      if (
        preview &&
        target &&
        settings.mode === "confirm" &&
        run.aiStatus === "pending"
      )
        return { ...run, preview: this.stage(run, input, target, excluded) };
      return run;
    } finally {
      this.running = false;
    }
  }
}
