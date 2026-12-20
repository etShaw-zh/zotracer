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
    // Calendar cut-off only. Never share the first or last activity date.
    through: range.isCurrent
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
  const shots = [
    ["intro", "report-kpi-active-days", data.days],
    ["network", "report-kpi-articles", data.articles],
    ["revisit", "report-kpi-revisited", data.revisits],
    ["ink", "report-kpi-annotations", data.annotations],
    ["growth", "report-kpi-notes", data.notes],
  ].filter(([, , value]) => value > 0);
  const yearEnd = data.emblem
    ? tr("recap-name-" + data.emblem)
    : tr("recap-summary");
  shots.push(["seal", yearEnd, null]);
  const art = createSculpture(data, 3200);
  const durationMs = shots.length * 4000;
  const labels = shots.map(([id, key, n]) => [
    id,
    n === null ? key : tr(key),
    n,
  ]);
  const caption = [];
  if (data.through) {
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
  function draw(progress) {
    const playhead = clamp(progress) * shots.length;
    const i = Math.min(shots.length - 1, Math.floor(playhead)),
      local = playhead - i;
    const [id, label, value] = labels[i];
    const last = i === shots.length - 1;
    const enter = i === 0 ? 1 : ease(local * 4.5);
    const show = enter * (last ? 1 : ease((1 - local) * 5));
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
    ctx.translate(360, 590);
    const zoom = 1.01 + sinProgress(local) * 0.071;
    ctx.scale(zoom, zoom);
    ctx.globalAlpha = last && data.emblem ? 0.68 : 1;
    art(ctx, {
      id,
      previous: i ? shots[i - 1][0] : "intro",
      progress: ease(local * 3.1),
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
        tr("recap-days", { count: nf.format(data.days) }) +
          "    ·    " +
          tr("recap-articles", { count: nf.format(data.articles) }),
        360,
        1053,
        27,
        sans,
        624,
        gold,
      );
    } else if (id === "network" && dimensions.length > 1) {
      const width = 640 / dimensions.length;
      dimensions.forEach(({ label, total }, n) => {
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
