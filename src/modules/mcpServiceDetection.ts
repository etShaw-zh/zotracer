import type { MCP_SERVICES } from "./db/mcp";
import type { ConnectorFiles } from "./mcpFiles";
import { inspectPythonServices } from "./mcpPythonServices";

type Installation = "installed" | "disabled" | "undetected" | "unknown";
type Installations = Record<(typeof MCP_SERVICES)[number], Installation>;

// Only query specific add-ons in this Zotero instance. A shared /mcp path,
// an agent setting or a past delivery cannot identify the installed service.
async function addOn(id: string, route?: string): Promise<Installation> {
  let missing: Installation = "undetected";
  try {
    const { AddonManager } = ChromeUtils.importESModule(
      "resource://gre/modules/AddonManager.sys.mjs",
    );
    const addon = await AddonManager.getAddonByID(id);
    if (addon) {
      if (addon.id !== id) return "unknown";
      if (addon.userDisabled || addon.appDisabled || addon.isActive === false)
        return "disabled";
      if (addon.isActive === true) return "installed";
      missing = "unknown";
    }
  } catch {
    missing = "unknown";
  }
  // A registered dedicated endpoint also identifies a loaded extension.
  // Never instantiate the handler or make an HTTP request.
  const routes = Zotero.Server?.Endpoints;
  if (
    route &&
    routes &&
    Object.hasOwn(routes, route) &&
    typeof routes[route] === "function"
  )
    return "installed";
  return missing;
}

export async function inspectServiceInstallations(
  files: () => ConnectorFiles,
): Promise<Installations> {
  const [beaver, cookjohn, zotseek, python] = await Promise.all([
    addOn("beaver@jlegewie.com", "/beaver/mcp"),
    addOn("zotero-mcp-plugin@autoagent.my"),
    addOn("zotseek@zotero.org", "/zotseek/mcp"),
    Promise.resolve()
      .then(() => inspectPythonServices(files()))
      .catch(() => ({ "54yyyu": "unknown", kujenga: "unknown" }) as const),
  ]);
  return { beaver, cookjohn, zotseek, ...python };
}
