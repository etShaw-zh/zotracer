import type { McpAgent } from "./db/mcp";
import { listeningPort, validPort } from "./mcpPort";

type Headers = Record<string, string>;
type Handler = {
  headers: Headers;
  pathname: string;
  response: {
    _connection: {
      port: number;
      _outgoingPort: number;
      transport: nsISocketTransport;
    };
  };
  _processEndpoint(...args: unknown[]): unknown;
};

// Private Zotero 11 dispatch hook. Other versions keep ordinary local tracking.
function handlerPrototype(): Handler | undefined {
  const server = Zotero.Server as typeof Zotero.Server & {
    RequestHandler?: { prototype: Handler };
  };
  if (!Zotero.isMac) return;
  try {
    const proto = server?.RequestHandler?.prototype;
    if (!proto) return;
    const method = Object.getOwnPropertyDescriptor(proto, "_processEndpoint");
    if (method?.writable && typeof method.value === "function") return proto;
  } catch {
    // Access to a private prototype can disappear on an upgrade.
  }
}

export function curlSupported() {
  return !!handlerPrototype();
}

type Child = {
  stdout: { readString(): Promise<string> };
  wait(): Promise<{ exitCode: number }>;
  kill(timeout: number): Promise<unknown>;
};

const loopback = (addr: string) =>
  addr === "127.0.0.1" || addr === "::ffff:127.0.0.1";

// nettop's CSV groups sockets under a process row. Only the exact
// established client → server pair on this live connection is evidence.
function curlPid(output: string, client: number, server: number) {
  const socket = "tcp4 127.0.0.1:" + client + "<->127.0.0.1:" + server;
  let current: string | undefined;
  let found: string | undefined;
  for (const line of output.split(/\r?\n/)) {
    const [name, state] = line.split(",");
    if (!name.startsWith("tcp")) {
      current = /^curl\.([1-9]\d{0,8})$/.exec(name)?.[1];
    } else if (name === socket && state === "Established") {
      if (!current || found) return;
      found = current;
    }
  }
  return found;
}

type Run = (command: string, args: string[]) => Promise<string>;

async function identify(
  run: Run,
  client: number,
  server: number,
): Promise<McpAgent | undefined> {
  const sockets = await run("/usr/bin/nettop", [
    "-n",
    "-m",
    "tcp",
    "-t",
    "loopback",
    "-p",
    "curl",
    "-L",
    "1",
    "-J",
    "state",
  ]);
  const clientPid = curlPid(sockets, client, server);
  if (!clientPid) return;
  let pid = clientPid;
  // Only cross shell launchers. An IDE, terminal or generic Node/Python
  // process could be running arbitrary user commands, including nested tools.
  for (let depth = 0; pid !== "1" && depth < 5; depth++) {
    const row = await run("/bin/ps", ["-ww", "-p", pid, "-o", "ppid=,comm="]);
    const match = /^([1-9]\d{0,8})\s+([^\r\n]+)$/.exec(row.trim());
    if (!match) return;
    const [, parent, program] = match;
    const executable = program.split("/").pop();
    if (depth === 0) {
      if (executable !== "curl" || pid === parent) return;
      pid = parent;
      continue;
    }
    if (executable === "codex") return "codex";
    if (
      executable === "claude" ||
      /\/claude\/versions\/\d+\.\d+\.\d+$/.test(program)
    )
      return "claude-code";
    if (executable === "deepseek-harness") return "deepseek-harness";
    // Desktop runs its shell host with the app's own executable. Require
    // the matching parent app too, and exclude interactive terminal calls.
    if (
      program.startsWith("/") &&
      program.endsWith("/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness")
    ) {
      if (parent === "1" || parent === pid || parent === clientPid) return;
      const owner = await run("/bin/ps", ["-ww", "-p", parent, "-o", "comm="]);
      if (owner.trim() !== program) return;
      const tty = await run("/bin/ps", ["-p", clientPid, "-o", "tty="]);
      if (tty.trim() === "??") return "deepseek-harness";
      return;
    }
    if (!/^(?:ba|da|z|k|fi)?sh$/.test(executable || "") || pid === parent)
      return;
    pid = parent;
  }
}

