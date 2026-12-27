// Keep platform I/O behind an injectable boundary. Detection only probes known
// paths. Configuration writes are conditional on the exact snapshot we read.
export interface ConnectorFiles {
  home: string;
  root: string;
  profile: string;
  win: boolean;
  mac: boolean;
  env(name: string): string;
  join(...parts: string[]): string;
  exists(path: string): Promise<boolean>;
  childNames?(path: string): Promise<string[]>;
  removeEmptyDirectory?(path: string): Promise<void>;
  executable?(path: string): Promise<boolean>;
  read(path: string): Promise<string | undefined>;
  write(
    path: string,
    value: string | undefined,
    expected: string | undefined,
  ): Promise<void>;
  script(name?: "mcp-activity.cjs" | "kujenga-mcp.py"): Promise<string>;
  nodeVersions?(): Promise<string[]>;
}

export function localConnectorFiles(): ConnectorFiles {
  const win = Zotero.getMainWindow() as any;
  const paths: typeof PathUtils = win.PathUtils;
  const io: typeof IOUtils = win.IOUtils;
  const directories = (Components.classes as any)[
    "@mozilla.org/file/directory_service;1"
  ].getService(Components.interfaces.nsIProperties);
  const environment = (Components.classes as any)[
    "@mozilla.org/process/environment;1"
  ].getService(Components.interfaces.nsIEnvironment);
  const directory = (key: string) =>
    directories.get(key, Components.interfaces.nsIFile).path;
  const home = directory("Home");
  const profile = directory("ProfD");
  const root = paths.join(profile, "zotracer-mcp");
  const exists = (path: string) => io.exists(path);
  const check = (path: string) => {
    // Avoid replacing symlinked dotfiles, e.g. settings managed by a dotfile tool.
    const file = Zotero.File.pathToFile(path);
    if (file.exists() && file.isSymlink())
      throw new Error("Linked configuration");
  };
  async function read(path: string) {
    if (!(await exists(path))) return undefined;
    check(path);
    const info = await io.stat(path);
    if (info.type !== "regular" || (info.size ?? 0) > 4 * 1024 * 1024)
      throw new Error("Unsupported configuration");
    return io.readUTF8(path);
  }
  return {
    home,
    profile,
    root,
    win: !!Zotero.isWin,
    mac: !!Zotero.isMac,
    env: (key) => environment.get(key) || "",
    join: (...parts) => paths.join(...parts),
    exists,
    async childNames(path) {
      check(path);
      if (!(await exists(path))) return [];
      return (await io.getChildren(path)).map((child) => paths.filename(child));
    },
    async removeEmptyDirectory(path) {
      // nsIFile.remove(false) refuses a directory containing any files.
      const file = Zotero.File.pathToFile(path);
      if (file.exists() && !file.isSymlink() && file.isDirectory())
        file.remove(false);
    },
    read,
    async executable(path) {
      if (!(await exists(path))) return false;
      const file = Zotero.File.pathToFile(path);
      return file.isFile() && (Zotero.isWin || file.isExecutable());
    },
    async nodeVersions() {
      if (Zotero.isWin) return [];
      const nvm = paths.join(home, ".nvm", "versions", "node");
      if (!(await exists(nvm))) return [];
      const versions = (await io.getChildren(nvm))
        .filter((p) => /^v[0-9]+[.][0-9]+[.][0-9]+$/.test(paths.filename(p)))
        .sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
      return versions.slice(0, 8).map((v) => paths.join(v, "bin", "node"));
    },
    script: (name = "mcp-activity.cjs") =>
      Zotero.File.getContentsFromURLAsync("chrome://zotracer/content/" + name),
    async write(path, value, expected) {
      const parent = paths.parent(path);
      if (!parent) throw new Error("Missing parent directory");
      check(parent);
      if ((await read(path)) !== expected)
        throw new Error("Configuration changed");
      if (value === undefined) {
        if (expected !== undefined) await io.remove(path);
        return;
      }
      await io.makeDirectory(parent, {
        createAncestors: true,
        ignoreExisting: true,
        permissions: 0o700,
      });
      check(parent);
      if (parent === root && !Zotero.isWin)
        await io.setPermissions(root, 0o700);
      // The file is private before the first byte is written, including for
      // client settings that already contain unrelated secrets.
      const temp = await io.createUniqueFile(
        parent,
        ".zotracer-settings",
        0o600,
      );
      try {
        await io.writeUTF8(temp, value, { mode: "overwrite" });
        if ((await read(path)) !== expected)
          throw new Error("Configuration changed");
        await io.move(temp, path, { noOverwrite: expected === undefined });
      } finally {
        await io.remove(temp, { ignoreAbsent: true }).catch(() => {});
      }
    },
  };
}
