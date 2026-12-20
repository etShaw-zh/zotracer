import {
  createSculpture,
  drawCover,
  drawSeal,
  ease,
} from "../../src/dashboard/recap-art.mjs";
import {
  hourRange,
  libraryInsights,
} from "../../src/dashboard/recap-insights.mjs";
import { libraryScenes } from "../../src/dashboard/recap-library-art.mjs";
import { timeScenes } from "../../src/dashboard/recap-time-art.mjs";
import {
  historyLabel,
  historyMetrics,
  historyMilestone,
} from "../../src/dashboard/recap-history.mjs";
import {
  drawRecapScene,
  ringProgress,
} from "../../src/dashboard/recap-rings-art.mjs";
import { movieFor } from "../../src/dashboard/recap-movie.mjs";
import { createRecapSound } from "../../src/dashboard/recap-sound.mjs";
import { setupAnnualMedals } from "./annual-medals.mjs";
import { openVideo } from "./recap-video.mjs";

const { sample, i18n } = window.__ZOTRACER_SITE__;
const lang = document.documentElement.dataset.lang;
const locale = lang === "zh" ? "zh-CN" : "en-US";
const data = sample.movie;
const { rings } = data;
const nf = new Intl.NumberFormat(locale);
const image = document.getElementById("year-emblem");

function tr(key, params = {}) {
  return i18n[lang][key].replace(
    /\{\s*\$(\w+)\s*\}/g,
    (_, name) => params[name],
  );
}

const chapters = [
  ["intro", data.days, tr("yearActive"), tr("recap-light")],
  ...libraryInsights(data, tr, locale).map(({ id, main, copy, breakdown }) => [
    id,
    main[0].total,
    main[0].label,
    breakdown ? tr("recap-curation-copy") : copy,
    breakdown ?? main.slice(1),
  ]),
  [
    "calendar",
    data.months.filter(Boolean).length,
    tr("yearAllMonths"),
    tr("yearCalendar"),
  ],
  [
    "hours",
    hourRange(data.timePreference.hour),
    tr("recap-hours-label"),
    tr("recap-hours-copy", { count: data.timePreference.days }),
  ],
  ["network", data.articles, tr("yearBooks"), tr("yearNetwork", data)],
  ["revisit", data.revisits, tr("yearReread"), tr("yearRevisit")],
  [
    "cross-year",
    data.crossYear.spanDays,
    tr("yearGapDays"),
    tr("yearCrossYear", { count: data.crossYear.count }),
  ],
  [
    "companion",
    data.companion.spanDays,
    tr("yearCompanionDays"),
    tr("recap-companion-copy", { count: data.companion.activeDays }),
  ],
  ["ink", data.annotations, tr("yearHighlights"), tr("yearInk")],
  ["growth", data.notes, tr("yearWriting"), tr("yearGrowth")],
  [
    "rings",
    rings.totals.activeDays,
    historyLabel("activeDays", tr),
    tr("recap-rings-origin"),
    historyMetrics
      .filter((key) => key !== "activeDays")
      .map((key) => ({
        label: historyLabel(key, tr),
        total: rings.totals[key],
      })),
  ],
  [
    "seal",
    tr("recap-name-" + data.emblem),
    null,
    tr("yearSeal", { count: data.revisits }),
  ],
];

const milestoneKeys = {
  calendar: "activeDays",
  network: "articles",
  ink: "annotations",
  growth: "notes",
  library: "addedArticles",
};

// One volume per month, with a gold line for each active date in the heatmap.
function drawBooks(ctx, progress) {
  ctx.save();
  ctx.globalAlpha = ease(progress);
  ctx.translate(-168, 78);
  data.months.forEach((days, month) => {
    const height = (78 + days * 4) * ease(progress * 1.45 - month * 0.04);
    ctx.fillStyle = month % 2 ? "#184c43" : "#246354";
    ctx.fillRect(0, -height, 24, height);
    ctx.fillStyle = "#f2cb88";
    for (let i = 0; i < days; i++) {
      ctx.fillRect(4, -(height * (i + 2)) / (days + 4), 16, 1.6);
    }
    ctx.translate(28, 0);
  });
  ctx.restore();
}

