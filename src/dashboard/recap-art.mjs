// Geometry is shared by the interactive yearbook and the offline movie.
// All movement is a function of elapsed time. Seeking doesn't need a simulation.
const tau = 2 * Math.PI;
const { cos, sin } = Math;
export const gold = "#ecd096";
export const paper = "#fbf6e9";
export const serif =
  'Baskerville, Georgia, "Songti SC", "Yu Mincho", "Noto Serif CJK SC", serif';
export const sans =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif';
export const clamp = (n) => Math.max(0, Math.min(1, n));
export function ease(n) {
  const t = clamp(n);
  return t * t * (3 - 2 * t);
}
const mix = (a, b, t) => a + (b - a) * t;
export const emblems = Object.freeze({
  deep: "badges/annual-deep.png",
  return: "badges/annual-return.png",
  steady: "badges/annual-steady.png",
  ink: "badges/annual-ink.png",
  curator: "badges/annual-curator.png",
  collector: "badges/annual-collector.png",
  explorer: "badges/annual-explorer.png",
});
export function loadArt(ui, doc, id) {
  if (!Object.hasOwn(emblems, id)) return null;
  const img = doc.createElementNS("http://www.w3.org/1999/xhtml", "img");
  const art = emblems[id];
  img.src = ui.badgeArtUrl?.({ art }) || art;
  img.alt = "";
  return img;
}
export function glow(ctx, x, y, size, tint) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, size);
  g.addColorStop(0, tint);
  g.addColorStop(1, "transparent");
  ctx.fillStyle = g;
  ctx.fillRect(x - size, y - size, 2 * size, 2 * size);
}
function orbit(ctx, r, color, width = 1) {
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, tau);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

// The annual collection has its own artwork. Its dated bezel is drawn at
// display resolution and never changes the all-time milestone count.
export function drawSeal(ctx, image, year, radius, angle = 0) {
  ctx.save();
  ctx.scale(radius / 180, radius / 180);
  ctx.rotate(angle);
  const metal = ctx.createLinearGradient(-130, -145, 130, 165);
  ["#846134", "#f6dfad", "#967344", "#fff1bb", "#805335", "#efc581"].forEach(
    (c, i) => metal.addColorStop(i / 5, c),
  );
  ctx.beginPath();
  ctx.arc(0, 0, 177, 0, tau);
  ctx.fillStyle = "#102925";
  ctx.fill();
  orbit(ctx, 176, metal, 6);
  orbit(ctx, 166, "#a28d62");
  for (let i = 0; i < 120; i++) {
    ctx.rotate(tau / 120);
    if (i >= 52 && i <= 66) continue;
    ctx.fillStyle = metal;
    ctx.fillRect(-0.8, -162, 1.6, i % 5 === 0 ? 12 : 5);
  }
  orbit(ctx, 140, metal, 3);
  if (image?.naturalWidth) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, 136, 0, tau);
    ctx.clip();
    ctx.drawImage(image, -136, -136, 272, 272);
    ctx.restore();
  } else {
    ctx.fillStyle = gold;
    ctx.font = "italic 136px " + serif;
    ctx.textAlign = "center";
    ctx.fillText("Z", 0, 42);
  }
  ctx.fillStyle = gold;
  ctx.font = "bold 22px " + serif;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(String(year).split("").join(" "), 0, 162);
  ctx.restore();
}
export function drawCover(canvas) {
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return;
  canvas.width = 1500;
  canvas.height = 380;
  ctx.scale(1.5, 1.27);
  for (let i = 0; i < 48; i++) {
    ctx.beginPath();
    ctx.moveTo(230, 342 + i * 3);
    ctx.bezierCurveTo(545, 310 - i * 2, 499, 55 + i * 6, 787, 158 + i * 2.8);
    ctx.bezierCurveTo(965, 218 + i * 1.6, 1020, 105 - i * 6, 1140, 16 - i * 4);
    ctx.strokeStyle = i % 6 === 0 ? "#f5ce8854" : "#80cab036";
    ctx.lineWidth = 0.65;
    ctx.stroke();
  }
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = i % 9 ? "#a9e9d487" : "#ffe2ad";
    ctx.beginPath();
    ctx.arc(
      460 + ((i * 83.87) % 554),
      150 + 140 * sin(i * 8) + sin(i * 3) * 40,
      i % 9 ? 0.55 : 1.25,
      0,
      tau,
    );
    ctx.fill();
  }
}

function random(seed) {
  let n = seed >>> 0;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}
