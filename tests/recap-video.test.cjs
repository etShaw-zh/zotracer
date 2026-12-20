const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Blob } = require("node:buffer");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const video = require("../src/dashboard/recap-video.mjs");

function asset(path) {
  return Uint8Array.from(
    readFileSync(join(__dirname, "../addon/content", path)),
  ).buffer;
}

function soundtrack(seconds = 8) {
  return asset("audio/recap-" + seconds + ".ogg");
}

// Use the same bytes the chrome window gets from the XPI. Only the canvas,
// clock, picker and resource transport are mocked, not the codec or muxer.
function setup(load = asset) {
  const saved = [],
    requests = [],
    draws = [],
    progress = [];
  const win = {
    location: { protocol: "chrome:" },
    WebAssembly: global.WebAssembly,
    setTimeout: (callback) => setImmediate(callback),
    XMLHttpRequest: class {
      open(method, url) {
        assert.equal(method, "GET");
        assert.ok(url.startsWith("chrome://zotracer/content/"));
        this.path = url.slice("chrome://zotracer/content/".length);
      }
      send() {
        assert.equal(this.responseType, "arraybuffer");
        requests.push(this.path);
        this.status = 0;
        this.response = load(this.path);
        setImmediate(() => this.onload());
      }
    },
    IOUtils: {
      async write(path, bytes) {
        saved.push({ path, bytes });
      },
    },
  };
  const width = 64,
    height = 96;
  const data = new Uint8ClampedArray(width * height * 4);
  const ctx = {
    getImageData(x, y, w, h) {
      assert.deepEqual([x, y, w, h], [0, 0, width, height]);
      return { data };
    },
  };
  const canvas = {
    width,
    height,
    ownerDocument: { defaultView: win },
    getContext(type) {
      assert.equal(type, "2d");
      return ctx;
    },
  };
  const settings = {
    canvas,
    draw(p) {
      draws.push(p);
      data.fill(Math.round(255 * p));
    },
    onProgress: (p) => progress.push(p),
    durationMs: 1000,
    filename: "ZoTracer-2026",
    pickerTitle: "Save",
  };
  return { settings, canvas, draws, progress, saved, win, requests };
}

// Inspect the actual MP4 box boundaries, rather than matching codec labels
// that could be embedded in the media payload.
function boxes(bytes, type) {
  const matches = [];
  for (let start = 0; start < bytes.length; ) {
    const size = bytes.readUInt32BE(start);
    assert.ok(size >= 8 && start + size <= bytes.length);
    if (bytes.toString("ascii", start + 4, start + 8) === type) {
      matches.push(bytes.subarray(start + 8, start + size));
    }
    start += size;
  }
  return matches;
}

function box(bytes, ...path) {
  for (const type of path) {
    const matches = boxes(bytes, type);
    assert.equal(matches.length, 1, "expected one " + type + " box");
    bytes = matches[0];
  }
  return bytes;
}

function assertMovie(bytes, seconds, music) {
  assert.ok(box(bytes, "ftyp").length);
  assert.ok(box(bytes, "mdat").length);
  const tracks = boxes(box(bytes, "moov"), "trak");
  assert.equal(tracks.length, music ? 2 : 1);
  const codecs = [];
  for (const track of tracks) {
    const media = box(track, "mdia");
    const header = box(media, "mdhd");
    const table = box(media, "minf", "stbl");
    const description = box(table, "stsd").subarray(8);
    const codec = description.toString("ascii", 4, 8);
    codecs.push(codec);
    const scale = header.readUInt32BE(12);
    assert.ok(scale > 0);
    assert.equal(header.readUInt32BE(16), seconds * scale, codec + " duration");
    const samples = box(table, "stsz").readUInt32BE(8);
    if (codec === "avc1") {
      const avc = box(description, "avc1");
      assert.equal(avc.readUInt16BE(24), 64);
      assert.equal(avc.readUInt16BE(26), 96);
      assert.equal(box(avc.subarray(78), "avcC")[0], 1);
      assert.equal(samples, seconds * 24);
    } else {
      assert.equal(scale, 48000);
      assert.equal(samples, Math.ceil((seconds * scale) / 1024));
      const aac = box(description, "mp4a");
      assert.ok(
        box(aac.subarray(28), "esds").includes(Buffer.from([0x11, 0x88])),
        "AAC-LC 48 kHz mono",
      );
    }
  }
  assert.deepEqual(codecs.sort(), music ? ["avc1", "mp4a"] : ["avc1"]);
}

