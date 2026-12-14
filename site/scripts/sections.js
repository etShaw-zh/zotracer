// The calendar uses a fixed sample year. No Zotero data is read.
(function () {
  function choices(selector, render) {
    const buttons = document.querySelectorAll(selector);
    function select(index) {
      buttons.forEach((button, i) =>
        button.setAttribute("aria-pressed", String(i === index)),
      );
      render(index, buttons[index]);
    }
    buttons.forEach((button, i) =>
      button.addEventListener("click", () => select(i)),
    );
    select(0);
  }

  function setupHeatmap() {
    const root = document.getElementById("heatmap");
    const grid = root.querySelector(".days");
    const months = root.querySelector(".months");
    const output = root.querySelector("output");
    const scroller = root.querySelector(".year-scroll");
    const stats = root.querySelectorAll(".metrics strong");
    const cells = [];
    // Monday-first grid; January 1, 2025 was a Wednesday.
    const start = new Date(2025, 0, 1);
    const offset = (start.getDay() + 6) % 7;
    let focused = 0;
    let seeded = false;
    function inspect(index) {
      cells[focused].tabIndex = -1;
      focused = index;
      const cell = cells[index];
      cell.tabIndex = 0;
      output.textContent = cell.title;
    }
    function revealFocused() {
      if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
      const viewport = scroller.getBoundingClientRect();
      const cell = cells[focused].getBoundingClientRect();
      if (cell.left < viewport.left || cell.right > viewport.right) {
        scroller.scrollLeft +=
          cell.left - viewport.left - (viewport.width - cell.width) / 2;
      }
    }
    for (let day = 0; day < 365; day++) {
      const date = new Date(2025, 0, day + 1);
      const week = Math.floor((day + offset) / 7);
      if (date.getDate() === 1) {
        const month = document.createElement("span");
        month.style.gridColumn = String(week + 1);
        months.append(month);
      }
      const cell = document.createElement("button");
      cell.type = "button";
      cell.tabIndex = -1;
      cell.style.gridColumn = String(week + 1);
      cell.style.gridRow = String(((day + offset) % 7) + 1);
      cell.style.setProperty("--delay", week * 14 + "ms");
      cell.addEventListener("mouseenter", () => {
        output.textContent = cell.title;
      });
      cell.addEventListener("focus", () => inspect(day));
      cell.addEventListener("click", () => inspect(day));
      grid.append(cell);
      cells.push(cell);
    }
    grid.addEventListener("keydown", (event) => {
      const delta = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[
        event.key
      ];
      if (!delta) return;
      event.preventDefault();
      cells[focused + delta]?.focus();
    });
    grid.addEventListener("mouseleave", () => inspect(focused));
    Array.from(root.querySelectorAll(".scale i")).forEach((el, i) =>
      el.style.setProperty("--level", i * 25 + "%"),
    );
    function update() {
      const lang = document.documentElement.lang;
      const monthFormat = new Intl.DateTimeFormat(lang, { month: "short" });
      const dayFormat = new Intl.DateTimeFormat(lang, {
        month: "short",
        day: "numeric",
      });
      Array.from(months.children).forEach(
        (el, i) => (el.textContent = monthFormat.format(new Date(2025, i, 1))),
      );
      const values = cells.map((_, i) => {
        const noise = Math.sin((i + 1) * 78.233) * 43758.5453;
        const intensity = noise - Math.floor(noise);
        const weekend = (i + offset) % 7 >= 5;
        return Math.round(
          Math.max(0, intensity - (weekend ? 0.62 : 0.24)) * 34,
        );
      });
      const peak = Math.max(...values);
      if (!seeded) {
        focused = values.indexOf(peak);
        seeded = true;
      }
      const label =
        window.__ZOTRACER_SITE__.i18n[
          document.documentElement.dataset.lang || "en"
        ].reading;
      cells.forEach((cell, i) => {
        const value = values[i];
        cell.style.setProperty(
          "--level",
          Math.ceil((value * 4) / peak) * 25 + "%",
        );
        cell.title =
          dayFormat.format(new Date(2025, 0, i + 1)) +
          " · " +
          label +
          " " +
          value;
        cell.setAttribute("aria-label", cell.title);
      });
      stats[0].textContent = values.filter(Boolean).length;
      stats[1].textContent = values
        .reduce((a, b) => a + b, 0)
        .toLocaleString(lang);
      stats[2].textContent = peak;
      inspect(focused);
      revealFocused();
    }
    update();
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        grid.classList.add("lit");
        observer.disconnect();
      }
    });
    observer.observe(grid);
    return update;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const figures = document.querySelectorAll(".gallery-card");
    const featureDetail = document.getElementById("feature-detail");
    function updateFeatureDetail(button) {
      if (!featureDetail || !button) return;
      const description = button.querySelector("small");
      featureDetail.textContent = description
        ? description.textContent.trim()
        : "";
    }
    choices(".feature-options button", (index, button) => {
      figures.forEach((figure, i) => (figure.hidden = i !== index));
      updateFeatureDetail(button);
    });
    const award = document.querySelector(".award");
    function updateAward() {
      const selected = document.querySelector(
        '.medallion-item[aria-pressed="true"]',
      );
      const dict =
        window.__ZOTRACER_SITE__.i18n[
          document.documentElement.dataset.lang || "en"
        ];
      award.querySelector("img").src = selected.querySelector("img").src;
      award.querySelector("h3").textContent =
        selected.querySelector("span").textContent;
      award.querySelector("p").textContent = dict[selected.dataset.metric];
      const levels =
        window.__ZOTRACER_SITE__.thresholds[selected.dataset.badge];
      award
        .querySelectorAll("strong")
        .forEach((el, i) => (el.textContent = levels[i]));
    }
    choices(".medallion-item", updateAward);
    const refresh = setupHeatmap();
    document.addEventListener("site-language", () => {
      updateAward();
      refresh();
      updateFeatureDetail(
        document.querySelector('.feature-options button[aria-pressed="true"]'),
      );
    });
  });
})();
