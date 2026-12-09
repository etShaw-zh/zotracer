import { config, version } from "../../package.json";
import { getString } from "../utils/locale";
import { installReadingHistoryEntry } from "./readingHistoryEntry";
import { installReadingHistoryHint } from "./readingHistoryHint";

const LANGUAGE_PREF = "extensions.zotero.zotracer.dashboard.language";
// Mirrors addon.ftl for the collection-tree entry and its guidance. The dashboard can
// override the interface language, and this entry has to follow it; Fluent
// here always resolves through the Zotero locale.
const LANGUAGE_OVERRIDES: Record<string, Record<string, string>> = {
  "en-US": {
    "reading-history-hint-title": "Your research dashboard starts here",
    "reading-history-hint-description":
      "Open Reading History to view your reading, annotations and notes in the ZoTracer dashboard.",
    "reading-history-hint-open": "Open dashboard",
    "reading-history-hint-dismiss": "Got it",
    "reading-history-hint-never": "Don't show again",
    "reading-history-label": "Reading History",
    "reading-history-tooltip": "Open ZoTracer reading history",
  },
  "zh-CN": {
    "reading-history-hint-title": "从这里打开研究面板",
    "reading-history-hint-description":
      "点击「阅读历史」，即可在 ZoTracer 研究面板中查看阅读、批注与笔记记录。",
    "reading-history-hint-open": "打开研究面板",
    "reading-history-hint-dismiss": "知道了",
    "reading-history-hint-never": "不再显示",
    "reading-history-label": "阅读历史",
    "reading-history-tooltip": "打开 ZoTracer 阅读历史",
  },
};

/**
 * Resolve a Fluent message, falling back to English when the catalog is not
 * loaded yet or the message is missing. getString returns the prefixed id in
 * both cases, which must never reach the collection tree.
 */
function localizedString(id: string, fallback: string): string {
  try {
    const language = Zotero.Prefs.get(LANGUAGE_PREF, true);
    if (language === "en-US" || language === "zh-CN") {
      const override = LANGUAGE_OVERRIDES[language][id];
      if (override) return override;
    }
  } catch {
    /* preferences may be unavailable */
  }
  try {
    const value = getString(id);
    return value && !value.startsWith(`${config.addonRef}-`) ? value : fallback;
  } catch {
    return fallback;
  }
}

type WindowBinding = {
  cancelled: boolean;
  ready: Promise<void>;
  cancel: () => void;
  dispose?: () => void;
  timer?: number;
  wake?: () => void;
  onUnload: () => void;
};

export class UIManager {
  private static instance: UIManager;
  private windows = new Map<Window, WindowBinding>();
  private dashboard: Window | null = null;
  private hintWindow: { owner: Window | null } = { owner: null };

  private constructor() {}
  public static getInstance(): UIManager {
    return (this.instance ||= new UIManager());
  }

