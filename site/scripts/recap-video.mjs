import { movieFor } from "../../src/dashboard/recap-movie.mjs";
import { createRecapSound } from "../../src/dashboard/recap-sound.mjs";
import {
  encodeRecapVideo,
  recapVideoFormat,
} from "../../src/dashboard/recap-video.mjs";

const labels = {
  "zh-CN": {
    title: "分享年度短片",
    intro:
      "用示例数据预览分享效果。短片在本机生成，只展示文献收集、整理和阅读等统计数据及纪念章，隐去具体日期、文献和附件信息。",
    play: "播放",
    pause: "暂停",
    replay: "重播",
    close: "关闭视频预览",
    music: "视频配乐",
    create: "生成示例视频",
    cancel: "取消生成",
    save: "下载示例视频",
    unsupported: "当前浏览器仅支持预览。可在 ZoTracer 插件中保存视频。",
    noAudio: "无法播放配乐，已切换为无声视频。",
    hidden: "离开页面后已取消生成。请保持此页面打开并重试。",
    failed: "生成失败，请重试或尝试其他浏览器。",
  },
  "en-US": {
    title: "Share your year",
    intro:
      "This sample video is made on your device. It shows your medal and statistics on collecting, organizing and reading papers. Specific dates, paper details and filenames stay private.",
    play: "Play",
    pause: "Pause",
    replay: "Replay",
    close: "Close video preview",
    music: "Soundtrack",
    create: "Create sample video",
    cancel: "Cancel export",
    save: "Download sample video",
    unsupported:
      "This browser supports preview only. Save a video in ZoTracer instead.",
    noAudio: "Music is unavailable. The video is now muted.",
    hidden: "Export canceled. Keep this tab visible and try again.",
    failed: "Export failed. Please retry or use another browser.",
  },
};