test("offline encoding produces a timed H.264 MP4 without loading music", async () => {
  const { settings, canvas, draws, progress, requests } = setup();
  assert.equal(video.recapVideoFormat(canvas), "mp4");
  const blob = await video.encodeRecapVideo(settings);
  assert.equal(blob.type, "video/mp4");
  assertMovie(Buffer.from(await blob.arrayBuffer()), 1, false);
  assert.ok(!requests.some((path) => path.startsWith("audio/")));
  assert.equal(draws.length, 24);
  assert.equal(draws[0], 0);
  assert.equal(draws.at(-1), 1);
  assert.deepEqual(
    progress,
    [...progress].sort((a, b) => a - b),
  );
  assert.equal(progress.at(-1), 1);
});

test("all five offline MP4 lengths include the matching AAC score without encoder delay or padding", async () => {
  for (const seconds of [8, 12, 16, 20, 24]) {
    const { settings, canvas, draws, requests } = setup();
    assert.equal(video.recapVideoFormat(canvas, true), "mp4");
    const blob = await video.encodeRecapVideo({
      ...settings,
      durationMs: seconds * 1000,
      withMusic: true,
    });
    assert.equal(blob.type, "video/mp4");
    assert.equal(draws.length, seconds * 24);
    assert.ok(requests.includes("audio/recap-" + seconds + ".aac"));
    assertMovie(Buffer.from(await blob.arrayBuffer()), seconds, true);
  }
});

test("a missing or truncated AAC score cannot produce a silent MP4", async () => {
  for (const length of [0, -1]) {
    const { settings, saved, requests } = setup((path) =>
      path.endsWith(".aac") ? asset(path).slice(0, length) : asset(path),
    );
    settings.durationMs = 8000;
    settings.audio = soundtrack();
    settings.zotero = { FilePicker: SavePicker };
    await assert.rejects(video.exportRecapVideo(settings));
    assert.ok(requests.includes("audio/recap-8.aac"));
    assert.equal(saved.length, 0);
  }
});

class SavePicker {
  init() {}
  appendFilter(_label, pattern) {
    assert.equal(pattern, "*.mp4");
  }
  pick() {
    return { path: this.defaultString };
  }
}

test("Zotero toolkit picker offers MP4 only and honors cancellation before encoding", async () => {
  const { settings, saved, draws, requests } = setup();
  let target = false;
  class FilePicker {
    constructor(title, mode, filters, name) {
      assert.equal(title, "Save");
      assert.equal(mode, "save");
      assert.equal(filters[0][1], "*.mp4");
      assert.equal(name, "ZoTracer-2026.mp4");
    }
    async open() {
      return target;
    }
  }
  settings.zotero = { ZoTracer: { data: { ztoolkit: { FilePicker } } } };
  assert.equal(await video.exportRecapVideo(settings), false);
  assert.equal(draws.length, 0);
  assert.equal(requests.length, 0);
  target = "/tmp/test.mp4";
  assert.equal(await video.exportRecapVideo(settings), true);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].path, target);
  assert.ok(saved[0].bytes instanceof Uint8Array);
  assertMovie(Buffer.from(saved[0].bytes), 1, false);
});

test("an aborted offline export never touches the destination", async () => {
  const { settings, saved, draws } = setup();
  const controller = new global.AbortController();
  settings.signal = controller.signal;
  settings.onProgress = (p) => {
    if (p > 0.1) controller.abort();
  };
  settings.zotero = { FilePicker: SavePicker };
  assert.equal(await video.exportRecapVideo(settings), false);
  assert.equal(saved.length, 0);
  assert.ok(draws.length > 0 && draws.length < 24);
  assert.equal(await video.encodeRecapVideo(settings), null);
});

test("offline rendering errors never write a partial MP4", async () => {
  const { settings, saved } = setup();
  settings.zotero = { FilePicker: SavePicker };
  settings.draw = (p) => {
    if (p > 0) throw new Error("render failure");
  };
  await assert.rejects(video.exportRecapVideo(settings), /render failure/);
  assert.equal(saved.length, 0);
});

