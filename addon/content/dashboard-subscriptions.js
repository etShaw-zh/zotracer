/* global module, ZoTracerActivityLog, Zotero, URL */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else api.attach(ZoTracerActivityLog, Zotero, root.window);
})(globalThis, function () {
  function sourceNames(data) {
    return new Map(
      [...(data.archivedSources || []), ...data.sources].map((s) => [
        s.id,
        s.name,
      ]),
    );
  }
  function filterArticles(data, selected, query, sort) {
    const sources = sourceNames(data);
    const needle = query.trim().toLocaleLowerCase();
    return data.articles
      .filter(
        (a) =>
          (!selected.size || a.sourceIds.some((id) => selected.has(id))) &&
          (!needle ||
            [
              a.title,
              a.authors,
              a.journal,
              ...a.sourceIds.map((id) => sources.get(id)),
            ]
              .join(" ")
              .toLocaleLowerCase()
              .includes(needle)),
      )
      .sort((a, b) => {
        if (sort === "date")
          return (
            (Date.parse(b.publicationDate) || 0) -
              (Date.parse(a.publicationDate) || 0) ||
            String(a.title).localeCompare(String(b.title))
          );
        return (
          String(a[sort] || "").localeCompare(String(b[sort] || "")) ||
          a.id - b.id
        );
      });
  }
  function articleURL(article) {
    try {
      const url = new URL(article.url);
      if (["http:", "https:"].includes(url.protocol)) return url.href;
    } catch {
      /* Use DOI instead. */
    }
    const doi = String(article.doi || "")
      .trim()
      .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
      .replace(/^doi:\s*/i, "");
    return /^10\.\d{4,9}\/\S/i.test(doi)
      ? "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/")
      : null;
  }
  function createLoader(fetch, changed = () => {}) {
    const state = { data: null, loading: false, error: "" };
    let disposed = false;
    return {
      state,
      dispose() {
        disposed = true;
      },
      async load(force = false) {
        if (disposed || state.loading || (state.data && !force)) return;
        state.loading = true;
        state.error = "";
        changed();
        try {
          const data = await fetch();
          if (!disposed) state.data = data;
        } catch (error) {
          if (!disposed) state.error = error?.message || String(error);
        } finally {
          if (!disposed) {
            state.loading = false;
            changed();
          }
        }
      },
    };
  }
  function attach(ui, zotero, win) {
    const selection = new Set();
    let query = "",
      sourceQuery = "",
      expanded = false,
      sort = "date",
      page = 0;
    const loader = createLoader(
      async () => {
        if (!ui.manager)
          ui.manager = zotero.ZoTracer.DatabaseManager.getInstance();
        await ui.manager.init();
        const data = await ui.manager.getSubscriptions();
        const active = new Set(data.sources.map((source) => source.id));
        for (const id of selection) if (!active.has(id)) selection.delete(id);
        return data;
      },
      () => {
        if (ui.view === "subscriptions") draw.call(ui);
      },
    );
    win.addEventListener("unload", () => loader.dispose(), { once: true });
    function draw() {
      const host = this.byId("subscriptions-view");
      if (!host) return;
      host.replaceChildren();
      const node = (tag, cls, text) => this.node(tag, cls, text);
      const button = (text, action, cls = "") => {
        const b = node("button", cls, text);
        b.type = "button";
        b.addEventListener("click", action);
        return b;
      };
      const toolbar = node("div", "subscriptions-toolbar");
      const refresh = button(
        loader.state.loading ? "Refreshing…" : "Refresh",
        () => loader.load(true),
      );
      refresh.disabled = loader.state.loading;
      const sourcePanel = node("section", "subscriptions-sources");
      toolbar.append(node("h3", "", "Sources"), refresh);
      sourcePanel.append(toolbar);
      host.append(sourcePanel);
      const status = node("div", "subscriptions-status");
      status.setAttribute("role", "status");
      if (loader.state.error) {
        status.append(
          node(
            "span",
            "",
            "Unable to refresh subscriptions. " + loader.state.error,
          ),
          button("Retry", () => loader.load(true)),
        );
      } else if (loader.state.loading)
        status.textContent = "Loading recorded subscription activity…";
      status.hidden = !loader.state.loading && !loader.state.error;
      sourcePanel.append(status);
      const data = loader.state.data;
      if (!data) return;
      if (data.issues?.length)
        sourcePanel.append(
          node("p", "subscriptions-warning", data.issues.join(" ")),
        );
      const sourceInput = node("input", "subscriptions-search");
      sourceInput.type = "search";
      sourceInput.placeholder = "Find a source";
      sourceInput.setAttribute("aria-label", "Find a source");
      sourceInput.value = sourceQuery;
      sourceInput.addEventListener("input", () => {
        sourceQuery = sourceInput.value;
        renderSources();
      });
      sourcePanel.append(sourceInput);
      const cloud = node("div", "subscriptions-cloud");
      const more = button("", () => {
        expanded = !expanded;
        renderSources();
      });
      const renderSources = () => {
        cloud.replaceChildren();
        const all = button(
          "All · " + data.articles.length,
          () => {
            selection.clear();
            page = 0;
            draw.call(this);
          },
          "subscription-chip",
        );
        all.setAttribute("aria-pressed", String(!selection.size));
        cloud.append(all);
        const candidates = data.sources.filter(
          (s) =>
            selection.has(s.id) ||
            s.name
              .toLocaleLowerCase()
              .includes(sourceQuery.trim().toLocaleLowerCase()),
        );
        const selected = candidates.filter((s) => selection.has(s.id));
        const others = candidates.filter((s) => !selection.has(s.id));
        const visible = [
          ...selected,
          ...(expanded ? others : others.slice(0, 16)),
        ];
        for (const source of visible) {
          const chip = button(
            source.name + " · " + source.articleCount,
            () => {
              if (selection.has(source.id)) selection.delete(source.id);
              else selection.add(source.id);
              page = 0;
              draw.call(this);
            },
            "subscription-chip",
          );
          chip.setAttribute("aria-pressed", String(selection.has(source.id)));
          cloud.append(chip);
        }
        more.hidden = others.length <= 16;
        more.textContent = expanded
          ? "Show fewer sources"
          : "Show all " + candidates.length + " sources";
        more.setAttribute("aria-expanded", String(expanded));
      };
      sourcePanel.append(cloud, more);
      renderSources();
      const literature = node("section", "subscriptions-literature");
      const controls = node("div", "subscriptions-toolbar");
      controls.append(node("h3", "", "Literature"));
      const search = node("input", "subscriptions-search");
      search.type = "search";
      search.placeholder = "Search title, author, journal or source";
      search.setAttribute("aria-label", "Search literature");
      search.value = query;
      const select = node("select", "");
      select.setAttribute("aria-label", "Sort literature");
      for (const [value, label] of [
        ["date", "Newest publication"],
        ["title", "Title"],
        ["journal", "Journal"],
      ]) {
        const option = node("option", "", label);
        option.value = value;
        select.append(option);
      }
      select.value = sort;
      const results = node("div", "subscriptions-results");
      const renderResults = () => {
        results.replaceChildren();
        const articles = filterArticles(data, selection, query, sort);
        const pages = Math.max(1, Math.ceil(articles.length / 25));
        page = Math.min(page, pages - 1);
        results.append(
          node(
            "p",
            "subscriptions-count",
            articles.length +
              (articles.length === 1 ? " article" : " articles"),
          ),
        );
        if (!articles.length)
          results.append(
            node(
              "p",
              "subscriptions-empty",
              data.articles.length
                ? "No articles match your filters."
                : "No subscription articles recorded yet. New RSS items received while ZoTracer is running will appear here.",
            ),
          );
        else {
          const table = node("table", "subscriptions-table");
          const head = node("thead", "");
          const hr = node("tr", "");
          for (const text of ["Title", "Published", "Sources"]) {
            const th = node("th", "", text);
            th.scope = "col";
            hr.append(th);
          }
          head.append(hr);
          table.append(head);
          const body = node("tbody", "");
          const names = sourceNames(data);
          for (const article of articles.slice(page * 25, (page + 1) * 25)) {
            const row = node("tr", "");
            const title = node("td", "");
            const url = articleURL(article);
            if (url) {
              const link = node("a", "", article.title || "Untitled article");
              link.href = url;
              link.addEventListener("click", (event) => {
                event.preventDefault();
                zotero.launchURL(url);
              });
              title.append(link);
            } else if (article.localItemId && this.openArticle) {
              const link = button(
                article.title || "Untitled article",
                () => this.openArticle({ articleId: article.localItemId }),
                "subscription-item-link",
              );
              link.title = "Open in Zotero";
              title.append(link);
            } else title.textContent = article.title || "Untitled article";
            const metadata = [
              ...new Set(
                [article.authors, article.journal]
                  .map((value) => String(value || "").trim())
                  .filter(Boolean),
              ),
            ].join(" · ");
            if (metadata) {
              const detail = node("div", "subscription-metadata", metadata);
              detail.title = metadata;
              title.append(detail);
            }
            row.append(title);
            for (const text of [
              article.publicationDate || "—",
              article.sourceIds
                .map((id) => names.get(id) || "Archived source")
                .join(", "),
            ])
              row.append(node("td", "", text));
            body.append(row);
          }
          table.append(body);
          results.append(table);
        }
        const pager = node("div", "subscriptions-pagination");
        const previous = button("Previous", () => {
          page--;
          renderResults();
        });
        previous.disabled = page === 0;
        const next = button("Next", () => {
          page++;
          renderResults();
        });
        next.disabled = page >= pages - 1;
        pager.append(
          previous,
          node("span", "", "Page " + (page + 1) + " of " + pages),
          next,
        );
        results.append(pager);
      };
      search.addEventListener("input", () => {
        query = search.value;
        page = 0;
        renderResults();
      });
      select.addEventListener("change", () => {
        sort = select.value;
        page = 0;
        renderResults();
      });
      controls.append(search, select);
      literature.append(controls, results);
      host.append(literature);
      renderResults();
    }
    ui.renderSubscriptions = function () {
      draw.call(this);
      return loader.load();
    };
  }
  return { filterArticles, articleURL, createLoader, attach };
});
