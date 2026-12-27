const assert = require("node:assert/strict");
const { test } = require("node:test");
const { renderRadarOptions } = require("../src/dashboard/radar-options.mjs");
const { t, locale } = require("../src/dashboard/l10n.mjs").default;

function node(tag, className = "", textContent = "") {
  return {
    tag,
    className,
    textContent,
    children: [],
    append(...items) {
      for (const item of items) item.parentElement = this;
      this.children.push(...items);
    },
    replaceChildren(...items) {
      this.children = [];
      this.append(...items);
    },
    setAttribute(key, value) {
      this[key] = value;
    },
    addEventListener(key, fn) {
      this[key] = fn;
    },
    find(selector) {
      const found = selector.startsWith(".")
        ? this.className.split(" ").includes(selector.slice(1))
        : this.id === selector.slice(1);
      return [
        ...(found ? [this] : []),
        ...this.children.flatMap((child) => child.find(selector)),
      ];
    },
    querySelector(selector) {
      return this.find(selector)[0];
    },
  };
}
function fixture() {
  const drafts = {};
  const writes = [];
  const title =
    "Title, subtitle: a paper with enough words to wrap on more than one line";
  const data = {
    settings: {
      frequency: "daily",
      time: "08:30",
      mode: "local",
      notify: true,
      feedIds: null,
      limit: 5,
      aiLimit: 30,
      days: 30,
      pinned: [],
      muted: [],
      profileEdits: {},
    },
    target: { endpoint: "https://test.invalid", model: "example" },
    sources: [
      { libraryId: 1, name: "Social research" },
      { libraryId: 2, name: "Network science" },
    ],
    failedSources: [2],
    lastRun: new Date(2025, 1, 3, 8, 31).getTime(),
    nextRun: new Date(2025, 1, 4, 8, 30).getTime(),
  };
  function render(panel) {
    const root = node("main");
    const controls = node("header");
    root.append(controls);
    const update = renderRadarOptions(
      {
        data,
        drafts,
        panel,
        controls,
        node,
        profile: { core: ["peer assessment"], representatives: [title] },
        ui: { icon: () => node("svg") },
        div: (cls) => node("div", cls),
        button(text, action, cls = "radar-link") {
          const el = node("button", cls, text);
          el.click = () => !el.disabled && action(el);
          return el;
        },
        save: async (settings, approval) => {
          data.settings = { ...data.settings, ...settings };
          writes.push({ settings, approval });
        },
      },
      root,
    );
    return {
      root,
      update,
      save: root.querySelector(".radar-primary"),
      get: (selector) => root.querySelector(selector),
    };
  }
  return { render, drafts, writes, data, title };
}
function edit(field, value) {
  field.value = value;
  field.input();
}

test("profile entries support adding, editing, clearing and restoring without splitting titles", async () => {
  const { render, drafts, writes, title } = fixture();
  const { get, save } = render("profile");
  assert.equal(save.disabled, true);
  assert.equal(get(".radar-title-list").tag, "ol");
  assert.equal(
    get(".radar-title-item").querySelector(".radar-edit-entry").textContent,
    title,
  );
  const core = get("#radar-profile-core");
  core.querySelector(".radar-edit-entry").click();
  const editor = core.querySelector(".radar-entry-input");
  edit(editor, "Networks, learning");
  editor.keydown({ key: "Enter", preventDefault() {} });
  assert.deepEqual(drafts.profile.profileEdits.core, ["Networks, learning"]);
  core.querySelector(".radar-remove-entry").click();
  assert.deepEqual(drafts.profile.profileEdits.core, []);
  core.querySelector(".radar-restore").click();
  assert.equal(save.disabled, true);
  assert.equal(
    core.querySelector(".radar-auto").textContent,
    t("radar-profile-auto"),
  );
  const pinned = get("#radar-profile-pinned");
  pinned.querySelector(".radar-add").click();
  edit(pinned.querySelector(".radar-entry-input"), "methods");
  get(".radar-bulk").click();
  edit(get(".radar-profile-core"), "New, topic\nResearch methods\nNew, topic");
  get(".radar-bulk").click();
  assert.equal(core.find(".radar-tag").length, 2);
  assert.equal(
    core.querySelector(".radar-auto").textContent,
    t("radar-profile-manual"),
  );
  await save.click();
  assert.deepEqual(writes[0].settings.pinned, ["methods"]);
  assert.deepEqual(writes[0].settings.profileEdits, {
    core: ["New, topic", "Research methods"],
  });
  assert.equal(writes[0].approval, null);
  assert.deepEqual(drafts, {});
  assert.equal(save.disabled, true);
});