test("WebM-only recorders without WebAssembly cannot export an MP4", async () => {
  const { settings, canvas, win } = recorderSetup();
  win.MediaRecorder.isTypeSupported = (type) => type.startsWith("video/webm");
  delete win.WebAssembly;
  assert.equal(video.recapVideoFormat({}), null);
  assert.equal(video.recapVideoFormat(canvas), null);
  assert.equal(video.recapVideoFormat(canvas, true), null);
  await assert.rejects(video.encodeRecapVideo(settings), {
    code: "unsupported",
  });
});

test("an explicit WebM request is rejected even if the native recorder supports it", async () => {
  const { settings, win, draws, saved } = recorderSetup();
  win.MediaRecorder.isTypeSupported = () => true;
  settings.format = "webm";
  settings.zotero = { FilePicker: SavePicker };
  await assert.rejects(video.encodeRecapVideo(settings), {
    code: "unsupported",
  });
  await assert.rejects(video.exportRecapVideo(settings), {
    code: "unsupported",
  });
  assert.equal(draws.length, 0);
  assert.equal(saved.length, 0);
});

function recorderSetup() {
  const env = setup();
  const { canvas } = env;
  let clock = 0;
  const events = [];
  const tracks = [{ stop: () => events.push("track stopped") }];
  const stream = {
    getTracks: () => tracks,
    addTrack: (track) => tracks.push(track),
  };
  canvas.captureStream = (fps) => {
    assert.equal(fps, 24);
    return stream;
  };
  const win = canvas.ownerDocument.defaultView;
  Object.assign(win, {
    performance: { now: () => clock },
    setTimeout: (callback) =>
      setImmediate(() => {
        clock += 250;
        callback();
      }),
    clearTimeout: (timer) => global.clearImmediate(timer),
    MediaRecorder: class {
      static isTypeSupported(mime) {
        return mime.startsWith("video/mp4");
      }
      constructor(input, options) {
        assert.equal(input, stream);
        assert.ok(win.MediaRecorder.isTypeSupported(options.mimeType));
        assert.equal(options.videoBitsPerSecond, 1200000);
        assert.equal(options.mimeType.includes("mp4a"), tracks.length === 2);
        if (tracks.length === 2)
          assert.equal(options.audioBitsPerSecond, 96000);
      }
      start() {
        this.state = "recording";
        events.push("start");
        this.ondataavailable({ data: new Blob(["movie"]) });
      }
      stop() {
        this.state = "inactive";
        events.push("stop");
        this.ondataavailable?.({ data: new Blob([" end"]) });
        this.onstop?.();
      }
    },
  });
  return { ...env, events, win };
}

function audioRecorderSetup() {
  const env = recorderSetup();
  const { events, win, settings } = env;
  settings.audio = soundtrack();
  settings.durationMs = 8000;
  const track = { stop: () => events.push("audio track stopped") };
  const output = { stream: { getAudioTracks: () => [track] } };
  win.AudioContext = class {
    async resume() {}
    async decodeAudioData(bytes) {
      assert.notEqual(bytes, settings.audio);
      assert.deepEqual(bytes, settings.audio);
      return { duration: 8 };
    }
    createMediaStreamDestination() {
      return output;
    }
    createBufferSource() {
      return {
        connect(target) {
          assert.equal(target, output);
          events.push("connected");
        },
        start() {
          assert.equal(this.buffer.duration, 8);
          events.push("audio started");
        },
        disconnect() {
          events.push("disconnected");
        },
      };
    }
    close() {
      events.push("context closed");
    }
  };
  return env;
}

test("native MP4 loads only the source soundtrack when music is enabled", async () => {
  const { settings, requests } = audioRecorderSetup();
  const movie = await video.encodeRecapVideo({
    ...settings,
    audio: undefined,
    withMusic: true,
  });
  assert.equal(movie.type, "video/mp4");
  assert.deepEqual(requests, ["audio/recap-8.ogg"]);
});

test("native MP4 routes the score only to the recorder and releases resources on success or abort", async () => {
  for (const abort of [false, true]) {
    const { canvas, settings, events } = audioRecorderSetup();
    const controller = new global.AbortController();
    assert.equal(video.recapVideoFormat(canvas, true), "mp4");
    const blob = await video.encodeRecapVideo({
      ...settings,
      signal: controller.signal,
      onProgress(p) {
        if (abort && p > 0) controller.abort();
      },
    });
    if (abort) assert.equal(blob, null);
    else assert.equal(blob.type, "video/mp4");
    assert.deepEqual(events, [
      "connected",
      "start",
      "audio started",
      "stop",
      "track stopped",
      "audio track stopped",
      "disconnected",
      "context closed",
    ]);
  }
});

