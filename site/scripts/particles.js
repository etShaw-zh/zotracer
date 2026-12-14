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
    };

    var FALLBACK_STARS = 70;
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

      nodeEls.forEach(function (el) {
        var r = el.getBoundingClientRect();
        var x = r.left - heroRect.left + r.width / 2;
        var y = r.bottom - heroRect.top + 8;
        var dx = endX - x;
        streams.push({
          p0: { x: x, y: y },
          p1: { x: x + dx * 0.12, y: y + 67 },
          p2: { x: endX - dx * 0.45, y: endY - 35 },
          p3: { x: endX, y: endY },
          rgb: COLORS[el.dataset.color],
        });
      });

      if (packets.length === 0) {
        for (var i = 0; i < 155; i++) {
          packets.push({
            streamIdx: i % Math.max(1, streams.length),
            offset: Math.random(),
            speed: 0.00014 + Math.random() * 0.00014,
            size: 0.45 + Math.random() ** 4 * 1.65,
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
        var lineAlpha = isLight ? 0.36 : 0.55;
        ctx.strokeStyle = "rgba(" + tr.rgb + "," + lineAlpha + ")";
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(tr.p0.x, tr.p0.y);
        ctx.bezierCurveTo(tr.p1.x, tr.p1.y, tr.p2.x, tr.p2.y, tr.p3.x, tr.p3.y);
        ctx.stroke();
        ctx.globalAlpha = 0.42;
        for (var n = -1; n <= 1; n += 2) {
          ctx.beginPath();
          ctx.moveTo(tr.p0.x, tr.p0.y);
          ctx.bezierCurveTo(
            tr.p1.x,
            tr.p1.y + n * 24,
            tr.p2.x,
            tr.p2.y - n * 15,
            tr.p3.x,
            tr.p3.y,
          );
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      for (var p = 0; p < packets.length; p++) {
        var pk = packets[p];
        var stream = streams[pk.streamIdx % streams.length];
        if (!stream) continue;
        var t = reducedMotion ? pk.offset : (pk.offset + time * pk.speed) % 1;
        var pt = cubicPoint(stream.p0, stream.p1, stream.p2, stream.p3, t);
        var edgeFade = Math.sin(t * Math.PI);
        pt.x += edgeFade * Math.cos(p) * 6;
        pt.y += edgeFade * Math.sin(p * 78) * Math.cos(p * 15) * 12;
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

    var running = false;

    function loop(now) {
      if (!running) return;
      drawFrame(now);
      rafId = window.requestAnimationFrame(loop);
    }

    function start() {
      if (running || reducedMotion) return;
      running = true;
      rafId = window.requestAnimationFrame(loop);
    }

    function stop() {
      running = false;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function refresh() {
      resize();
      if (!running) drawFrame(0);
    }

    resize();
    window.addEventListener("resize", refresh);
    new ResizeObserver(refresh).observe(hero);
    new MutationObserver(refresh).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-lang", "data-theme"],
    });

    if (reducedMotion) {
      drawFrame(0);
    } else {
      start();
      if (typeof window.IntersectionObserver === "function") {
        new window.IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) start();
            else stop();
          });
        }).observe(hero);
      }
    }

    window.addEventListener("beforeunload", stop);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initHeroTraces);
  } else {
    initHeroTraces();
  }
})();