// The sample uses the same renderer, encoding paths and score as the add-on.
// Only the canvas is captured. The download link lives as long as the dialog.
export function openVideo({ data, image, tr, locale, onClose }) {
  const win = globalThis;
  const doc = win.document;
  const t = labels[locale] || labels["en-US"];
  const dialog = doc.createElement("dialog");
  dialog.className = "ztv-dialog";
  dialog.setAttribute("aria-labelledby", "ztv-title");
  dialog.innerHTML = `
    <div class="ztv-layout">
      <button type="button" class="ztv-close" aria-label="${t.close}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
      </button>
      <div class="ztv-player">
        <canvas width="720" height="1280" aria-hidden="true"></canvas>
        <button type="button" class="ztv-transport" autofocus>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg>
          <span></span><small aria-hidden="true"></small>
        </button>
      </div>
      <div class="ztv-actions">
        <p class="ztv-edition"></p>
        <h2 id="ztv-title">${t.title}</h2>
        <p class="ztv-format"></p>
        <p class="ztv-intro">${t.intro}</p>
        <button type="button" class="ztv-sound" role="switch">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 10v4m5-8v12m5-16v20m5-16v12m5-8v4"/></svg>
          ${t.music}<i aria-hidden="true"></i>
        </button>
        <button type="button" class="ztv-create"></button>
        <a class="ztv-save" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
          ${t.save}
        </a>
        <p class="ztv-status" role="status"></p>
      </div>
    </div>`;
  const find = (selector) => dialog.querySelector(selector);
  const canvas = find("canvas");
  const play = find(".ztv-transport");
  const time = find(".ztv-transport small");
  const toggle = find(".ztv-sound");
  const create = find(".ztv-create");
  const save = find(".ztv-save");
  const status = find(".ztv-status");
  const { draw, durationMs } = movieFor(data, canvas, image, tr, locale);
  const silent = recapVideoFormat(canvas);
  const scored = recapVideoFormat(canvas, true);
  let music = false;
  let elapsed = 0;
  let playing = false;
  let frame, job;
  const sound = createRecapSound(win, durationMs, () => {
    music = false;
    status.textContent = t.noAudio;
    sync();
  });
  find(".ztv-edition").textContent = tr("recap-year", { year: data.year });
  toggle.hidden = !win.AudioContext || (!scored && !!silent);

  function clock() {
    const stamp = (ms) => "0:" + String(Math.floor(ms / 1000)).padStart(2, "0");
    const value = stamp(elapsed) + " / " + stamp(durationMs);
    if (time.textContent !== value) time.textContent = value;
  }

  function sync() {
    const format = music ? scored : silent;
    find(".ztv-format").textContent = [
      "720 × 1280",
      durationMs / 1000 + " s",
      format?.toUpperCase(),
    ]
      .filter(Boolean)
      .join("  ·  ");
    const ended = elapsed >= durationMs;
    find(".ztv-transport path").setAttribute(
      "d",
      playing
        ? "M8 5v14M16 5v14"
        : ended
          ? "M3 4v6h6M3 10a9 9 0 1 1 1 7"
          : "M6 4v16l13-8Z",
    );
    find(".ztv-transport span").textContent = playing
      ? t.pause
      : ended
        ? t.replay
        : t.play;
    play.disabled = toggle.disabled = !!job;
    toggle.setAttribute("aria-checked", String(music));
    create.hidden = !format || !save.hidden;
    create.textContent = job ? t.cancel : t.create;
    if (!format) status.textContent = t.unsupported;
    clock();
  }

  function pause() {
    win.cancelAnimationFrame(frame);
    sound.pause(true);
    playing = false;
    sync();
  }

  function start() {
    win.cancelAnimationFrame(frame);
    if (elapsed >= durationMs) {
      elapsed = 0;
      sound.set(false);
    }
    playing = true;
    sound.pause(false);
    sound.set(music);
    sync();
    let last = win.performance.now();
    function tick(now) {
      frame = win.requestAnimationFrame(tick);
      if (now - last < 32 || doc.hidden) return;
      // A looping audio clock wrapping around marks the end of this preview.
      const next = sound.enabled ? sound.elapsedMs : elapsed + now - last;
      last = now;
      elapsed = next + 1 < elapsed ? durationMs : Math.min(durationMs, next);
      draw(elapsed / durationMs);
      clock();
      if (elapsed >= durationMs) pause();
    }
    frame = win.requestAnimationFrame(tick);
  }

  function releaseLink() {
    if (save.hidden) return;
    win.URL.revokeObjectURL(save.href);
    save.removeAttribute("href");
    save.hidden = true;
  }
  play.onclick = () => (playing ? pause() : start());
  toggle.onclick = () => {
    releaseLink();
    status.textContent = "";
    music = !music;
    if (music) {
      elapsed = 0;
      start();
    } else {
      sound.set(false);
      sync();
    }
  };

  // Reset both clocks after the encoder borrows the preview canvas.
  function finish() {
    job = null;
    elapsed = save.hidden ? 0 : durationMs;
    sound.set(false);
    draw(elapsed / durationMs);
    sync();
  }
  function cancel() {
    job.abort();
    finish();
  }
  create.onclick = async () => {
    if (job) return cancel();
    const format = music ? scored : silent;
    if (!format) return;
    job = new win.AbortController();
    const { signal } = job;
    pause();
    status.textContent = "";
    try {
      const blob = await encodeRecapVideo({
        canvas,
        draw,
        durationMs,
        signal,
        format,
        withMusic: music,
        onProgress(p) {
          elapsed = p * durationMs;
          clock();
          const label = t.cancel + " · " + Math.floor(p * 100) + "%";
          if (create.textContent !== label) create.textContent = label;
        },
      });
      if (signal.aborted || !blob || !dialog.open) return;
      save.href = win.URL.createObjectURL(blob);
      save.download = `ZoTracer-${data.year}-sample.${format}`;
      save.hidden = false;
      if (doc.activeElement === create) save.focus();
    } catch {
      if (!signal.aborted) status.textContent = t.failed;
    } finally {
      if (!signal.aborted && dialog.open) finish();
    }
  };

  function visibility() {
    if (!doc.hidden) return;
    if (job) {
      cancel();
      status.textContent = t.hidden;
    }
    pause();
  }
  find(".ztv-close").onclick = () => dialog.close();
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.onclose = () => {
    doc.removeEventListener("visibilitychange", visibility);
    win.cancelAnimationFrame(frame);
    job?.abort();
    sound.dispose();
    releaseLink();
    dialog.remove();
    onClose?.();
  };
  draw(0);
  doc.body.append(dialog);
  dialog.showModal();
  doc.addEventListener("visibilitychange", visibility);
  if (doc.hidden || win.matchMedia("(prefers-reduced-motion: reduce)").matches)
    pause();
  else start();
}
