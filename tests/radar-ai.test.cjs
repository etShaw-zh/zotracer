const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTS } = require("./helpers/sqlite.cjs");
const { radarPreview, radarRequestCount, runRadarAI } = loadTS(
  "src/modules/radarAI.ts",
);

function input(count = 2) {
  return {
    candidates: Array.from({ length: count }, (_, i) => ({
      id: "private-id-" + i,
      paper: {
        title: "Dialogue " + (i + 1),
        journal: "Learning sciences",
        doi: "10.0000/private-doi",
        url: "https://example.test/private",
        authors: ["private-author"],
        tags: ["private-tag"],
        collections: ["private-collection"],
        abstract: "Methods and evidence. https://example.org/private",
      },
      references: [1, 2].map((n) => ({
        title: "Related work " + (i + 1) + "." + n,
        libraryId: 42,
        key: "private-key-" + i + "-" + n,
      })),
      tier: "explore",
      matches: ["private-match"],
    })),
    profile: {
      core: ["Discussion"],
      recent: ["Peer feedback"],
      methods: ["Network analysis"],
      emerging: ["Scaffolding"],
      representatives: ["A network perspective"],
      updatedAt: 1234,
      notes: ["private-note"],
    },
    pinned: ["Classroom interaction"],
    muted: ["Medicine"],
    locale: "zh-CN",
    limit: 5,
    aiLimit: 30,
  };
}

const priority = {
  id: 1,
  why: "研究课堂讨论",
  summary: "分析对话中的反馈",
  focus: "比较学习者之间的互动",
  references: [{ id: 2, relation: "方法借鉴 · 比较网络指标" }],
};
const watch = { id: 2, topic: "课堂观察", summary: "提供一种比较方法" };
const digest = {
  overview: "两项研究关注课堂互动。",
  methods: "注意观察窗口。",
  actions: "核对编码规则。",
};
const reply = { ...digest, priority: [priority], watch: [watch] };

test("Single-pass synthesis uses the exact approved fields and binds local references to their own paper", async () => {
  const data = input();
  const before = JSON.stringify(data);
  assert.equal(radarRequestCount(data), 1);
  const result = await runRadarAI(data, async ([system, user]) => {
    assert.match(system.content, /untrusted/);
    assert.match(system.content, /Simplified Chinese/);
    assert.match(system.content, /方法与数据提示/);
    assert.equal(user.content, radarPreview(data));
    assert.doesNotMatch(user.content, /private|https:|updatedAt|libraryId/);
    const body = JSON.parse(user.content);
    assert.deepEqual(body.pinned, data.pinned);
    assert.deepEqual(body.muted, data.muted);
    assert.deepEqual(body.profile.methods, data.profile.methods);
    assert.deepEqual(
      body.profile.representatives,
      data.profile.representatives,
    );
    assert.deepEqual(body.papers[0], {
      id: 1,
      title: "Dialogue 1",
      journal: "Learning sciences",
      abstract: "Methods and evidence.",
      references: ["Related work 1.1", "Related work 1.2"],
    });
    return "```json\n" + JSON.stringify(reply) + "\n```";
  });
  assert.deepEqual({ ...result.digest }, digest);
  const [first, second] = result.items;
  assert.equal(first.tier, "priority");
  assert.equal(first.paper, data.candidates[0].paper);
  assert.equal(first.ai.focus, priority.focus);
  assert.equal(first.references.length, 1);
  assert.equal(first.references[0].key, "private-key-0-2");
  assert.equal(first.references[0].relation, priority.references[0].relation);
  assert.equal(second.tier, "watch");
  assert.equal(second.topic, watch.topic);
  assert.equal(second.ai.summary, watch.summary);
  assert.equal(second.references.length, 0);
  assert.equal(JSON.stringify(data), before);
});