function shape(id, u, v, layer, strength) {
  const a = tau * u,
    t = v * 2 - 1,
    f = layer / 11,
    side = layer < 6 ? -1 : 1;
  if (id === "intro") {
    // Twelve curled leaves with a common binding. The height of each leaf
    // follows its month's activity and the front edges catch the light.
    const lift = (layer % 6) / 6 + 0.42 * strength;
    return [
      side * u * (258 - 38 * lift),
      64 -
        u * (9 + 104 * lift) -
        sin(u * Math.PI) * (33 + 26 * lift) +
        t * (69 - 22 * u),
      t * 143 + lift * 35,
    ];
  }
  if (id === "network") {
    const r = 126 + 87 * cos(3 * a + v * 0.55);
    return [
      r * cos(2 * a + f * 0.32),
      r * sin(2 * a + f * 0.32),
      110 * sin(3 * a) + 40 * t,
    ];
  }
  if (id === "revisit") {
    const r = 197 + 17 * t;
    return [r * cos(a), r * sin(2 * a) * 0.54 + f * 34, 100 * sin(a) + v * 46];
  }
  if (id === "ink") {
    const wave = 1.5 * cos(a + f * 3.6);
    return [
      (u - 0.5) * 520,
      51 * sin(a * 1.44 + f * 2.6) + t * 12 + f * 66 - 33,
      52 * wave,
    ];
  }
  if (id === "calendar") {
    const radius = 218 + 15 * cos(a * 12) * strength + 16 * v;
    return [cos(a) * radius, sin(a) * radius, t * 27];
  }
  if (id === "growth") {
    // A quill in profile. Its vanes follow a curved shaft toward the tip,
    // with a bare stem at the base and a narrow gap along the midrib.
    const length = u * 404 - 202;
    const width = Math.pow(sin(clamp((u - 0.18) / 0.82) * Math.PI), 0.68) * 79;
    const barb = t * width * (t > 0 ? 1.08 : 0.85);
    const spine = 32 * (1 - (length / 202) ** 2);
    const along = length - Math.abs(barb) * 0.84;
    const across = spine + barb;
    return [
      0.61 * along - 0.79 * across,
      -0.79 * along - 0.61 * across,
      28 * sin(a / 2) + 17 * t + f * 8,
    ];
  }
  const r = 202 + 22 * sin(4 * a + v * 0.95 + f * 2);
  return [cos(a) * r, sin(a) * r, 78 * sin(a * 4 + v * 0.7) + f * 38];
}

