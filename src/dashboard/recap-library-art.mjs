// The reader and MP4 renderer seek independently. Each leaf and card folds
// or lands at a fixed position on the chapter's normalised timeline.
import { clamp, ease, glow, gold, paper } from "./recap-art.mjs";

const { PI, cos, sin } = Math;
const jade = "#94edd2";
const brass = ["#946637", "#ffe7a8", "#c59454", "#fff1c2", "#98713e"];

function gradient(ctx, x, y, dx, dy, colors) {
  const g = ctx.createLinearGradient(x, y, x + dx, y + dy);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

function shape(ctx, fill, edge, width = 1) {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (edge) {
    ctx.lineWidth = width;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }
}

function polygon(ctx, points, fill, edge, width) {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2)
    ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  shape(ctx, fill, edge, width);
}

function spark(ctx, x, y, r) {
  glow(ctx, x, y, r * 3, "#ffcf6cad");
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (PI * i) / 4;
    const d = i % 2 ? r / 5 : r;
    ctx.lineTo(x + d * cos(a), y + d * sin(a) * 1.35);
  }
  shape(ctx, paper);
}

function book(ctx, w, h, fold, light, ribbon) {
  // The fore edge turns away from the viewer while the spine rolls into view.
  const dx = 22 + (1 - fold) * 46;
  const dy = -18 * fold;
  const foil = gradient(ctx, 0, 0, w, 0, brass);
  ctx.save();
  ctx.translate(-w * 0.5, -h);
  polygon(ctx, [0, 0, dx, dy, dx + w, dy, w, 0], "#b9915d", gold);
  polygon(
    ctx,
    [3, 0, dx + 3, dy, dx + w - 3, dy, w - 3, 0],
    gradient(ctx, 0, 0, 14, -14, [gold, paper, "#c2945c"]),
    null,
  );
  const cover = [w, 0, dx + w, dy, dx + w, dy + h, w, h];
  polygon(
    ctx,
    cover,
    gradient(ctx, w, 0, dx, 0, ["#041a19", "#125449", "#062723"]),
    gold,
  );
  polygon(
    ctx,
    [w + 5, 6, dx + w - 4, dy + 12, dx + w - 4, dy + h - 7, w + 5, h - 16],
    null,
    "#caad72aa",
  );
  if (fold < 1) {
    ctx.save();
    ctx.globalAlpha *= 1 - fold;
    polygon(ctx, cover, gradient(ctx, w, 0, dx, dy, ["#ceab74", paper, gold]));
    ctx.fillStyle = "#886e4a";
    for (let i = 0; i < 5; i++)
      ctx.fillRect(w + 9, h * 0.2 + i * 9, (dx - 18) * (i === 4 ? 0.58 : 1), 2);
    ctx.restore();
  }
  if (!fold) {
    ctx.restore();
    return;
  }

  ctx.globalAlpha *= ease(fold * 3);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(w / 2, -6, w, 0);
  ctx.lineTo(w, h);
  ctx.quadraticCurveTo(w / 2, h + 4, 0, h);
  ctx.closePath();
  shape(
    ctx,
    gradient(ctx, 0, 0, w, 0, ["#0d3934", "#267362", "#11483f", "#041f20"]),
    "#cfa76f",
  );
  if (light) {
    ctx.save();
    // Reveal just part of the last spine, preserving even small ratios.
    ctx.clip();
    const edge = (h + 6) * (1 - light) - 3;
    ctx.fillStyle = gradient(ctx, 0, 0, w, 0, [
      "#704422",
      "#f0c579",
      "#bd833d",
      "#54331c",
    ]);
    ctx.fillRect(0, edge, w, h + 6);
    ctx.fillStyle = "#ffefb5";
    ctx.fillRect(0, edge, w, 2);
    ctx.restore();
  }
  const ink = light > 0.5 ? "#432f1c" : "#f6d79c";
  for (const y of [8, 25, h - 27, h - 9]) {
    ctx.beginPath();
    ctx.moveTo(1, y);
    ctx.quadraticCurveTo(w / 2, y - 4, w - 1, y);
    shape(ctx, null, "#051919aa", 5);
    shape(ctx, null, foil, 3);
  }
  if (ribbon) {
    const end = 50 * fold;
    ctx.save();
    ctx.translate(w / 2, -1);
    polygon(
      ctx,
      [0, 0, dx / 2, dy / 2, dx / 2 + 8, dy / 2, 8, 0],
      "#c55430",
      gold,
    );
    polygon(
      ctx,
      [-7, -1, 8, -1, 8, end, 0, end - 7, -7, end],
      gradient(ctx, -7, 0, 15, 0, ["#882516", "#ea7850", "#a8371f"]),
      gold,
    );
    ctx.restore();
  }
  ctx.translate(w / 2, (h - 2) / 2);
  for (const sign of [-1, 1]) {
    ctx.fillStyle = "#ebc081";
    ctx.fillRect(-0.7, 19 * sign, 1.4, (h / 2 - 54) * sign);
  }
  polygon(ctx, [0, -13, 7, 0, 0, 13, -7, 0], null, ink, 1.4);
  polygon(ctx, [0, -6, 2.5, 0, 0, 6, -2.5, 0], ink);
  ctx.restore();
}

