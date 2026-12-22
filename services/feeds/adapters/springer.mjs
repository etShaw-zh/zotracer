import { URL } from "node:url";

// Springer search RSS identifies the journal in the request, not in the
// generic channel title. A DOI in the GUID must agree with the article URL.
export const springer = {
  channel(channel) {
    return (
      channel.title === "Latest Results" &&
      /^https?:\/\/link\.springer\.com\/?$/.test(channel.link)
    );
  },
  article({ link, guid }, source) {
    const match =
      /^https:\/\/link\.springer\.com\/article\/([a-z0-9._-]+(?:\/[a-z0-9._-]+)?)$/i.exec(
        link,
      );
    if (!match) throw Error("Invalid Springer article");
    if (!/^10\.\d{4,9}\//.test(guid)) {
      if (match[1].includes("/")) throw Error("Unexpected Springer identifier");
      return "";
    }
    const journal = new URL(source.url).searchParams.get("facet-journal-id");
    if (guid !== match[1] || !guid.startsWith("10.1007/s" + journal + "-"))
      throw Error("Mismatched Springer DOI");
    return guid;
  },
  dateField: "pubDate",
};
