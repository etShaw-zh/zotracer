import { validateTelemetryPayload } from "./schema.ts";
import {
  queryRollupStats,
  recordTelemetry,
  type D1LikeDatabase,
} from "./store.ts";

const MAX_BODY_BYTES = 4096;

export interface TelemetryEnv {
  DB: D1LikeDatabase;
  STATS_TOKEN?: string;
}

class PayloadTooLargeError extends Error {
  constructor() {
    super("Request body exceeds size limit");
  }
}

async function readBoundedJson(
  request: Request,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<unknown> {
  if (!request.body) {
    throw new SyntaxError("Empty request body");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(combined));
}

async function verifyBearerToken(
  authHeader: string | null,
  expectedToken: string | undefined,
): Promise<boolean> {
  if (!expectedToken || !authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  const provided = authHeader.slice("Bearer ".length).trim();
  if (!provided) return false;

  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expectedToken)),
  ]);
  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);
  let diff = a.byteLength ^ b.byteLength;
  for (let i = 0; i < a.byteLength; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function handleRequest(
  request: Request,
  env: TelemetryEnv,
  now: Date = new Date(),
): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/health") {
    return Response.json({ ok: true });
  }

  if (request.method === "POST" && url.pathname === "/v1/telemetry") {
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return Response.json(
        { error: "Expected application/json content-type" },
        { status: 415 },
      );
    }

    let parsed: unknown;
    try {
      parsed = await readBoundedJson(request, MAX_BODY_BYTES);
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        return Response.json({ error: error.message }, { status: 413 });
      }
      return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const validation = validateTelemetryPayload(parsed, now);
    if (!validation.ok) {
      return Response.json({ error: validation.error }, { status: 400 });
    }

    await recordTelemetry(env.DB, validation.data);
    console.log(
      JSON.stringify({
        event: "telemetry.accepted",
        bucketWeek: validation.data.bucketWeek,
        pluginVersion: validation.data.pluginVersion,
      }),
    );
    return new Response(null, { status: 204 });
  }

  if (request.method === "GET" && url.pathname === "/v1/stats") {
    if (!env.STATS_TOKEN) {
      return Response.json(
        { error: "STATS_TOKEN secret is not configured" },
        { status: 503 },
      );
    }
    const authorized = await verifyBearerToken(
      request.headers.get("authorization"),
      env.STATS_TOKEN,
    );
    if (!authorized) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const weeks = Number(url.searchParams.get("weeks") || 8);
    const stats = await queryRollupStats(env.DB, weeks);
    return Response.json(stats);
  }

  return Response.json({ error: "Not found" }, { status: 404 });
}

export default {
  async fetch(request: Request, env: TelemetryEnv): Promise<Response> {
    try {
      return await handleRequest(request, env);
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "telemetry.error",
          path: new URL(request.url).pathname,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return Response.json({ error: "Internal server error" }, { status: 500 });
    }
  },
};
