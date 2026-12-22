export function validPort(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= 65535
  );
}

/** The listening port can differ from the profile preference in a dev instance. */
export function listeningPort(): number | undefined {
  try {
    const port = (Zotero.Server as typeof Zotero.Server & { port?: number })
      ?.port;
    if (validPort(port)) return port;
  } catch {
    // Zotero.Server.port throws before initialization and after shutdown.
  }
}

export function mcpPort(): number {
  const actual = listeningPort();
  if (actual) return actual;
  const configured = Zotero.Prefs.get("httpServer.port");
  return validPort(configured) ? configured : 23119;
}
