// Keep platform I/O behind an injectable boundary. Detection only probes known
// paths. Configuration writes are conditional on the exact snapshot we read.
export const MAX_CONFIG_BYTES = 4 * 1024 * 1024;
export interface ConnectorFiles {
  home: string;
  root: string;
  profile: string;
  win: boolean;
  mac: boolean;
  env(name: string): string;
  join(...parts: string[]): string;
  parent(path: string): string | null;
  exists(path: string): Promise<boolean>;
  checkPath?(path: string): void;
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

// A profile or client folder can be nested inside a checkout. A worktree
// marker may be either a file or a directory. Never read its contents.
export async function checkPrivateDirectory(f: ConnectorFiles, dir: string) {
  f.checkPath?.(dir);
  let current = dir;
  for (;;) {
    if (await f.exists(f.join(current, ".git")))
      throw new Error("Project directory");
    const parent = f.parent(current);
    if (!parent || parent === current) break;
    current = parent;
  }
  f.checkPath?.(dir);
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
  function checkPath(path: string) {
    for (let file = Zotero.File.pathToFile(path); file; file = file.parent) {
      // A dangling symlink reports exists() === false. On a genuinely
      // absent path isSymlink() may instead throw.
      let linked;
      try {
        linked = file.isSymlink();
      } catch (error) {
        if (file.exists()) throw error;
        continue;
      }
      if (linked) throw new Error("Linked configuration");
    }
  }
  async function read(path: string) {
    if (!(await exists(path))) return undefined;
    checkPath(path);
    const info = await io.stat(path);
    if (info.type !== "regular" || (info.size ?? 0) > MAX_CONFIG_BYTES)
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
    parent: (path) => paths.parent(path),
    exists,
    checkPath,
    async childNames(path) {
      checkPath(path);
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
      checkPath(path);
      if ((await read(path)) !== expected)
        throw new Error("Configuration changed");
      checkPath(path);
      if (value === undefined) {
        if (expected !== undefined) await io.remove(path);
        return;
      }
      await io.makeDirectory(parent, {
        createAncestors: true,
        ignoreExisting: true,
        permissions: 0o700,
      });
      checkPath(parent);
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
        checkPath(temp);
        await io.writeUTF8(temp, value, { mode: "overwrite" });
        if ((await read(path)) !== expected)
          throw new Error("Configuration changed");
        checkPath(temp);
        checkPath(path);
        await io.move(temp, path, { noOverwrite: expected === undefined });
      } finally {
        checkPath(temp);
        await io.remove(temp, { ignoreAbsent: true }).catch(() => {});
      }
    },
  };
}
