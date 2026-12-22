// The channel also supplies pubDate, which is the feed generation time.
export const frontiers = {
  channel(channel, source) {
    return (
      channel.title.startsWith(source.journal + " |") &&
      channel.link === source.homepage
    );
  },
  article({ link, guid }, source) {
    const match =
      /^https:\/\/www\.frontiersin\.org\/articles\/(10\.3389\/([a-z]+)\.[a-z0-9.-]+)$/i.exec(
        link,
      );
    if (!match || guid !== link || match[2] !== source.code)
      throw Error("Invalid Frontiers article");
    return match[1];
  },
  dateField: "pubdate",
};
