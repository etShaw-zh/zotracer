import { issns, journalEditor } from "./journal-review.mjs";
import l10n from "./l10n.mjs";
import { saveRankingChoices } from "./ranking-identities.mjs";

const tr = (id) => l10n.t("rank-" + id);
const normalized = (text) =>
  text.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");

function actionFor(kind, rank, index) {
  if (kind === "authors" && rank.title)
    return index.links.has(rank.identityKey) ? "author-manage" : "author-link";
  if (kind !== "journals") return;
  if (rank.mode) return "journal-" + rank.mode;
  if (rank.unresolved) return "journal-review";
  if (rank.articleIDs.some(index.hasJournalChoice)) return "journal-manage";
}

export function appendIdentityAction(ui, wrapper, info, kind, rank, index) {
  if (kind === "articles") return;
  const action = actionFor(kind, rank, index);
  let detail;
  if (kind === "journals" && !rank.unresolved) {
    const entry = index
      .entities(rank.articleIDs[0], "journals")
      .get(rank.identityKey);
    if (entry) detail = issns(entry);
    if (detail) detail = "ISSN " + detail;
  } else if (kind === "authors" && index.links.has(rank.identityKey)) {
    detail = index.links
      .get(rank.identityKey)
      .slice(1)
      .map((key) => index.authors().get(key).name)
      .join(" · ");
  }
  if (detail) {
    const note = ui.node("small", "rank-identity-detail", detail);
    note.title = detail;
    info.append(note);
  }
  if (!action) return;
  const button = ui.node(
    "button",
    "rank-identity-action " + action,
    tr(action),
  );
  button.type = "button";
  button.setAttribute("aria-label", tr(action) + " · " + rank.title);
  button.setAttribute("aria-haspopup", "dialog");
  button.addEventListener("click", () =>
    ui.openRankingDialog(kind, rank, index),
  );
  wrapper.append(button);
}

export function openRankingDialog(
  ui,
  { dialog, closeModal, prefs },
  kind,
  rank,
  index,
) {
  const make = (...args) => ui.node(...args);
  const panel = dialog(tr(actionFor(kind, rank, index)));
  panel.classList.add("ranking-dialog");
  const author = kind === "authors";
  if (!author) panel.classList.add("journal-dialog");
  const error = make("p", "identity-error");
  error.setAttribute("role", "alert");
  error.hidden = true;
  const footer = make("div", "identity-footer");
  const cancel = make("button", "button", tr("identity-cancel"));
  const save = make("button", "button primary", tr("identity-save"));
  save.disabled = true;
  cancel.addEventListener("click", closeModal);
  footer.append(make("span", "", tr("identity-scope")), cancel, save);
  panel.append(
    make(
      "p",
      "identity-hint",
      tr(
        author
          ? "author-hint"
          : rank.mode === "rules"
            ? "journal-rule-hint"
            : "journal-hint",
      ),
    ),
  );
  const edit = author
    ? authorEditor(make, panel, rank, index, save)
    : journalEditor(make, panel, rank, index, save);
  save.addEventListener("click", () => {
    try {
      saveRankingChoices(prefs, index.choices, edit());
    } catch {
      error.textContent = tr("identity-error");
      error.hidden = false;
      return;
    }
    closeModal();
    ui.renderRankings();
    globalThis.document
      ?.querySelector?.('[data-ranking="' + kind + '"]')
      ?.focus?.({ preventScroll: true });
  });
  panel.append(error, footer);
  panel.querySelector?.("input[type=search], select")?.focus?.();
}

function option(make, value, text) {
  const opt = make("option", "", text);
  opt.value = value;
  return opt;
}

