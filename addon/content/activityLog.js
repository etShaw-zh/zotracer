/* global ZoTracerDashboard, Zotero */
const ZoTracerActivityLog = {
  activities: [],
  relations: [],
  libraries: [],
  filtered: [],
  period: "month",
  view: "overview",
  ranking: "articles",
  tags: new Set(),
  colors: new Set(),
  page: 0,
  pageSize: 35,
  ready: false,
  bound: false,
  focusedArticles: null,
  breakdown: "daily",
  collectionParent: null,
  collectionFocus: null,
  scope: "all",
  groupId: null,
  collections: [],
  periodAnchor: null,
  viewedDays: new Map(),
  get model() {
    return globalThis.ZoTracerDashboard;
  },
  byId(id) {
    return globalThis.document.getElementById(id);
  },
  node(tag, className, text) {
    const node = globalThis.document.createElementNS(
      "http://www.w3.org/1999/xhtml",
      tag,
    );
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  },
  icon(name) {
    const paths = {
      chart: "M4 18V9m5 9V4m5 14v-7m5 7V7M3 21h18",
      history: "M3 10a9 9 0 1 1 2 9M3 4v6h6m3-4v6l4 2",
      trophy:
        "M8 3h8v7a4 4 0 0 1-8 0V3Zm0 2H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4m-4 2v5m-4 2h8",
      award:
        "M8 14 6 22l6-3 6 3-2-8M12 3l2 1 2-1 1 3 2 1-1 3 1 2-3 1-1 2-3-1-2 1-1-3-2-1 1-3-1-2 3-1 1-2Z",
      book: "M12 5C8 2 5 3 3 4v15c4-2 7-1 9 1m0-15c4-3 7-2 9-1v15c-4-2-7-1-9 1V5Z",
      people:
        "M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8-1a2 2 0 1 0 0-4m-14 15v-2a6 6 0 0 1 12 0v2m3-6c3 0 4 2 4 5",
      journal: "M5 3h14v18H5V3Zm4 5h6m-6 4h6m-6 4h4",
      arrow: "M5 12h14m-5-5 5 5-5 5",
      chevron: "m9 6 6 6-6 6",
      rss: "M5 5a14 14 0 0 1 14 14M5 11a8 8 0 0 1 8 8M5 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
      sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
      moon: "M20 15.5A9 9 0 0 1 8.5 4 9 9 0 1 0 20 15.5Z",
      monitor: "M3 4h18v13H3V4Zm5 17h8m-4-4v4",
      github:
        "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38v-1.49c-2.23.48-2.69-.94-2.69-.94-.36-.92-.89-1.16-.89-1.16-.73-.5.06-.49.06-.49.8.06 1.22.82 1.22.82.71 1.21 1.87.86 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.03 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.74.54 1.48v2.2c0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z",
      search: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 6 6",
      filter: "M4 6h16M7 12h10m-7 6h4",
      refresh:
        "M20 10a8 8 0 0 0-14-5L3 8m0-5v5h5m-4 6a8 8 0 0 0 14 5l3-3m0 5v-5h-5",
      download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
      share: "M14 3h7v7m0-7L10 14m0-9H3v16h16v-7",
      pen: "m4 16 12-12 4 4L8 20l-5 1 1-5Zm10-10 4 4",
      note: "M5 3h14v18H5V3Zm4 5h6m-6 4h6m-6 4h4",
      calendar: "M4 5h16v16H4V5Zm0 5h16M8 3v4m8-4v4m-9 7h2m4 0h2m-8 3h2",
      layers: "m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 18l9 5 9-5",
      spark: "m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3 3-7Z",
    };
    const svg = globalThis.document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
    for (const [key, value] of Object.entries({
      viewBox: "0 0 24 24",
      width: "18",
      height: "18",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    }))
      svg.setAttribute(key, value);
    if (name === "github") {
      svg.setAttribute("viewBox", "0 0 16 16");
      svg.setAttribute("fill", "currentColor");
      svg.setAttribute("stroke", "none");
    }
    const path = globalThis.document.createElementNS(
      "http://www.w3.org/2000/svg",
      "path",
    );
    path.setAttribute("d", paths[name] || paths.chart);
    svg.appendChild(path);
    return svg;
  },
  text(id, value) {
    const node = this.byId(id);
    if (node) node.textContent = value;
  },
  number(value) {
    return new Intl.NumberFormat("en-US").format(value);
  },
  compact(value) {
    return new Intl.NumberFormat("en-US", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  },
  date(value, options = { month: "short", day: "numeric" }) {
    return this.model.dateOf(value).toLocaleDateString("en-US", options);
  },
  articleGroupKey(activity) {
    return `${activity.libraryId ?? "legacy"}:${activity.articleId ?? activity.articleKey ?? "other"}`;
  },
  getActivityCount() {
    return 1;
  },
  escape(value) {
    return String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  },
  formatActivityDescription(activity) {
    return `<span class="activity-action">${this.escape(this.actionLabel(activity))}</span><span>${this.escape(activity.annotationText || activity.annotationComment || String(activity.noteText || "").replace(/<[^>]*>/g, " "))}</span>`;
  },
  actionLabel(row) {
    const labels = {
      highlight_annotation: "Highlighted a passage",
      underline_annotation: "Underlined a passage",
      image_annotation: "Created an image annotation",
      modify_annotation: "Updated an annotation",
      delete_annotation: "Deleted an annotation",
      add_note: "Added a note",
      modify_note: "Updated a note",
      trash_note: "Moved a note to trash",
      delete_note: "Deleted a note",
      select_tab: "Viewed an article",
      open_file: "Opened an attachment",
      close_tab: "Closed an article tab",
      close_file: "Closed an attachment",
      pageChange_file: "Changed page",
      add_item: "Added to the library",
      modify_item: "Updated article details",
      trash_item: "Moved an item to trash",
      delete_item: "Deleted an item",
      modify_tags: "Updated tags",
      modify_collections: "Updated collections",
    };
    return labels[row.activityType] || "Research activity";
  },
  async init() {
    if (!this.bound) this.bind();
    try {
      await Promise.all([
        Zotero.initializationPromise,
        Zotero.unlockPromise,
        Zotero.uiReadyPromise,
      ]);
      this.manager = Zotero.ZoTracer.DatabaseManager.getInstance();
      await this.loadData();
    } catch (error) {
      this.notice("Unable to load your activity. " + error.message, "error");
    }
  },
  bind() {
    this.bound = true;
    globalThis.document
      .querySelectorAll("[data-breakdown]")
      .forEach((button) => {
        button.addEventListener("click", () =>
          this.setBreakdown(button.dataset.breakdown),
        );
        button.addEventListener("keydown", (event) => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const next =
              event.key === "Home"
                ? "daily"
                : event.key === "End"
                  ? "collections"
                  : this.breakdown === "daily"
                    ? "collections"
                    : "daily";
            this.setBreakdown(next);
            this.byId("tab-" + next).focus();
          }
        });
      });
    this.byId("collection-show-all").addEventListener("click", () => {
      this.showAllCollections = !this.showAllCollections;
      this.renderCollections();
    });
    this.periodAnchor = new Date();
    this.byId("period-previous").addEventListener("click", () =>
      this.shiftSelectedPeriod(-1),
    );
    this.byId("period-next").addEventListener("click", () =>
      this.shiftSelectedPeriod(1),
    );
    this.byId("period-current").addEventListener("click", () => {
      this.periodAnchor = new Date();
      this.setPeriod(this.period);
    });
    globalThis.document
      .querySelectorAll("[data-icon]")
      .forEach((el) => el.appendChild(this.icon(el.dataset.icon)));
    globalThis.document
      .querySelectorAll("[data-view]")
      .forEach((el) =>
        el.addEventListener("click", () => this.switchView(el.dataset.view)),
      );
    globalThis.document
      .querySelectorAll("[data-go]")
      .forEach((el) =>
        el.addEventListener("click", () => this.switchView(el.dataset.go)),
      );
    globalThis.document
      .querySelectorAll("[data-period]")
      .forEach((el) =>
        el.addEventListener("click", () => this.setPeriod(el.dataset.period)),
      );
    globalThis.document.querySelectorAll("[data-ranking]").forEach((el) =>
      el.addEventListener("click", () => {
        this.ranking = el.dataset.ranking;
        this.renderRankings();
      }),
    );
    this.byId("refresh-btn").addEventListener("click", () => this.loadData());
    this.byId("filter-button").addEventListener("click", () => {
      this.filtersOpen = !this.filtersOpen;
      this.updateFilterPanel();
    });
    this.byId("filter-type").addEventListener("change", () => {
      this.page = 0;
      this.render();
    });
    for (const id of ["date-from", "date-to"])
      this.byId(id).addEventListener("change", () => {
        this.page = 0;
        this.render();
      });
    this.byId("clear-filters").addEventListener("click", () => {
      this.tags.clear();
      this.tagsExpanded = false;
      this.byId("tag-search").value = "";
      this.colors.clear();
      this.byId("filter-type").value = "all";
      this.scope = "all";
      this.groupId = null;
      this.renderScopeControls();
      this.focusedArticles = null;
      this.collectionFocus = null;
      this.evidenceIDs = null;
      this.page = 0;
      this.render();
    });
    this.byId("tag-search").addEventListener("input", () => {
      this.tagsExpanded = false;
      this.renderTagFilters();
    });
    this.byId("tag-show-more").addEventListener("click", () => {
      this.tagsExpanded = !this.tagsExpanded;
      this.renderTagFilters();
    });
    globalThis.window.addEventListener("resize", () => {
      if (this.ready && this.filtersOpen) this.renderTagFilters();
    });
    this.byId("clear-focus").addEventListener("click", () => {
      this.focusedArticles = null;
      this.collectionFocus = null;
      this.evidenceIDs = null;
      this.page = 0;
      this.render();
    });
    globalThis.document
      .querySelectorAll("[data-scope]")
      .forEach((button) =>
        button.addEventListener("click", () =>
          this.setScope(button.dataset.scope),
        ),
      );
    this.byId("group-search").addEventListener("input", () =>
      this.renderScopeControls(),
    );
    this.byId("group-select").addEventListener("change", (event) =>
      this.setScope("collaborative", event.target.value || null),
    );
    this.byId("activity-sort").addEventListener("change", () => {
      this.page = 0;
      this.renderActivity();
    });
    this.byId("previous-page").addEventListener("click", () => {
      this.page = Math.max(0, this.page - 1);
      this.renderActivity();
    });
    this.byId("next-page").addEventListener("click", () => {
      this.page++;
      this.renderActivity();
    });
    this.byId("syncToFlomo").addEventListener("click", () =>
      this.sendToFlomo(),
    );
    this.byId("export-csv").addEventListener("click", () => this.exportCSV());
    this.byId("open-zotero").addEventListener("click", () =>
      Zotero.getMainWindow()?.focus(),
    );
    this.byId("date-from").value = this.model.dayKey(
      new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    );
    this.byId("date-to").value = this.model.dayKey(new Date());
  },
  notice(message, kind = "") {
    const notice = this.byId("dashboard-status");
    notice.hidden = !message || this.isDiscoveryView();
    notice.className = "notice" + (kind ? " " + kind : "");
    notice.textContent = message;
  },
  async loadData() {
    if (!this.manager) return this.init();
    const refresh = this.byId("refresh-btn");
    refresh.disabled = true;
    this.notice("Loading your research activity…");
    try {
      await this.manager.init();
      const [rows, relations] = await Promise.all([
        this.manager.getDashboardActivities(),
        this.manager.getDashboardRelations(),
      ]);
      const collectionData =
        await this.manager.getDashboardCollections(relations);
      this.relations = collectionData.relations;
      this.collections = collectionData.collections;
      this.libraries = collectionData.libraries || [];
      this.renderScopeControls();
      if (
        this.collectionParent &&
        !this.model.collectionIndex(this.collections).has(this.collectionParent)
      )
        this.collectionParent = null;
      const lookup = new Map(
        relations.map((r) => [this.model.articleKey(r), r]),
      );
      this.activities = rows.map((r) => ({
        ...r,
        topicTags: lookup.get(this.model.articleKey(r))?.tags || [],
      }));
      this.ready = true;
      this.page = 0;
      this.notice("");
      this.render();
      this.text(
        "updated-at",
        "Updated " +
          new Date().toLocaleTimeString("en-US", {
            hour: "numeric",
            minute: "2-digit",
          }),
      );
    } catch (error) {
      this.notice("Unable to load activity. " + error.message, "error");
    } finally {
      refresh.disabled = false;
    }
  },
  isDiscoveryView(view = this.view) {
    return view === "subscriptions";
  },
  workspaceRows() {
    if (
      this.workspaceSource !== this.activities ||
      this.workspaceLibraries !== this.libraries
    ) {
      this.workspaceSource = this.activities;
      this.workspaceLibraries = this.libraries;
      this.workspaceActivities = this.model.scopeActivities(
        this.activities,
        this.libraries,
      );
    }
    return this.workspaceActivities;
  },
  scopedRows() {
    return this.model.scopeActivities(
      this.workspaceRows(),
      this.libraries,
      this.scope,
      this.groupId,
    );
  },
  setScope(scope, groupId = null) {
    this.scope = scope;
    this.groupId = scope === "collaborative" ? groupId : null;
    this.focusedArticles = null;
    this.evidenceIDs = null;
    this.collectionFocus = null;
    this.collectionParent = null;
    this.page = 0;
    this.renderScopeControls();
    this.render();
  },
  activeFilterCount() {
    return (
      this.tags.size +
      this.colors.size +
      (this.byId("filter-type").value !== "all" ? 1 : 0) +
      (["overview", "activity"].includes(this.view) && this.scope !== "all"
        ? 1
        : 0)
    );
  },
  renderScopeControls() {
    this.byId("workspace-scope").hidden = !["overview", "activity"].includes(
      this.view,
    );
    globalThis.document.querySelectorAll("[data-scope]").forEach((button) => {
      const selected = button.dataset.scope === this.scope;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    this.byId("group-filter").hidden =
      this.scope !== "collaborative" ||
      !["overview", "activity"].includes(this.view);
    const select = this.byId("group-select"),
      query = this.byId("group-search").value.trim().toLocaleLowerCase();
    const groups = this.libraries
      .filter((l) => l.type === "group")
      .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
    if (
      this.groupId != null &&
      !groups.some((l) => String(l.id) === String(this.groupId))
    )
      this.groupId = null;
    select.replaceChildren(this.node("option", "", "All group libraries"));
    select.firstChild.value = "";
    for (const library of groups) {
      if (
        String(library.id) !== String(this.groupId) &&
        query &&
        !library.name.toLocaleLowerCase().includes(query)
      )
        continue;
      const option = this.node("option", "", library.name);
      option.value = String(library.id);
      select.append(option);
    }
    select.value = this.groupId == null ? "" : String(this.groupId);
    this.byId("group-search").hidden = groups.length <= 8;
    this.text("group-count", groups.length + " group libraries");
  },
  switchView(view) {
    this.view = view;
    const titles = {
      overview: [
        "Overview",
        "A little perspective on the work behind your ideas.",
      ],
      activity: [
        "Activity",
        "Revisit the articles, annotations and thoughts along the way.",
      ],
      subscriptions: [
        "Subscriptions",
        "Follow new work and explore ideas beyond your current questions.",
      ],
      rankings: [
        "Rankings",
        "The articles, authors and journals you return to.",
      ],
      milestones: [
        "Milestones",
        "Small beginnings. A practice that keeps growing.",
      ],
    };
    this.text("page-title", titles[view][0]);
    globalThis.document.querySelector(".eyebrow").textContent =
      this.isDiscoveryView(view) ? "DISCOVERY" : "YOUR RESEARCH WORKSPACE";
    this.byId("dashboard-status").hidden =
      this.isDiscoveryView(view) || !this.byId("dashboard-status").textContent;
    this.text("page-subtitle", titles[view][1]);
    for (const name of [
      "overview",
      "activity",
      "rankings",
      "milestones",
      "subscriptions",
    ])
      this.byId("view-" + name).hidden = name !== view;
    globalThis.document.querySelectorAll("[data-view]").forEach((el) => {
      el.classList.toggle("selected", el.dataset.view === view);
      if (el.dataset.view === view) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    });
    this.renderScopeControls();
    if (this.range) this.updatePeriodNavigation();
    globalThis.document.querySelector(".toolbar").hidden =
      view === "milestones" || this.isDiscoveryView(view);
    this.byId("custom-range").hidden =
      view === "milestones" ||
      this.isDiscoveryView(view) ||
      this.period !== "custom";
    this.updateFilterPanel();
    this.byId("focus-filter").hidden =
      view === "milestones" ||
      this.isDiscoveryView(view) ||
      !(this.focusedArticles || this.evidenceIDs || this.collectionFocus);
    if (this.ready) {
      if (["overview", "activity", "rankings"].includes(view)) this.render();
      if (view === "rankings") this.renderRankings();
      if (view === "milestones") this.renderMilestones();
    }
    if (this.isDiscoveryView(view)) this.renderSubscriptions();
    globalThis.document.querySelector(".workspace").scrollTop = 0;
  },
  setPeriod(period) {
    const now = new Date();
    this.periodAnchor ||= now;
    if (period === "today" && this.period === "month") {
      const month = this.model.dayKey(this.periodAnchor).slice(0, 7);
      this.periodAnchor = this.model.dateOf(
        this.viewedDays.get(month) ||
          (month === this.model.dayKey(now).slice(0, 7)
            ? this.model.dayKey(now)
            : month + "-01"),
      );
    }
    if (period === "today")
      this.viewedDays.set(
        this.model.dayKey(this.periodAnchor).slice(0, 7),
        this.model.dayKey(this.periodAnchor),
      );
    this.period = period;
    this.page = 0;
    globalThis.document.querySelectorAll("[data-period]").forEach((el) => {
      el.classList.toggle("selected", el.dataset.period === period);
      el.setAttribute("aria-pressed", String(el.dataset.period === period));
    });
    this.byId("custom-range").hidden =
      period !== "custom" || this.isDiscoveryView();
    this.byId("period-navigation").hidden =
      !["today", "week", "month"].includes(period) ||
      this.view === "milestones" ||
      this.isDiscoveryView();
    this.render();
  },
  shiftSelectedPeriod(direction) {
    if (!["today", "week", "month"].includes(this.period)) return;
    this.periodAnchor = this.model.shiftPeriod(
      this.period,
      this.periodAnchor || new Date(),
      direction,
    );
    this.setPeriod(this.period);
  },
  updatePeriodNavigation() {
    const visible =
      ["today", "week", "month"].includes(this.period) &&
      this.view !== "milestones" &&
      !this.isDiscoveryView();
    this.byId("period-navigation").hidden = !visible;
    if (!visible) return;
    const now = new Date(),
      current = this.model.periodRange(this.period, now),
      range = this.range;
    const same = +range.start === +current.start;
    const unit = { today: "day", week: "week", month: "month" }[this.period];
    this.byId("period-next").disabled = +range.start >= +current.start;
    this.byId("period-previous").setAttribute("aria-label", "Previous " + unit);
    this.byId("period-next").setAttribute("aria-label", "Next " + unit);
    const currentLabel = {
      today: "Today",
      week: "This week",
      month: "This month",
    }[this.period];
    this.text("period-current", "↺");
    this.byId("period-current").title = currentLabel;
    this.byId("period-current").setAttribute(
      "aria-label",
      "Return to " + currentLabel.toLowerCase(),
    );
    this.byId("period-current").disabled = same;
    const format = { year: "numeric", month: "short", day: "numeric" };
    const label =
      this.period === "today"
        ? this.date(range.start, format)
        : new Intl.DateTimeFormat("en", format).formatRange(
            range.start,
            range.end,
          );
    this.text("selected-period", label);
    this.text(
      "period-partial",
      same
        ? {
            today: "Today so far",
            week: "Week to date",
            month: "Month to date",
          }[this.period]
        : "",
    );
  },
  updateFilterPanel() {
    this.byId("filter-panel").hidden =
      !this.filtersOpen || this.view === "milestones" || this.isDiscoveryView();
    this.byId("filter-button").setAttribute(
      "aria-expanded",
      String(!!this.filtersOpen),
    );
    if (this.ready && !this.byId("filter-panel").hidden)
      this.renderTagFilters();
  },
  render() {
    if (!this.ready) return;
    let range;
    try {
      range = this.model.periodRange(
        this.period,
        new Date(),
        this.byId("date-from").value,
        this.byId("date-to").value,
        this.periodAnchor || new Date(),
      );
    } catch (error) {
      this.filterValid = false;
      this.text("nav-activity-count", "—");
      this.filtered = [];
      this.page = 0;
      this.renderActivity();
      this.renderCollections();
      this.notice(error.message, "error");
      return;
    }
    this.filterValid = true;
    this.notice("");
    this.range = range;
    if (this.period === "custom") this.periodAnchor = new Date(range.start);
    this.updatePeriodNavigation();
    const options = {
      type: this.byId("filter-type").value,
      tags: [...this.tags],
      colors: [...this.colors],
    };
    this.nonPeriodFiltered = this.model.filterActivities(
      this.scopedRows(),
      options,
    );
    if (this.focusedArticles)
      this.nonPeriodFiltered = this.nonPeriodFiltered.filter((r) =>
        this.focusedArticles.has(this.model.articleKey(r)),
      );
    if (this.evidenceIDs)
      this.nonPeriodFiltered = this.nonPeriodFiltered.filter((row) =>
        this.evidenceIDs.has(row.id),
      );
    if (this.collectionFocus) {
      const focus = this.collectionFocus,
        group = this.model
          .collectionBreakdown(
            this.nonPeriodFiltered,
            this.relations,
            this.collections,
            focus.parent,
          )
          .find((g) => g.id === focus.id),
        ids = new Set(group?.activityIDs || []);
      this.nonPeriodFiltered = this.nonPeriodFiltered.filter((row) =>
        ids.has(row.id),
      );
    }
    let rows = this.model.filterActivities(this.nonPeriodFiltered, {
      ...range,
      end: new Date(Math.min(+range.end, Date.now())),
    });
    if (this.focusedArticles)
      rows = rows.filter((r) =>
        this.focusedArticles.has(this.model.articleKey(r)),
      );
    this.filtered = rows;
    this.rankingRows = this.model.filterActivities(this.workspaceRows(), {
      ...options,
      ...range,
      end: new Date(Math.min(+range.end, Date.now())),
    });
    const count = this.activeFilterCount();
    this.text("filter-count", count);
    this.byId("filter-count").hidden = !count;
    this.byId("focus-filter").hidden =
      !(this.focusedArticles || this.evidenceIDs || this.collectionFocus) ||
      this.view === "milestones" ||
      this.isDiscoveryView();
    this.renderFilters();
    this.renderOverview();
    this.renderActivity();
    this.renderRankings();
    this.renderMilestones();

    this.text("nav-activity-count", this.compact(rows.length));
  },
  renderFilters() {
    const tags = new Set(
        this.workspaceRows().flatMap((r) => this.model.tagNames(r)),
      ),
      colors = new Set(
        this.workspaceRows()
          .map((r) => r.annotationColor)
          .filter(Boolean),
      );
    this.availableTags = tags;
    this.renderTagFilters();
    const palette = this.byId("color-filters");
    palette.replaceChildren();
    if (!colors.size)
      palette.appendChild(
        this.node("span", "subtle", "No annotation colors yet"),
      );
    for (const color of colors) {
      const button = this.node(
        "button",
        "color-filter" + (this.colors.has(color) ? " selected" : ""),
      );
      if (/^#[0-9a-f]{3,8}$/i.test(color)) button.style.backgroundColor = color;
      button.title = color;
      button.setAttribute("aria-label", "Filter annotation color " + color);
      button.setAttribute("aria-pressed", String(this.colors.has(color)));
      button.addEventListener("click", () => {
        if (this.colors.has(color)) this.colors.delete(color);
        else this.colors.add(color);
        this.page = 0;
        this.render();
      });
      palette.appendChild(button);
    }
  },
  renderTagFilters() {
    const parent = this.byId("tag-filters"),
      selected = this.byId("selected-tags");
    parent.replaceChildren();
    selected.replaceChildren();
    const toggle = (tag) => {
      if (this.tags.has(tag)) this.tags.delete(tag);
      else this.tags.add(tag);
      this.page = 0;
      this.render();
    };
    for (const tag of [...this.tags].sort()) {
      const button = this.node("button", "filter-chip selected", tag + " ×");
      button.title = tag;
      button.setAttribute("aria-label", "Remove tag " + tag);
      button.addEventListener("click", () => toggle(tag));
      selected.append(button);
    }
    selected.hidden = !this.tags.size;
    const choices = this.model.tagChoices(
      this.availableTags || [],
      this.tags,
      this.byId("tag-search").value,
    );
    const width = parent.getBoundingClientRect().width || 720;
    const limit = Math.max(2, Math.floor(width / 180) * 2);
    parent.classList.toggle("expanded", !!this.tagsExpanded);
    for (const tag of choices.slice(
      0,
      this.tagsExpanded ? choices.length : limit,
    )) {
      const button = this.node("button", "filter-chip", tag);
      button.title = tag;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => toggle(tag));
      parent.append(button);
    }
    if (!choices.length)
      parent.append(
        this.node(
          "span",
          "subtle",
          this.byId("tag-search").value.trim()
            ? "No matching tags"
            : this.tags.size
              ? "All tags selected"
              : "No recorded tags yet",
        ),
      );
    const more = this.byId("tag-show-more");
    more.hidden = choices.length <= limit;
    more.textContent = this.tagsExpanded ? "Show fewer" : "Show more";
    more.setAttribute("aria-expanded", String(!!this.tagsExpanded));
    this.text(
      "tag-result-count",
      choices.length +
        (choices.length === 1 ? " available tag" : " available tags"),
    );
  },
  renderOverview() {
    const model = this.model,
      rows = this.filtered,
      stats = model.summarize(rows),
      all = model.summarize(this.scopedRows()),
      now = new Date();
    const week = model.filterActivities(
      this.nonPeriodFiltered,
      model.periodRange("rolling-week", now),
    );
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 29);
    const month = model.filterActivities(this.nonPeriodFiltered, {
      start,
      end: now,
    });
    this.text("stat-week", this.compact(week.length));
    this.text("stat-month", this.compact(month.length));
    this.text(
      "stat-average",
      stats.activeDays ? (stats.total / stats.activeDays).toFixed(1) : "0",
    );
    this.text("stat-days", this.number(stats.activeDays));
    this.text("total-activities", this.number(stats.total));
    this.text("total-articles", this.number(stats.articles));
    this.text(
      "all-active-days",
      this.number(all.activeDays) + " all-time active days",
    );
    const first = this.scopedRows().reduce(
      (best, r) =>
        !best || model.dateOf(r.timestamp) < model.dateOf(best)
          ? r.timestamp
          : best,
      null,
    );
    this.text(
      "first-activity",
      first
        ? this.date(first, { year: "numeric", month: "short", day: "numeric" })
        : "Not yet",
    );
    const periodNames = {
      today: "Selected day",
      week: "Selected week",
      month: "Selected month",
      all: "All recorded time",
      custom: "Custom period",
    };
    this.text("period-caption", periodNames[this.period]);
    this.text(
      "range-caption",
      this.period === "all"
        ? first
          ? this.date(first, {
              year: "numeric",
              month: "short",
              day: "numeric",
            }) + " — today"
          : "No recorded activity yet"
        : this.date(this.range.start) +
            " — " +
            this.date(this.range.end, {
              year: "numeric",
              month: "short",
              day: "numeric",
            }),
    );
    const top = this.byId("top-articles");
    top.replaceChildren();
    model
      .rankArticles(rows)
      .slice(0, 3)
      .forEach((r, index) => {
        const button = this.node("button", "top-article");
        button.title = r.title;
        button.append(
          this.node("span", "rank-number", index + 1),
          this.node("span", "top-title", r.title),
          this.node("span", "top-count", this.number(r.count)),
        );
        button.addEventListener("click", () =>
          this.focusArticles([r.id], r.title),
        );
        top.appendChild(button);
      });
    if (!top.childElementCount)
      top.appendChild(
        this.node(
          "div",
          "empty-inline",
          "Your next article starts a new trail.",
        ),
      );
    const meter = this.byId("category-meter"),
      cards = this.byId("category-cards");
    meter.replaceChildren();
    cards.replaceChildren();
    for (const c of stats.categories) {
      const segment = this.node("span");
      segment.style.width = c.percent + "%";
      segment.style.backgroundColor = c.color;
      segment.title = c.name + ": " + c.count;
      meter.appendChild(segment);
      const card = this.node("button", "category-card");
      const label = this.node("span", "category-label"),
        dot = this.node("i", "category-dot");
      dot.style.backgroundColor = c.color;
      label.append(dot, globalThis.document.createTextNode(c.name));
      card.append(
        label,
        this.node("strong", "category-value", this.number(c.count)),
        this.node(
          "span",
          "category-share",
          c.percent.toFixed(1) + "% of activities",
        ),
      );
      card.addEventListener("click", () => {
        this.byId("filter-type").value = c.id;
        this.page = 0;
        this.render();
        this.switchView("activity");
      });
      cards.appendChild(card);
    }
    this.renderHeatmap();
    this.renderTrend();
    this.renderDaily();
    this.renderCollections();
  },
  renderHeatmap() {
    const model = this.model,
      counts = new Map(
        model.daily(this.nonPeriodFiltered).map((r) => [r.date, r.total]),
      );
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    const start = new Date(end);
    start.setDate(start.getDate() - 181);
    while (start.getDay() !== 0) start.setDate(start.getDate() - 1);
    const days = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1))
      days.push(new Date(d));
    const max = Math.max(
        1,
        ...days.map((d) => counts.get(model.dayKey(d)) || 0),
      ),
      grid = this.byId("activity-grid");
    grid.replaceChildren();
    let month = -1;
    days.forEach((date, index) => {
      const week = Math.floor(index / 7) + 1,
        day = (index % 7) + 2;
      if (date.getMonth() !== month && date.getDate() < 8) {
        const label = this.node(
          "span",
          "heatmap-month",
          date.toLocaleDateString("en-US", { month: "short" }),
        );
        label.style.gridColumn = week;
        grid.appendChild(label);
        month = date.getMonth();
      }
      const key = model.dayKey(date),
        count = counts.get(key) || 0,
        button = this.node("button", "heatmap-cell");
      button.dataset.level = count
        ? String(Math.max(1, Math.ceil((count / max) * 4)))
        : "0";
      button.style.gridColumn = week;
      button.style.gridRow = day;
      button.title =
        this.date(date, { month: "long", day: "numeric", year: "numeric" }) +
        " · " +
        count +
        " activities";
      button.setAttribute("aria-label", button.title);
      button.addEventListener("click", () => this.focusDay(key));
      grid.appendChild(button);
    });
  },
  renderDaily() {
    const parent = this.byId("daily-rows");
    parent.replaceChildren();
    for (const day of this.model.sortRows(
      this.model.daily(this.filtered),
      this.dailySort?.key || "date",
      this.dailySort?.direction || "descending",
    )) {
      const row = this.node("tr"),
        cell = this.node("td"),
        button = this.node(
          "button",
          "table-date",
          this.date(day.date + "T12:00:00", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
        );
      button.addEventListener("click", () => this.focusDay(day.date));
      cell.appendChild(button);
      row.appendChild(cell);
      for (const key of ["total", "articles", "annotations", "notes"]) {
        const td = this.node("td");
        td.appendChild(
          this.node(
            key === "total" ? "strong" : "span",
            "",
            this.number(day[key]),
          ),
        );
        row.appendChild(td);
      }
      parent.appendChild(row);
    }
    if (!parent.childElementCount) {
      const row = this.node("tr"),
        cell = this.node(
          "td",
          "empty-state",
          "No activity in this period. Try another range.",
        );
      cell.colSpan = 5;
      row.appendChild(cell);
      parent.appendChild(row);
    }
  },
  setBreakdown(kind) {
    this.breakdown = kind;
    globalThis.document
      .querySelectorAll("[data-breakdown]")
      .forEach((button) => {
        const selected = button.dataset.breakdown === kind;
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-selected", String(selected));
        button.tabIndex = selected ? 0 : -1;
      });
    this.byId("daily-breakdown-panel").hidden = kind !== "daily";
    this.byId("collection-breakdown-panel").hidden = kind !== "collections";
    this.text(
      "breakdown-caption",
      kind === "daily"
        ? "Select a date to revisit its activity."
        : "Collection totals may overlap. Membership is read from Zotero when this dashboard refreshes.",
    );
    if (kind === "collections") this.renderCollections();
  },
  renderCollections() {
    const index = this.model.collectionIndex(this.collections),
      parent = this.collectionParent,
      groups = this.model
        .collectionBreakdown(
          this.filtered,
          this.relations,
          this.collections,
          parent,
        )
        .filter(
          (group) => !["unfiled", "other", "unavailable"].includes(group.id),
        ),
      chart = this.byId("collection-chart"),
      crumbs = this.byId("collection-breadcrumbs");
    chart.replaceChildren();
    crumbs.replaceChildren();
    const navigate = (id) => {
      this.collectionParent = id;
      this.showAllCollections = false;
      this.renderCollections();
    };
    const home = this.node("button", "text-button", "All collections");
    home.addEventListener("click", () => navigate(null));
    home.disabled = !parent;
    crumbs.append(home);
    for (const key of index.get(parent)?.chain || []) {
      crumbs.append(this.node("span", "", "/"));
      const node = index.get(key),
        button = this.node("button", "text-button", node.name);
      button.disabled = key === parent;
      button.title = node.path;
      button.addEventListener("click", () => navigate(key));
      crumbs.append(button);
    }
    const max = Math.max(1, ...groups.map((g) => g.total));
    for (const group of this.showAllCollections ? groups : groups.slice(0, 8)) {
      const row = this.node("div", "collection-row"),
        button = this.node("button", "collection-activity"),
        heading = this.node("span", "collection-row-heading");
      heading.append(
        this.node("span", "collection-name", group.name),
        this.node("strong", "", this.number(group.total)),
      );
      const track = this.node("span", "collection-bar-track"),
        bar = this.node("span", "collection-bar");
      bar.style.width = (group.total / max) * 100 + "%";
      for (const c of this.model.categoryDefinitions) {
        const segment = this.node("span");
        segment.style.width = (group[c.id] / group.total) * 100 + "%";
        segment.style.backgroundColor = c.color;
        bar.append(segment);
      }
      track.append(bar);
      button.append(heading, track);
      button.setAttribute(
        "aria-label",
        `${group.path}: ${group.total} activities in ${group.articles} ${group.articles === 1 ? "article" : "articles"}. View activities`,
      );
      this.collectionHint?.(button, group);
      button.addEventListener("click", () => {
        this.evidenceIDs = null;
        this.focusedArticles = null;
        this.collectionFocus = { id: group.id, parent, label: group.path };
        this.text("focus-label", "Collection: " + group.path);
        this.page = 0;
        this.render();
        this.switchView("activity");
      });
      row.append(button);
      if (group.hasChildren) {
        const drill = this.node("button", "collection-drill");
        drill.append(this.icon("chevron"));
        drill.setAttribute(
          "aria-label",
          "Explore subcollections of " + group.path,
        );
        drill.title = "Explore subcollections";
        drill.addEventListener("click", () => navigate(group.id));
        row.append(drill);
      }
      chart.append(row);
    }
    if (!groups.length)
      chart.append(
        this.node(
          "div",
          "empty-inline",
          "No collection activity in this period. Try another range or filter.",
        ),
      );
    const toggle = this.byId("collection-show-all");
    toggle.hidden = groups.length <= 8;
    toggle.textContent = this.showAllCollections
      ? "Show top 8"
      : "Show all " + groups.length;
  },
  focusDay(day) {
    this.periodAnchor = this.model.dateOf(day);
    this.viewedDays.set(day.slice(0, 7), day);
    this.byId("date-from").value = day;
    this.byId("date-to").value = day;
    this.setPeriod("custom");
    this.switchView("activity");
  },
  focusArticles(keys, label) {
    if (this.view === "rankings") {
      this.scope = "all";
      this.groupId = null;
      this.renderScopeControls();
    }
    this.collectionFocus = null;
    this.evidenceIDs = null;
    this.focusedArticles = new Set(keys);
    this.text("focus-label", "Exploring " + label);
    this.page = 0;
    this.render();
    this.switchView("activity");
  },
  openArticle(row) {
    if (row.articleId) {
      const pane = Zotero.getActiveZoteroPane();
      Zotero.getMainWindow()?.focus();
      pane?.selectItem(row.articleId);
    }
  },
  renderActivity() {
    const parent = this.byId("activity-list");
    parent.replaceChildren();
    const ordered =
      this.byId("activity-sort").value === "oldest"
        ? [...this.filtered].reverse()
        : this.filtered;
    const pages = Math.max(1, Math.ceil(ordered.length / this.pageSize));
    this.page = Math.min(this.page, pages - 1);
    const selected = ordered.slice(
      this.page * this.pageSize,
      (this.page + 1) * this.pageSize,
    );
    this.text(
      "activity-summary",
      this.number(ordered.length) +
        " activities · " +
        this.number(this.model.rankArticles(ordered).length) +
        " articles",
    );
    for (const row of selected) {
      const category = this.model.category(row),
        entry = this.node("article", "activity-entry");
      entry.dataset.category = category;
      const symbol = this.node("span", "activity-symbol");
      symbol.appendChild(
        this.icon(
          category === "annotations"
            ? "pen"
            : category === "notes"
              ? "note"
              : category === "reading"
                ? "book"
                : "layers",
        ),
      );
      const content = this.node("div"),
        action = this.node("span", "activity-action", this.actionLabel(row)),
        title = this.node(
          "button",
          "article-link",
          row.articleTitle || "Standalone " + (row.itemType || "activity"),
        );
      title.disabled = !row.articleId;
      title.addEventListener("click", () => this.openArticle(row));
      content.append(action, title);
      const text = this.model.excerpt(
        row.annotationText || row.noteText || row.annotationComment,
        175,
      );
      if (text) content.appendChild(this.node("p", "operation-excerpt", text));
      const tags = this.model.tagNames(row).slice(0, 5);
      if (tags.length) {
        const list = this.node("div", "activity-tags");
        for (const tag of tags) list.appendChild(this.node("span", "", tag));
        content.appendChild(list);
      }
      const time = this.node(
        "time",
        "activity-time",
        this.date(row.timestamp) +
          " · " +
          this.model.dateOf(row.timestamp).toLocaleTimeString("en-US", {
            hour: "numeric",
            minute: "2-digit",
          }),
      );
      entry.append(symbol, content, time);
      parent.appendChild(entry);
    }
    if (!ordered.length) {
      const empty = this.node("div", "empty-state");
      empty.append(
        this.node("strong", "", "Nothing here just yet."),
        this.node("span", "", "Try a different period or clear your filters."),
      );
      parent.appendChild(empty);
    }
    this.text(
      "activity-page-label",
      ordered.length
        ? `${this.page * this.pageSize + 1}–${Math.min((this.page + 1) * this.pageSize, ordered.length)} of ${this.number(ordered.length)}`
        : "0 activities",
    );
    this.byId("previous-page").disabled = this.page === 0;
    this.byId("next-page").disabled = this.page >= pages - 1;
    this.byId("export-csv").disabled = !ordered.length;
    this.byId("syncToFlomo").disabled = !ordered.some(
      (r) => r.annotationText || r.annotationComment || r.noteText,
    );
  },
  renderRankings() {
    const rows = this.rankingRows || this.filtered,
      kind = this.ranking,
      ranks =
        kind === "articles"
          ? this.model.rankArticles(rows)
          : this.model.rankEntities(rows, this.relations, kind),
      parent = this.byId("ranking-rows");
    parent.replaceChildren();
    globalThis.document.querySelectorAll("[data-ranking]").forEach((el) => {
      el.classList.toggle("selected", el.dataset.ranking === kind);
      el.setAttribute("aria-pressed", String(el.dataset.ranking === kind));
    });
    this.text(
      "ranking-title",
      kind === "articles"
        ? "Article"
        : kind === "authors"
          ? "Author"
          : "Journal",
    );
    this.text(
      "ranking-caption",
      kind === "articles"
        ? "Articles with the most recorded interactions in this period."
        : kind === "authors"
          ? "Activity associated with articles by each author. Coauthors may share the same activity evidence."
          : "Activity associated with articles published in each journal. Based on tracked articles only.",
    );
    for (const rank of this.model
      .sortRows(
        ranks.map((r, index) => ({
          ...r,
          canonicalRank: index + 1,
          articles: r.articles ?? 1,
          share: rows.length ? r.count / rows.length : 0,
        })),
        this.rankSort?.key || "count",
        this.rankSort?.direction || "descending",
      )
      .slice(0, 100)) {
      const index = rank.canonicalRank - 1;
      const tr = this.node("tr"),
        number = this.node("td");
      number.appendChild(
        this.node(
          "span",
          "ranking-badge" + (index < 3 ? " top" : ""),
          index + 1,
        ),
      );
      const identity = this.node("td"),
        wrapper = this.node("div", "rank-name"),
        avatar = this.node(
          "span",
          "rank-avatar",
          rank.title
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join("")
            .toUpperCase(),
        ),
        info = this.node("div"),
        title = this.node("button", "article-link rank-title", rank.title);
      title.addEventListener("click", () =>
        this.focusArticles(
          kind === "articles" ? [rank.id] : rank.articleIDs,
          rank.title,
        ),
      );
      info.append(
        title,
        this.node(
          "div",
          "rank-meta",
          kind === "articles"
            ? "Last activity " + this.date(rank.lastSeen)
            : rank.articles +
                " tracked " +
                (rank.articles === 1 ? "article" : "articles"),
        ),
      );
      wrapper.append(avatar, info);
      identity.appendChild(wrapper);
      tr.append(number, identity);
      for (const key of ["articles", "count", "annotations", "notes"])
        tr.appendChild(this.node("td", "", this.number(rank[key] || 0)));
      tr.appendChild(this.node("td", "last-seen", this.date(rank.lastSeen)));
      const share = this.node("td"),
        percent = rows.length ? (rank.count / rows.length) * 100 : 0;
      share.appendChild(this.node("span", "", percent.toFixed(1) + "%"));
      const track = this.node("div", "rank-share"),
        bar = this.node("span");
      bar.style.width = Math.min(percent, 100) + "%";
      track.appendChild(bar);
      share.appendChild(track);
      tr.appendChild(share);
      parent.appendChild(tr);
    }
    if (!ranks.length) {
      const tr = this.node("tr"),
        td = this.node(
          "td",
          "empty-state",
          "No " + kind + " to rank in this period.",
        );
      td.colSpan = 8;
      tr.appendChild(td);
      parent.appendChild(tr);
    }
  },
  getMilestones() {
    if (this.badgeSource !== this.workspaceRows()) {
      this.badgeSource = this.workspaceRows();
      this.badges = this.model.milestones(this.workspaceRows());
    }
    return this.badges;
  },
  renderMilestones() {
    const milestones = this.getMilestones(),
      unlocked = milestones.filter((m) => m.unlocked).length,
      parent = this.byId("milestone-grid");
    parent.replaceChildren();
    this.text("milestones-unlocked", unlocked);
    this.byId("milestones-progress").style.width =
      (unlocked / milestones.length) * 100 + "%";
    this.text(
      "milestone-tier-counts",
      this.model.tierNames
        .map(
          (name, index) =>
            `${milestones.filter((m) => m.tier === index + 1).length} ${name}`,
        )
        .join(" · "),
    );
    for (const m of milestones) {
      const card = this.node(
        "button",
        "milestone" + (m.unlocked ? "" : " locked"),
      );
      card.dataset.tier = String(m.tier);
      const medal = this.node("div", "medallion"),
        core = this.node("div", "medallion-core");
      core.append(this.icon(m.icon));
      medal.append(core);
      card.append(
        medal,
        this.node("h3", "", m.title),
        this.node("div", "milestone-state", m.tierName.toUpperCase()),
        this.node(
          "p",
          "milestone-metric",
          `${this.number(m.metric)} ${m.unit}`,
        ),
      );
      const track = this.node("div", "progress-track"),
        bar = this.node("span");
      bar.style.width = m.progress * 100 + "%";
      track.append(bar);
      card.append(
        track,
        this.node(
          "p",
          "milestone-next",
          m.nextTier
            ? `${this.number(m.remaining)} more to ${m.nextTier}`
            : "Highest tier reached",
        ),
      );
      parent.append(card);
    }
  },
  async fullRows(rows) {
    return await this.manager.getDashboardDetails(rows.map((r) => r.id));
  },
  async sendToFlomo() {
    if (!this.filterValid) return;
    const selected = this.filtered.filter(
      (r) => r.annotationText || r.annotationComment || r.noteText,
    );
    if (!selected.length) return;
    const button = this.byId("syncToFlomo");
    button.disabled = true;
    this.notice(
      "Preparing " + this.number(selected.length) + " activities for Flomo…",
    );
    try {
      const rows = await this.fullRows(selected);
      let text = "";
      for (const row of rows) {
        text += "## " + (row.articleTitle || "Research note") + "\n";
        if (row.annotationText) text += "> " + row.annotationText + "\n";
        if (row.noteText)
          text += this.model.excerpt(row.noteText, Infinity) + "\n";
        if (row.annotationComment) text += row.annotationComment + "\n";
        text +=
          this.date(row.timestamp, {
            year: "numeric",
            month: "short",
            day: "numeric",
          }) + "\n\n";
      }
      text += "#zotero #research";
      await Zotero.ZoTracer.HttpClient.sendToFlomo(text);
      this.notice(
        "Sent " + this.number(rows.length) + " activities to Flomo.",
        "success",
      );
    } catch (error) {
      this.notice("Unable to send to Flomo. " + error.message, "error");
    } finally {
      button.disabled = false;
    }
  },
  async exportCSV() {
    if (!this.filterValid || !this.filtered.length) return;
    const button = this.byId("export-csv");
    button.disabled = true;
    try {
      const rows = await this.fullRows(this.filtered),
        headers = [
          "Date",
          "Activity",
          "Article",
          "Library",
          "Article key",
          "Annotation",
          "Comment",
          "Note",
        ];
      const cell = (value) => {
        let text = String(value ?? "");
        if (/^[=+@-]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
      };
      const csv =
        "\ufeff" +
        [
          headers,
          ...rows.map((r) => [
            r.timestamp,
            this.actionLabel(r),
            r.articleTitle,
            r.libraryId,
            r.articleKey,
            r.annotationText,
            r.annotationComment,
            this.model.excerpt(r.noteText, Infinity),
          ]),
        ]
          .map((r) => r.map(cell).join(","))
          .join("\r\n");
      const picker = Zotero.ZoTracer.data?.ztoolkit?.FilePicker;
      if (!picker)
        throw new Error(
          "The file picker is unavailable. Reopen the dashboard after Zotero finishes starting.",
        );
      const path = await new picker(
        "Export research activity",
        "save",
        [["CSV", "*.csv"]],
        "zotracer-activity.csv",
        globalThis.window,
      ).open();
      if (path) {
        await Zotero.File.putContentsAsync(path, csv);
        this.notice(
          "Exported " + this.number(rows.length) + " activities.",
          "success",
        );
      }
    } catch (error) {
      this.notice("Unable to export activity. " + error.message, "error");
    } finally {
      button.disabled = false;
    }
  },
};
globalThis.window.addEventListener("load", () => {
  void ZoTracerActivityLog.init();
});
