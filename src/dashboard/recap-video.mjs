/* global Blob */
import { loadRecapAsset, loadScore } from "./recap-assets.mjs";

// Input is a dedicated, opaque share canvas. Never capture the dashboard,
// microphone, or screen. No external encoders or network access are required.
const FPS = 24;
const VIDEO_BITRATE = 1_200_000;
const AUDIO_BITRATE = 96_000;
const XHTML = "http://www.w3.org/1999/xhtml";

function unsupported() {
  return Object.assign(new Error("Recap video encoding is unavailable"), {
    code: "unsupported",
  });
}

function recordingType(canvas, withAudio) {
  const win = canvas?.ownerDocument?.defaultView;
  const recorder = win?.MediaRecorder;
  if (
    typeof canvas?.captureStream !== "function" ||
    typeof recorder?.isTypeSupported !== "function" ||
    (withAudio &&
      typeof win.AudioContext?.prototype?.createMediaStreamDestination !==
        "function")
  )
    return null;
  // Ask explicitly for the codecs needed by common sharing apps.
  const mime = withAudio
    ? "video/mp4;codecs=avc1.42E01F,mp4a.40.2"
    : "video/mp4;codecs=avc1.42E01F";
  return recorder.isTypeSupported(mime) ? mime : null;
}

function canEncodeOffline(canvas) {
  const win = canvas?.ownerDocument?.defaultView;
  return (
    typeof win?.WebAssembly?.instantiate === "function" &&
    typeof win.XMLHttpRequest === "function" &&
    typeof canvas.getContext === "function"
  );
}

export function recapVideoFormat(canvas, withAudio = false) {
  return recordingType(canvas, withAudio) || canEncodeOffline(canvas)
    ? "mp4"
    : null;
}

// Read only the bundled AAC-LC ADTS cuts (mono, 48 kHz, no CRC). The first
// packet primes the encoder. Trim the last packet to the exact scene boundary.
function scorePackets(buffer, durationMs) {
  const bytes = new Uint8Array(buffer);
  const packets = [];
  let remaining = durationMs * 48;
  for (let i = 0; i < bytes.length; ) {
    const length =
      ((bytes[i + 3] & 3) << 11) | (bytes[i + 4] << 3) | (bytes[i + 5] >> 5);
    if (
      i + 7 > bytes.length ||
      bytes[i] !== 0xff ||
      bytes[i + 1] !== 0xf1 ||
      bytes[i + 2] !== 0x4c ||
      bytes[i + 3] >> 6 !== 1 ||
      bytes[i + 6] & 3 ||
      length <= 7 ||
      i + length > bytes.length ||
      remaining <= 0
    )
      throw new Error("Invalid AAC soundtrack");
    if (i !== 0) {
      const samples = Math.min(1024, remaining);
      packets.push({ data: bytes.subarray(i + 7, i + length), samples });
      remaining -= samples;
    }
    i += length;
  }
  if (remaining) throw new Error("Soundtrack length does not match the movie");
  return packets;
}

async function encodeOffline(
  { canvas, draw, durationMs, signal, onProgress },
  music,
) {
  const win = canvas.ownerDocument.defaultView;
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d");
  if (!ctx?.getImageData) throw unsupported();
  const [wasm, score] = await Promise.all([
    loadRecapAsset(win, "lib/recap-encoder.wasm"),
    music ? loadScore(win, durationMs, true) : null,
  ]);
  if (signal?.aborted) return null;
  const packets = score ? scorePackets(score, durationMs) : [];
  // The standalone module has no I/O. Its C runtime uses four random bytes
  // during _initialize. All allocations belong to this one export.
  const { instance } = await win.WebAssembly.instantiate(wasm, {
    wasi_snapshot_preview1: {
      random_get(ptr, length) {
        globalThis.crypto.getRandomValues(
          new Uint8Array(instance.exports.memory.buffer, ptr, length),
        );
        return 0;
      },
    },
  });
  const api = instance.exports;
  api._initialize();
  const ptr = api.init(width, height, FPS, VIDEO_BITRATE, music ? 1 : 0);
  if (!ptr) throw unsupported();
  const frames = Math.max(2, Math.round((durationMs * FPS) / 1000));
  let nextPacket = 0,
    samples = 0;
  // A fresh view is needed after calls which can grow WebAssembly memory.
  function copy(bytes) {
    new Uint8Array(api.memory.buffer, ptr, bytes.byteLength).set(bytes);
  }
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) return null;
    draw(i / (frames - 1));
    copy(ctx.getImageData(0, 0, width, height).data);
    if (api.video()) throw new Error("H.264 encoding failed");
    while (nextPacket < packets.length && samples * FPS < (i + 1) * 48000) {
      const packet = packets[nextPacket++];
      copy(packet.data);
      if (api.audio(packet.data.length, packet.samples))
        throw new Error("AAC muxing failed");
      samples += packet.samples;
    }
    onProgress?.((i + 1) / frames);
    // Let Zotero redraw the progress message and process cancellation.
    if (i + 1 < frames)
      await new Promise((resolve) => win.setTimeout(resolve, 0));
  }
  if (signal?.aborted) return null;
  const size = api.finish();
  if (!size) throw new Error("MP4 finalization failed");
  const bytes = new Uint8Array(api.memory.buffer, api.output(), size);
  return new Blob([bytes], { type: "video/mp4" });
}

