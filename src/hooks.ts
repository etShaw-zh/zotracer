import { ResearchNavigation } from "./modules/researchNavigation";
import { DiagnosticLog } from "./modules/diagnostics";
import { config, version } from "../package.json";
import { PluginUpdater } from "./modules/pluginUpdater";
import { createRegistry, type CommunityRegistry } from "./modules/registry";
import { createRegistryPlatform } from "./modules/registryPlatform";
import { createLocalAdapter } from "./modules/feeds/localAdapter";
import { createLocalFeedCache } from "./modules/feeds/localFeedCache";
import { createJournalSources } from "./modules/journalSources";
import { createJournalSubscriptions } from "./modules/journalSubscriptions";
import { getString, initLocale } from "./utils/locale";
import { createZToolkit } from "./utils/ztoolkit";

import { registerPrefsScripts } from "./modules/preferenceScript";
import { DatabaseManager } from "./modules/database";
import { ToolInventory } from "./modules/agents/inventory";
import { McpReceiver } from "./modules/mcpReceiver";
import { HttpClient } from "./utils/http";
import { prepareWhatsNew } from "./modules/whatsNew";
import { ensureStatusWidgetDefaults, UIManager } from "./modules/ui";
import { ActivityLog, ActivityType } from "./modules/activitiesLog";
import {
  startUpdateScheduler,
  type UpdateScheduler,
} from "./modules/updateScheduler";

let notifierID: string | undefined;
let storageStopped = false;
let updateScheduler: UpdateScheduler | undefined;
let mcpReceiver: McpReceiver | undefined;
let registry: CommunityRegistry | undefined;
let localAdapter: ReturnType<typeof createLocalAdapter> | undefined;
const diagnostics = new DiagnosticLog();

async function stopStorage() {
  storageStopped = true;
  localAdapter?.stop();
  localAdapter = undefined;
  registry?.stop();
  registry = undefined;
  diagnostics.record("storage.stopping");
  mcpReceiver?.stop();
  mcpReceiver = undefined;
  updateScheduler?.stop();
  DatabaseManager.getInstance().radar?.stop();
  updateScheduler = undefined;
  if (notifierID) {
    Zotero.Notifier.unregisterObserver(notifierID);
    notifierID = undefined;
  }
  await ResearchNavigation.getInstance().stop();
  await ActivityLog.stop();
  await DatabaseManager.getInstance().cleanup();
}