  public registerReadingHistory(win: Window): Promise<void> {
    const existing = this.windows.get(win);
    if (existing) return existing.ready;
    let cancel!: () => void;
    const cancelled = new Promise<void>((resolve) => {
      cancel = resolve;
    });
    const binding: WindowBinding = {
      cancelled: false,
      ready: Promise.resolve(),
      cancel,
      onUnload: () => {
        void this.unregisterUI(win);
      },
    };
    this.windows.set(win, binding);
    win.addEventListener("unload", binding.onUnload, { once: true });
    win.document.getElementById("ZoTracer-button")?.remove();
    binding.ready = (async () => {
      for (
        let attempt = 0;
        attempt < 100 && !binding.cancelled && !win.closed;
        attempt++
      ) {
        const view = (win as any).ZoteroPane?.collectionsView;
        if (view?.tree || view?.waitForLoad) {
          if (view.waitForLoad)
            await Promise.race([view.waitForLoad(), cancelled]);
          if (binding.cancelled || win.closed) return;
          const container = win.document.getElementById(
            "zotero-collections-tree",
          );
          if (!container)
            throw new Error("Zotero collection tree container unavailable");
          binding.dispose = installReadingHistoryEntry({
            view,
            document: win.document,
            container,
            userLibraryID: Zotero.Libraries.userLibraryID,
            Row: (Zotero as any).CollectionTreeRow,
            label: localizedString("reading-history-label", "Reading History"),
            tooltip: localizedString(
              "reading-history-tooltip",
              "Open ZoTracer reading history",
            ),
            open: () => {
              void this.openActivityLogWindow(win);
            },
            styleURL: `chrome://${config.addonRef}/content/readingHistory.css`,
          });
          const disposeEntry = binding.dispose;
          try {
            const disposeHint = installReadingHistoryHint({
              win,
              container,
              version,
              shared: this.hintWindow,
              getPref: (key) => Zotero.Prefs.get(key, true),
              setPref: (key, value) => Zotero.Prefs.set(key, value, true),
              strings: {
                title: localizedString(
                  "reading-history-hint-title",
                  "Your research dashboard starts here",
                ),
                description: localizedString(
                  "reading-history-hint-description",
                  "Open Reading History to view your reading, annotations and notes in the ZoTracer dashboard.",
                ),
                open: localizedString(
                  "reading-history-hint-open",
                  "Open dashboard",
                ),
                dismiss: localizedString(
                  "reading-history-hint-dismiss",
                  "Got it",
                ),
                never: localizedString(
                  "reading-history-hint-never",
                  "Don't show again",
                ),
              },
              open: () => {
                void this.openActivityLogWindow(win);
              },
              onError: (error) =>
                ztoolkit.log("[ZoTracer] Entry guidance failed", error),
            });
            binding.dispose = () => {
              disposeHint();
              disposeEntry?.();
            };
          } catch (error) {
            ztoolkit.log("[ZoTracer] Unable to install entry guidance", error);
          }
          return;
        }
        await new Promise<void>((resolve) => {
          binding.wake = resolve;
          binding.timer = win.setTimeout(resolve, 100);
        });
        binding.timer = undefined;
        binding.wake = undefined;
      }
      if (!binding.cancelled && !win.closed)
        throw new Error("Zotero collection tree did not become ready");
    })().catch((error) =>
      ztoolkit.log(
        "[ZoTracer] Unable to register Reading History entry",
        error,
      ),
    );
    return binding.ready;
  }

  public async openActivityLogWindow(win: Window) {
    if (this.dashboard && !this.dashboard.closed) {
      this.dashboard.focus();
      return;
    }
    if (win.closed || !(Zotero as any).ZoTracer?.DatabaseManager) return;
    try {
      this.dashboard = win.open(
        `chrome://${config.addonRef}/content/activityLog.xhtml`,
        "ZoTracer-activity-log",
        "chrome,centerscreen,resizable",
      );
      this.dashboard?.focus();
      if (!this.dashboard)
        ztoolkit.log("[ZoTracer] Failed to open reading history window");
    } catch (error) {
      ztoolkit.log("[ZoTracer] Error opening reading history window", error);
    }
  }

  public async unregisterUI(win?: Window) {
    const bindings = win
      ? [[win, this.windows.get(win)] as const]
      : [...this.windows.entries()];
    for (const [target, binding] of bindings) {
      if (!binding) continue;
      binding.cancelled = true;
      binding.cancel();
      if (binding.timer !== undefined) target.clearTimeout(binding.timer);
      binding.wake?.();
      target.removeEventListener("unload", binding.onUnload);
      try {
        binding.dispose?.();
      } catch (error) {
        ztoolkit.log("[ZoTracer] Error removing Reading History entry", error);
      }
      this.windows.delete(target);
      await binding.ready;
    }
    if (!win) {
      if (this.dashboard && !this.dashboard.closed) this.dashboard.close();
      this.dashboard = null;
    }
  }
}
