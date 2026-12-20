const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { Blob } = require("node:buffer");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const sharp = require("sharp");

let video, frame;
before(async () => {
  video = await import("../src/dashboard/recap-video.mjs");
  const data = await sharp({
    create: { width: 36, height: 64, channels: 3, background: "#103e33" },
  })
    .webp({ quality: 80 })
    .toBuffer();
  frame = new Blob([data], { type: "image/webp" });
});

function setup() {
  const saved = [];
  const canvas = {
    width: 36,
    height: 64,
    ownerDocument: {
      defaultView: {
        IOUtils: {
          async write(path, bytes) {
            saved.push({ path, bytes });
          },
        },
      },
    },
    toBlob(cb, mime, quality) {
      assert.equal(mime, "image/webp");
      assert.ok(quality > 0 && quality < 1);
      cb(frame);
    },
  };
  const draws = [],
    progress = [];
  const settings = {
    canvas,
    draw: (p) => draws.push(p),
    onProgress: (p) => progress.push(p),
    durationMs: 1000,
    filename: "ZoTracer-2026",
    pickerTitle: "Save",
  };
  return { settings, canvas, draws, progress, saved };
}

function soundtrack(seconds = 8) {
  const path = join(
    __dirname,
    "../addon/content/audio/recap-" + seconds + ".ogg",
  );
  return Uint8Array.from(readFileSync(path)).buffer;
}

test("without a recorder, lossy WebP frames become a timed and indexed WebM", async () => {
  const { settings, canvas, draws, progress } = setup();
  assert.equal(video.recapVideoFormat(canvas), "webm");
  const blob = await video.encodeRecapVideo(settings);
  assert.equal(blob.type, "video/webm");
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.readUInt32BE(0), 0x1a45dfa3);
  assert.ok(bytes.includes("V_VP8"));
  assert.ok(!bytes.includes("A_OPUS"));
  assert.ok(!bytes.includes("RIFF"));
  assert.equal(
    bytes.readDoubleBE(bytes.indexOf(Buffer.from("448988", "hex")) + 3),
    1000,
  );
  const find = (hex) => bytes.indexOf(Buffer.from(hex, "hex"));
  assert.ok(find("114d9b74") > 0, "SeekHead");
  const cues = bytes.lastIndexOf(Buffer.from("1c53bb6b", "hex"));
  const first = find("1f43b675");
  assert.ok(cues > 0 && first > cues, "cues before video clusters");
  const segment = find("18538067") + 4;
  const start = segment + Math.clz32(bytes[segment]) - 23;
  const cuePosition = find("f184") + 2;
  assert.equal(start + bytes.readUInt32BE(cuePosition), first);
  assert.equal(draws.length, 30);
  assert.equal(draws[0], 0);
  assert.equal(draws.at(-1), 1);
  assert.deepEqual(
    progress,
    [...progress].sort((a, b) => a - b),
  );
  assert.equal(progress.at(-1), 1);
});

test("offline WebM remuxes each bundled score with the right delay, end trim and video cue offsets", async () => {
  for (const seconds of [8, 12, 16, 20, 24]) {
    const { settings, canvas, draws } = setup();
    const audio = soundtrack(seconds);
    assert.equal(video.recapVideoFormat(canvas, true), "webm");
    const blob = await video.encodeRecapVideo({
      ...settings,
      durationMs: seconds * 1000,
      audio,
    });
    const bytes = Buffer.from(await blob.arrayBuffer());
    assert.equal(draws.length, seconds * 30);
    assert.ok(bytes.includes("A_OPUS"));
    assert.ok(!bytes.includes("OpusTags"));
    const head = bytes.indexOf("OpusHead");
    assert.ok(head > 0);
    assert.equal(bytes[head + 9], 1);
    const skip = bytes.readUInt16LE(head + 10);
    const find = (hex) => bytes.indexOf(Buffer.from(hex, "hex"));
    const delay = bytes.readUIntBE(find("56aa83") + 3, 3);
    assert.equal(delay, Math.round((skip * 1e6) / 48));
    assert.equal(bytes.subarray(-7, -4).toString("hex"), "75a284");
    assert.equal(bytes.readUInt32BE(bytes.length - 4), 20000000 - delay);
    const segment = find("18538067") + 4;
    const start = segment + Math.clz32(bytes[segment]) - 23;
    assert.equal(
      start + bytes.readUInt32BE(find("f184") + 2),
      find("1f43b675"),
    );
  }
});

test("a truncated or mismatched soundtrack fails before rendering rather than creating a silent video", async () => {
  const { settings, draws } = setup();
  const audio = soundtrack();
  await assert.rejects(
    video.encodeRecapVideo({ ...settings, audio }),
    /length/,
  );
  await assert.rejects(
    video.encodeRecapVideo({ ...settings, audio: audio.slice(0, -1) }),
    /Ogg/,
  );
  assert.equal(draws.length, 0);
});