async function onStartup() {
  await Promise.all([
    Zotero.initializationPromise,
    Zotero.unlockPromise,
    Zotero.uiReadyPromise,
  ]);

  // Initialize ZoTracer namespace
  const host = Zotero as typeof Zotero & {
    ZoTracer?: {
      DatabaseManager?: typeof DatabaseManager;
      Mcp?: McpReceiver;
      Tools?: ToolInventory;
      HttpClient?: typeof HttpClient;
      ResearchNavigation?: ResearchNavigation;
      Diagnostics?: DiagnosticLog;
      version?: string;
      Updater?: PluginUpdater;
      Registry?: CommunityRegistry;
      JournalSources?: ReturnType<typeof createJournalSources>;
      JournalSubscriptions?: ReturnType<typeof createJournalSubscriptions>;
    };
  };
  const plugin = (host.ZoTracer ??= {});

  plugin.Diagnostics = diagnostics;
  plugin.version = version;
  diagnostics.record("storage.starting");
  initLocale();
  ensureStatusWidgetDefaults();
  registerPrefs();

  // Initialize and attach DatabaseManager
  const dbManager = DatabaseManager.getInstance();
  // bootstrap.js skips onShutdown on APP_SHUTDOWN, so app quit needs
  // its own listener. Register before opening SQLite to cover quits during init.
  Zotero.addShutdownListener(() => stopStorage());
  try {
    await dbManager.init();
    diagnostics.record("storage.ready");
  } catch (error) {
    diagnostics.record("storage.failed", { code: (error as any)?.result });
    throw error;
  }
  if (Zotero.closing || storageStopped) {
    return;
  }
  let showRelease: boolean;
  try {
    const existingInstall = await dbManager.hasStoredHistory();
    showRelease = prepareWhatsNew(version, undefined, existingInstall);
  } catch {
    showRelease = prepareWhatsNew(version);
  }
  if (
    showRelease &&
    Zotero.Prefs.get(`${config.prefsPrefix}.updates.releases`, true) !== false
  ) {
    await dbManager
      .addNotification({
        id: "system:release:" + version.replace(/[^a-zA-Z0-9_-]/g, "_"),
        kind: "system",
        payload: { releaseVersion: version },
      })
      .catch(() => diagnostics.record("updates.release.failed"));
  }
  plugin.DatabaseManager = DatabaseManager;
  mcpReceiver = new McpReceiver((event) => dbManager.recordMcpActivity(event));
  plugin.Mcp = mcpReceiver;
  plugin.ResearchNavigation = ResearchNavigation.getInstance();
  if (typeof __env__ !== "undefined" && __env__ === "development") {
    try {
      const env = (Components.classes as any)[
        "@mozilla.org/process/environment;1"
      ].getService(Components.interfaces.nsIEnvironment);
      if (env.get("npm_lifecycle_event") === "start") {
        // @ts-ignore - development-only module
        const devAI = await import("./modules/developmentAI.mjs");
        plugin.ResearchNavigation.aiSession = devAI.createDevelopmentAI(env);
      }
    } catch {
      ztoolkit.log("[ZoTracer] Invalid development AI settings");
    }
  }
  plugin.HttpClient = HttpClient;
  if (Zotero.closing || storageStopped) return;
  registry = createRegistry(createRegistryPlatform());
  plugin.Registry = registry;
  const community = registry;
  plugin.Tools = new ToolInventory(undefined, {
    snapshot: community.snapshot,
    onChange: community.onChange,
    refresh: (trigger) => community.refresh(trigger, "catalog"),
  });
  // Opt in to one reviewed (source ID, official URL) pair on this profile.
  // A changed endpoint needs a new choice. No preference is written on read.
  const prefix = config.prefsPrefix + ".dashboard.radarSupplement.";
  localAdapter = createLocalAdapter(community, createLocalFeedCache(), {
    get: (id) => Zotero.Prefs.get(prefix + id, true),
    set: (id, url) => Zotero.Prefs.set(prefix + id, url, true),
  });
  plugin.JournalSources = createJournalSources(registry, {
    adapter: localAdapter,
    selectedFeedIds: () => dbManager.radar.selectedFeedIds(),
    stopped: () => storageStopped,
    recommendations: dbManager.journalRecommendations,
  });
  plugin.JournalSubscriptions = createJournalSubscriptions(registry, {
    stopped: () => storageStopped,
    selectedFeedIds: () => dbManager.radar.selectedFeedIds(),
  });
  // Windows read the same initialization promise. Profile I/O never delays startup.
  void registry.start().catch(() => diagnostics.record("registry.failed"));
  const updater = new PluginUpdater({
    get manager() {
      return ChromeUtils.importESModule(
        "resource://gre/modules/AddonManager.sys.mjs",
      ).AddonManager;
    },
    addonID: config.addonID,
    getPref: (key) => Zotero.Prefs.get(key, true),
    setPref: (key, value) => Zotero.Prefs.set(key, value, true),
  });
  plugin.Updater = updater;
  let updateStatus = "";
  updater.subscribe((state) => {
    if (state.status !== updateStatus)
      diagnostics.record("update." + state.status);
    updateStatus = state.status;
  });

  registerActivityNotifier();
  ResearchNavigation.getInstance().start();
  await Promise.all(
    Zotero.getMainWindows().map((win) => onMainWindowLoad(win)),
  );
  // Updates follow activity, not just startup: a milestone reached mid-session
  // or a week that ends while Zotero stays open still produces its message.
  updateScheduler = startUpdateScheduler({
    run: (request) => dbManager.runUpdateChecks(request),
    subscribe: (listener) => ActivityLog.onChange(listener),
  });
  updateScheduler.flush();
  dbManager.radar?.start();
  void dbManager.startHistoryBackfill().catch((error) => {
    diagnostics.record("history.failed", { code: (error as any)?.result });
    ztoolkit.log("[ZoTracer] Added history recovery failed", error);
  });
  void dbManager.startCharteroImport().catch((error) => {
    diagnostics.record("chartero.failed", { code: (error as any)?.result });
    ztoolkit.log("[ZoTracer] Chartero history import failed", error);
  });
  void ActivityLog.synchronize().catch((error) => {
    diagnostics.record("metadata.failed", { code: (error as any)?.result });
    ztoolkit.log(
      "[ZoTracer] Background metadata synchronization failed",
      error,
    );
  });
}