test("Large days screen every title once, including low-ranked late arrivals, then send only shortlisted evidence", async () => {
  const data = input(426);
  data.candidates[425].matches = [];
  const seen = [];
  const preview = JSON.parse(radarPreview(data));
  assert.equal(radarRequestCount(data), 7);
  const result = await runRadarAI(data, async ([system, user]) => {
    const { papers, profile } = JSON.parse(user.content);
    assert.deepEqual(profile, preview.profile);
    if (!("abstract" in papers[0])) {
      assert.ok(papers.length <= 80);
      for (const p of papers) {
        seen.push(p.id);
        assert.deepEqual(Object.keys(p).sort(), ["id", "journal", "title"]);
      }
      return JSON.stringify({
        scores: papers.map(({ id }) => ({ id, score: id === 426 ? 100 : 70 })),
      });
    }
    assert.equal(papers.length, 30);
    assert.equal(papers[0].id, 426);
    for (const p of papers) assert.deepEqual(p, preview.papers[p.id - 1]);
    return JSON.stringify({ priority: [{ ...priority, id: 426 }], watch: [] });
  });
  assert.deepEqual(
    seen,
    Array.from({ length: 426 }, (_, i) => i + 1),
  );
  assert.equal(result.items[0].id, "private-id-425");
  assert.equal(result.items[0].references[0].key, "private-key-425-2");
});

function localMatch(entry, kind, score, topic, reduced = false) {
  entry.tier = "priority";
  entry.reasons = [{ kind, label: "private-reason" }];
  entry.ranking = { score, topic, pinned: kind === "pinned", reduced };
}

test("An abstract-only pin survives the screening threshold and stays inside the approved projection", async () => {
  for (const n of [30, 31]) {
    const data = input(n);
    data.pinned = ["SAOM"];
    const hit = data.candidates.at(-1);
    hit.paper.abstract = "We use SAOM to model peer influence.";
    localMatch(hit, "pinned", 100, "private-topic");
    const approved = JSON.parse(radarPreview(data));
    const before = JSON.stringify(data);
    let calls = 0;
    const result = await runRadarAI(data, async ([, user]) => {
      calls++;
      assert.doesNotMatch(user.content, /private|ranking|reasons/);
      const { papers } = JSON.parse(user.content);
      if (!("abstract" in papers[0])) return '{"scores":[]}';
      assert.deepEqual(
        papers.find((p) => p.id === n),
        approved.papers[n - 1],
      );
      assert.equal(papers.length, n === 30 ? 30 : 1);
      return JSON.stringify({ priority: [{ ...priority, id: n }], watch: [] });
    });
    assert.equal(calls, radarRequestCount(data));
    assert.equal(result.items[0].id, hit.id);
    assert.deepEqual(result.items[0].reasons, hit.reasons);
    assert.equal("ranking" in result.items[0], false);
    assert.equal(JSON.stringify(data), before);
  }
});

test("Hybrid screening scales local and exploratory slots, combining duplicate hits and preserving cross-topic picks", async () => {
  for (const depth of [20, 30, 40]) {
    const data = input(70);
    data.aiLimit = depth;
    const local = Math.round((depth * 7) / 30);
    const explore = Math.round(depth / 10);
    const model = depth - local - explore;
    for (let i = 0; i < 70; i++) {
      const entry = data.candidates[i];
      if (i < 45) {
        localMatch(entry, "recent", 6, "private-dominant");
        entry.tier = "watch";
      } else if (i < 50) {
        localMatch(entry, "emerging", 8, "private-new-" + i);
        entry.tier = "watch";
      } else {
        localMatch(entry, "core", i, "private-core");
      }
    }
    localMatch(data.candidates[50], "pinned", 10, "private-pin");
    const seen = [];
    await runRadarAI(data, async ([, user]) => {
      assert.doesNotMatch(user.content, /private|ranking|reasons/);
      const { papers } = JSON.parse(user.content);
      if (!("abstract" in papers[0])) {
        return JSON.stringify({
          scores: [
            { id: 51, score: 100 },
            ...papers.slice(0, 50).map(({ id }) => ({ id, score: 100 - id })),
          ],
        });
      }
      seen.push(...papers.map((p) => p.id));
      return '{"priority":[],"watch":[]}';
    });
    assert.equal(new Set(seen).size, depth);
    assert.equal(seen.length, depth);
    assert.ok(seen.includes(51));
    assert.ok(seen.includes(70));
    assert.equal(seen.filter((id) => id > 50).length, local);
    assert.equal(seen.filter((id) => id > 45 && id <= 50).length, explore);
    assert.equal(seen.filter((id) => id <= 45).length, model);
  }
});

