// Shared yearbook scenes. Point coordinates use the same 600-unit stage as
// the book and quill, so individual particles travel between chapters.
import { ease, glow, gold, paper, serif } from "./recap-art.mjs";

const { PI, sin, cos } = Math;
const tau = PI * 2;
const jade = "#86e4c6";

function stroke(ctx, color, width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function ring(ctx, x, y, rx, ry, color, width) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, tau);
  stroke(ctx, color, width);
}

function star(ctx, x, y, size) {
  glow(ctx, x, y, size * 2.3, "#ffc86e80");
  ctx.fillStyle = paper;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * PI) / 4;
    const r = size * (i % 2 ? 0.22 : 1);
    ctx.lineTo(x + cos(a) * r, y + sin(a) * r);
  }
  ctx.fill();
}

function dial({ hour, days, daysByHour }) {
  const angle = (h) => (h * tau) / 24 - PI / 2;
  const heights = daysByHour.map((value) => (112 * value) / days);
  const night = hour < 6 || hour >= 18;
  return {
    planar: true,
    point(u, v, layer) {
      const h = 2 * layer + (v > 0.5 ? 1 : 0);
      const a = angle(h) + ((v % 0.5) - 0.25) * 0.26;
      const r = 81 + u * heights[h];
      return [r * cos(a), r * sin(a), 0, Math.min(0.68, heights[h] / 100)];
    },
    paint(ctx, p, time) {
      for (const r of [76, 116, 156, 196])
        ring(ctx, 0, 0, r, r, r === 76 ? "#efd19899" : "#a5ddc234");
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "19px " + serif;
      heights.forEach((height, h) => {
        const a = angle(h);
        const active = h === hour;
        if (h % 3 === 0 || active) {
          ctx.fillStyle = active ? gold : "#cadecf";
          ctx.fillText(String(h).padStart(2, "0"), cos(a) * 218, sin(a) * 218);
        }
        ctx.save();
        ctx.rotate(a);
        const length = height * ease(2 * p - h / 26);
        const tip = 81 + length;
        ctx.beginPath();
        ctx.moveTo(81, -7);
        ctx.lineTo(tip, -3);
        ctx.lineTo(tip, 3);
        ctx.lineTo(81, 7);
        ctx.closePath();
        const color = active ? "#ffce78" : jade;
        const gradient = ctx.createLinearGradient(80, 0, tip, 0);
        gradient.addColorStop(0, color + "0d");
        gradient.addColorStop(1, color + (active ? "ff" : "9a"));
        ctx.fillStyle = gradient;
        ctx.fill();
        stroke(ctx, color + (active ? "f0" : "65"));
        if (active && length > 0) star(ctx, tip, 0, 7 + sin(time * 2));
        ctx.restore();
      });
      const a = angle(hour) - tau * (1 - ease(p));
      ctx.beginPath();
      ctx.moveTo(cos(a) * 48, sin(a) * 48);
      ctx.lineTo(cos(a) * 77, sin(a) * 77);
      stroke(ctx, gold, 2);
      star(ctx, cos(a) * 77, sin(a) * 77, 5);
      glow(ctx, 0, 0, 69, "#ffcf824f");
      ctx.fillStyle = gold;
      ctx.beginPath();
      if (night) {
        // Two intersecting circles describe the shadow edge of a crescent.
        ctx.arc(0, 0, 32, -PI / 2, 0, true);
        ctx.arc(
          8,
          -8,
          Math.hypot(8, 24),
          Math.atan2(8, 24),
          Math.atan2(-24, -8),
        );
        ctx.fill();
        star(ctx, 18, -18, 7 + sin(time));
      } else {
        ctx.arc(0, 0, 23, 0, tau);
        ctx.fill();
        ctx.rotate(time * 0.05);
        for (let i = 0; i < 24; i++) {
          ctx.rotate(tau / 24);
          ctx.fillRect(29, -0.8, i % 2 ? 5 : 12, 1.6);
        }
      }
    },
  };
}

// Sample a cubic at a fixed fraction. The same curves guide dust and ink.
function curve([a, b, c, d], t) {
  const s = 1 - t;
  return [0, 1].map(
    (i) =>
      a[i] * s ** 3 +
      3 * b[i] * t * s * s +
      3 * c[i] * s * t * t +
      d[i] * t ** 3,
  );
}

