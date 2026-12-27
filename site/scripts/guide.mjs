import { Marked } from "marked";

// GitHub renders these as ordinary copyable blocks under each client heading.
// Keep the website and the links in the plugin on the same instructions.
export function agentPrompts(source, lang) {
  const prompts = [];
  let name;
  for (const token of new Marked().lexer(source)) {
    if (token.type === "heading")
      name = token.depth === 3 ? token.text : undefined;
    if (token.type !== "code" || token.lang !== "text " + lang) continue;
    if (!name || !token.text.trim()) throw new Error("Invalid agent prompt");
    const id = name.toLowerCase().replaceAll(" ", "-");
    if (prompts.some((prompt) => prompt.id === id))
      throw new Error("Duplicate agent prompt: " + id);
    prompts.push({ id, name, text: token.text });
  }
  if (!prompts.length) throw new Error("Missing agent prompts: " + lang);
  return prompts;
}

// Each guide heading follows <!-- guide:stable-id #old-fragment -->.
// Keep the optional legacy fragment even when the visible title changes.
export function renderGuideBody(source) {
  const headings = [];
  const ids = new Set(["main", "guide-index"]);
  let chapter;
  const markdown = new Marked({
    walkTokens(token) {
      if (token.type === "link" && token.href.startsWith("mcp.md#")) {
        // The Markdown files share a directory in the repository, but the
        // website publishes only the guide. Keep its advanced setup link live.
        token.href =
          "https://github.com/etShaw-zh/zotracer/blob/main/doc/" + token.href;
      }
    },
    renderer: {
      html({ text }) {
        const marker =
          /^<!-- guide:([a-z][a-z0-9-]*)(?: #([\p{L}0-9-]+))? -->$/u.exec(
            text.trim(),
          );
        if (!marker) return false;
        if (chapter)
          throw new Error("Guide chapter has no heading: " + chapter[1]);
        chapter = marker;
        return "";
      },
      heading({ depth, tokens, text }) {
        if (depth !== 2 && depth !== 3) return false;
        if (!chapter) throw new Error("Missing guide chapter ID: " + text);
        const [, id, legacy] = chapter;
        chapter = null;
        for (const fragment of [id, legacy].filter(Boolean)) {
          if (ids.has(fragment))
            throw new Error("Duplicate guide ID: " + fragment);
          ids.add(fragment);
        }
        const title = this.parser.parseInline(tokens);
        if (depth === 2)
          headings.push(`<li><a href="#${id}">${title}</a></li>`);
        const content = legacy ? `<span id="${legacy}">${title}</span>` : title;
        return `<h${depth} id="${id}">${content}</h${depth}>\n`;
      },
    },
  });
  const body = markdown.parse(source);
  if (chapter) throw new Error("Guide chapter has no heading: " + chapter[1]);
  return { body, nav: headings.join("\n") };
}
