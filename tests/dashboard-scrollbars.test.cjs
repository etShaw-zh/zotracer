const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");

const css = buildSync({
  entryPoints: ["src/styles/dashboard.css"],
  bundle: true,
  write: false,
  target: "firefox115",
}).outputFiles[0].text;
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
  ([, selector, body]) => ({
    selector: selector.replace(/\/\*[^]*?\*\//g, "").trim(),
    body,
  }),
);

test("vertical scroll areas reserve space, including small-window dialog layouts", () => {
  const scrollers = rules.filter(({ body }) =>
    /\boverflow(?:-y)?:\s*(?:hidden )?auto;/.test(body),
  );
  assert.ok(scrollers.some(({ selector }) => selector === ".workspace-scroll"));
  assert.deepEqual(
    scrollers
      .filter(({ body }) => !/scrollbar-gutter:\s*stable;/.test(body))
      .map(({ selector }) => selector),
    [],
  );
  assert.match(css, /\btextarea\s*\{[^}]*scrollbar-gutter:\s*stable;/);
});

test("fixed dialog shells and horizontal strips leave room to the inner scroller", () => {
  for (const { selector, body } of rules) {
    if (/overflow-x:\s*auto;/.test(body)) {
      assert.doesNotMatch(body, /scrollbar-gutter:\s*stable/, selector);
    }
    if (selector.endsWith("-dialog") && /overflow:\s*hidden;/.test(body)) {
      assert.match(body, /scrollbar-gutter:\s*auto;/, selector);
    }
  }
});