export function createSculpture(data, count = 5400, scenes = {}) {
  const { year, months, days } = data;
  const rand = random(year * 397 + days);
  const points = Array.from({ length: count }, (_, i) => {
    const u = rand(),
      v = rand(),
      layer = i % 12;
    return {
      u,
      v,
      layer,
      seed: rand(),
      size: i % 19 ? 0.8 + rand() * 1.05 : 2.1 + rand() * 0.85,
    };
  });
  const fields = new Map();
  function field(name) {
    if (!fields.has(name))
      fields.set(
        name,
        points.map(({ u, v, layer }) =>
          scenes[name]
            ? scenes[name].point(u, v, layer)
            : shape(name, u, v, layer, months[layer] / 31),
        ),
      );
    return fields.get(name);
  }
  // Each bright star is a single active day. The fine dust underneath describes
  // the book itself, so a sparse history is still a complete composition.
  const lights = Array.from({ length: days }, () => [
    rand() * tau,
    30 + rand() * 198,
    rand(),
  ]);
  return (ctx, { id, previous = id, progress = 1, time = 0, tilt = 0 }) => {
    const a = field(previous),
      b = field(id),
      phase = ease(progress);
    const turn =
      0.18 * sin(time * 0.46) + tilt * 0.24 + sin(phase * Math.PI) * 0.65;
    const pitch = 0.11 * cos(time * 0.35) - 0.19;
    const c = cos(turn),
      s = sin(turn),
      cx = cos(pitch),
      sx = sin(pitch);
    ctx.save();
    const alpha = ctx.globalAlpha;
    glow(ctx, 0, 0, 285, "#9acbb41a");
    orbit(ctx, 246, "#d7c29242", 0.9);
    for (let i = 0; i < 120; i++) {
      ctx.rotate(tau / 120);
      ctx.fillStyle = i % 10 ? "#a9cdbc52" : "#ebce97bc";
      ctx.fillRect(-0.5, -254, 1, i % 10 ? 2 : 9);
    }
    const theta = time * 0.21 - 1.25;
    glow(ctx, 246 * cos(theta), 246 * sin(theta), 13, "#ffce7888");
    ctx.fillStyle = paper;
    ctx.beginPath();
    ctx.arc(246 * cos(theta), 246 * sin(theta), 2.4, 0, tau);
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    // The dial is a quantitative chart. Settle its dust onto the same
    // plane as the labels so tilting the book never moves it to another hour.
    const fromDial = scenes[previous]?.planar;
    const toDial = scenes[id]?.planar;
    for (let i = 0; i < count; i++) {
      const { u, seed, size, layer } = points[i];
      const k = progress >= 1 ? 1 : ease(progress * 1.32 - seed * 0.32);
      const swirl = 4 * k * (1 - k);
      const x = mix(a[i][0], b[i][0], k) + swirl * 73 * cos(seed * tau);
      const y =
        mix(a[i][1], b[i][1], k) +
        swirl * 89 * sin(seed * tau) +
        u * 11 * sin(time + layer * 0.41 + u * 4);
      const z = mix(a[i][2], b[i][2], k);
      const depth = c * z - s * x,
        scale = 960 / (1000 - depth * cx - y * sx);
      const w = scale * size;
      ctx.globalAlpha =
        alpha *
        (0.21 + 0.28 * seed + (i % 19 ? 0 : 0.2)) *
        (0.76 + 0.24 * sin(time * 1.6 + u * 9 + layer));
      ctx.fillStyle = layer < 6 ? "#70dcbf" : "#ffd08a";
      let px = (c * x + s * z) * scale;
      let py = (y * cx - depth * sx) * scale;
      if (fromDial || toDial) {
        const dial = toDial ? b[i] : a[i];
        const flat = toDial ? k : 1 - k;
        px = mix(px, dial[0], flat);
        py = mix(py, dial[1], flat);
        ctx.globalAlpha *= mix(1, dial[3], flat);
      }
      ctx.fillRect(px, py, w, w);
    }
    // Trace contours with the same projection as the moving dust. The fine
    // lines stay legible after a social app downsizes the video.
    function contours(name, fade) {
      if (!fade || scenes[name] || name === "calendar" || name === "seal")
        return;
      const book = name === "intro";
      const lines = book ? 24 : name === "growth" ? 7 : 9;
      for (let line = 0; line < lines; line++) {
        const f = line / (lines - 1);
        const layer = book ? Math.floor(line / 2) : Math.round(f * 11);
        const v = book ? line % 2 : f;
        const central = !book && f === 0.5;
        const travel = (time * 0.16 + f * 2.6) % 1;
        let lightX, lightY;
        ctx.beginPath();
        const steps = book ? 64 : 144;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const [x, base, z] = shape(name, u, v, layer, months[layer] / 31);
          const y = base + u * 11 * sin(time + layer * 0.41 + u * 4);
          const depth = c * z - s * x,
            scale = 960 / (1000 - depth * cx - y * sx);
          const px = (c * x + s * z) * scale;
          const py = (y * cx - depth * sx) * scale;
          ctx.lineTo(px, py);
          if (i === Math.round(travel * steps)) {
            lightX = px;
            lightY = py;
          }
        }
        ctx.globalAlpha =
          alpha * fade * (book ? (v ? 0.44 : 0.76) : central ? 0.94 : 0.58);
        ctx.lineWidth = central || (book && layer % 6 === 0) ? 1.8 : 1.05;
        ctx.strokeStyle = layer < 6 ? "#7fcab1" : "#ffd491";
        ctx.stroke();
        if (!book && line % 2 === 0) {
          ctx.globalAlpha = alpha * fade * sin(travel * Math.PI);
          glow(ctx, lightX, lightY, 10, "#ffda9980");
          ctx.fillStyle = paper;
          ctx.beginPath();
          ctx.arc(lightX, lightY, 2.2, 0, tau);
          ctx.fill();
        }
      }
    }
    if (previous !== id) contours(previous, 1 - phase);
    contours(id, previous === id ? 1 : phase);
    if (id === "intro") {
      for (const [ang, dist, t] of lights) {
        const x = dist * cos(ang + 0.04 * time),
          y = -73 + dist * 0.67 * sin(ang + 0.04 * time) - t * 29;
        ctx.globalAlpha =
          alpha * phase * (0.69 + 0.31 * sin(t * tau + time * 2));
        if (t > 0.83) glow(ctx, x, y, 7, "#ffde9288");
        ctx.fillStyle = paper;
        ctx.beginPath();
        ctx.arc(x, y, 1 + t * 0.8, 0, tau);
        ctx.fill();
      }
    }
    ctx.restore();
    // Keep text and fine data marks level while the cloud changes perspective.
    function overlay(name, opacity, reveal) {
      if (!scenes[name] || !opacity) return;
      ctx.save();
      ctx.globalAlpha *= opacity;
      scenes[name].paint(ctx, reveal, time);
      ctx.restore();
    }
    if (previous !== id) overlay(previous, 1 - ease(progress * 2), 1);
    overlay(id, ease(progress * 2.6), progress);
  };
}