function shelf({ added, engaged, attachments }) {
  const heights = [155, 201, 183, 212, 235, 194, 220, 165, 185];
  // The gilded fraction represents engagement with new titles.
  const lit = added ? clamp(engaged / added) * heights.length : 0;
  return {
    point(u, v, layer) {
      const x = (u - 0.5) * 344;
      return [x, 101 - v * (282 - 0.003 * x * x), (layer - 6) * 5];
    },
    paint(ctx, p, time) {
      ctx.lineJoin = "round";
      const settle = ease(p * 2.6);
      ctx.translate(0, 24 * (1 - settle));
      const foil = gradient(ctx, -186 + 42 * sin(time), 0, 372, 0, brass);
      glow(ctx, 0, 97, 185, "#80ffe436");
      polygon(
        ctx,
        [-191, 108, -167, 88, 191, 88, 167, 108],
        "#146553",
        foil,
        2,
      );
      polygon(
        ctx,
        [-191, 108, 167, 108, 191, 88, 189, 99, 165, 121, -189, 121],
        "#062c2b",
        foil,
        2,
      );
      ctx.fillStyle = foil;
      ctx.fillRect(-189, 111, 355, 2);

      // Each arriving spine covers the previous volume's right-hand cover.
      for (let i = 0; i < heights.length; i++) {
        const arrive = ease((p - 0.04 * i) * 2.2);
        if (!arrive) break;
        const fold = ease(arrive * 1.55 - 0.55);
        const light = clamp(lit - i) * ease((p - 0.5 - 0.04 * i) * 6);
        const h = heights[i];
        const x = (i - 4) * 37 - 11;
        const travel = 1 - arrive;
        ctx.save();
        ctx.globalAlpha *= ease(arrive * 6);
        ctx.translate(
          x + 30 * travel * sin(i * 3),
          105 - travel * (140 + 15 * cos(i)),
        );
        ctx.rotate(travel * (0.29 * cos(i * 2) + 0.05));
        ctx.scale(1, 1 - 0.55 * travel);
        book(
          ctx,
          36 * (0.11 + 0.89 * fold),
          h,
          fold,
          light,
          attachments && i === 4,
        );
        if (light > 0.5) {
          ctx.globalAlpha *= ease((light - 0.5) * 4);
          spark(ctx, 0, -h * 0.5 - 1, 6 + sin(time * 2 - i));
        }
        ctx.restore();
      }
      const sweep = ease((p - 0.4) * 1.7);
      spark(ctx, -183 + 344 * sweep, 111, 6 + sin(time * 2));
    },
  };
}

function card(ctx, accent, behind) {
  const stock = gradient(ctx, -82, -90, 138, 135, [
    "#fff6ce",
    "#e4c796",
    "#af8e58",
  ]);
  polygon(ctx, [-85, -84, 85, -84, 85, 84, -85, 84], stock, "#85673e", 2);
  polygon(ctx, [-78, -77, 78, -77, 78, 77, -78, 77], null, "#9d7c4c");
  ctx.save();
  if (behind) ctx.scale(-1, 1);
  polygon(ctx, [43, -85, 65, -85, 65, -39, 54, -49, 43, -39], accent, gold);
  ctx.fillStyle = "#886339";
  ctx.fillRect(-65, -60, 84, 5);
  for (let i = 0; i < 6; i++)
    ctx.fillRect(-65, -41 + i * 11, i === 5 ? 77 : i < 2 ? 94 : 128, 2);
  ctx.restore();
}

