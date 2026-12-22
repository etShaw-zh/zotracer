// Deliberately synthetic records model the Dec 22 pilot. The expectations
// below are independent of the parser, including the raw feed's missing fields.
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { sources, springerReplay } from "../sources.mjs";
import { normalizeFeed } from "../normalize.mjs";

const fixture = (id) =>
  readFileSync(new URL("./" + id + ".xml", import.meta.url), "utf8");
const empty = {
  doi: "",
  authors: [],
  abstract: "",
  journal: "",
  issn: "",
  volume: "",
  issue: "",
  pages: "",
};
const first = {
  ...empty,
  title: "Learning strategies in collaborative classroom research",
  url: "https://link.springer.com/article/s3-example-a",
  date: "2026-12-09",
};
const second = {
  ...empty,
  title: "A classroom study with no available abstract",
  url: "https://link.springer.com/article/10.1007/s10639-026-example-b",
  date: "2026-12-10",
};
const third = {
  ...empty,
  title: "Computing strategies for collaborative research",
  url: "https://www.frontiersin.org/articles/10.3389/fcomp.2026.example",
  authors: ["Alex Chen", "Sam Ortiz"],
  date: "",
  abstract:
    "Participants tried different methods for sharing research data across teams.",
};

function trial(id, raw, fixed, fillAbstract = false) {
  const source =
    id === "springer"
      ? springerReplay
      : sources.find((s) => s.sourceId === "frontiers-in-computer-science-all");
  const official = fixture(id);
  const corrected = { ...fixed[0], title: fixed[0].title + " revisited" };
  const added = {
    ...empty,
    title:
      id === "springer"
        ? "A new article on peer feedback in science classrooms"
        : "Computing systems for open science education",
    url:
      id === "springer"
        ? "https://link.springer.com/article/s3-example-new"
        : "https://www.frontiersin.org/articles/10.3389/fcomp.2026.new",
    doi: id === "springer" ? "" : "10.3389/fcomp.2026.new",
    date: "2026-12-22",
    journal: corrected.journal,
    issn: corrected.issn,
  };
  const dateTag = id === "springer" ? "pubDate" : "pubdate";
  // The original replay is also a frozen XML compatibility fixture. Only
  // the extended pilot revises a second, previously abstract-less article.
  const abstract = "Participants reviewed their peers' classroom feedback.";
  const revise = (items) =>
    items.slice(1).map((item) => (fillAbstract ? { ...item, abstract } : item));
  const updated = official
    .replace(raw[0].title, corrected.title)
    .replace(second.title + "</title>", (title) =>
      fillAbstract
        ? title + "<description>" + abstract + "</description>"
        : title,
    )
    .replace(
      "</channel>",
      `<item>
      <title>${added.title}</title>
      <guid>${id === "springer" ? "sample-article-new" : added.url}</guid>
      <link>${added.url}</link>
      <${dateTag}>${added.date}${id === "springer" ? "" : "T00:00:00Z"}</${dateTag}>
    </item></channel>`,
    );
  return {
    id,
    official,
    revisedOfficial: updated,
    adapted: normalizeFeed(source, official).xml,
    revised: normalizeFeed(source, updated).xml,
    expected: {
      official: raw,
      revisedOfficial: [
        { ...raw[0], title: corrected.title },
        ...revise(raw),
        {
          ...added,
          journal: "",
          issn: "",
          doi: "",
          date: id === "springer" ? added.date : "",
        },
      ],
      adapted: fixed,
      revised: [corrected, ...revise(fixed), added],
    },
  };
}

export function pilotCases({ fillAbstract = false } = {}) {
  const journal = "Education and Information Technologies";
  const issn = "1573-7608";
  return [
    trial(
      "springer",
      [first, second],
      [
        {
          ...first,
          journal,
          issn,
          abstract:
            "Students compared two approaches to collaborative learning. They reported their results in class.",
        },
        { ...second, journal, issn, doi: "10.1007/s10639-026-example-b" },
      ],
      fillAbstract,
    ),
    trial(
      "frontiers",
      [third],
      [
        {
          ...third,
          date: "2026-12-20",
          journal: "Frontiers in Computer Science",
          issn: "2624-9898",
          doi: "10.3389/fcomp.2026.example",
        },
      ],
    ),
    {
      id: "npj",
      official: fixture("npj"),
      expected: {
        official: [
          {
            ...empty,
            title: "Collaborative learning and feedback in science education",
            url: "https://www.nature.com/articles/s41539-026-example",
            journal: "npj Science of Learning",
            doi: "10.1038/s41539-026-example",
            date: "2026-12-21",
            authors: ["Alex Chen", "Sam Ortiz"],
            abstract:
              "An introductory summary of a classroom experiment on student feedback.",
          },
        ],
      },
    },
  ];
}
