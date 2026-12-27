// Keep item overrides keyed to the original observation, including its library.
// The key is compatible with the original single-paper review dialog.
function journalKey(row, name) {
  const j = row.journal;
  return JSON.stringify([
    row.libraryId,
    row.articleKey || row.articleId,
    name(j.sourceName || j.name),
    j.identityStatus,
    j.sourceIssn || "",
    j.sourceEissn || "",
  ]);
}

const compactAbbr = (text) =>
  String(text || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.\s]+/gu, "");
// Bind the decision to full sets of validated ISSNs, never to local database IDs.
const signature = (candidates) =>
  JSON.stringify(
    candidates.map((c) => [...c.journal.identifiers].sort()).sort(),
  );

function recommend(candidates, name, abbr) {
  if (candidates.length < 2) return null;
  const total = candidates.reduce((sum, c) => sum + c.count, 0);
  if (abbr) {
    const matches = candidates.filter((c) => c.abbreviations.has(abbr));
    if (matches.length === 1)
      return { target: matches[0], reason: "abbr", total };
    if (!matches.length && candidates.some((c) => c.abbreviations.size))
      return null;
  }
  const exact = candidates.filter((c) => c.titles.has(name));
  if (exact.length === 1) return { target: exact[0], reason: "title", total };
  const majority = candidates.find((c) => c.count * 2 > total && c.count >= 2);
  return majority ? { target: majority, reason: "majority", total } : null;
}