test("Zotero toolkit picker saves a binary video and honors cancellation", async () => {
  const { settings, saved, draws } = setup();
  let target = false;
  class FilePicker {
    constructor(title, mode, filters, name) {
      assert.equal(title, "Save");
      assert.equal(mode, "save");
      assert.equal(filters[0][1], "*.webm");
      assert.equal(name, "ZoTracer-2026.webm");
    }
    async open() {
      return target;
    }
  }
  settings.zotero = { ZoTracer: { data: { ztoolkit: { FilePicker } } } };
  assert.equal(await video.exportRecapVideo(settings), false);
  assert.equal(draws.length, 0);
  target = "/tmp/test.webm";
  assert.equal(await video.exportRecapVideo(settings), true);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].path, target);
  assert.ok(saved[0].bytes instanceof Uint8Array);
  assert.equal(Buffer.from(saved[0].bytes).readUInt32BE(0), 0x1a45dfa3);
});

test("an aborted offline export never touches the destination", async () => {
  const { settings, saved, draws } = setup();
  const controller = new global.AbortController();
  settings.signal = controller.signal;
  settings.onProgress = (p) => {
    if (p > 0.1) controller.abort();
  };
  settings.zotero = {
    FilePicker: class {
      init() {}
      appendFilter() {}
      pick() {
        return { path: "test.webm" };
      }
    },
  };
  assert.equal(await video.exportRecapVideo(settings), false);
  assert.equal(saved.length, 0);
  assert.ok(draws.length > 0 && draws.length < 30);
  assert.equal(await video.encodeRecapVideo(settings), null);
});

test("unsupported canvas, PNG fallback and invalid WebP are rejected", async () => {
  const { settings, canvas } = setup();
  assert.equal(video.recapVideoFormat({}), null);
  canvas.toBlob = (cb) => cb(new Blob([], { type: "image/png" }));
  await assert.rejects(video.encodeRecapVideo(settings), {
    code: "unsupported",
  });
  canvas.toBlob = (cb) => cb(new Blob(["RIFF"], { type: "image/webp" }));
  await assert.rejects(video.encodeRecapVideo(settings), /WebP/);
  canvas.ownerDocument.createElementNS = () => ({
    toDataURL: () => "data:image/png;base64,",
  });
  assert.equal(video.recapVideoFormat(canvas), null);
});

test("WebP with a padded ancillary chunk preserves only the VP8 frame", async () => {
  const { settings, canvas } = setup();
  const input = Buffer.from(await frame.arrayBuffer());
  const webp = Buffer.concat([
    input.subarray(0, 12),
    Buffer.from("EXIF"),
    Buffer.from([7, 0, 0, 0]),
    Buffer.from("private\0"),
    input.subarray(12),
  ]);
  webp.writeUInt32LE(webp.length - 8, 4);
  canvas.toBlob = (cb) => cb(new Blob([webp], { type: "image/webp" }));
  const copy = await video.encodeRecapVideo({ ...settings, durationMs: 100 });
  const bytes = Buffer.from(await copy.arrayBuffer());
  assert.ok(bytes.includes(input.subarray(input.indexOf("VP8 ") + 8)));
  assert.ok(!bytes.includes("private"));
  canvas.width++;
  await assert.rejects(video.encodeRecapVideo(settings), /WebP/);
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
  canvas.captureStream = () => stream;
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
        assert.equal(/mp4a|opus/.test(options.mimeType), tracks.length === 2);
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

test("without a native audio path the picker and encoder agree on offline WebM", async () => {
  const { canvas, settings, win, saved } = audioRecorderSetup();
  win.MediaRecorder.isTypeSupported = (mime) => mime === "video/mp4";
  assert.equal(video.recapVideoFormat(canvas), "mp4");
  assert.equal(video.recapVideoFormat(canvas, true), "webm");
  settings.zotero = {
    FilePicker: class {
      init() {}
      appendFilter() {}
      pick() {
        return this.defaultString;
      }
    },
  };
  assert.equal(await video.exportRecapVideo(settings), true);
  assert.equal(saved[0].path, "ZoTracer-2026.webm");
  assert.ok(Buffer.from(saved[0].bytes).includes("A_OPUS"));
  delete canvas.toBlob;
  assert.equal(video.recapVideoFormat(canvas, true), null);
  await assert.rejects(video.encodeRecapVideo(settings), {
    code: "unsupported",
  });
});

test("a native WebM recorder can include audio without the WebP encoder", async () => {
  const { canvas, settings, win, events } = audioRecorderSetup();
  delete canvas.toBlob;
  win.MediaRecorder.isTypeSupported = (mime) =>
    mime === "video/webm;codecs=vp8,opus";
  assert.equal((await video.encodeRecapVideo(settings)).type, "video/webm");
  assert.ok(events.includes("audio started"));
  delete win.AudioContext;
  assert.equal(video.recapVideoFormat(canvas, true), null);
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