async function onMainWindowLoad(win: Window): Promise<void> {
  if (storageStopped) return;
  try {
    // Create ztoolkit for every window
    addon.data.ztoolkit = createZToolkit();

    // Register the title-bar activity pill and the collection-tree action.
    await Promise.all([
      UIManager.getInstance().registerStatusWidget(win),
      UIManager.getInstance().registerReadingHistory(win),
    ]);

    const updater = (Zotero as any).ZoTracer?.Updater as
      | PluginUpdater
      | undefined;
    if (!win.closed && updater?.takeDashboardRestore(version)) {
      await UIManager.getInstance().openActivityLogWindow(win);
    }
  } catch (error) {
    ztoolkit.log("[ZoTracer] Error in onMainWindowLoad:", error);
  }
}

async function onMainWindowUnload(win: Window): Promise<void> {
  await UIManager.getInstance().unregisterUI(win);
}

async function onShutdown(): Promise<void> {
  // Cleanup database
  await stopStorage();

  // Cleanup UI
  await UIManager.getInstance().unregisterUI();

  // Unregister all
  ztoolkit.unregisterAll();

  // Remove addon object
  addon.data.alive = false;
  Reflect.deleteProperty(Zotero, addon.data.config.addonInstance);
}

async function onNotify(
  event: string,
  type: ActivityType,
  ids: Array<string | number>,
  extraData?: { [key: string]: any },
) {
  try {
    await ActivityLog.logActivity({ event, ids, type, extraData });
  } catch (error) {
    ztoolkit.log("[ZoTracer] Error in activity notification:", { error });
  }
}

type NotifierType =
  | "item"
  | "file"
  | "tab"
  | "collection"
  | "search"
  | "share"
  | "share-items"
  | "tag"
  | "group"
  | "relation"
  | "feed"
  | "feedItem";

type Notify = (
  event: string,
  type: string,
  ids: (string | number)[],
  extraData: any,
) => void;

function registerActivityNotifier() {
  const callback = {
    notify(
      event: string,
      type: string,
      ids: (string | number)[],
      extraData: any,
    ) {
      if (!addon?.data.alive) {
        if (notifierID) Zotero.Notifier.unregisterObserver(notifierID);
        return;
      }
      DatabaseManager.getInstance().journalRecommendations.libraryChanged(
        event,
        type,
        ids,
      );
      // Only call onNotify for supported activity types
      if (
        type === "item" ||
        type === "file" ||
        type === "tab" ||
        type === "item-tag" ||
        type === "collection-item"
      ) {
        return onNotify(event, type as ActivityType, ids, extraData);
      }
    },
  };

  notifierID = Zotero.Notifier.registerObserver(callback, [
    "item",
    "file",
    "tab",
    "item-tag",
    "collection-item",
    "collection",
  ]);
}

function registerPrefs() {
  Zotero.PreferencePanes.register({
    pluginID: addon.data.config.addonID,
    src: rootURI + "content/preferences.xhtml",
    label: getString("prefs-title"),
    image: `chrome://${addon.data.config.addonRef}/content/icons/zotracer-mark.svg`,
  });
}

async function onPrefsEvent(type: string, data: { [key: string]: any }) {
  switch (type) {
    case "load":
      registerPrefsScripts(data.window);
      break;
    default:
      return;
  }
}

function onShortcuts(action: string) {
  // Handle shortcuts
}

function onDialogEvents(type: string) {
  // Handle dialog events
}

// Export all hooks
export default {
  onStartup,
  onShutdown,
  onMainWindowLoad,
  onMainWindowUnload,
  onPrefsEvent,
  onNotify,
  onShortcuts,
  onDialogEvents,
};
