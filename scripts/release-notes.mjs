import { RELEASE_NOTES } from "../src/dashboard/release-notes.mjs";

export function formatReleaseNotes(version) {
  const notes = RELEASE_NOTES[version];
  const sections = [
    ["zh-CN", "更新说明"],
    ["en-US", "What’s new"],
  ];
  return sections
    .map(([locale, heading]) => {
      const items = notes?.[locale]?.items;
      if (!items?.length) {
        throw new Error(`Missing ${locale} release notes for ${version}`);
      }
      const lines = items.map(({ title, text, link }) => {
        const more = link ? ` [${link.label}](${link.href})` : "";
        return `- **${title}** · ${text}${more}`;
      });
      return `## ${heading}\n\n${lines.join("\n")}`;
    })
    .join("\n\n");
}
