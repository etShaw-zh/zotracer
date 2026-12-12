/* global Cc, Ci */
export async function copyTextToClipboard(text, zotero, win) {
  if (win?.navigator?.clipboard?.writeText) {
    try {
      await win.navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to XPCOM / ztoolkit.
    }
  }
  const ztoolkitClip = zotero?.ZoTracer?.data?.ztoolkit?.Clipboard;
  if (ztoolkitClip) {
    new ztoolkitClip().addText(text, "text/unicode").copy();
    return true;
  }
  if (typeof Cc !== "undefined" && typeof Ci !== "undefined") {
    Cc["@mozilla.org/widget/clipboardhelper;1"]
      .getService(Ci.nsIClipboardHelper)
      .copyString(text);
    return true;
  }
  return false;
}
