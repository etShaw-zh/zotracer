// Only this explicit list creates routes. Catalog downloads and requests
// cannot add upstreams. Tests check the metadata against the journal registry.
function frontiers(slug, name, code, issn) {
  const homepage = "https://www.frontiersin.org/journals/" + slug;
  return {
    sourceId: "frontiers-in-" + slug + "-all",
    adapter: "frontiers",
    publisher: "Frontiers",
    journal: "Frontiers in " + name,
    code,
    issn,
    homepage,
    url: homepage + "/rss",
  };
}
export const sources = [
  frontiers("computer-science", "Computer Science", "fcomp", "2624-9898"),
  frontiers(
    "artificial-intelligence",
    "Artificial Intelligence",
    "frai",
    "2624-8212",
  ),
  frontiers("robotics-and-ai", "Robotics and AI", "frobt", "2296-9144"),
  frontiers("virtual-reality", "Virtual Reality", "frvir", "2673-4192"),
];

// The official address redirected to an identity provider during live
// verification. Keep parsing testable without enabling a broken route.
export const springerReplay = {
  sourceId: "springer-10639-all",
  adapter: "springer",
  journal: "Education and Information Technologies",
  issn: "1573-7608",
  homepage: "https://link.springer.com/journal/10639",
  url: "https://link.springer.com/search.rss?facet-journal-id=10639",
};
