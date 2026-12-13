/* global URL */
import { providers } from "../dashboard/ai-config.mjs";
import { validateEndpoint } from "../dashboard/insights.mjs";

export function createDevelopmentAI(env) {
  const url = env.get("AI_TEST_ENDPOINT").trim();
  const model = env.get("AI_TEST_MODEL").trim();
  const key = env.get("AI_TEST_API_KEY").trim();
  if (!url && !model && !key) return;
  const endpoint = validateEndpoint(url);
  const local = endpoint.startsWith("http://");
  if (
    !model ||
    model.length > 200 ||
    (!local && !key) ||
    key.length > 4096 ||
    /[\r\n]/.test(key)
  )
    throw Error("Invalid development AI configuration");
  const provider =
    providers.find(
      (p) =>
        p.endpoint && new URL(p.endpoint).origin === new URL(endpoint).origin,
    )?.id ?? (local ? "local" : "custom");
  let metadata = JSON.stringify({
    version: 2,
    provider,
    profiles: { [provider]: { endpoint, model } },
  });
  const keys = new Map([[provider + ":" + endpoint, key]]);
  return {
    read: () => metadata,
    write: (value) => {
      metadata = value;
    },
    readKey: async (p, e) => keys.get(p + ":" + e) ?? "",
    writeKey: async (p, e, k) => {
      keys.set(p + ":" + e, k);
    },
  };
}
