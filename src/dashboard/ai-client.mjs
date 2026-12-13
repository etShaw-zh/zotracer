/* global URL */
// Pure AI transport helpers. This is the first dashboard module bundled as a
// real ES module; the bundle imports it before the legacy scripts and it also
// publishes the API as a global for the remaining classic scripts.
function modelsURL(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2000)
    throw new Error("Invalid endpoint.");
  let url;
  try {
    url = new URL(endpoint.trim());
  } catch (_) {
    throw new Error("Invalid endpoint.");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !["https:", "http:"].includes(url.protocol) ||
    (url.protocol === "http:" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  )
    throw new Error("Invalid endpoint.");
  url.pathname = url.pathname.replace(/\/+$/, "");
  if (url.pathname === "/v1") url.pathname += "/chat/completions";
  if (!url.pathname.endsWith("/chat/completions"))
    throw new Error("Endpoint must end with /chat/completions.");
  url.pathname = url.pathname.replace(/\/chat\/completions$/, "/models");
  return url.href;
}
async function listModels({ request, endpoint, apiKey = "" }) {
  const url = modelsURL(endpoint);
  if (
    typeof request !== "function" ||
    typeof apiKey !== "string" ||
    apiKey.length > 4096 ||
    /[\r\n]/.test(apiKey)
  )
    throw new Error("Invalid models configuration.");
  const headers = {};
  if (apiKey) headers.Authorization = "Bearer " + apiKey;
  let response;
  try {
    response = await request("GET", url, {
      headers,
      responseType: "json",
      timeout: 15000,
      errorDelayMax: 0,
      debug: false,
      logBodyLength: 0,
    });
  } catch (_) {
    throw new Error("Models request failed or timed out.");
  }
  if (
    !response ||
    !Number.isInteger(response.status) ||
    response.status < 200 ||
    response.status >= 300
  )
    throw new Error("Models request failed.");
  const data = response.response?.data;
  if (!Array.isArray(data)) throw new Error("Invalid models response.");
  const ids = new Set();
  for (const item of data) {
    const id = item?.id;
    if (
      typeof id === "string" &&
      id.trim() &&
      id.length <= 200 &&
      !Array.from(id).some(
        (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
      )
    )
      ids.add(id.trim());
    if (ids.size >= 1000) break;
  }
  if (!ids.size) throw new Error("No models returned.");
  return [...ids].sort();
}
const tokenCount = (value) =>
  Number.isSafeInteger(value) && value >= 0 ? value : null;
function usageOf(body) {
  const usage = body?.usage;
  return {
    input: tokenCount(usage?.prompt_tokens) ?? tokenCount(usage?.input_tokens),
    output:
      tokenCount(usage?.completion_tokens) ?? tokenCount(usage?.output_tokens),
    total: tokenCount(usage?.total_tokens),
  };
}
function createTrackedRequest(request, record, identity = {}) {
  if (typeof request !== "function" || typeof record !== "function")
    throw new Error("Invalid request accounting configuration.");
  // Never copy keys, payloads, headers or arbitrary caller metadata into events.
  const snapshot = {};
  for (const key of ["provider", "endpoint", "model", "kind"])
    if (typeof identity[key] === "string") snapshot[key] = identity[key];
  const write = async (event) => {
    try {
      await record(event);
    } catch (_) {
      throw new Error("Request accounting failed.");
    }
  };
  return async function (method, url, options) {
    await write({ ...snapshot, phase: "start" });
    let response;
    try {
      response = await request(method, url, options);
    } catch (error) {
      await write({
        ...snapshot,
        phase: "finish",
        success: false,
        usage: usageOf(error?.xmlhttp?.response),
      });
      const failure = new Error("AI request failed or timed out.");
      const status = Number(error?.status ?? error?.xmlhttp?.status);
      if (Number.isInteger(status) && status >= 100 && status <= 599)
        failure.status = status;
      failure.code = /timeout|timed?\s*out/i.test(
        String(error?.name) + " " + String(error?.message),
      )
        ? "timeout"
        : "network";
      throw failure;
    }
    await write({
      ...snapshot,
      phase: "finish",
      success:
        Number.isInteger(response?.status) &&
        response.status >= 200 &&
        response.status < 300,
      usage: usageOf(response?.response),
    });
    return response;
  };
}

const api = { modelsURL, listModels, usageOf, createTrackedRequest };
export { modelsURL, listModels, usageOf, createTrackedRequest };
export default api;
