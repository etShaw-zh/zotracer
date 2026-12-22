import { createServer } from "node:http";
import process from "node:process";
import { sources } from "./sources.mjs";
import { normalizeFeed } from "./normalize.mjs";
import { createFeedService } from "./service.mjs";

const port = Number(process.env.FEED_PORT ?? 8788);
if (!Number.isInteger(port) || port < 0 || port > 65535)
  throw Error("Invalid FEED_PORT");
const handle = createFeedService({
  sources,
  normalizeFeed,
  cacheDir: process.env.FEED_CACHE_DIR,
});

const server = createServer(
  { headersTimeout: 10_000, requestTimeout: 30_000 },
  async (req, res) => {
    try {
      const result = await handle(req.method, req.url);
      const body = new Uint8Array(await result.arrayBuffer());
      res
        .writeHead(result.status, Object.fromEntries(result.headers))
        .end(body);
    } catch {
      res.writeHead(500).end("Feed service error");
    }
  },
);
server.maxConnections = 64;
server.listen(port, "127.0.0.1", () => {
  process.stdout.write(
    "Listening on http://127.0.0.1:" + server.address().port + "\n",
  );
});
