import { localConnectorFiles } from "../mcpFiles";
import type { InventoryFiles } from "./types";

export function inventoryFiles(base = localConnectorFiles()): InventoryFiles {
  const win = Zotero.getMainWindow();
  const io = win.IOUtils;
  const {
    home,
    win: windows,
    mac,
    env,
    join,
    exists,
    executable,
    nodeVersions,
  } = base;
  return {
    home,
    win: windows,
    mac,
    env,
    join,
    exists,
    executable,
    nodeVersions,
    async realPath(path) {
      if (!(await exists(path))) return path;
      const file = Zotero.File.pathToFile(path);
      file.normalize();
      return file.path;
    },
    async isDirectory(path) {
      return (await io.stat(path)).type === "directory";
    },
    async children(path) {
      if (!(await exists(path)) || (await io.stat(path)).type !== "directory")
        return [];
      return io.getChildren(path);
    },
    async read(path) {
      if (!/[\\/]SKILL\.md$/.test(path)) return base.read(path);
      if (!(await exists(path))) return;
      if (
        Zotero.File.pathToFile(path).isSymlink() ||
        (await io.stat(path)).type !== "regular"
      )
        throw new Error("Invalid skill file");
      // Read at most the front matter budget and one byte for truncation.
      const head = await io.read(path, { maxBytes: 16 * 1024 + 1 });
      return new win.TextDecoder("utf-8", { ignoreBOM: true }).decode(head);
    },
    async digest(value) {
      const bytes = new win.TextEncoder().encode(value);
      const result = await win.crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(result), (x) =>
        x.toString(16).padStart(2, "0"),
      ).join("");
    },
  };
}