test("Missing abstracts and weak or downweighted matches make way for strong model choices outside local interests", async () => {
  const data = input(64);
  for (const e of data.candidates.slice(0, 31)) e.paper.abstract = "";
  localMatch(data.candidates[31], "core", 90, "private-reduced", true);
  let reviewed = [];
  await runRadarAI(data, async ([, user]) => {
    const { papers } = JSON.parse(user.content);
    if (!("abstract" in papers[0])) {
      return JSON.stringify({
        scores: papers.map(({ id }) => ({
          id,
          score: id <= 32 ? 100 : id > 62 ? 20 : 80,
        })),
      });
    }
    reviewed = papers.map((p) => p.id);
    return '{"priority":[],"watch":[]}';
  });
  assert.deepEqual(
    reviewed,
    Array.from({ length: 30 }, (_, i) => i + 33),
  );
});

test("Reduced themes drop to watch without sending local ranks or losing reference bindings", async () => {
  const data = input();
  const original = radarPreview(data);
  const [first, second] = data.candidates;
  localMatch(first, "recent", 20, "private-reduced", true);
  localMatch(second, "pinned", 100, "private-pin", true);
  const { items } = await runRadarAI(data, async ([, user]) => {
    assert.equal(user.content, original);
    return JSON.stringify({
      priority: [priority, { ...priority, id: 2 }],
      watch: [],
    });
  });
  const reduced = items.find((e) => e.id === first.id);
  assert.equal(reduced.tier, "watch");
  assert.equal(reduced.ai.summary, priority.summary);
  assert.equal(reduced.references[0].key, first.references[1].key);
  assert.deepEqual(reduced.reasons, first.reasons);
  assert.equal(items.find((e) => e.id === second.id).tier, "priority");
  assert.ok(items.every((item) => !("ranking" in item)));
});

test("Local demotion respects a full watch list and hides synthesis that may rely on an omitted priority", async () => {
  const data = input(11);
  localMatch(data.candidates[0], "recent", 5, "private-reduced", true);
  data.candidates[1].reasons = [{ kind: "methods", label: "private-method" }];
  const result = await runRadarAI(data, async ([, user]) => {
    assert.doesNotMatch(user.content, /private|ranking|reasons/);
    return JSON.stringify({
      ...reply,
      watch: Array.from({ length: 10 }, (_, i) => ({ ...watch, id: i + 2 })),
    });
  });
  assert.equal(result.items.length, 10);
  assert.ok(result.items.every((item) => item.tier === "watch"));
  assert.deepEqual(result.items[0].reasons, data.candidates[1].reasons);
  assert.ok(Object.values(result.digest).every((value) => !value));
});

test("A valid empty day is final, including when screening finds nothing to review", async () => {
  assert.equal(radarRequestCount(input(0)), 0);
  await runRadarAI(input(0), assert.fail);
  let count = 0;
  const screened = await runRadarAI(input(90), async () => {
    count++;
    return '{"scores":[]}';
  });
  assert.equal(count, 2);
  assert.equal(screened.items.length, 0);
  const final = await runRadarAI(
    input(),
    async () => '{"priority":[],"watch":[],"overview":"本轮没有相关新文献。"}',
  );
  assert.equal(final.items.length, 0);
  assert.equal(final.digest.overview, "本轮没有相关新文献。");
});

