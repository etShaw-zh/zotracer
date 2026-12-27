import l10n from "./l10n.mjs";

const tr = (key, args) => l10n.t("rank-journal-" + key, args);
const formatNumber = (n) => n.slice(0, 4) + "-" + n.slice(4);
export const issns = (journal) =>
  (journal.identifiers || []).map(formatNumber).join(" / ");

export function renderJournalTools(ui, kind, ranks, index) {
  const host = ui.byId("ranking-journal-tools");
  if (!host) return;
  host.replaceChildren();
  host.hidden = kind !== "journals";
  if (host.hidden) return;
  const pending = ranks.filter((rank) => rank.unresolved);
  function action(mode, label) {
    const button = ui.node("button", "journal-tool " + mode, label);
    button.type = "button";
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () =>
      ui.openRankingDialog(
        "journals",
        {
          mode,
          articleIDs:
            mode === "batch" ? pending.flatMap((r) => r.articleIDs) : [],
        },
        index,
      ),
    );
    host.append(button);
  }
  if (pending.length)
    action(
      "batch",
      tr("batch-count", {
        titles: pending.length,
        count: pending.reduce((sum, rank) => sum + rank.articleIDs.length, 0),
      }),
    );
  action(
    "rules",
    tr("rules") + " · " + Object.keys(index.choices.journalRules || {}).length,
  );
}

function option(make, value, text) {
  const node = make("option", "", text);
  node.value = value;
  return node;
}

function candidateOptions(make, select, candidates) {
  for (const c of candidates) {
    const label =
      c.journal.name +
      " · ISSN " +
      issns(c.journal) +
      " · " +
      tr("papers", { count: c.count });
    select.append(option(make, c.key, label));
  }
}

function sample(make, block, select, candidates) {
  const example = make("small", "identity-example");
  function update() {
    const title = candidates.find((c) => c.key === select.value)?.title;
    example.hidden = !title;
    example.textContent = title
      ? l10n.t("rank-identity-papers") + " · " + title
      : "";
    example.title = example.textContent;
  }
  block.append(example);
  update();
  return update;
}

function checkbox(make, parent, cls, text, checked, change) {
  const label = make("label", cls);
  const input = make("input");
  input.type = "checkbox";
  input.checked = checked;
  input.addEventListener("change", () => change(input.checked));
  label.append(input, make("span", "", text));
  parent.append(label);
  return input;
}

function evidence(item) {
  const j = item.row.journal;
  const numbers = [j.sourceIssn, j.sourceEissn]
    .filter(Boolean)
    .join(" / ")
    .replace(/\b(\d{4})(\d{3}[\dXx])\b/g, "$1-$2");
  return numbers ? "ISSN " + numbers : tr("no-issn");
}

function title(item) {
  return item.row.title || item.row.articleKey || item.row.journal.name;
}

// The disclosure is lazy so a large journal never creates hundreds of inputs
// before the user asks to inspect individual papers.
function paperSelection(make, block, items, selected, changed) {
  const details = make("details", "journal-papers");
  const summary = make("summary");
  function count() {
    summary.textContent = tr("selected", {
      count: selected.size,
      total: items.length,
    });
  }
  count();
  details.append(summary);
  block.append(details);
  let built = false;
  details.addEventListener("toggle", () => {
    if (!details.open || built) return;
    built = true;
    const checks = [];
    const all = checkbox(
      make,
      details,
      "journal-check journal-all",
      tr("all"),
      true,
      (checked) => {
        selected.clear();
        for (const [i, item] of items.entries()) {
          checks[i].checked = checked;
          if (checked) selected.add(item);
        }
        count();
        changed();
      },
    );
    for (const item of items) {
      checks.push(
        checkbox(
          make,
          details,
          "journal-check",
          title(item) + " · " + evidence(item),
          true,
          (checked) => {
            if (checked) selected.add(item);
            else selected.delete(item);
            all.checked = selected.size === items.length;
            all.indeterminate = selected.size > 0 && !all.checked;
            count();
            changed();
          },
        ),
      );
    }
  });
}

function suggestionLine(
  make,
  block,
  suggestion,
  select,
  update,
  proposals,
  untouched,
) {
  const { target, reason, total } = suggestion;
  const line = make("div", "journal-suggestion");
  const text =
    tr("suggest") +
    " ISSN " +
    formatNumber(target.key) +
    " · " +
    tr("by-" + reason, { count: target.count, total });
  const apply = make("button", "text-button", tr("use"));
  apply.type = "button";
  function use() {
    select.value = target.key;
    update();
  }
  apply.addEventListener("click", use);

  proposals.push(() => {
    if (untouched() && !select.value && !select.disabled) use();
  });
  line.append(make("span", "", text), apply);
  block.append(line);
}

