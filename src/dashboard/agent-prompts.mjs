// Generated from doc/mcp.md by scripts/build-dashboard.mjs.
import prompts from "./agent-prompts.json" with { type: "json" };

export function agentPrompt(client, locale) {
  const table = /^zh/i.test(locale) ? prompts.zh : prompts.en;
  return typeof client === "string" && Object.hasOwn(table, client)
    ? table[client]
    : "";
}
