import { createHash } from "node:crypto";
import { renderFeed } from "./render.mjs";

// Zotero looks up GUIDs across all subscriptions. Keep an independent
// namespace even if an official and an adapted feed coexist.
export function normalizeFeed(source, input) {
  return renderFeed(
    source,
    input,
    (original) =>
      "urn:zotracer:" +
      source.sourceId +
      ":" +
      createHash("sha256").update(original).digest("hex"),
  );
}