function archive({ tagged, filed, updated }) {
  const tabs = [
    tagged && "#b85332",
    filed && "#007862",
    updated && "#355887",
  ].filter(Boolean);
  if (!tabs.length) tabs.push("#007862");
  return {
    point(u, v, layer) {
      const a = u * PI * 2;
      const radius = v * (204 + 11 * sin(a * 6 + layer));
      return [cos(a) * radius, sin(a) * radius, (layer - 6) * 7];
    },
    paint(ctx, p, time) {
      const settle = ease(2 * p);
      ctx.lineJoin = "round";
      ctx.globalAlpha *= ease((p - 0.08) * 4);
      ctx.translate(0, 48 * (1 - settle));
      ctx.rotate(-0.09 * (1 - settle));
      const foil = gradient(ctx, -172 + 42 * sin(time), 0, 344, 0, brass);
      polygon(
        ctx,
        [
          -148, 126, -162, -79, -154, -88, -65, -88, -50, -71, 154, -71, 162,
          -63, 148, 126,
        ],
        "#0b594c",
        foil,
        3,
      );
      polygon(
        ctx,
        [-148, 126, -157, -58, 157, -58, 148, 126],
        "#042624",
        "#157e70",
        2,
      );

      // File cards fan out above the pocket. Their visible tabs correspond
      // to the kinds of work recorded, not to individual item titles.
      tabs.forEach((accent, i) => {
        const side = i - (tabs.length - 1) / 2;
        const t = ease((p - 0.12 - 0.105 * i) * 2.1);
        if (!t) return;
        const arc = sin(t * PI);
        ctx.save();
        ctx.globalAlpha *= ease(t * 6);
        ctx.translate(
          side * (64 + 22 * arc),
          -76 + 27 * Math.abs(side) - (1 - t) * 60 - 13 * arc,
        );
        ctx.rotate(side * (0.29 + 0.46 * (1 - t)) + arc * 0.18);
        card(ctx, accent, i < tabs.length - 1);
        ctx.restore();
      });

      const close = ease((p - 0.64) * 3.5);
      ctx.save();
      ctx.translate(0, 135);
      ctx.scale(1, 0.73 + 0.27 * close);
      // The pocket catches the cards, and its shadow follows the rising lip.
      const shadow = gradient(ctx, 0, -184, 0, 20, ["#04262400", "#04262488"]);
      polygon(ctx, [-156, -184, 156, -184, 153, -164, -153, -164], shadow);
      const leather = gradient(ctx, -74, -150, 62, 165, [
        "#168c76",
        "#0b6154",
        "#05352e",
      ]);
      polygon(
        ctx,
        [-144, 0, -173, -157, -166, -164, 166, -164, 173, -157, 144, 0],
        leather,
        foil,
        4,
      );
      polygon(
        ctx,
        [-136, -8, -162, -153, 162, -153, 136, -8],
        null,
        "#ffe2a3aa",
        1.5,
      );
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        polygon(ctx, [144, 0, 100, 0, 151, -39], foil);
        for (const y of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(16, -82 + 40 * y);
          ctx.bezierCurveTo(46, -82 + 9 * y, 61, -82 + 9 * y, 114, -82 + 9 * y);
          shape(ctx, null, "#e8c57e88", 1.3);
        }
        ctx.restore();
      }
      ctx.translate(0, -82);
      ctx.fillStyle = foil;
      ctx.fillRect(-148, -2, 296, 4);
      ctx.scale(0.84 + 0.16 * close, 0.84 + 0.16 * close);
      ctx.rotate(((1 - close) * PI) / 2);
      const clasp = gradient(ctx, -44, 0, 88, 0, brass);
      polygon(ctx, [-49, 0, 0, -49, 49, 0, 0, 49], "#083b35", clasp, 4);
      polygon(ctx, [-39, 0, 0, -39, 39, 0, 0, 39], null, jade);
      spark(ctx, 0, 0, 13 + 4 * close + sin(time * 2));
      ctx.restore();
      spark(
        ctx,
        -160 + 320 * close,
        135 - 164 * (0.73 + 0.27 * close),
        6 + sin(time),
      );
    },
  };
}

export function libraryScenes({ libraryGrowth, curation }) {
  return {
    library: libraryGrowth && shelf(libraryGrowth),
    curation: curation && archive(curation),
  };
}
