const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  createRadarStories,
  isMetadataOnly,
} = require("../src/dashboard/radar-story.mjs");

const citation =
  "Publication date: Available online 24 December 2026 Source: Computers & Education Author(s): YuXuan Xin, M. Liu, Zhang";
const abstract = "Methods and limitations. ".repeat(20);

function node(tag, className = "", textContent = "") {
  return {
    tag,
    className,
    textContent,
    children: [],
    setAttribute(key, value) {
      this[key] = value;
    },
    addEventListener(key, listener) {
      this[key] = listener;
    },
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    find(cls) {
      return this.children.flatMap((child) =>
        child.className.split(" ").includes(cls) ? [child] : child.find(cls),
      );
    },
  };
}
const div = (cls) => node("div", cls);
function button(text, action, cls = "radar-link") {
  const el = node("button", cls, text);
  el.click = () => action(el);
  return el;
}

function render({
  state = {},
  texts = [abstract, abstract],
  local = false,
} = {}) {
  const run = { id: "issue", aiStatus: local ? "local" : "done" };
  const data = { feedback: {} };
  const votes = [];
  const issue = createRadarStories({
    reader: div("reader"),
    run,
    state,
    data,
    node,
    div,
    button,
    current: () => true,
    service: () => ({
      url: () => "",
      feedback: async (...args) => votes.push(args),
    }),
    briefLine: (key, text) => {
      const line = node("p", "radar-line");
      line.append(node("strong", "", key), node("span", "", text));
      return line;
    },
    label: (id) => id,
  });
  const stories = texts.map((text, i) => {
    const story = node("article", "radar-story");
    issue.renderStory(
      story,
      run,
      {
        id: "id" + i,
        references: [{ title: "Library", relation: "Related methods" }],
        matches: [],
        paper: {
          title: "Title " + i,
          abstract: text,
          authors: ["Li", "Chen"],
          sources: [],
        },
        ai: local
          ? undefined
          : { why: "Reason", summary: "Summary", focus: "Apply" },
      },
      i,
    );
    return story;
  });
  return { stories, controls: issue.controls, votes, state };
}

test("compact and detailed reading, single and bulk actions apply in place", () => {
  const {
    stories: [first, second],
    controls,
    state,
  } = render();
  const [compact, detailed] = controls.find("radar-reading-button");
  const [all] = controls.find("radar-reading-all");
  const [toggle] = first.find("radar-story-toggle");
  const focus = first.find("radar-line")[2];
  assert.equal(compact["aria-pressed"], "true");
  assert.equal(first["data-condensed"], "true");
  assert.ok(focus.hidden);
  assert.equal(first.find("radar-authors")[0].textContent, "Li …");
  toggle.click();
  assert.match(first.find("radar-authors")[0].textContent, /Chen/);
  assert.equal(toggle["aria-expanded"], "true");
  assert.ok(!focus.hidden);
  assert.equal(second["data-condensed"], "true");
  all.click();
  assert.equal(second["data-condensed"], "false");
  assert.equal(all.textContent, "collapse-all");
  all.click();
  assert.ok(focus.hidden);
  detailed.click();
  assert.equal(detailed["aria-pressed"], "true");
  assert.ok(!focus.hidden);
  assert.equal(render({ state }).stories[1]["data-condensed"], "false");
  compact.click();
  assert.equal(all.textContent, "expand-all");
  assert.ok(focus.hidden);
});

test("feedback keeps open abstracts, library links and the individual reading position", async () => {
  const {
    stories: [story],
    state,
    votes,
  } = render();
  const [toggle] = story.find("radar-story-toggle");
  toggle.click();
  const [original] = story.find("radar-abstract");
  const [references] = story.find("radar-related");
  for (const part of [original, references]) {
    part.open = true;
    part.toggle();
  }
  const [useful, dismiss] = story.find("radar-feedback")[0].children;
  await useful.click();
  assert.equal(useful["aria-pressed"], "true");
  assert.equal(story.find("radar-abstract")[0], original);
  await dismiss.click();
  assert.equal(story.find("radar-paper").length, 0);
  await story.find("radar-feedback")[0].children[1].click();
  assert.equal(story.find("radar-abstract")[0], original);
  assert.equal(story.find("radar-related")[0], references);
  assert.equal(toggle["aria-expanded"], "true");
  const restored = render({ state }).stories[0];
  assert.ok(restored.find("radar-abstract")[0].open);
  assert.ok(restored.find("radar-related")[0].open);
  assert.deepEqual(
    votes.map((v) => v[2]),
    ["useful", "dismiss", null],
  );
});

test("a local long abstract uses a single native disclosure and preserves the literal text", () => {
  const {
    stories: [story],
    controls,
  } = render({ local: true });
  const [excerpt] = story.find("radar-excerpt");
  assert.equal(story.find("radar-story-toggle").length, 0);
  assert.equal(excerpt.children[1].textContent, abstract.trim());
  controls.find("radar-reading-all")[0].click();
  assert.ok(excerpt.open);
  excerpt.open = false;
  excerpt.toggle();
  assert.equal(controls.find("radar-reading-all")[0].textContent, "expand-all");
});

test("missing abstracts and publication-only metadata are distinguished without presenting unsupported AI claims", () => {
  for (const text of [
    citation,
    "Volume 47, Issue 3, Page 458-491",
    "DOI: 10.1007/s40843-025-337",
    "第3卷第12期",
    "出版日期：2025-02-01 来源：教育研究 作者：张某",
  ])
    assert.ok(isMetadataOnly(text), text);
  for (const text of [
    "",
    abstract,
    citation + " Abstract: We tested the hypothesis.",
    citation + ". We compared the two groups.",
    "Volume 1, Issue 5. The findings suggest an effect.",
  ])
    assert.ok(!isMetadataOnly(text), text);
  const {
    stories: [empty, metadata],
    controls,
  } = render({ texts: ["  ", citation] });
  assert.equal(empty.find("radar-hint")[0].textContent, "no-abstract");
  assert.equal(metadata.find("radar-hint")[0].textContent, "publication-only");
  const [guide] = metadata.find("radar-saved-guide");
  assert.equal(guide.open, false);
  assert.equal(guide.find("radar-line")[1].children[1].textContent, "Summary");
  assert.equal(metadata.find("radar-abstract").length, 0);
  assert.ok(controls.hidden);
});