export class CurlAttribution {
  private restore?: () => void;
  private pending = new Set<() => void>();
  private connections = new WeakMap<Headers, Handler>();

  start() {
    if (this.restore) return true;
    const proto = handlerPrototype();
    if (!proto) return false;
    const original = proto._processEndpoint;
    const connections = this.connections;
    let active = true;
    function dispatch(this: Handler, ...args: unknown[]) {
      try {
        // RequestHandler passes this exact headers object to endpoint.init.
        // Do not change the headers or pair requests by arrival time.
        if (
          active &&
          this.pathname?.startsWith("/api/") &&
          /^curl\/\d[\d.]*$/i.test(this.headers["user-agent"]) &&
          !("x-zotracer-agent" in this.headers)
        ) {
          connections.set(this.headers, this);
        }
      } catch {
        // A new server shape cannot interfere with request dispatch.
      }
      return original.apply(this, args);
    }
    try {
      proto._processEndpoint = dispatch;
    } catch {
      return false;
    }
    this.restore = () => {
      active = false;
      try {
        if (proto._processEndpoint === dispatch)
          proto._processEndpoint = original;
      } catch {
        // Another plugin may have locked the hook. Leave it inert.
      }
    };
    return true;
  }

  stop() {
    this.restore?.();
    this.restore = undefined;
    this.connections = new WeakMap();
    for (const cancel of this.pending) cancel();
  }

  // Called only after local activity's normal endpoint and skip filters.
  lookup(headers: Headers) {
    const handler = this.connections.get(headers);
    if (!handler) return;
    this.connections.delete(headers);
    if (this.pending.size >= 4) return;
    const connection = handler.response._connection;
    const peer = connection.transport.getScriptablePeerAddr();
    const local = connection.transport.getScriptableSelfAddr();
    if (
      !validPort(peer.port) ||
      !validPort(local.port) ||
      !loopback(peer.address) ||
      !loopback(local.address) ||
      connection._outgoingPort !== peer.port ||
      connection.port !== local.port ||
      listeningPort() !== local.port
    )
      return;
    // An endpoint can finish long after the process match. Discard it if
    // discovery was restarted or Zotero changed listeners in the meantime.
    const connections = this.connections;
    const server = local.port;
    return {
      probe: this.probe(peer.port, server),
      current: () =>
        this.connections === connections && listeningPort() === server,
    };
  }

  private probe(client: number, server: number) {
    return new Promise<McpAgent | undefined>((resolve) => {
      let child: Child | undefined;
      const cancel = () => finish(undefined);
      const finish = (agent?: McpAgent) => {
        if (!this.pending.delete(cancel)) return;
        clearTimeout(timer);
        resolve(agent);
        void child?.kill(0).catch(() => {});
      };
      // Keep the exact socket live for a bounded interval, even on fast reads.
      const timer = setTimeout(cancel, 120);
      this.pending.add(cancel);
      const run: Run = async (command, args) => {
        if (!this.pending.has(cancel)) throw new Error("Cancelled");
        const { Subprocess } = ChromeUtils.importESModule(
          "resource://gre/modules/Subprocess.sys.mjs",
        );
        child = await Subprocess.call({
          command,
          arguments: args,
          environment: { LC_ALL: "C" },
        });
        if (!child) throw new Error("No subprocess");
        if (!this.pending.has(cancel)) {
          await child.kill(0);
          throw new Error("Cancelled");
        }
        let output = "";
        for (;;) {
          const chunk = await child.stdout.readString();
          if (!chunk) break;
          output += chunk;
          if (output.length > 8192) throw new Error("Unexpected output");
        }
        const status = await child.wait();
        child = undefined;
        return status.exitCode === 0 ? output : "";
      };
      void identify(run, client, server).then(finish, cancel);
    });
  }
}
