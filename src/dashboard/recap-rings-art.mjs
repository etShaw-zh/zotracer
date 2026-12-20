import { ease, glow, paper } from "./recap-art.mjs";

const { PI, cos, sin } = Math;
const tau = 2 * PI;

// Share the same playhead with the yearbook counters. Leave the last 30%
// of the scene for reading the totals, with the newest edge still lit.
export function ringProgress(count, progress) {
  return count * ease((progress - 0.04) / 0.66);
}

// The regular sculptures share a particle field. Fold that field into the
// seed before growing the rings, then draw their rim around the incoming seal.
export function drawRecapScene(ctx, art, count, scene) {
  const { id, previous, progress, time } = scene;
  if (id === "rings") {
    const fold = ease(progress * 7);
    if (fold < 1 && previous !== id) {
      ctx.save();
      ctx.globalAlpha *= 1 - fold;
      ctx.scale(1 - fold, 1 - fold);
      art(ctx, { ...scene, id: previous, progress: 1 });
      ctx.restore();
    }
    drawRings(ctx, { count, progress, time });
  } else if (previous === "rings") {
    drawRings(ctx, { count, time, seal: progress });
    ctx.save();
    ctx.globalAlpha *= ease(progress);
    art(ctx, { ...scene, previous: id });
    ctx.restore();
  } else {
    art(ctx, scene);
  }
}

// Each annual boundary, its grain and its flecks sample the same cut.
// Let the phase drift with radius so adjacent contours grow together.
function radius(angle, f, seal) {
  const warp =
    0.044 * sin(angle + 3 * f) +
    0.039 * sin(2 * angle - f) +
    0.031 * cos(3 * angle + 2 * f) +
    0.021 * sin(5 * angle + 3 * f) +
    0.013 * cos(8 * angle - 3.8 * f) +
    0.009 * sin(13 * angle + 2 * f) +
    0.005 * cos(23 * angle + f);
  return 210 * f * (1 + warp) * (1 - seal) + 172 * seal;
}

function contour(ctx, f, seal) {
  const steps = Math.ceil(72 + 180 * f);
  ctx.beginPath();
  for (let i = 0; i < steps; i++) {
    const a = (i * tau) / steps;
    const r = radius(a, f, seal);
    ctx.lineTo(r * cos(a), r * sin(a));
  }
  ctx.closePath();
}

function spark(ctx, x, y, size) {
  glow(ctx, x, y, size * 3.4, "#ffbb50ae");
  ctx.fillStyle = paper;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? size * 0.2 : size;
    const a = (i * PI) / 4;
    ctx.lineTo(x + r * cos(a), y + 1.3 * r * sin(a));
  }
  ctx.fill();
}

export function drawRings(ctx, { count, progress = 1, time = 0, seal = 0 }) {
  if (!(count > 0) || seal >= 1) return;
  const years = ringProgress(count, progress);
  const front = years / count;
  const closing = ease(seal);
  const alpha = ctx.globalAlpha * (1 - closing);
  ctx.save();
  ctx.globalAlpha = alpha;
  glow(ctx, 0, 0, 58 + 220 * front, "#83e4c525");

  // Echo the tick marks of the medal while the wood folds into its rim.
  ctx.globalAlpha = alpha * ease(progress * 5);
  const rim = 252 - closing * 80;
  for (let i = 0; i < 120; i++) {
    ctx.rotate(tau / 120);
    ctx.fillStyle = i % 10 ? "#a9cdbc64" : "#ebce97cf";
    ctx.fillRect(-0.65, -rim, 1.3, i % 10 ? 3 : 10);
  }

  const light = 38 * sin(time * 0.8);
  const foil = ctx.createLinearGradient(-157 + light, -141, 157 + light, 141);
  ["#b97c3d", "#ffe9b5", "#c99554", "#fff5bf", "#d8a05e", "#ffdc8f"].forEach(
    (color, i) => foil.addColorStop(i / 5, color),
  );
  ctx.lineJoin = "round";
  // Early wood is more open. Pack the fine grain toward each year's edge
  // to give even a two-year cut a clear pair of bands.
  const fibers = Math.max(1, Math.round(34 / count));
  ctx.lineWidth = 1;
  for (let i = 1; i < years * fibers; i++) {
    if (i % fibers === 0) continue;
    const phase = (i % fibers) / fibers;
    const depth = i / fibers + 0.8 * phase * (1 - phase);
    if (depth > years) break;
    contour(ctx, depth / count, closing);
    ctx.globalAlpha = alpha * (1 - closing) * (0.1 + 0.23 * phase);
    ctx.strokeStyle = i % 3 ? "#fbd18d" : "#84e0bd";
    ctx.stroke();
  }

  // Flecks emerge behind the moving edge. Fixed irrational strides keep
  // their locations stable when scrubbing or rendering a paused frame.
  for (let i = 1; i <= 450; i++) {
    const f = Math.sqrt(i / 450);
    if (f > front) break;
    const a = i * 2.399963;
    const r = radius(a, f, closing);
    const size = i % 7 ? 1.35 : 2.3;
    ctx.globalAlpha = alpha * (0.5 + 0.32 * sin(5 * i + time * 1.5));
    ctx.fillStyle = i % 3 ? "#94edd2" : "#ffdb92";
    ctx.fillRect(cos(a) * r, sin(a) * r, size, size);
  }

  // Each completed year leaves one gold ring and a glint behind.
  // Skip sub-pixel boundaries in unusually long imported histories.
  const stride = Math.ceil(count / 80);
  for (let year = stride; year <= years; year += stride) {
    const f = year / count;
    const a = 2.399963 * year - 2;
    const r = radius(a, f, closing);
    ctx.globalAlpha = alpha * (0.75 + 0.12 * cos(f * PI * 3 - time));
    contour(ctx, f, closing);
    ctx.strokeStyle = foil;
    ctx.lineWidth = Math.min(2.25, (70 * stride) / count);
    ctx.stroke();
    const size = Math.min(6, 125 / count) * (1 + 0.15 * sin(year + time * 2));
    spark(ctx, r * cos(a), r * sin(a), size);
  }

  if (front > 0) {
    ctx.globalAlpha = alpha * ease(front * 8);
    contour(ctx, front, closing);
    ctx.strokeStyle = "#ffc1542e";
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.strokeStyle = foil;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    const angle = -2.8 + front * 1.9 + 0.16 * sin(time);
    const r = radius(angle, front, closing);
    spark(ctx, r * cos(angle), r * sin(angle), 12 + sin(time * 2));
  }
  ctx.globalAlpha = alpha;
  glow(ctx, 0, 0, 72, "#ffc36865");
  spark(ctx, 0, 0, 13 + 2 * sin(time * 2));
  ctx.restore();
}
