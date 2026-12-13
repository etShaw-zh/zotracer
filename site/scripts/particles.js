(function () {
  function initHeroTraces() {
    var canvas = document.getElementById("hero-particles");
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var hero = canvas.parentElement;
    var hubEl = document.getElementById("convergence-hub");
    var nodeEls = Array.prototype.slice.call(
      hero.querySelectorAll(".paper-node"),
    );

    var reducedMotion =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    var COLORS = {
      reading: "18, 185, 129",
      annotations: "67, 133, 238",
      notes: "136, 116, 220",
      library: "217, 163, 73",
    };

    var FALLBACK_STARS = 180;
    var stars = [];
    for (var s = 0; s < FALLBACK_STARS; s++) {
      stars.push({
        rx: Math.random(),
        ry: Math.random(),
        size: 0.6 + Math.random() * 1.4,
        alpha: 0.12 + Math.random() * 0.42,
        phase: Math.random() * Math.PI * 2,
      });
    }

    var packets = [];
    var width = 0;
    var height = 0;
    var streams = [];
    var rafId = 0;

    function cubicPoint(p0, p1, p2, p3, t) {
      var u = 1 - t;
      var tt = t * t;
      var uu = u * u;
      var uuu = uu * u;
      var ttt = tt * t;
      return {
        x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
        y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
      };
    }

    function computeStreams() {
      var heroRect = hero.getBoundingClientRect();
      var hubRect = hubEl ? hubEl.getBoundingClientRect() : null;
      var endX = hubRect
        ? hubRect.left - heroRect.left + hubRect.width * 0.5
        : width * 0.5;
      var endY = hubRect
        ? hubRect.top - heroRect.top + hubRect.height * 0.5
        : height * 0.85;

      streams = [];

      var visibleNodes = nodeEls.filter(function (el) {
        return el.offsetParent !== null;
      });

      if (visibleNodes.length > 0) {
        visibleNodes.forEach(function (el, idx) {
          var r = el.getBoundingClientRect();
          var fromLeft = r.left - heroRect.left < heroRect.width * 0.5;
          var startX = r.left - heroRect.left + (fromLeft ? r.width : 0);
          var startY = r.top - heroRect.top + r.height * 0.5;
          var dx = endX - startX;
          var cp1 = { x: startX + dx * 0.48, y: startY + 12 };
          var cp2 = { x: endX - dx * 0.18, y: endY - 70 };
          var colorKey = el.getAttribute("data-color") || "reading";
          streams.push({
            p0: { x: startX, y: startY },
            p1: cp1,
            p2: cp2,
            p3: { x: endX, y: endY },
            rgb: COLORS[colorKey] || COLORS.reading,
            idx: idx,
          });
        });
      } else {
        var presets = [
          { x: 0.08, y: 0.2, c: "reading" },
          { x: 0.05, y: 0.48, c: "annotations" },
          { x: 0.14, y: 0.72, c: "notes" },
          { x: 0.92, y: 0.22, c: "reading" },
          { x: 0.95, y: 0.5, c: "annotations" },
          { x: 0.86, y: 0.72, c: "library" },
        ];
        presets.forEach(function (item, idx) {
          var sx = width * item.x;
          var sy = height * item.y;
          var dx = endX - sx;
          streams.push({
            p0: { x: sx, y: sy },
            p1: { x: sx + dx * 0.48, y: sy + 10 },
            p2: { x: endX - dx * 0.16, y: endY - 60 },
            p3: { x: endX, y: endY },
            rgb: COLORS[item.c],
            idx: idx,
          });
        });
      }

      if (packets.length === 0) {
        for (var i = 0; i < 36; i++) {
          packets.push({
            streamIdx: i % Math.max(1, streams.length),
            offset: Math.random(),
            speed: 0.00014 + Math.random() * 0.00014,
            size: 1.6 + Math.random() * 1.4,
          });
        }
      }
    }

    function resize() {
      var rect = hero.getBoundingClientRect();
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      computeStreams();
    }

    function drawFrame(time) {
      ctx.clearRect(0, 0, width, height);
      var isLight = document.documentElement.dataset.theme === "light";

      for (var s = 0; s < stars.length; s++) {
        var st = stars[s];
        var twinkle = reducedMotion
          ? 1
          : 0.65 + 0.35 * Math.sin(time * 0.0012 + st.phase);
        var sa = st.alpha * twinkle * (isLight ? 0.32 : 0.7);
        ctx.fillStyle = "rgba(16, 185, 129," + sa.toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(st.rx * width, st.ry * height, st.size, 0, Math.PI * 2);
        ctx.fill();
      }

      for (var i = 0; i < streams.length; i++) {
        var tr = streams[i];
        var lineAlpha = isLight ? 0.16 : 0.18;
        ctx.strokeStyle = "rgba(" + tr.rgb + "," + lineAlpha + ")";
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(tr.p0.x, tr.p0.y);
        ctx.bezierCurveTo(tr.p1.x, tr.p1.y, tr.p2.x, tr.p2.y, tr.p3.x, tr.p3.y);
        ctx.stroke();
      }

      for (var p = 0; p < packets.length; p++) {
        var pk = packets[p];
        var stream = streams[pk.streamIdx % streams.length];
        if (!stream) continue;
        var t = reducedMotion
          ? (0.25 + (p % 4) * 0.2) % 1
          : (pk.offset + time * pk.speed) % 1;
        var pt = cubicPoint(stream.p0, stream.p1, stream.p2, stream.p3, t);
        var edgeFade = Math.sin(t * Math.PI);
        var alpha = (0.35 + edgeFade * 0.6) * (isLight ? 0.72 : 0.95);

        ctx.fillStyle = "rgba(" + stream.rgb + "," + alpha.toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pk.size, 0, Math.PI * 2);
        ctx.fill();

        if (!isLight) {
          ctx.fillStyle =
            "rgba(" + stream.rgb + "," + (alpha * 0.22).toFixed(3) + ")";
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pk.size * 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    function loop(now) {
      drawFrame(now);
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(loop);
      }
    }

    resize();
    window.addEventListener("resize", function () {
      resize();
      if (reducedMotion) drawFrame(0);
    });

    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(loop);
    } else {
      drawFrame(0);
    }

    window.addEventListener("beforeunload", function () {
      if (rafId) window.cancelAnimationFrame(rafId);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initHeroTraces);
  } else {
    initHeroTraces();
  }
})();