test("cancelling during native audio setup releases the context and never starts recording", async () => {
  const { settings, win, events } = audioRecorderSetup();
  const controller = new global.AbortController();
  win.AudioContext.prototype.resume = () => new Promise(() => {});
  const job = video.encodeRecapVideo({
    ...settings,
    signal: controller.signal,
  });
  controller.abort();
  assert.equal(await job, null);
  assert.deepEqual(events, ["track stopped", "context closed"]);
});

test("without a native AAC path, Zotero saves a real H.264/AAC MP4 instead of a muted movie", async () => {
  const { canvas, settings, win, saved, events } = audioRecorderSetup();
  win.MediaRecorder.isTypeSupported = (mime) =>
    mime === "video/mp4;codecs=avc1.42E01F";
  assert.equal(video.recapVideoFormat(canvas), "mp4");
  assert.equal(video.recapVideoFormat(canvas, true), "mp4");
  settings.zotero = { FilePicker: SavePicker };
  assert.equal(await video.exportRecapVideo(settings), true);
  assert.equal(saved[0].path, "ZoTracer-2026.mp4");
  assertMovie(Buffer.from(saved[0].bytes), 8, true);
  assert.deepEqual(events, []);
  delete win.WebAssembly;
  assert.equal(video.recapVideoFormat(canvas, true), null);
  await assert.rejects(video.encodeRecapVideo(settings), {
    code: "unsupported",
  });
});

test("a native recorder restricted to WebM still produces MP4 through the offline codec", async () => {
  const { canvas, settings, win, events } = recorderSetup();
  win.MediaRecorder.isTypeSupported = (mime) => mime.startsWith("video/webm");
  assert.equal(video.recapVideoFormat(canvas), "mp4");
  const blob = await video.encodeRecapVideo(settings);
  assert.equal(blob.type, "video/mp4");
  assertMovie(Buffer.from(await blob.arrayBuffer()), 1, false);
  assert.deepEqual(events, []);
});

test("MP4-capable preview downloads a complete silent movie and releases its URL", async () => {
  const { settings, canvas, events, win } = recorderSetup();
  settings.zotero = { locale: "en-US" };
  assert.equal(video.recapVideoFormat(canvas), "mp4");
  let blob;
  const link = {
    click() {
      events.push(this.download);
    },
    remove() {
      events.push("removed");
    },
  };
  canvas.ownerDocument.createElementNS = () => link;
  canvas.ownerDocument.documentElement = { append() {} };
  win.URL = {
    createObjectURL(data) {
      blob = data;
      return "blob:test";
    },
    revokeObjectURL(url) {
      events.push("revoked " + url);
    },
  };
  assert.equal(await video.exportRecapVideo(settings), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(blob.type, "video/mp4");
  assert.equal(await blob.text(), "movie end");
  assert.deepEqual(events, [
    "start",
    "stop",
    "track stopped",
    "ZoTracer-2026.mp4",
    "removed",
    "revoked blob:test",
  ]);
});

test("without a native picker a Zotero window never silently starts a browser download", async () => {
  const { settings, canvas, draws } = setup();
  canvas.ownerDocument.location = { protocol: "chrome:" };
  await assert.rejects(video.exportRecapVideo(settings), {
    code: "unsupported",
  });
  assert.equal(draws.length, 0);
});

test("native encoder releases every track on cancellation or a drawing error", async () => {
  const cancelled = recorderSetup();
  const controller = new global.AbortController();
  const blob = await video.encodeRecapVideo({
    ...cancelled.settings,
    signal: controller.signal,
    onProgress(p) {
      if (p > 0) controller.abort();
    },
  });
  assert.equal(blob, null);
  assert.deepEqual(cancelled.events, ["start", "stop", "track stopped"]);
  const failed = recorderSetup();
  await assert.rejects(
    video.encodeRecapVideo({
      ...failed.settings,
      draw(p) {
        if (p > 0) throw new Error("render failure");
      },
    }),
    /render failure/,
  );
  assert.deepEqual(failed.events, ["start", "stop", "track stopped"]);
});
