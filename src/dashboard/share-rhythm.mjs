import { heatmapLabels, heatmapLevel, heatmapWeekdays } from "./heatmap.mjs";

const monthIndex = (date) => date.getFullYear() * 12 + date.getMonth();

// Bound the number of columns even for a custom range spanning many decades.
function longRange(model, daily, start, end, today) {
  const monthly = monthIndex(end) - monthIndex(start) < 36;
  const index = monthly ? monthIndex : (date) => date.getFullYear();
  const length = index(end) - index(start) + 1;
  const step = monthly ? 1 : Math.ceil(length / 24);
  const cells = [];
  for (let i = index(start); i <= index(end); i += step) {
    const date = monthly
      ? new Date(Math.floor(i / 12), i % 12, 1)
      : new Date(i, 0, 1);
    cells.push({
      date,
      count: 0,
      future: date > today,
      endYear: monthly ? null : Math.min(i + step - 1, index(end)),
    });
  }
  for (const { date, total } of daily) {
    const d = model.dateOf(date);
    if (d >= start && d <= end && d <= today)
      cells[Math.floor((index(d) - index(start)) / step)].count += total;
  }
  return { kind: monthly ? "month" : "year", cells, step };
}

export function buildShareRhythm({
  model,
  rows,
  daily,
  heatmap,
  range,
  now = new Date(),
}) {
  if (
    !range?.start ||
    !range.end ||
    range.period === "all" ||
    (!range.period && +range.start === 0)
  )
    return { kind: "heatmap", rolling: true, ...heatmap };
  const start = model.dateOf(model.dayKey(range.start));
  const end = model.dateOf(model.dayKey(range.end));
  const today = model.dateOf(model.dayKey(now));
  const days = Math.round((end - start) / 86400000) + 1;
  if (days === 1) {
    // Hourly buckets expect the same sessionized inputs as the overview.
    const buckets = model.trendBuckets(
      model.effectiveRows(rows),
      range,
      "hour",
      { now },
    );
    return {
      kind: "hour",
      cells: buckets.map(({ total, future }) => ({ count: total, future })),
    };
  }
  if (days > 366) return longRange(model, daily, start, end, today);
  const counts = new Map(daily.map(({ date, total }) => [date, total]));
  const cells = [],
    months = [];
  // Advance by local dates so DST transitions cannot add or remove a cell.
  const cursor = new Date(start);
  for (let i = 0; i < days; i++) {
    const date = model.dayKey(cursor);
    const future = cursor > today;
    const count = future ? 0 : counts.get(date) || 0;
    if (days <= 7) {
      cells.push({ date: new Date(cursor), count, future });
    } else {
      const col = Math.floor((start.getDay() + i) / 7);
      cells.push({
        date,
        col,
        row: cursor.getDay(),
        count,
        level: heatmapLevel(count),
        future,
      });
      if (!i || cursor.getDate() === 1)
        months.push({ date: new Date(cursor), col });
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  if (days <= 7) return { kind: "day", cells };
  return {
    kind: days <= 31 ? "calendar" : "heatmap",
    cells,
    months,
    columns: cells.at(-1).col + 1,
  };
}

function tile(ctx, x, y, width, height, color, future = false) {
  ctx.beginPath();
  if (ctx.roundRect)
    ctx.roundRect(x, y, width, height, Math.min(5, width / 4, height / 4));
  else ctx.rect(x, y, width, height);
  if (future) {
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function drawGrid(ctx, rhythm, { width, height, sans, pal, locale, tr }) {
  const calendar = rhythm.kind === "calendar";
  const title =
    tr("heatmap-title") + (rhythm.rolling ? "  ·  " + tr("heatmap-weeks") : "");
  ctx.fillText(title, 0, 15, width - 440);
  ctx.font = "600 19px " + sans;
  heatmapLabels.forEach((label, i) => {
    const x = width - 85 * (heatmapLabels.length - i);
    tile(ctx, x, 7, 17, 17, pal.heat[i]);
    ctx.fillStyle = pal.inkSoft;
    ctx.fillText(label, x + 24, 16);
  });

  const top = 68;
  const left = calendar ? 0 : 62;
  const columns = calendar ? 7 : rhythm.columns;
  const rows = calendar ? rhythm.columns : 7;
  const gap = columns > 40 ? 3 : 5;
  const dx = (width - left + gap) / columns;
  const dy = (height - top + gap) / rows;
  ctx.fillStyle = pal.inkSoft;
  ctx.font = "500 18px " + sans;
  if (calendar) {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
    ctx.textAlign = "center";
    for (let i = 0; i < 7; i++) {
      ctx.fillText(
        weekday.format(new Date(2026, 0, 4 + i)),
        dx * (i + 0.5) - gap / 2,
        47,
        dx - gap,
      );
    }
  } else {
    ctx.textAlign = "right";
    for (const { row, label } of heatmapWeekdays(locale))
      ctx.fillText(
        label,
        left - 10,
        top + dy * (row + 0.5) - gap / 2,
        left - 12,
      );
    ctx.textAlign = "left";
    const month = new Intl.DateTimeFormat(locale, { month: "short" });
    let right = 0;
    for (const m of rhythm.months) {
      const label = month.format(m.date);
      const size = ctx.measureText(label).width;
      const x = Math.min(width - size, left + dx * m.col);
      if (x < right) continue;
      ctx.fillText(label, x, 47);
      right = x + size + 12;
    }
  }
  const formatter = new Intl.NumberFormat(locale);
  const day = new Intl.DateTimeFormat(locale, { day: "numeric" });
  for (const cell of rhythm.cells) {
    const x = left + dx * (calendar ? cell.row : cell.col);
    const y = top + dy * (calendar ? cell.col : cell.row);
    const w = dx - gap,
      h = dy - gap;
    const color = cell.future ? pal.divider : pal.heat[cell.level];
    tile(ctx, x, y, w, h, color, cell.future);
    if (!calendar && w < 44) continue;
    // On a short selection show the actual count alongside its intensity.
    const mid = y + h / 2 + 1;
    ctx.fillStyle = cell.future ? pal.faint : pal.inkSoft;
    if (cell.count) {
      const rgb = parseInt(color.slice(1), 16);
      const light =
        (rgb >> 16) * 0.299 + ((rgb >> 8) & 255) * 0.587 + (rgb & 255) * 0.114;
      ctx.fillStyle = light < 126 ? "#fff" : "#102d22";
    }
    if (calendar) {
      ctx.textAlign = "left";
      ctx.font = "500 16px " + sans;
      ctx.fillText(
        day.format(new Date(cell.date + "T12:00:00")),
        x + 8,
        mid,
        39,
      );
    }
    if (cell.count) {
      ctx.textAlign = calendar ? "right" : "center";
      ctx.font = "700 19px " + sans;
      ctx.fillText(
        formatter.format(cell.count),
        x + (calendar ? w - 9 : w / 2),
        mid,
        calendar ? w - 60 : w - 4,
      );
    }
  }
}

function drawBars(
  ctx,
  { kind, cells, step },
  { width, height, sans, pal, locale, tr },
) {
  ctx.fillText(tr("trend-title"), 0, 15, width / 2);
  if (kind !== "year") {
    ctx.textAlign = "right";
    ctx.fillStyle = pal.inkSoft;
    ctx.font = "600 20px " + sans;
    ctx.fillText(tr("trend-caption-" + kind), width, 15, width / 2);
  }
  const max = Math.max(1, ...cells.map((c) => c.count));
  const number = new Intl.NumberFormat(locale);
  const time = new Intl.DateTimeFormat(
    locale,
    kind === "day"
      ? { weekday: "short", day: "numeric" }
      : { month: "short", year: "2-digit" },
  );
  const labelStep = Math.ceil(cells.length / (kind === "hour" ? 8 : 7));
  const dx = width / cells.length;
  const bar = Math.min(70, dx * 0.65);
  const baseline = height - 37;
  ctx.textAlign = "center";
  for (const [i, cell] of cells.entries()) {
    const center = dx * (i + 0.5);
    if (!(i % labelStep)) {
      const axis =
        kind === "hour"
          ? String(i).padStart(2, "0") + ":00"
          : kind === "year"
            ? cell.date.getFullYear() + (step > 1 ? "–" + cell.endYear : "")
            : time.format(cell.date);
      ctx.font = "500 18px " + sans;
      ctx.fillStyle = cell.future ? pal.faint : pal.inkSoft;
      const span = dx * labelStep - 8;
      const half = Math.min(span, ctx.measureText(axis).width) / 2;
      ctx.fillText(
        axis,
        Math.min(width - half, Math.max(half, center)),
        height - 12,
        span,
      );
    }
    if (cell.future) continue;
    if (!cell.count) {
      tile(ctx, center - bar / 2, baseline - 4, bar, 4, pal.heat[0]);
      continue;
    }
    const h = Math.max(3, ((baseline - 70) * cell.count) / max);
    tile(
      ctx,
      center - bar / 2,
      baseline - h,
      bar,
      h,
      cell.count === max ? pal.accent : pal.heat[2],
    );
    ctx.fillStyle = pal.ink;
    ctx.font = "650 20px " + sans;
    ctx.fillText(number.format(cell.count), center, baseline - h - 16, dx - 4);
  }
}

export function drawShareRhythm(ctx, rhythm, options) {
  ctx.save();
  ctx.translate(options.x, options.y);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = options.pal.ink;
  ctx.font = "700 24px " + options.sans;
  if (rhythm.kind === "calendar" || rhythm.kind === "heatmap")
    drawGrid(ctx, rhythm, options);
  else drawBars(ctx, rhythm, options);
  ctx.restore();
}