test("each page recovers its own draft and submits only the fields it owns", async () => {
  const { render, drafts, data, writes } = fixture();
  edit(render("profile").get(".radar-profile-methods"), "Network analysis");
  const options = render("settings");
  assert.equal(options.save.disabled, true);
  edit(options.get(".radar-field-limit").children[1], "4");
  const profile = render("profile");
  assert.equal(profile.get(".radar-profile-methods").value, "Network analysis");
  await profile.save.click();
  assert.equal("frequency" in writes[0].settings, false);
  assert.equal(data.settings.limit, 5);
  assert.equal(drafts.settings.limit, 4);
  const restored = render("settings");
  assert.equal(restored.save.disabled, false);
  await restored.save.click();
  assert.equal("profileEdits" in writes[1].settings, false);
  assert.deepEqual(data.settings.profileEdits.methods, ["Network analysis"]);
  assert.equal(data.settings.limit, 4);
  assert.deepEqual(drafts, {});
});

test("unsaved consent is never replayed after switching panels or changing the model", async () => {
  const { render, data, writes } = fixture();
  const first = render("settings");
  const auto = first.root.find(".radar-mode-option")[1].children[0];
  auto.checked = true;
  auto.change();
  const firstConsent = first.get(".radar-approval").children[0].children[0];
  firstConsent.checked = true;
  firstConsent.change();
  render("profile");
  const settings = render("settings");
  const consent = settings.get(".radar-approval").children[0].children[0];
  assert.equal(consent.checked, false);
  consent.checked = true;
  consent.change();
  data.target = { ...data.target, model: "second" };
  settings.update(true);
  assert.equal(consent.checked, false);
  await assert.rejects(settings.save.click(), /approval/);
  assert.equal(writes.length, 0);
  consent.checked = true;
  consent.change();
  await settings.save.click();
  assert.equal(writes[0].approval.model, "second");
  edit(settings.get(".radar-field-limit").children[1], "3");
  await settings.save.click();
  assert.equal(writes[1].approval, null);
});

test("saved local run times, feed failures, filtered counts and zero-selection validation are visible", () => {
  const { data, render } = fixture();
  const { get, root, save } = render("settings");
  const format = (value) =>
    new Date(value).toLocaleString(locale(), {
      dateStyle: "medium",
      timeStyle: "short",
    });
  const runTimes = get(".radar-run-times");
  assert.equal(runTimes.children[1].textContent, format(data.lastRun));
  assert.equal(runTimes.children[3].textContent, format(data.nextRun));
  const frequency = get(".radar-field-frequency").children[1];
  frequency.value = "manual";
  frequency.change();
  assert.equal(get(".radar-field-time").children[1].disabled, true);
  assert.equal(runTimes.children.at(-1).textContent, format(data.nextRun));
  assert.ok(
    root
      .find(".radar-failed-name")
      .some(
        (item) => item.textContent.includes("Network science") && !item.hidden,
      ),
  );
  const picker = get(".radar-picker");
  const all = picker.parentElement.querySelector(".radar-check").children[0];
  all.checked = false;
  all.change();
  const [search, , clear] = picker.children[0].children;
  edit(search, "network");
  clear.click();
  assert.equal(
    get(".radar-source-matches").textContent,
    t("radar-source-matches", { matched: 1, selected: 0 }),
  );
  edit(search, "");
  clear.click();
  assert.equal(save.disabled, true);
  assert.equal(get(".radar-warning").hidden, true);
  assert.ok(
    root
      .find(".radar-warning")
      .some(
        (item) =>
          item.textContent === t("radar-source-required") && !item.hidden,
      ),
  );
});

test("validation opens the relevant bulk editor without losing invalid text or the other draft", async () => {
  const { render, drafts, writes } = fixture();
  edit(render("settings").get(".radar-field-limit").children[1], "4");
  const page = render("profile");
  const before = "A".repeat(181);
  edit(page.get(".radar-profile-core"), before);
  await assert.rejects(page.save.click(), /settings/);
  assert.equal(page.get(".radar-profile-core").hidden, false);
  assert.equal(page.get(".radar-profile-core").value, before);
  assert.equal(drafts.settings.limit, 4);
  assert.equal(writes.length, 0);
  edit(page.get(".radar-profile-core"), "short");
  await page.save.click();
  assert.equal(drafts.profile, undefined);
  assert.equal(drafts.settings.limit, 4);
});