async function record(
  { canvas, draw, durationMs, signal, onProgress, audio },
  mimeType,
) {
  const win = canvas.ownerDocument.defaultView;
  draw(0);
  if (signal?.aborted) return null;
  const stream = canvas.captureStream(FPS);
  let recorder, timer, cancel, context, source;
  const aborted = new Promise((resolve) => {
    cancel = () => resolve(null);
    signal?.addEventListener("abort", cancel, { once: true });
  });
  try {
    if (audio) {
      // Decode a copy (decodeAudioData detaches its argument). Route only
      // to the recorder, never to the speakers or a microphone input.
      context = new win.AudioContext();
      const ready = await Promise.race([
        aborted,
        Promise.all([
          context.decodeAudioData(audio.slice(0)),
          context.resume(),
        ]),
      ]);
      if (!ready || signal?.aborted) return null;
      if (Math.abs(ready[0].duration * 1000 - durationMs) > 20)
        throw new Error("Soundtrack length does not match the movie");
      source = context.createBufferSource();
      source.buffer = ready[0];
      const output = context.createMediaStreamDestination();
      stream.addTrack(output.stream.getAudioTracks()[0]);
      source.connect(output);
    }
    recorder = new win.MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: VIDEO_BITRATE,
      ...(audio ? { audioBitsPerSecond: AUDIO_BITRATE } : {}),
    });
    const chunks = [];
    const recording = new Promise((resolve, reject) => {
      recorder.onerror = (event) =>
        reject(event.error || new Error("Video encoder failed"));
      recorder.ondataavailable = ({ data }) => {
        if (data?.size) chunks.push(data);
      };
      let complete = false;
      recorder.onstop = () => {
        if (!complete || !chunks.length)
          return reject(
            new Error("Video encoder returned an incomplete movie"),
          );
        resolve(new Blob(chunks, { type: mimeType.split(";")[0] }));
      };
      recorder.start();
      source?.start();
      const start = win.performance.now();
      function tick() {
        try {
          if (signal?.aborted) return cancel();
          const progress = Math.min(
            1,
            (win.performance.now() - start) / durationMs,
          );
          draw(progress);
          onProgress?.(progress);
          if (progress === 1) {
            complete = true;
            recorder.stop();
          } else timer = win.setTimeout(tick, 1000 / FPS);
        } catch (error) {
          reject(error);
        }
      }
      tick();
    });
    return await Promise.race([aborted, recording]);
  } finally {
    win.clearTimeout(timer);
    if (cancel) signal?.removeEventListener("abort", cancel);
    try {
      if (recorder) {
        recorder.ondataavailable = recorder.onerror = recorder.onstop = null;
        if (recorder.state === "recording") recorder.stop();
      }
    } finally {
      for (const track of stream.getTracks()) track.stop();
      source?.disconnect();
      await context?.close();
    }
  }
}

/** Render an H.264 MP4. The optional soundtrack is always a bundled cut. */
export async function encodeRecapVideo(options) {
  const { canvas, durationMs, signal, format = "mp4" } = options;
  if (signal?.aborted) return null;
  if (!Number.isFinite(durationMs) || durationMs < 2)
    throw new RangeError("Invalid recap video duration");
  if (format !== "mp4") throw unsupported();
  const music = !!(options.withMusic || options.audio);
  const mime = recordingType(canvas, music);
  if (mime) {
    if (music && !options.audio) {
      const audio = await loadScore(
        canvas.ownerDocument.defaultView,
        durationMs,
      );
      if (signal?.aborted) return null;
      return record({ ...options, audio }, mime);
    }
    return record(options, mime);
  }
  if (canEncodeOffline(canvas)) return encodeOffline(options, music);
  throw unsupported();
}

async function pickPath(zotero, win, title, name, format) {
  const filter = [format.toUpperCase() + " (*." + format + ")", "*." + format];
  const Picker = zotero?.ZoTracer?.data?.ztoolkit?.FilePicker;
  if (Picker) return new Picker(title, "save", [filter], name, win).open();
  const picker = new zotero.FilePicker();
  picker.init(win, title, picker.modeSave);
  picker.appendFilter(...filter);
  picker.defaultString = name;
  picker.defaultExtension = format;
  if (picker.pick) return picker.pick();
  const choice = await picker.show();
  return choice === picker.returnOK || choice === picker.returnReplace
    ? picker.file
    : null;
}

/** Open a local save dialog before encoding. A cancelled job writes nothing. */
export async function exportRecapVideo(options) {
  const {
    canvas,
    zotero,
    signal,
    pickerTitle,
    filename,
    format = recapVideoFormat(canvas, !!(options.audio || options.withMusic)),
  } = options;
  if (signal?.aborted) return false;
  if (format !== "mp4") throw unsupported();
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  const name = filename.replace(/\.(webm|mp4)$/i, "") + "." + format;
  // Standalone browser previews may have a partial Zotero stub. A chrome
  // window, in contrast, must always use a native picker and binary writer.
  const picker =
    zotero?.ZoTracer?.data?.ztoolkit?.FilePicker || zotero?.FilePicker;
  if (!picker && doc.location?.protocol === "chrome:") throw unsupported();
  const picked =
    picker && (await pickPath(zotero, win, pickerTitle, name, format));
  const path = typeof picked === "string" ? picked : picked?.path;
  if (picker && !path) return false;
  const blob = await encodeRecapVideo({ ...options, format });
  if (!blob || signal?.aborted) return false;
  if (path) {
    const io = win.IOUtils || globalThis.IOUtils;
    if (io?.write) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (signal?.aborted) return false;
      await io.write(path, bytes);
    } else if (zotero.File?.putContentsAsync) {
      await zotero.File.putContentsAsync(path, blob);
    } else throw unsupported();
  } else {
    const link = doc.createElementNS(XHTML, "a");
    const url = win.URL.createObjectURL(blob);
    try {
      link.href = url;
      link.download = name;
      doc.documentElement.append(link);
      link.click();
    } finally {
      link.remove();
      win.setTimeout(() => win.URL.revokeObjectURL(url), 10000);
    }
  }
  return true;
}
