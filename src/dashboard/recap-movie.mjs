import {
  createSculpture,
  drawSeal,
  emblems,
  ease,
  clamp,
  glow,
  gold,
  paper,
  serif,
  sans,
} from "./recap-art.mjs";
import { hourRange, libraryInsights } from "./recap-insights.mjs";
import { libraryScenes } from "./recap-library-art.mjs";
import { timeScenes } from "./recap-time-art.mjs";
import {
  historyMetrics,
  historyLabel,
  historyMilestone,
} from "./recap-history.mjs";
import { drawRecapScene, ringProgress } from "./recap-rings-art.mjs";

// Project each result independently. The reader's history also has source
// articles, dates and a list of years, none of which belong in a movie.
function annualStats({
  libraryGrowth,
  curation,
  timePreference,
  crossYear,
  companion,
  history,
}) {
  const stats = {};
  if (libraryGrowth) {
    const { added, attachments, engaged } = libraryGrowth;
    stats.libraryGrowth = { added, attachments, engaged };
  }
  if (curation) {
    const { articles, tagged, filed, updated } = curation;
    stats.curation = { articles, tagged, filed, updated };
  }
  if (timePreference) {
    const { hour, days, daysByHour } = timePreference;
    stats.timePreference = { hour, days, daysByHour: daysByHour.slice(0, 24) };
  }
  if (crossYear) {
    const { count, spanDays } = crossYear;
    stats.crossYear = { count, spanDays };
  }
  if (companion) {
    const { spanDays, activeDays, years } = companion;
    stats.companion = { spanDays, activeDays, yearCount: years.length };
  }
  if (history?.years.length > 1) {
    // Share the span and final totals only. The yearly timeline stays private.
    const aggregate = (row) =>
      Object.fromEntries(
        historyMetrics
          .filter((key) => Number.isSafeInteger(row[key]))
          .map((key) => [key, row[key]]),
      );
    stats.rings = {
      count: history.years.length,
      totals: aggregate(history.years.at(-1)),
      milestones: aggregate(history.milestones),
    };
  }
  return stats;
}

// This is the entire input to the movie renderer. Keep the boundary numeric
// rather than taking screenshots of the private reader or passing it excerpts.
export function publicRecap(report) {
  const { metrics: m, story, range } = report;
  const months = Array(12).fill(0);
  for (const day of story.dayKeys) months[Number(day.slice(5, 7)) - 1]++;
  const identity = story.identity;
  return {
    year: range.start.getFullYear(),
    month: report.kind === "year" ? 0 : range.start.getMonth() + 1,
    // Annual videos identify the report year only.
    through:
      report.kind === "month" && range.isCurrent
        ? [range.effectiveEnd.getMonth() + 1, range.effectiveEnd.getDate()]
        : null,
    partialCoverage: Boolean(report.coverage.partialCoverage),
    months,
    days: m.activeDays,
    articles: m.positiveArticles,
    authors: m.authors,
    journals: m.journals,
    annotations: m.annotations,
    notes: m.notes,
    revisits: m.revisitedArticles,
    ...(report.kind === "year" && annualStats(story)),
    ...(report.kind === "year" && !m.activeDays && m.libraryDays
      ? { libraryDays: m.libraryDays }
      : {}),
    emblem:
      report.scope === "personal" &&
      identity &&
      Object.hasOwn(emblems, identity.id)
        ? identity.id
        : null,
  };
}

