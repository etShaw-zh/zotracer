// @ts-ignore - shared plain ESM data module, bundled into the plugin.
import { hasReleaseNotes } from "../dashboard/release-notes.mjs";

const LAST_RUN_PREF = "extensions.zotero.zotracer.whatsNew.lastRunVersion";
const SEEN_PREF = "extensions.zotero.zotracer.whatsNew.seenVersion";

export interface WhatsNewPrefs {
  getPref(key: string): unknown;
  setPref(key: string, value: string): void;
}

function defaultPrefs(): WhatsNewPrefs {
  return {
    getPref: (key) => Zotero.Prefs.get(key, true),
    setPref: (key, value) => Zotero.Prefs.set(key, value, true),
  };
}

/**
 * Seed the first run, or remember that this launch follows an upgrade.
 * The dashboard asks takeWhatsNew() once it is ready to show the notice.
 */
export function prepareWhatsNew(
  version: string,
  prefs: WhatsNewPrefs = defaultPrefs(),
  existingInstall = false,
): boolean {
  if (!version) return false;
  const last = String(prefs.getPref(LAST_RUN_PREF) || "");
  if (!last) {
    prefs.setPref(LAST_RUN_PREF, version);
    // The first release that ships this feature has no previous version
    // marker. If the database already has history, treat it as an upgrade
    // and let takeWhatsNew() show the notes once.
    if (!existingInstall) prefs.setPref(SEEN_PREF, version);
    return existingInstall && hasReleaseNotes(version);
  }
  if (last === version) return false;
  prefs.setPref(LAST_RUN_PREF, version);
  return (
    hasReleaseNotes(version) &&
    version.localeCompare(last, "en", { numeric: true }) > 0
  );
}

/**
 * True exactly once for an upgraded install that has notes for this version.
 * A fresh install is seeded by prepareWhatsNew and never sees the notice.
 */
export function takeWhatsNew(
  version: string,
  prefs: WhatsNewPrefs = defaultPrefs(),
): boolean {
  if (!version || !hasReleaseNotes(version)) return false;
  if (String(prefs.getPref(SEEN_PREF) || "") === version) return false;
  prefs.setPref(SEEN_PREF, version);
  return true;
}
