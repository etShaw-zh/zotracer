import { installAnchoredHint, type AnchoredHintOptions } from "./anchoredHint";

export const HINT_SEEN_PREF =
  "extensions.zotero.zotracer.readingHistoryHint.seenVersion";
export const HINT_DISABLED_PREF =
  "extensions.zotero.zotracer.readingHistoryHint.disabled";

type HintOptions = Omit<
  AnchoredHintOptions,
  "panelId" | "seenPref" | "disabledPref" | "target"
>;

/** Install/update guidance for the virtualized Reading History action. */
export function installReadingHistoryHint(options: HintOptions): () => void {
  return installAnchoredHint({
    ...options,
    panelId: "zotracer-reading-history-hint",
    seenPref: HINT_SEEN_PREF,
    disabledPref: HINT_DISABLED_PREF,
    target: () =>
      options.container.querySelector<HTMLElement>(".zotracer-history-action"),
  });
}