function text(ctx, value, x, y, size, font, maxWidth, color = paper) {
  ctx.font = size + "px " + font;
  if (ctx.measureText(value).width > maxWidth)
    ctx.font =
      Math.max(16, (size * maxWidth) / ctx.measureText(value).width) +
      "px " +
      font;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y, maxWidth);
}
export function movieFor(data, canvas, image, tr, locale) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const nf = new Intl.NumberFormat(locale);
  const dimensions = ["articles", "authors", "journals"]
    .filter((key) => data[key] > 0)
    .map((key) => ({
      label: tr("ranking-dimension-" + key),
      total: data[key],
    }));
  const period = data.month
    ? new Date(data.year, data.month - 1, 1).toLocaleDateString(locale, {
        month: "long",
        year: "numeric",
      })
    : String(data.year);
  const { timePreference, crossYear, companion, rings } = data.month
    ? {}
    : data;
  const activeDays = (n) => tr("recap-days", { count: nf.format(n) });
  const counted = (key, n) =>
    tr(n === 1 ? key + "-one" : key, { count: nf.format(n) });
  const library = data.month ? [] : libraryInsights(data, tr, locale);
  const lifetime = rings
    ? historyMetrics
        .filter((key) => rings.totals[key] > 0)
        .map((key) => ({
          label: historyLabel(key, tr),
          total: rings.totals[key],
        }))
    : [];
  const callouts = new Map();
  if (rings) {
    for (const [scene, key] of [
      ["intro", "activeDays"],
      ["library", "addedArticles"],
      ["network", "articles"],
      ["ink", "annotations"],
      ["growth", "notes"],
    ]) {
      const n = rings.milestones[key];
      if (n) callouts.set(scene, historyMilestone(key, n, tr, locale));
    }
  }
  const shots = [
    ["intro", tr("report-kpi-active-days"), data.days],
    ...library.map(({ id, label, main, breakdown, headline, percent }) => {
      const columns = breakdown || [...main];
      if (percent)
        columns.push({
          label: tr("recap-library-engaged") + " · " + percent,
          total: data.libraryGrowth.engaged,
        });
      return [
        id,
        breakdown ? label + " · " + headline : label,
        main[0].total,
        columns,
      ];
    }),
    [
      "hours",
      timePreference &&
        tr("recap-hours-label") + " · " + activeDays(timePreference.days),
      timePreference?.days,
    ],
    ["network", tr("report-kpi-articles"), data.articles],
    ["revisit", tr("report-kpi-revisited"), data.revisits],
    [
      "cross-year",
      crossYear &&
        counted("recap-film-returns", crossYear.count) +
          " · " +
          tr("recap-film-return-gap"),
      crossYear?.spanDays,
    ],
    [
      "companion",
      companion &&
        tr("recap-film-companion") + " · " + activeDays(companion.activeDays),
      companion?.spanDays,
    ],
    ["ink", tr("report-kpi-annotations"), data.annotations],
    ["growth", tr("report-kpi-notes"), data.notes],
    [
      "rings",
      rings &&
        tr("recap-rings") +
          " · " +
          tr("recap-rings-span", { count: rings.count }),
      rings?.count,
    ],
  ].filter(([, , value]) => value > 0);
  const yearEnd = data.emblem
    ? tr("recap-name-" + data.emblem)
    : tr("recap-summary");
  shots.push(["seal", yearEnd, null]);
  const art = createSculpture(
    data,
    3200,
    data.month
      ? {}
      : {
          ...timeScenes(data),
          ...libraryScenes(data),
        },
  );
  // Add a full six-beat phrase for the rings. Keep the other cuts on
  // their original beats, including sparse months and library-only years.
  const baseShots = shots.length - (rings ? 1 : 0);
  const baseBeats = Math.min(baseShots, 6) * 6;
  const beats = baseBeats + (rings ? 6 : 0);
  const durationMs = (beats * 60000) / 90;
  const detailBeats = Math.max(4, Math.round(baseBeats / baseShots));
  const otherBeats =
    (baseBeats - library.length * detailBeats) / (baseShots - library.length);
  const cuts = [0];
  let at = 0;
  for (const shot of shots) {
    at += shot[0] === "rings" ? 6 : shot[3] ? detailBeats : otherBeats;
    cuts.push(Math.round(at));
  }
  const caption = [];
  if (data.month && data.through) {
    const calendar = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
    });
    const start = new Date(data.year, (data.month || 1) - 1, 1);
    const end = new Date(data.year, data.through[0] - 1, data.through[1]);
    caption.push(calendar.formatRange(start, end));
  }
  if (data.partialCoverage) caption.push(tr("recap-partial"));
  const hero = data.month
    ? tr("recap-month", { month: period })
    : tr("recap-year", { year: data.year });
  function drawLifetime(label, motion) {
    const scale = ringProgress(rings.count, motion) / rings.count;
    const rows =
      lifetime.length > 3
        ? [lifetime.slice(0, 3), lifetime.slice(3)]
        : [lifetime];
    const top = rows.length === 2 ? 850 : 907;
    text(ctx, label, 360, top, 44, serif, 622, gold);
    rows.forEach((row, index) => {
      const width = Math.min(310, 650 / row.length);
      const y = top + 79 + index * 114;
      row.forEach(({ label, total }, column) => {
        const x = 360 + (column - (row.length - 1) / 2) * width;
        text(
          ctx,
          nf.format(Math.round(total * scale)),
          x,
          y,
          61,
          serif,
          width - 18,
        );
        text(ctx, label, x, y + 39, 26, sans, width - 12, "#c4d9ce");
      });
    });
  }
  function draw(progress) {
    const beat = clamp(progress) * beats;
    const i = Math.min(
      shots.length - 1,
      cuts.findLastIndex((at) => at <= beat),
    );
    const local = (beat - cuts[i]) / (cuts[i + 1] - cuts[i]);
    const playhead = i + local;
    const [id, label, value, breakdown] = shots[i];
    const previous = i ? shots[i - 1][0] : "intro";
    const last = i === shots.length - 1;
    const enter =
      i === 0 ? 1 : ease(local * (previous === "rings" ? 2.35 : 4.5));
    // Let the totals rest for the last two beats before the seal appears.
    let motion = breakdown ? clamp(local * 1.65) : ease(local * 3.1);
    if (id === "rings") motion = clamp(local * 1.25);
    else if (previous === "rings") motion = enter;
    const show =
      enter * (last ? 1 : ease((1 - local) * (id === "rings" ? 10 : 5)));
    const time = (progress * durationMs) / 1000;
    ctx.save();
    ctx.scale(canvas.width / 720, canvas.height / 1280);
    ctx.fillStyle = "#081e1c";
    ctx.fillRect(0, 0, 720, 1280);
    glow(ctx, 290, 710, 730, "#13463d");
    glow(ctx, 620, 585, 430, "#a2813a24");
    ctx.textAlign = "center";
    text(ctx, "ZoTracer", 360, 110, 31, sans, 400);
    text(ctx, hero, 360, 181, 32, serif, 622, gold);
    if (caption.length)
      text(ctx, caption.join("   ·   "), 360, 230, 24, sans, 605, "#b8cfc4");
    else {
      ctx.fillStyle = "#d9c79666";
      ctx.fillRect(315, 216, 90, 1.6);
    }
    ctx.save();
    const lift =
      id === "rings" ? ease(local * 5) : previous === "rings" ? 1 - enter : 0;
    ctx.translate(360, 590 - 58 * lift);
    const zoom = 1.01 + sinProgress(local) * 0.071;
    ctx.scale(zoom, zoom);
    ctx.globalAlpha = last && data.emblem ? 1 - 0.32 * enter : 1;
    drawRecapScene(ctx, art, rings?.count, {
      id,
      previous,
      progress: motion,
      time,
    });
    if (last && data.emblem) {
      ctx.globalAlpha = enter;
      drawSeal(ctx, image, data.year, 172 * enter + 0.01, (1 - enter) * -0.6);
    }
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = show;
    ctx.translate(0, 26 * (1 - enter));
    if (last) {
      text(ctx, label, 360, 980, 68, serif, 624);
      text(
        ctx,
        data.libraryDays
          ? tr("recap-library-days", { count: nf.format(data.libraryDays) })
          : tr("recap-days", { count: nf.format(data.days) }) +
              "    ·    " +
              tr("recap-articles", { count: nf.format(data.articles) }),
        360,
        1053,
        27,
        sans,
        624,
        gold,
      );
    } else if (id === "rings") {
      drawLifetime(label, motion);
    } else if (id === "hours" || id === "cross-year" || id === "companion") {
      const headline =
        id === "hours"
          ? hourRange(timePreference.hour)
          : counted(
              "recap-film-span",
              Math.max(1, Math.round(value * ease(local * 3.1))),
            );
      text(ctx, headline, 360, 994, id === "hours" ? 96 : 112, serif, 624);
      text(ctx, label, 360, 1064, 34, sans, 624, gold);
    } else if (breakdown || (id === "network" && dimensions.length > 1)) {
      const columns = breakdown || dimensions;
      if (breakdown) text(ctx, label, 360, 897, 40, serif, 624, gold);
      const width = 640 / columns.length;
      columns.forEach(({ label, total }, n) => {
        const x = 40 + width * (n + 0.5);
        const growth = ease((local - n * 0.045) * 3.1);
        ctx.globalAlpha = show * ease((local - n * 0.045) * 6);
        if (n) {
          ctx.fillStyle = "#f4db9855";
          ctx.fillRect(x - width / 2, 932, 1.4, 126);
        }
        text(
          ctx,
          nf.format(Math.round(total * growth)),
          x,
          995,
          89,
          serif,
          width - 26,
        );
        text(ctx, label, x, 1057, 30, sans, width - 16, gold);
      });
    } else {
      text(
        ctx,
        nf.format(Math.round(value * (i === 0 ? 1 : ease(local * 2.85)))),
        360,
        1000,
        138,
        serif,
        622,
      );
      text(ctx, label, 360, 1069, 38, serif, 630, gold);
    }
    if (callouts.has(id)) {
      ctx.globalAlpha = show * ease((local - 0.16) * 5);
      text(ctx, callouts.get(id), 360, 1114, 26, sans, 622, "#ffe5ab");
    }
    ctx.restore();
    for (let j = 0; j < shots.length; j++) {
      const w = 530 / shots.length;
      ctx.fillStyle = "#f9edc837";
      ctx.fillRect(98 + j * w, 1140, w - 6, 3);
      ctx.fillStyle = gold;
      ctx.fillRect(98 + j * w, 1140, (w - 6) * clamp(playhead - j), 3);
    }
    ctx.restore();
  }
  return { durationMs, draw };
}
function sinProgress(t) {
  return Math.sin(t * Math.PI);
}
