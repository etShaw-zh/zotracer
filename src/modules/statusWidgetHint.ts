import { installAnchoredHint, type AnchoredHintOptions } from "./anchoredHint";

export const STATUS_HINT_SEEN_PREF =
  "extensions.zotero.zotracer.statusWidgetHint.seenVersion";
export const STATUS_HINT_DISABLED_PREF =
  "extensions.zotero.zotracer.statusWidgetHint.disabled";

type StatusHintOptions = Omit<
  AnchoredHintOptions,
  "panelId" | "seenPref" | "disabledPref" | "target" | "offset"
>;

export function statusWidgetHintEligible(
  version: string,
  getPref: (key: string) => unknown,
): boolean {
  return Boolean(
    version &&
      getPref(STATUS_HINT_DISABLED_PREF) !== true &&
      getPref(STATUS_HINT_SEEN_PREF) !== version,
  );
}

/** One-time guidance anchored to the title-bar activity pill. */
export function installStatusWidgetHint(
  options: StatusHintOptions,
): () => void {
  return installAnchoredHint({
    ...options,
    panelId: "zotracer-status-hint",
    seenPref: STATUS_HINT_SEEN_PREF,
    disabledPref: STATUS_HINT_DISABLED_PREF,
    target: () =>
      options.container.querySelector<HTMLElement>(
        "#zotracer-status-widget .zotracer-status-button",
      ),
    offset: (target, container) => {
      const targetRect = target.getBoundingClientRect();
      const bounds = container.getBoundingClientRect();
      return {
        x: Math.max(8, Math.round(targetRect.right - bounds.left - 320)),
        y: Math.round(targetRect.bottom - bounds.top + 8),
      };
    },
  });
}
