const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const ts = require("typescript");
function loadTS(file, globals = {}, cache = new Map()) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  cache.set(file, exports);
  const context = {
    exports,
    console,
    setTimeout,
    clearTimeout,
    Zotero: { Utilities: { Internal: { md5: hash } } },
    ztoolkit: { log() {} },
    ...globals,
    require(name) {
      if (globals.__imports && name in globals.__imports)
        return globals.__imports[name];
      if (name.startsWith(".")) {
        const target = path.resolve(path.dirname(file), name);
        if (fs.existsSync(target + ".ts"))
          return loadTS(target + ".ts", globals, cache);
        if (fs.existsSync(target) && target.endsWith(".mjs"))
          return loadModule(target, globals, cache);
      }
      return require(name);
    },
  };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    }).outputText,
    context,
    { filename: file },
  );
  return exports;
}
function loadModule(file, globals, cache) {
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  cache.set(file, exports);
  const context = { exports, console, ...globals };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    }).outputText,
    context,
    { filename: file },
  );
  return exports;
}
function hash(s) {
  return createHash("sha256").update(s).digest("hex");
}
class Connection {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.backups = 0;
    this.backupOK = true;
  }
  async queryAsync(sql, params = []) {
    const statement = this.sqlite.prepare(sql);
    const token = sql.match(/^[^a-z]*[^ ]+/i)?.[0].toLowerCase();
    if (statement.columns().length && !["select", "pragma"].includes(token)) {
      statement.all(...params);
      return undefined;
    }
    return statement.columns().length
      ? statement.all(...params)
      : (statement.run(...params), []);
  }
  async executeTransaction(fn) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const result = await fn();
      this.sqlite.exec("COMMIT");
      return result;
    } catch (e) {
      this.sqlite.exec("ROLLBACK");
      throw e;
    }
  }
  async backupDatabase() {
    this.backups++;
    return this.backupOK;
  }
  async closeDatabase() {
    this.sqlite.close();
  }
}
module.exports = { loadTS, Connection, hash };