function setupReader() {
  const stage = document.querySelector(".year-stage");
  const find = (selector) => stage.querySelector(selector);
  const play = find(".year-play");
  const music = find(".year-sound");
  const number = find(".year-lead strong");
  const details = find(".year-details");
  const counters = [];
  const status = find(".year-status");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const ctx = find(".year-art").getContext("2d");
  const sceneMs = 6000;
  let transitionMs;
  const sound = createRecapSound(window, 24000, () => {
    status.textContent = tr("recap-music-unavailable");
    updateMusic();
  });
  let art, frame, last;
  let current = 0,
    previous = "intro",
    elapsed = 0,
    time = 0,
    transition = 0;
  let visible = false,
    playing = false,
    videoOpen = false;

  drawCover(find(".year-waves"));
  ctx.setTransform(1.6, 0, 0, 1.6, 480, 480);
  const buttons = chapters.map(([id], index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = tr("recap-" + id);
    button.addEventListener("click", () => select(index));
    find(".year-chapters").append(button);
    return button;
  });

  function draw(redraw = false) {
    const [id] = chapters[current];
    const progress = reduced.matches
      ? 1
      : Math.min(1, transition / transitionMs);
    const fraction =
      id === "rings"
        ? ringProgress(rings.count, progress) / rings.count
        : ease(progress);
    for (const [el, count] of counters) {
      const text = nf.format(Math.round(count * fraction));
      if (el.textContent !== text) el.textContent = text;
    }
    buttons[current].style.setProperty("--progress", String(elapsed / sceneMs));
    if (reduced.matches && !redraw) return;
    art ??= createSculpture(data, window.innerWidth < 680 ? 3000 : 5100, {
      ...libraryScenes(data),
      ...timeScenes(data),
    });
    ctx.clearRect(-300, -300, 600, 600);
    drawRecapScene(ctx, art, rings.count, { id, previous, progress, time });
    if (id === "calendar") drawBooks(ctx, progress);
    if (id === "seal" && progress > 0) {
      drawSeal(
        ctx,
        image,
        data.year,
        172 * ease(progress),
        (ease(progress) - 1) * 0.55,
      );
    }
  }

  function select(index) {
    previous = chapters[current][0];
    current = (index + chapters.length) % chapters.length;
    transition = elapsed = 0;
    const [id, count, label, line, figures = []] = chapters[current];
    transitionMs = id === "rings" ? sceneMs : 1150;
    stage.dataset.scene = id;
    const title =
      buttons[current].textContent +
      (id === "rings"
        ? " · " + tr("recap-rings-span", { count: rings.count })
        : "");
    find(".year-kicker").textContent =
      String(current + 1).padStart(2, "0") + "  /  " + title;
    counters.length = 0;
    if (typeof count === "number") counters.push([number, count]);
    else number.textContent = count;
    find(".year-lead span").textContent = label ?? "";
    details.replaceChildren();
    for (const figure of figures) {
      const item = document.createElement("span");
      const value = document.createElement("strong");
      counters.push([value, figure.total]);
      item.append(value, " " + figure.label);
      details.append(item);
    }
    find(".year-line").textContent = line;
    const key = milestoneKeys[id];
    const value = rings.milestones[key];
    const milestone = value ? historyMilestone(key, value, tr, locale) : "";
    find(".year-milestone").textContent = milestone;
    if (visible && !reduced.matches) {
      find(".year-copy").animate(
        [
          { opacity: 0, transform: "translateY(10px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 460, easing: "ease-out" },
      );
    }
    status.textContent = [
      title,
      count,
      label,
      ...figures.map((item) => item.total + " " + item.label),
      line,
      milestone,
    ]
      .filter(Boolean)
      .join(" · ");
    buttons.forEach((button, i) => {
      button.setAttribute("aria-pressed", String(i === current));
      button.style.setProperty("--progress", i < current ? "1" : "0");
    });
    if (playing) sound.cue(current);
    sync();
  }

  // Allow manual chapter picks to settle, but freeze a running growth
  // sequence as soon as the viewer pauses it.
  function needsFrame() {
    if (playing) return true;
    if (chapters[current][0] === "rings" && elapsed > 0) return false;
    return !reduced.matches && transition < transitionMs;
  }

  function tick(now) {
    if (last && now - last < 30) {
      frame = window.requestAnimationFrame(tick);
      return;
    }
    const delta = last ? now - last : 0;
    last = now;
    if (playing) elapsed += delta;
    if (elapsed >= sceneMs) {
      if (current + 1 < chapters.length) return select(current + 1);
      elapsed = sceneMs;
      playing = false;
      return sync();
    }
    time += delta / 1000;
    transition += delta;
    draw();
    if (needsFrame()) frame = window.requestAnimationFrame(tick);
  }

  function sync() {
    const active = visible && !document.hidden && !videoOpen;
    window.cancelAnimationFrame(frame);
    last = undefined;
    sound.pause(!active || !playing);
    find(".year-play path").setAttribute(
      "d",
      playing ? "M5 4h5v16H5zM14 4h5v16h-5z" : "M6 3l14 9-14 9Z",
    );
    find(".year-play span").textContent = tr(
      playing
        ? "recap-pause"
        : elapsed >= sceneMs
          ? "recap-replay"
          : "recap-start",
    );
    if (!active) return;
    draw(true);
    if (needsFrame()) frame = window.requestAnimationFrame(tick);
  }

  function updateMusic() {
    music.setAttribute("aria-pressed", String(sound.enabled));
    music.title = tr(sound.enabled ? "recap-music-off" : "recap-music-on");
    find(".year-sound span").textContent = tr(
      sound.enabled ? "recap-music-audible" : "recap-music-silent",
    );
  }

  function start() {
    playing = true;
    if (elapsed >= sceneMs) select(0);
    else sync();
  }
  play.onclick = () => {
    if (!playing) return start();
    playing = false;
    sync();
  };
  music.onclick = () => {
    sound.set(!sound.enabled);
    if (sound.enabled && !playing) start();
    updateMusic();
  };
  music.hidden = !window.AudioContext;
  updateMusic();
  for (const [direction, step] of [
    ["prev", -1],
    ["next", 1],
  ]) {
    const button = find(".year-" + direction);
    button.setAttribute("aria-label", tr("recap-" + direction));
    button.onclick = () => select(current + step);
  }
  stage.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    select(current + (event.key === "ArrowRight" ? 1 : -1));
    if (buttons.includes(event.target))
      buttons[current].focus({ preventScroll: true });
  });
  document.getElementById("play-recap").addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    playing = true;
    select(0);
  });
  for (const trigger of document.querySelectorAll("[data-year-video]")) {
    trigger.onclick = () => {
      playing = false;
      videoOpen = true;
      sync();
      openVideo({
        data,
        image,
        tr,
        locale,
        onClose() {
          videoOpen = false;
          sync();
        },
      });
    };
  }
  select(0);
  const observer = new window.IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  });
  observer.observe(stage);
  image.addEventListener("load", sync, { once: true });
  document.addEventListener("visibilitychange", sync);
  reduced.addEventListener("change", sync);
}

setupAnnualMedals(tr);
setupReader();
const poster = document.querySelector(".year-poster canvas");
const preview = movieFor(data, poster, image, tr, locale);
preview.draw(1500 / preview.durationMs);