function glass() {
  const edge = [
    [7, 0],
    [13, 57],
    [124, 50],
    [124, 166],
  ];
  return {
    point(u, v, layer) {
      const [x, y] = curve(edge, u);
      const a = tau * v;
      const r = layer % 3 ? x : x * sin((PI * layer) / 12);
      return [cos(a) * r, layer < 6 ? -y : y, sin(a) * r * 0.65];
    },
    paint(ctx, p, time) {
      ctx.scale(0.8 + 0.2 * ease(p), 1);
      const metal = ctx.createLinearGradient(-130, 0, 130, 0);
      ["#aa8152", "#fff1be", "#c29a5d", "#f6db9c"].forEach((c, i) =>
        metal.addColorStop(i / 3, c),
      );
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(1, side);
        for (let i = 0; i <= 12; i++) {
          const f = cos((i * PI) / 12);
          ctx.beginPath();
          ctx.moveTo(7 * f, 0);
          ctx.bezierCurveTo(13 * f, 57, 124 * f, 50, 124 * f, 166);
          stroke(ctx, i % 12 ? "#96e0cc65" : metal, i % 12 ? 0.85 : 2.2);
        }
        ring(ctx, 0, 166, 124, 15, metal, 2.4);
        ring(ctx, 0, 173, 129, 17, metal, 1.1);
        ring(ctx, 0, 182, 116, 16, "#ebcc947a");
        for (const x of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(x * 139, 0);
          ctx.lineTo(x * 139, 152);
          stroke(ctx, metal, 1.3);
          star(ctx, x * 139, 154, 6);
        }
        ctx.restore();
      }
      // A stream falls through the neck. Staggered ballistic paths pile
      // grains into a shallow cone, with a wider spread near the base.
      const t = time * 0.7;
      for (let i = 0; i < 1150; i++) {
        const u = (i * 0.618034) % 1;
        const v = (i * 0.414214) % 1;
        const falling = i < 90;
        const f = (u + t) % 1;
        const x = falling ? (v - 0.5) * (3 + f * f * 9) : (u - 0.5) * 215;
        const y = falling
          ? 130 * f * f
          : i % 2
            ? 161 - (1 - Math.abs(x) / 108) * v * 47
            : -117 + v * (93 - Math.abs(x) * 0.76);
        ctx.fillStyle = i % 3 ? "#f9bf69d4" : paper;
        ctx.fillRect(x, y, 1.8, 1.8);
      }
      glow(ctx, 0, 0, 58, "#f4b06b6b");
      star(ctx, 0, 0, 11 + sin(time * 3));
      for (const x of [-139, 139]) star(ctx, x, 0, 5);
    },
  };
}

function tree({ yearCount }) {
  // Build a mirrored fan of boughs once. Fine offshoots share their parent
  // curve's position at the fork, including while the canopy is growing.
  const paths = [];
  const trunk = [
    [0, 149],
    [-19, 83],
    [26, 36],
    [0, -172],
  ];
  paths.push({ line: trunk, width: 7, delay: 0 });
  for (const side of [-1, 1]) {
    for (let n = 0; n < 7; n++) {
      const u = n / 6;
      const [x, y] = curve(trunk, 0.12 + u * 0.59);
      const end = [side * 198 * cos(1.36 * u), 32 - 220 * sin(1.36 * u)];
      const line = [
        [x, y],
        [x + side * 23, y - 63],
        [end[0] * 0.92, end[1] + 81],
        end,
      ];
      paths.push({ line, width: 3.8 - 1.6 * u, delay: 0.14 + u * 0.21 });
      for (let k = 0; k < 8; k++) {
        const t = 0.24 + k * 0.09;
        const [a, b] = curve(line, t);
        const d = (k % 2 ? 1 : -1) * side;
        const c = curve(line, Math.min(1, t + 0.17));
        const tip = [c[0] + d * 23, c[1] - 12];
        paths.push({
          line: [[a, b], [a + d * 13, b - 8], [tip[0], tip[1] + 16], tip],
          width: 1.1,
          delay: 0.26 + 0.17 * u + 0.25 * t,
          leaf: true,
        });
      }
    }
    for (let n = 1; n <= 8; n++) {
      const x = side * n * 16;
      paths.push({
        line: [
          [0, 136],
          [0, 178],
          [x * 0.72, 155],
          [x, 209 - n * 5],
        ],
        width: 1.65,
        delay: 0,
      });
    }
  }
  return {
    point(u, v, layer) {
      const path = paths[Math.floor(v * paths.length)];
      const [x, y] = curve(path.line, u);
      return [x + 10 * sin(layer * 3), y + 7 * cos(layer * 3), layer * 7 - 36];
    },
    paint(ctx, p, time) {
      const wash = ctx.createLinearGradient(0, 176, 0, -188);
      wash.addColorStop(0, "#95d4b9");
      wash.addColorStop(0.58, "#f0cb88");
      wash.addColorStop(1, "#ffedb6");
      ctx.lineCap = "round";
      for (const [i, branch] of paths.entries()) {
        const { line, width, delay, leaf } = branch;
        const f = ease((p - delay) / (leaf ? 0.36 : 0.52));
        if (!f) continue;
        ctx.beginPath();
        ctx.moveTo(...line[0]);
        if (f === 1) ctx.bezierCurveTo(...line[1], ...line[2], ...line[3]);
        else
          for (let j = 1; j <= 14; j++)
            ctx.lineTo(...curve(line, (f * j) / 14));
        stroke(ctx, wash, width);
        if (!leaf || f < 0.5) {
          if (f === 1 && width >= 2) star(ctx, ...line[3], width + 2);
          continue;
        }
        const [x, y] = line[3];
        const size = (f - 0.5) * 2;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(1.1 * sin(i * 4) + 0.1 * sin(time + i));
        ctx.scale(size, size);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(-10, -8, 0, -19);
        ctx.quadraticCurveTo(9, -10, 0, 0);
        ctx.fillStyle = i % 3 ? "#76dac1a3" : "#ffdb94c7";
        ctx.fill();
        stroke(ctx, i % 3 ? jade : gold, 0.8);
        ctx.restore();
      }
      // One star on the lower arc for each distinct year with evidence.
      for (let i = 0; i < yearCount; i++) {
        const a = (i - (yearCount - 1) / 2) * Math.min(0.16, 1.22 / yearCount);
        const size = ease((p - 0.5) * 3 - i / yearCount) * (6 + sin(time + i));
        if (size) star(ctx, 231 * sin(a), 231 * cos(a), size);
      }
    },
  };
}

export function timeScenes({ timePreference, crossYear, companion }) {
  return {
    hours: timePreference && dial(timePreference),
    "cross-year": crossYear && glass(),
    companion: companion && tree(companion),
  };
}
