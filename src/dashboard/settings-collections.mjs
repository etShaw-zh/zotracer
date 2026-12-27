import l10n from "./l10n.mjs";

const pref = "extensions.zotero.zotracer.dashboard.excludedCollections";
const tr = (key, args) => l10n.t("settings-collections-" + key, args);

function readSelection(zotero) {
  try {
    const saved = JSON.parse(zotero.Prefs.get(pref, true) || "[]");
    if (Array.isArray(saved)) return new Set(saved);
  } catch {
    // A missing or malformed list is also ignored by the statistics filter.
  }
  return new Set();
}

function collectionPaths(zotero, onError) {
  const entries = [];
  for (const lib of zotero.Libraries?.getAll?.() || []) {
    if (!["user", "group"].includes(lib.libraryType)) continue;
    try {
      const items = zotero.Collections.getByLibrary(lib.libraryID, true).filter(
        (c) => !c.deleted,
      );
      const byId = new Map(items.map((c) => [c.id, c]));
      const name = lib.name || zotero.Libraries.getName(lib.libraryID);
      const id = (c) => lib.libraryID + ":" + c.key;
      for (const item of items) {
        const parents = new Set();
        for (let c = item; c && !parents.has(c); c = byId.get(c.parentID))
          parents.add(c);
        const chain = [...parents].reverse();
        entries.push({
          key: id(item),
          path: [name, ...chain.map((c) => c.name)].join(" / "),
          ancestors: chain.slice(0, -1).map(id),
        });
      }
    } catch (error) {
      onError(error);
    }
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

// Keep the applied keys separate from the draft. A child inherits its
// parent's exclusion without adding a new key to either selection.
export function createCollectionPicker({
  ui,
  zotero,
  disclosure,
  button,
  node,
}) {
  let saved, draft;
  let query = "",
    onlySelected = false,
    feedback = "";

  return function buildCollectionPicker(panel) {
    saved ??= readSelection(zotero);
    draft ??= new Set(saved);
    const details = disclosure(
      "settings-collections-title",
      "settings-details settings-collections",
      "settings-collections",
    );
    const count = node("span", "settings-collection-count");
    count.id = "settings-collections-count";
    const pending = node("span", "settings-collection-pending", tr("pending"));
    pending.id = "settings-collections-pending";
    const info = node("span", "settings-collection-summary");
    info.setAttribute("role", "status");
    info.append(count, pending);
    details.children[0].append(info);
    panel.append(details);
    function updateSummary() {
      const dirty =
        draft.size !== saved.size || [...draft].some((k) => !saved.has(k));
      pending.hidden = !dirty;
      count.textContent = dirty
        ? tr("selected", { count: draft.size })
        : draft.size
          ? tr("count", { count: draft.size })
          : tr("none");
      return dirty;
    }
    updateSummary();
    let built = false;
    function populate() {
      if (!details.open || built) return;
      built = true;
      const search = node("input", "settings-select");
      search.type = "search";
      search.placeholder = tr("search");
      search.setAttribute("aria-label", search.placeholder);
      search.id = "settings-collections-search";
      search.value = query;
      search.addEventListener("input", () => {
        query = search.value;
        render();
      });
      const only = button(
        tr("only"),
        () => {
          onlySelected = !onlySelected;
          render();
        },
        "settings-button",
      );
      only.id = "settings-collections-only";
      const tools = node("div", "settings-collection-tools");
      tools.append(search, only);
      const list = node("div", "settings-collection-list");
      const status = node("span", "settings-note");
      status.id = "settings-collections-status";
      status.setAttribute("role", "status");
      const entries = collectionPaths(zotero, (error) => {
        ui.debug?.("collections", String(error));
        feedback = "settings-updates-failed";
      });

      function resetSearch() {
        search.value = query = "";
        onlySelected = false;
      }
      const clear = button(
        tr("clear"),
        () => {
          draft.clear();
          feedback = "";
          resetSearch();
          render();
        },
        "settings-button",
      );
      clear.id = "settings-collections-clear";
      const restore = button(
        tr("restore"),
        () => {
          draft = new Set(saved);
          feedback = "";
          resetSearch();
          render();
        },
        "settings-button",
      );
      restore.id = "settings-collections-restore";
      const apply = button(
        tr("apply"),
        async () => {
          try {
            zotero.Prefs.set(pref, JSON.stringify([...draft].sort()), true);
          } catch {
            feedback = "settings-save-failed";
            sync();
            return;
          }
          saved = new Set(draft);
          feedback = "settings-updates-saved";
          resetSearch();
          render();
          await ui.loadData?.();
        },
        "button primary",
      );
      apply.id = "settings-collections-apply";
      const actions = node("div", "settings-row");
      actions.append(status, clear, restore, apply);
      const results = node("div", "settings-collection-results");
      results.append(list, actions);
      details.append(
        node("p", "settings-description", tr("note")),
        tools,
        results,
      );

      const inherited = tr("inherited");
      const visible = [];
      function sync() {
        for (const { check, hint, entry } of visible) {
          check.disabled = entry.ancestors.some((key) => draft.has(key));
          check.checked = check.disabled || draft.has(entry.key);
          hint.hidden = !check.disabled;
        }
        clear.disabled = !draft.size;
        const dirty = updateSummary();
        apply.disabled = !dirty;
        restore.hidden = !dirty;
        status.textContent = feedback ? l10n.t(feedback) : "";
        status.setAttribute("data-error", String(feedback.endsWith("-failed")));
      }
      function render() {
        visible.length = 0;
        only.setAttribute("aria-pressed", String(onlySelected));
        const needle = query.trim().toLocaleLowerCase();
        const labels = [];
        for (const entry of entries) {
          if (onlySelected && !draft.has(entry.key)) continue;
          if (needle && !entry.path.toLocaleLowerCase().includes(needle))
            continue;
          const label = node("label", "settings-collection-option");
          const check = node("input");
          const hint = node("span", "settings-collection-inherited", inherited);
          check.type = "checkbox";
          check.value = entry.key;
          visible.push({ check, hint, entry });
          check.addEventListener("change", () => {
            if (check.checked) draft.add(entry.key);
            else draft.delete(entry.key);
            feedback = "";
            if (!onlySelected) {
              sync();
              return;
            }
            const index = visible.findIndex((item) => item.check === check);
            render();
            // The focused checkbox just left the filtered list.
            (
              visible.slice(index).find((item) => !item.check.disabled)
                ?.check ||
              visible
                .slice(0, index)
                .reverse()
                .find((item) => !item.check.disabled)?.check ||
              only
            ).focus();
          });
          label.append(check, node("span", "", entry.path), hint);
          labels.push(label);
        }
        if (!labels.length)
          labels.push(
            node(
              "p",
              "settings-note",
              tr(onlySelected && !draft.size ? "none" : "empty"),
            ),
          );
        list.replaceChildren(...labels);
        sync();
      }
      render();
    }
    details.addEventListener("toggle", populate);
    populate();
  };
}