function groupEditor(make, list, group, rank, changed, proposals) {
  const { items, candidates, choice, name, abbreviation } = group;
  const first = items[0];
  const many = items.length > 1;
  const block = make("div", "identity-paper");
  const heading = [name, abbreviation].filter(Boolean).join(" · ");
  if (many || abbreviation || rank.mode === "batch")
    block.append(make("strong", "journal-name", heading));
  if (!many)
    block.append(
      make("strong", "", title(first)),
      make("small", "", evidence(first)),
    );
  block.append(
    make(
      "p",
      "",
      tr(group.fromRule ? "linked" : many ? "multiple" : group.reason),
    ),
  );
  const selected = new Set(items);
  if (many) paperSelection(make, block, items, selected, update);
  const select = make("select");
  select.setAttribute(
    "aria-label",
    tr("review") + " · " + (many ? heading : title(first)),
  );
  if (first.activeRule && !group.fromRule)
    select.append(option(make, "inherit", tr("inherit")));
  select.append(
    option(make, "", tr(first.automatic && choice ? "reset" : "pending")),
  );
  candidateOptions(make, select, candidates);
  select.append(
    option(make, "separate", tr(many ? "separate-each" : "separate")),
  );
  select.value = choice;
  let untouched = true;
  if (group.suggestion)
    suggestionLine(
      make,
      block,
      group.suggestion,
      select,
      update,
      proposals,
      () => untouched,
    );
  block.append(select);
  const showSample = sample(make, block, select, candidates);
  let remember;
  if (group.ruleKey && !first.hasRule && !choice) {
    remember = checkbox(
      make,
      block,
      "journal-check journal-remember",
      tr("remember"),
      false,
      update,
    );
  }
  const mayRemember = () =>
    selected.size === items.length &&
    candidates.some((c) => c.key === select.value);
  function update() {
    if (remember) {
      remember.disabled = !mayRemember();
      if (remember.disabled) remember.checked = false;
    }
    select.disabled = !selected.size;
    showSample();
    changed();
  }
  if (remember) remember.disabled = true;
  select.addEventListener("change", () => {
    untouched = false;
    update();
  });
  list.append(block);
  return (edits, ruleEdits) => {
    if (select.value === choice) return;
    if (remember?.checked && mayRemember()) {
      ruleEdits.set(group, select.value);
      for (const item of selected) if (item.manual) edits.set(item, "inherit");
    } else {
      for (const item of selected) edits.set(item, select.value);
    }
  };
}

function ruleEditor(make, list, rule, changed) {
  const block = make("div", "identity-paper");
  const heading = [rule.name, rule.abbreviation].filter(Boolean).join(" · ");
  block.append(
    make(
      "strong",
      "journal-name",
      heading + " → ISSN " + formatNumber(rule.target),
    ),
  );
  block.append(
    make(
      "p",
      "",
      rule.active ? tr("affected", { count: rule.affected }) : tr("paused"),
    ),
  );
  const select = make("select");
  select.setAttribute("aria-label", tr("rules") + " · " + heading);
  const original = rule.active ? rule.target : "";
  if (!rule.active) select.append(option(make, "", tr("keep-paused")));
  if (rule.candidates.length > 1)
    candidateOptions(make, select, rule.candidates);
  select.value = original;
  select.hidden = rule.candidates.length < 2;
  block.append(select);
  const showSample = sample(make, block, select, rule.candidates);
  select.addEventListener("change", () => {
    showSample();
    changed();
  });
  const remove = make("button", "text-button journal-delete", tr("remove"));
  remove.type = "button";
  let deleted = false;
  remove.addEventListener("click", () => {
    deleted = !deleted;
    remove.textContent = tr(deleted ? "undo" : "remove");
    block.setAttribute("data-removed", String(deleted));
    select.disabled = deleted;
    changed();
  });
  block.append(remove);
  list.append(block);
  return (_, ruleEdits) => {
    if (deleted) ruleEdits.set(rule, "");
    else if (select.value !== original) ruleEdits.set(rule, select.value);
  };
}

export function journalEditor(make, panel, rank, index, save) {
  const list = make("div", "identity-list");
  const managing = rank.mode === "rules";
  if (!rank.mode) panel.append(make("strong", "identity-journal", rank.title));
  const proposals = [];
  let applying = false;
  const editors = managing
    ? index.journalRules().map((r) => ruleEditor(make, list, r, changed))
    : index
        .journalGroups(rank.articleIDs)
        .map((g) => groupEditor(make, list, g, rank, changed, proposals));
  if (proposals.length > 1) {
    const apply = make(
      "button",
      "journal-tool journal-proposals",
      tr("apply-all", { count: proposals.length }),
    );
    apply.type = "button";
    apply.addEventListener("click", () => {
      applying = true;
      for (const use of proposals) use();
      applying = false;
      changed();
    });
    panel.append(apply);
  }
  panel.append(list);
  if (!editors.length)
    list.append(make("p", "identity-no-results", tr("empty")));
  function draft() {
    const edits = new Map(),
      rules = new Map();
    for (const collect of editors) collect(edits, rules);
    return [edits, rules];
  }
  function changed() {
    if (applying) return;
    const [edits, rules] = draft();
    save.disabled = !edits.size && !rules.size;
  }
  return () => index.confirmJournals(...draft());
}
