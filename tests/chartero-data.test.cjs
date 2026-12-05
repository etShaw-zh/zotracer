const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { parseCharteroNote, charteroDays } = loadTS(
  "src/modules/charteroData.ts",
);
const note = (pages) => `chartero#ABCD1234\n${JSON.stringify({ pages })}`;
const stamp = new Date(2026, 0, 2, 12).getTime() / 1000;
const plain = (v) => JSON.parse(JSON.stringify(v));
test("timestamp evidence keeps page zero and unions duplicate/overlapping panes", () => {
  const parsed = parseCharteroNote(
    note({
      0: { p: { [stamp]: 60, [stamp + 30]: 60 } },
      1: { p: { [stamp]: 60 } },
    }),
  );
  const before = JSON.stringify(parsed);
  const days = charteroDays(parsed, (stamp + 1000) * 1000);
  assert.equal(days[0].seconds, 90);
  assert.deepEqual(plain(days[0].pages), [0, 1]);
  assert.equal(days[0].segments.length, 3);
  assert.equal(JSON.stringify(parsed), before);
});
test("local midnight splits compressed intervals", () => {
  const start = new Date(2026, 0, 2, 23, 59, 30).getTime();
  const days = charteroDays(
    parseCharteroNote(note({ 0: { p: { [start / 1000]: 90 } } })),
    start + 120000,
  );
  assert.deepEqual(plain(days.map((d) => [d.day, d.seconds])), [
    ["2026-01-02", 30],
    ["2026-01-03", 60],
  ]);
});
test("totals, arrays and malformed values provide no dated evidence", () => {
  const parsed = parseCharteroNote(
    note({
      0: { t: 900, u: { 1: 900 } },
      1: {
        p: {
          0: 30,
          [stamp]: 0,
          [stamp + 1]: -1,
          [stamp + 2]: "30",
          [stamp + 3]: 86401,
          [`${stamp}oops`]: 20,
        },
      },
      2: { p: [] },
    }),
  );
  assert.deepEqual(plain(charteroDays(parsed)), []);
  for (const value of ["[]", "null", "{", '{"pages":[]}'])
    assert.equal(parseCharteroNote(`chartero#ABCD1234\n${value}`), null);
  assert.equal(parseCharteroNote("chartero#BAD\n{}"), null);
});
test("HTML wrappers/entities decode conservatively without running markup", () => {
  const source = note({ 0: { p: { [stamp]: 30 } } });
  const html = `<div class="zotero-note"><p>${source.split("\n")[0]}</p><p>${source.split("\n")[1].replaceAll('"', "&quot;")}</p></div>`;
  assert.equal(
    charteroDays(parseCharteroNote(html), (stamp + 100) * 1000)[0].seconds,
    30,
  );
  assert.equal(parseCharteroNote(`<script>bad()</script>${source}`), null);
});
test("future samples are ignored and current samples stop at now", () => {
  const parsed = parseCharteroNote(
    note({ 0: { p: { [stamp]: 60, [stamp + 100]: 60 } } }),
  );
  assert.equal(charteroDays(parsed, (stamp + 20) * 1000)[0].seconds, 20);
  assert.deepEqual(plain(charteroDays(parsed, stamp * 1000 - 1)), []);
});