test("a deleted feed does not mark an untouched schedule as changed", () => {
  const { render, data } = fixture();
  data.failedSources = [3];
  data.settings.feedIds = [2, 3];
  data.nextRun = null;
  const { get, save } = render("settings");
  assert.equal(save.disabled, true);
  assert.equal(
    get(".radar-run-times").children.at(-1).textContent,
    t("radar-inactive"),
  );
  assert.ok(
    get(".radar-failed-name").textContent.includes(
      t("radar-source-unknown", { id: 3 }),
    ),
  );
});

test("opening local profile evidence is read-only and supports editing and closing", async () => {
  const { render, data, drafts, writes, title } = fixture();
  const stats = {
    papers: 3,
    months: 2,
    days: 7,
    agents: 4,
    notes: 2,
    annotations: 8,
    feedback: 0,
  };
  data.evidence = {
    summary: stats,
    entries: [
      {
        ...stats,
        kind: "core",
        label: "peer assessment",
        sources: [title, "Second title"],
      },
      {
        ...stats,
        kind: "representatives",
        label: title,
        sources: [],
        papers: 1,
      },
    ],
  };
  const { get, save, root } = render("profile");
  assert.deepEqual(
    get(".radar-option-main")
      .find(".radar-profile-cell")
      .map((cell) => cell.id),
    [
      "radar-profile-core",
      "radar-profile-recent",
      "radar-profile-emerging",
      "radar-profile-methods",
      "radar-profile-representatives",
    ],
  );
  const side = get(".radar-option-side");
  assert.equal(side.children[0], get(".profile-basis"));
  assert.equal(side.children[1], get("#profile-preferences"));
  assert.equal(get(".profile-metric-agents").children[1].textContent, "4");
  const core = get("#radar-profile-core");
  const term = core.querySelector(".radar-edit-entry");
  await term.click();
  assert.equal(term["aria-expanded"], "true");
  const detail = core.querySelector(".profile-detail");
  assert.equal(detail.hidden, false);
  assert.equal(
    detail.querySelector(".profile-sources").children[0].textContent,
    title,
  );
  assert.equal(save.disabled, true);
  assert.deepEqual(drafts, {});
  const rep = get(".radar-title-item").querySelector(".radar-edit-entry");
  await rep.click();
  assert.equal(detail.hidden, true);
  assert.equal(term["aria-expanded"], "false");
  assert.equal(rep["aria-expanded"], "true");
  root
    .querySelector(".radar-title-item")
    .querySelector(".profile-detail")
    .keydown({ key: "Escape", preventDefault() {} });
  assert.equal(rep["aria-expanded"], "false");
  await term.click();
  await core.querySelector(".profile-detail-edit").click();
  const input = core.querySelector(".radar-entry-input");
  edit(input, "Learning design");
  input.keydown({ key: "Enter", preventDefault() {} });
  assert.equal(
    core.querySelector(".radar-edit-entry")["aria-expanded"],
    undefined,
  );
  await save.click();
  assert.deepEqual(writes[0].settings.profileEdits, {
    core: ["Learning design"],
  });
  assert.doesNotMatch(JSON.stringify(writes), /Second title|agents|evidence/);
});

test("Agent totals reveal the per-action breakdown and supporting paper titles without changing a draft", () => {
  const { render, data, drafts, title } = fixture();
  data.evidence = {
    summary: {
      papers: 1,
      months: 1,
      days: 1,
      agents: 4,
      notes: 2,
      annotations: 1,
      agentCounts: { fulltext: 2, notes: 1, annotations: 1 },
    },
    entries: [],
    agentPapers: [{ title, count: 4 }],
  };
  const { get, save } = render("profile");
  const button = get(".profile-agent-toggle"),
    panel = get(".profile-agent-panel");
  assert.equal(panel.hidden, true);
  button.click();
  assert.equal(button["aria-expanded"], "true");
  assert.equal(panel.hidden, false);
  assert.equal(
    get(".profile-agent-papers").children[0].children[0].textContent,
    title,
  );
  assert.equal(
    get(".profile-agent-actions").children[0].children[0].textContent,
    "2",
  );
  button.click();
  assert.equal(panel.hidden, true);
  assert.equal(save.disabled, true);
  assert.deepEqual(drafts, {});
});
