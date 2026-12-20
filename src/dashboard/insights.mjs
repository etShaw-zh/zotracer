/* global URL */
// Shared by model settings, annotation titles, and Literature Radar.
export function validateEndpoint(input) {
  if (typeof input !== "string" || input.length > 2000)
    throw new Error("Invalid endpoint.");
  let url;
  try {
    url = new URL(input.trim());
  } catch (_) {
    throw new Error("Invalid endpoint.");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !["https:", "http:"].includes(url.protocol)
  )
    throw new Error("Invalid endpoint.");
  if (
    url.protocol === "http:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    throw new Error("HTTP requires a loopback endpoint.");
  url.pathname = url.pathname.replace(/\/+$/, "");
  if (url.pathname === "/v1") url.pathname += "/chat/completions";
  if (!url.pathname.endsWith("/chat/completions"))
    throw new Error("Endpoint must end with /chat/completions.");
  return url.href;
}

export default { validateEndpoint };
