// Maintainer-only rebuild with Zig 0.13.0. The XPI ships the compiled module,
// so normal npm builds and video exports require neither Zig nor a download.
// Pass a directory of cached headers to run this script entirely offline.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const zig = process.env.ZIG || "zig";
const version = execFileSync(zig, ["version"], { encoding: "utf8" }).trim();
if (version !== "0.13.0")
  throw new Error("Rebuild the recap encoder with Zig 0.13.0");
const inputs = [
  {
    // https://github.com/lieff/minih264 (CC0-1.0)
    repo: "minih264",
    file: "minih264e.h",
    rev: "5d2b0058143ae225a7eb9664bba1f7324ab4a098",
    sha256: "2e1741fd7eebd067d44410d089f7616f7283766fe79304d202a6ee94a4f7d365",
  },
  {
    // https://github.com/lieff/minimp4 (CC0-1.0)
    repo: "minimp4",
    file: "minimp4.h",
    rev: "06f20cb7a5bb6efd3899eb7e1ff920782cb98392",
    sha256: "e627cd11f72760bfe68f80a2c314afb3014496464c30a72e40db731f8f388691",
  },
];
const temp = mkdtempSync(join(tmpdir(), "zt-recap-codec-"));
try {
  for (const { repo, file, rev, sha256 } of inputs) {
    const bytes = process.argv[2]
      ? readFileSync(join(process.argv[2], file))
      : new Uint8Array(
          await (
            await fetch(
              `https://raw.githubusercontent.com/lieff/${repo}/${rev}/${file}`,
            )
          ).arrayBuffer(),
        );
    if (createHash("sha256").update(bytes).digest("hex") !== sha256)
      throw new Error("Unexpected header contents: " + file);
    writeFileSync(join(temp, file), bytes);
  }
  const out = join(temp, "recap-encoder.wasm");
  execFileSync(
    zig,
    [
      "cc",
      "-target",
      "wasm32-wasi",
      "-mexec-model=reactor",
      "-O3",
      "-DNDEBUG",
      "-fwrapv",
      "-fno-strict-aliasing",
      "-Wl,--strip-all",
      "-I",
      temp,
      join(root, "scripts/recap-encoder.c"),
      "-o",
      out,
    ],
    { stdio: "inherit" },
  );
  const bytes = readFileSync(out);
  const module = new WebAssembly.Module(bytes);
  for (const { module: namespace, name } of WebAssembly.Module.imports(
    module,
  )) {
    if (namespace !== "wasi_snapshot_preview1" || name !== "random_get")
      throw new Error("Unexpected WASM import: " + name);
  }
  writeFileSync(join(root, "addon/content/lib/recap-encoder.wasm"), bytes);
  console.log("Built recap-encoder.wasm", bytes.length, "bytes");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
