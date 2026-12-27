import type { ConnectorFiles } from "./mcpFiles";

const packages = { "54yyyu": "zotero-mcp-server", kujenga: "zotero-mcp" };
type Service = keyof typeof packages;
type State = "installed" | "undetected" | "unknown";

// Both projects expose zotero-mcp and import zotero_mcp. Require the
// distribution's own metadata in the same environment as both entry points.
export async function inspectPythonServices(
  f: ConnectorFiles,
): Promise<Record<Service, State>> {
  const { join, home, win, mac } = f;
  const roots = win
    ? [
        ["AppData", "Roaming", "uv", "tools"],
        ["pipx", "venvs"],
        ["AppData", "Local", "pipx", "pipx", "venvs"],
      ]
    : [
        [".local", "share", "uv", "tools"],
        [".local", "share", "pipx", "venvs"],
        [".local", "pipx", "venvs"],
      ];
  if (mac) roots.push(["Library", "Application Support", "pipx", "venvs"]);

  async function children(path: string, match: RegExp) {
    f.checkPath?.(path);
    if (!(await f.exists(path))) return [];
    if (!f.childNames) throw new Error("Directory inspection unavailable");
    return (await f.childNames(path))
      .filter((name) => match.test(name))
      .slice(0, 12);
  }
  async function installed(service: Service): Promise<State> {
    const pkg = packages[service];
    const dist = new RegExp(
      "^" + pkg.replaceAll("-", "_") + "-[0-9][a-z0-9.+!_]*\\.dist-info$",
      "i",
    );
    let failed = false;
    async function probe(run: () => Promise<boolean>) {
      try {
        return await run();
      } catch {
        failed = true;
        return false;
      }
    }
    async function distribution(site: string) {
      const module = join(site, "zotero_mcp", "__init__.py");
      f.checkPath?.(module);
      if (!(await f.exists(module))) return false;
      for (const entry of await children(site, dist)) {
        if (
          await probe(async () => {
            const metadata = join(site, entry, "METADATA");
            f.checkPath?.(metadata);
            const headers = (await f.read(metadata))?.split(/\r?\n\r?\n/, 1)[0];
            const name = headers?.match(/^Name:[ \t]*([^\r\n]+)/im)?.[1].trim();
            return name?.toLowerCase().replace(/[-_.]+/g, "-") === pkg;
          })
        )
          return true;
      }
      return false;
    }

    async function environment(prefix: string, user = false) {
      const lib = join(prefix, "lib");
      const sites = win
        ? [user ? prefix : join(prefix, "Lib")]
        : mac && user
          ? [join(lib, "python")]
          : (await children(lib, /^python3\.\d{1,2}t?$/)).map((v) =>
              join(lib, v),
            );
      for (const dir of sites) {
        if (!(await probe(() => distribution(join(dir, "site-packages")))))
          continue;
        // A pipx or uv link in ~/.local/bin can belong to the other package.
        // Check it only when this site contains the requested distribution.
        const launcher = win
          ? join(prefix, "Scripts", "zotero-mcp.exe")
          : join(prefix, "bin", "zotero-mcp");
        f.checkPath?.(launcher);
        if (f.executable) return f.executable(launcher);
        if (await f.exists(launcher)) throw new Error("Cannot verify launcher");
      }
      return false;
    }

    const prefixes = roots.map((parts) => join(home, ...parts, pkg));
    if (service === "kujenga")
      prefixes.push(join(f.profile, "kujenga-mcp", "venv"));
    if (!win) prefixes.push(join(home, ".local"));
    for (const prefix of prefixes)
      if (await probe(() => environment(prefix))) return "installed";

    if (win || mac) {
      const parent = win
        ? join(home, "AppData", "Roaming", "Python")
        : join(home, "Library", "Python");
      if (
        await probe(async () => {
          for (const version of await children(
            parent,
            win ? /^Python3\d{1,2}t?$/i : /^3\.\d{1,2}t?$/,
          ))
            if (await probe(() => environment(join(parent, version), true)))
              return true;
          return false;
        })
      )
        return "installed";
    }
    return failed ? "unknown" : "undetected";
  }
  const [server, kujenga] = await Promise.all([
    installed("54yyyu"),
    installed("kujenga"),
  ]);
  return { "54yyyu": server, kujenga };
}