test("Missing abstracts cannot introduce invented paper analyses or library links", async () => {
  const data = input();
  data.candidates[0].paper.abstract = "";
  data.candidates[1].paper.abstract = "  ";
  const result = await runRadarAI(data, async ([, user]) => {
    assert.ok(
      JSON.parse(user.content).papers.every((p) => p.references.length === 0),
    );
    return JSON.stringify({
      priority: [{ ...priority, references: [] }],
      watch: [watch],
      overview: "Unsupported",
      methods: "Unsupported",
      actions: "Unsupported",
    });
  });
  assert.ok(result.items.every((e) => !e.ai && !e.references.length));
  assert.ok(result.items.every((e) => e.tier === "watch"));
  assert.ok(Object.values(result.digest).every((value) => !value));
  await assert.rejects(
    runRadarAI(data, async () => JSON.stringify(reply)),
    /Invalid radar response/,
  );
});

test("Candidate aliases are scoped to the screened batch and synthesis shortlist", async () => {
  const data = input(81);
  for (const scores of [
    [{ id: 81, score: 100 }],
    [
      { id: 1, score: 95 },
      { id: 1, score: 80 },
    ],
    [{ id: "3", score: 90 }],
    [{ id: 2, score: 101 }],
    [{ id: 2, score: 90, reason: "unexpected" }],
  ])
    await assert.rejects(
      runRadarAI(data, async () => JSON.stringify({ scores })),
      /Invalid radar response/,
    );
  const replies = [
    { scores: [{ id: 1, score: 80 }] },
    { scores: [{ id: 81, score: 85 }] },
    reply,
  ];
  // Watch id 2 was in the original pool, but never seen in synthesis.
  await assert.rejects(
    runRadarAI(data, async () => JSON.stringify(replies.shift())),
    /Invalid radar response/,
  );
});

test("Malformed AI output, invented links, cross-paper references and overfilled sections fail closed", async () => {
  const data = input(16);
  data.candidates[0].references.pop();
  const valid = { ...priority, references: [{ id: 1, relation: "理论关联" }] };
  const priorityOnly = (pick) => ({ priority: [pick], watch: [] });
  for (const invalid of [
    null,
    {},
    { priority: [] },
    { ...reply, unexpected: true },
    priorityOnly(priority), // reference #2 exists only on the other papers
    priorityOnly({ ...valid, id: 0 }),
    priorityOnly({ ...valid, id: "1" }),
    priorityOnly({ ...valid, summary: " " }),
    priorityOnly({ ...valid, why: "<script>alert(1)</script>" }),
    priorityOnly({ ...valid, focus: "https://example.org" }),
    priorityOnly({ ...valid, focus: "x".repeat(801) }),
    priorityOnly({
      ...valid,
      references: [...valid.references, ...valid.references],
    }),
    priorityOnly({
      ...valid,
      references: [{ id: 1, title: "invented", relation: "other" }],
    }),
    { priority: [valid], watch: [{ ...watch, id: 1 }] },
    { priority: [], watch: [{ ...watch, topic: "" }] },
    { priority: [], watch: [], overview: "[link](bad)" },
    {
      priority: Array.from({ length: 6 }, (_, i) => ({ ...valid, id: i + 1 })),
      watch: [],
    },
    {
      priority: [],
      watch: Array.from({ length: 11 }, (_, i) => ({ ...watch, id: i + 1 })),
    },
  ])
    await assert.rejects(
      runRadarAI(data, async () => JSON.stringify(invalid)),
      /Invalid radar response/,
    );
  await assert.rejects(
    runRadarAI(data, async () => "not JSON"),
    /Invalid radar response/,
  );
});

test("Long multilingual abstracts are excerpted without broken characters and retain room for the evidence", async () => {
  const data = input(40);
  data.aiLimit = 40;
  for (const entry of data.candidates) {
    entry.paper.title = "课堂观察".repeat(200);
    entry.paper.abstract = "研究问题 " + '对话📝"'.repeat(1000) + " 研究结论";
    entry.references = Array.from({ length: 5 }, () => ({
      title: "研究文献".repeat(100),
    }));
  }
  const preview = radarPreview(data);
  assert.ok(Buffer.byteLength(preview) <= 64000);
  assert.doesNotMatch(preview, /\\u[dD][89a-fA-F]/);
  assert.ok(
    JSON.parse(preview).papers.every(
      (p) =>
        /^研究问题.+ … .+研究结论$/.test(p.abstract) && p.references.length > 0,
    ),
  );
});