export function journalIndex(base, choices) {
  const rules = choices.journalRules || {};
  const issues = new Map();
  const byName = new Map(),
    byIssn = new Map();
  let indexed = false;
  function indexJournals() {
    if (indexed) return;
    const known = new Map();
    for (const row of base.lookup.values()) {
      const j = row.journal;
      if (!base.identified(j) || !j.identifiers?.length) continue;
      if (!known.has(j.id))
        known.set(j.id, {
          key: j.identifiers[0],
          journal: j,
          title: row.title,
          count: 0,
          titles: new Set(),
          abbreviations: new Set(),
        });
      const entry = known.get(j.id);
      entry.count++;
      entry.title ||= row.title;
      entry.titles.add(base.journalName(j.name));
      if (j.abbreviation) entry.abbreviations.add(compactAbbr(j.abbreviation));
      for (const number of j.identifiers) byIssn.set(number, entry);
      for (const alias of [j.name, j.sourceName]) {
        const key = base.journalName(alias);
        if (!key) continue;
        if (!byName.has(key)) byName.set(key, new Map());
        byName.get(key).set(j.id, entry);
      }
    }
    indexed = true;
  }
  function matchesFor(j) {
    indexJournals();
    if (j.identityStatus !== "conflict")
      return [...(byName.get(base.journalName(j.name))?.values() || [])];
    const matches = new Set();
    for (const source of [j.sourceIssn, j.sourceEissn]) {
      for (const raw of String(source || "").match(/\b\d{4}-?\d{3}[\dXx]\b/g) ||
        []) {
        const target = byIssn.get(raw.replace("-", "").toUpperCase());
        if (target) matches.add(target);
      }
    }
    return [...matches];
  }
  function ruleKey(j) {
    return j.identityStatus === "conflict"
      ? null
      : JSON.stringify([
          base.journalName(j.name),
          base.journalName(j.sourceName || j.name),
          compactAbbr(j.abbreviation),
        ]);
  }
  function validRule(rule, candidates) {
    return (
      candidates.length > 1 &&
      rule.signature === signature(candidates) &&
      candidates.some((c) => c.key === rule.target)
    );
  }
  const savedFor = (row) =>
    choices.journals?.[journalKey(row, base.journalName)];
  function hasJournalChoice(id) {
    const row = base.lookup.get(id),
      j = row?.journal;
    return !!(
      j &&
      !base.identified(j) &&
      (savedFor(row) || (choices.journalRules && rules[ruleKey(j)]))
    );
  }
  function issueFor(id) {
    if (issues.has(id)) return issues.get(id);
    const row = base.lookup.get(id),
      j = row?.journal;
    if (!j || base.identified(j)) return;
    const key = journalKey(row, base.journalName);
    const saved = choices.journals?.[key];
    const link = ruleKey(j);
    const rule = link && rules[link];
    const automatic = ![...base.entities(id, "journals").values()].some(
      (j) => j.unresolved,
    );
    if (automatic && !saved && !rule) return;
    const candidates = matchesFor(j);
    const active = !!rule && validRule(rule, candidates);
    const target = saved || (active && rule.target);
    const match = byIssn.get(target);
    const choice =
      target === "separate"
        ? target
        : match && candidates.includes(match)
          ? match.key
          : "";
    const stale = saved ? saved !== "pending" && !choice : rule && !active;
    const reason = stale
      ? "stale"
      : !link
        ? "conflict"
        : automatic
          ? "automatic"
          : "same-name";
    const issue = {
      key,
      row,
      reason,
      choice,
      candidates,
      automatic,
      ruleKey: link,
      manual: !!saved,
      hasRule: !!rule,
      fromRule: active && !saved,
      activeRule: active,
    };
    issues.set(id, issue);
    return issue;
  }
  function journalIssues(ids) {
    return [...new Set(ids)].map(issueFor).filter(Boolean);
  }
  function journalGroups(ids) {
    const groups = new Map();
    for (const item of journalIssues(ids)) {
      const j = item.row.journal;
      const { ruleKey, choice, reason, candidates, fromRule } = item;
      // Never batch conflicts, missing evidence or previously invalidated choices.
      const eligible =
        ruleKey && reason === "same-name" && candidates.length > 1;
      const key = eligible
        ? JSON.stringify([
            ruleKey,
            signature(candidates),
            choice,
            fromRule,
            item.manual,
          ])
        : item.key;
      if (!groups.has(key))
        groups.set(key, {
          items: [],
          ruleKey: eligible ? ruleKey : null,
          name: j.name,
          abbreviation: j.abbreviation,
          candidates,
          choice,
          reason,
          fromRule,
          suggestion:
            eligible && !choice && !item.manual
              ? recommend(
                  candidates,
                  base.journalName(j.sourceName || j.name),
                  compactAbbr(j.abbreviation),
                )
              : null,
        });
      groups.get(key).items.push(item);
    }
    return [...groups.values()];
  }
  function journalRules() {
    const list = new Map();
    for (const [key, rule] of Object.entries(rules)) {
      const candidates = matchesFor(rule);
      list.set(key, {
        ...rule,
        ruleKey: key,
        candidates,
        affected: 0,
        active: validRule(rule, candidates),
      });
    }
    if (list.size)
      for (const row of base.lookup.values()) {
        const j = row.journal;
        if (!j || base.identified(j)) continue;
        const entry = list.get(ruleKey(j));
        if (entry && !savedFor(row)) entry.affected++;
      }
    return [...list.values()];
  }
  function confirmJournals(edits, ruleEdits = new Map()) {
    const journals = { ...choices.journals };
    const journalRules = { ...rules };
    for (const [group, choice] of ruleEdits) {
      const { ruleKey: key, name, abbreviation, candidates } = group;
      if (!key) throw new Error("No reusable journal evidence");
      if (!choice) delete journalRules[key];
      else {
        if (candidates.length < 2 || !candidates.some((c) => c.key === choice))
          throw new Error("Unknown journal rule");
        journalRules[key] = {
          name,
          abbreviation,
          target: choice,
          signature: signature(candidates),
        };
      }
    }
    for (const [issue, choice] of edits) {
      if (choice === "inherit") delete journals[issue.key];
      else if (!choice) {
        if (issue.activeRule) journals[issue.key] = "pending";
        else delete journals[issue.key];
      } else if (
        choice === "separate" ||
        issue.candidates.some((c) => c.key === choice)
      )
        journals[issue.key] = choice;
      else throw new Error("Unknown journal");
    }
    return { ...choices, journals, ...(ruleEdits.size && { journalRules }) };
  }
  function journalEntity(id, original) {
    if (!hasJournalChoice(id)) return original;
    const issue = issueFor(id),
      name = issue.row.journal.name;
    if (!issue.choice) {
      const key = "ambiguous:" + base.journalName(name);
      return new Map([[key, { id: key, name, unresolved: true }]]);
    }
    if (issue.choice === "separate") {
      const key = "separate:" + issue.key;
      return new Map([[key, { id: key, name }]]);
    }
    const match = byIssn.get(issue.choice).journal;
    return new Map([[match.id, match]]);
  }
  return {
    journalEntity,
    hasJournalChoice,
    journalIssues,
    journalGroups,
    journalRules,
    confirmJournals,
  };
}