function authorEditor(make, panel, rank, index, save) {
  const catalog = index.authors();
  const current = rank.identityKey;
  const original = index.links.get(current) || [current];
  const selected = new Set(original);
  const fixed = make("div", "identity-primary");
  const primary = make("select");
  primary.setAttribute("aria-label", tr("author-primary"));
  const unlink = make("button", "text-button", tr("author-unlink"));
  unlink.hidden = original.length === 1;
  fixed.append(make("span", "", tr("author-primary")), primary, unlink);
  const search = make("input", "identity-search");
  search.type = "search";
  search.placeholder = tr("author-search");
  search.setAttribute("aria-label", search.placeholder);
  const list = make("div", "identity-list");
  const conflict = make("p", "identity-conflict", tr("author-conflict"));
  panel.append(fixed, search, list, conflict);
  const candidates = [...catalog.values()].filter(
    ({ key }) => !index.links.has(key) || selected.has(key),
  );
  candidates.sort(
    (a, b) => b.papers.length - a.papers.length || a.name.localeCompare(b.name),
  );
  let limit = 40;
  function updatePrimary() {
    const chosen = selected.has(primary.value) ? primary.value : current;
    primary.replaceChildren(
      ...[...selected].map((key) => option(make, key, catalog.get(key).name)),
    );
    primary.value = chosen;
    primary.disabled = selected.size === 1;
    unlink.disabled = selected.size === 1;
    save.disabled =
      chosen === current &&
      original.length === selected.size &&
      original.every((key) => selected.has(key));
  }
  function render() {
    const term = normalized(search.value);
    const orcid = [...selected].find((key) => key.startsWith("orcid:"));
    const ambiguous = catalog.get(current).ambiguous;
    const fragment = [];
    let count = 0,
      blocked = false;
    function add(entry) {
      const { key, papers } = entry;
      const active = selected.has(key);
      const disabled =
        entry.ambiguous ||
        ambiguous ||
        (orcid && key.startsWith("orcid:") && key !== orcid);
      const label = make(
        "label",
        "identity-choice" +
          (active ? " selected" : "") +
          (disabled ? " incompatible" : ""),
      );
      const checkbox = make("input");
      checkbox.type = "checkbox";
      checkbox.checked = active;
      checkbox.disabled = key === current || !!disabled;
      const text = make("span", "identity-entry");
      text.append(make("strong", "", [...entry.names].join(" · ")));
      const note = [
        entry.orcid && "ORCID " + entry.orcid,
        tr("identity-papers") + " · " + papers.length,
      ]
        .filter(Boolean)
        .join("  ·  ");
      text.append(make("small", "", note));
      if (papers[0].title)
        text.append(make("span", "identity-example", papers[0].title));
      label.title = papers
        .slice(0, 4)
        .map((p) => p.title)
        .filter(Boolean)
        .join("\n");
      label.append(checkbox, text);
      if (disabled) blocked = true;
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) selected.add(key);
        else selected.delete(key);
        updatePrimary();
        render();
        list.scrollTop = 0;
        search.focus();
      });
      fragment.push(label);
    }
    for (const key of selected) add(catalog.get(key));
    for (const entry of candidates) {
      if (selected.has(entry.key)) continue;
      if (
        term &&
        !normalized([...entry.names, entry.orcid].join(" ")).includes(term)
      )
        continue;
      if (++count > limit) break;
      add(entry);
    }
    if (!count && selected.size === 1)
      fragment.push(make("p", "identity-no-results", tr("author-empty")));
    if (count > limit) {
      const more = make("button", "text-button", tr("identity-more"));
      more.addEventListener("click", () => {
        limit += 40;
        render();
      });
      fragment.push(more);
    }
    conflict.hidden = !blocked;
    list.replaceChildren(...fragment);
  }
  unlink.addEventListener("click", () => {
    selected.clear();
    selected.add(current);
    updatePrimary();
    render();
  });
  primary.addEventListener("change", updatePrimary);
  search.addEventListener("input", () => {
    limit = 40;
    render();
    list.scrollTop = 0;
  });
  updatePrimary();
  render();
  return () => index.linkAuthors(current, [primary.value, ...selected]);
}
