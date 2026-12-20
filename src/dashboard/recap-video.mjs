/* global Blob */

// Input is a dedicated, opaque share canvas. Never capture the dashboard,
// microphone, or screen. No external encoders or network access are required.
const FPS = 30;
const XHTML = "http://www.w3.org/1999/xhtml";

function unsupported() {
  return Object.assign(new Error("Recap video encoding is unavailable"), {
    code: "unsupported",
  });
}

function recordingType(canvas, withAudio, format) {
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
  // A video-only MP4 codec may be available even when AAC is not.
  const types = withAudio
    ? ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/webm;codecs=vp8,opus"]
    : ["video/mp4;codecs=avc1.42E01F", "video/mp4", "video/webm;codecs=vp8"];
  return types.find(
    (type) =>
      (!format || type.startsWith("video/" + format)) &&
      recorder.isTypeSupported(type),
  );
}

function canEncodeWebP(canvas) {
  if (typeof canvas?.toBlob !== "function") return false;
  // An unsupported MIME type silently produces PNG. Probe a tiny fresh canvas
  // rather than reading private artwork or encoding the entire movie frame.
  const probe = canvas.ownerDocument?.createElementNS?.(XHTML, "canvas");
  if (!probe?.toDataURL) return true; // Non-DOM canvas. Validate its first frame below.
  probe.width = probe.height = 2;
  try {
    return probe.toDataURL("image/webp", 0.84).startsWith("data:image/webp;");
  } catch {
    return false;
  }
}

export function recapVideoFormat(canvas, withAudio = false) {
  const mime = recordingType(canvas, withAudio);
  if (mime?.startsWith("video/mp4")) return "mp4";
  if (mime || canEncodeWebP(canvas)) return "webm";
  return null;
}

// Zotero can disable the native WebM encoder. Its image encoder still emits
// lossy WebP, which contains one complete VP8 keyframe inside a RIFF chunk.
// Pull out only that chunk, skipping padding, metadata and any alpha plane.
// https://developers.google.com/speed/webp/docs/riff_container
async function vp8Frame(canvas) {
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/webp", 0.84),
  );
  if (blob?.type !== "image/webp") throw unsupported();
  const bytes = new DataView(await blob.arrayBuffer());
  if (
    bytes.byteLength >= 12 &&
    bytes.getUint32(0) === 0x52494646 &&
    bytes.getUint32(8) === 0x57454250
  ) {
    const end = bytes.getUint32(4, true) + 8;
    if (end > bytes.byteLength) throw new Error("Truncated WebP video frame");
    for (let p = 12; p + 8 <= end; ) {
      const length = bytes.getUint32(p + 4, true);
      const start = p + 8;
      if (start + length > end) break;
      if (bytes.getUint32(p) === 0x56503820) {
        if (
          length < 10 ||
          bytes.getUint8(start) & 1 ||
          bytes.getUint16(start + 3) !== 0x9d01 ||
          bytes.getUint8(start + 5) !== 0x2a ||
          (bytes.getUint16(start + 6, true) & 0x3fff) !== canvas.width ||
          (bytes.getUint16(start + 8, true) & 0x3fff) !== canvas.height
        )
          break;
        return blob.slice(start, start + length);
      }
      p = start + length + (length % 2);
    }
  }
  throw new Error("Invalid WebP video frame");
}

// EBML uses big-endian unsigned integers and length-prefixed variable sizes.
// https://www.webmproject.org/docs/container/
function uint(value, width = Math.max(1, Math.ceil(Math.log2(value + 1) / 8))) {
  const bytes = new Uint8Array(width);
  for (let i = width - 1; i >= 0; i--) {
    bytes[i] = value % 256;
    value = Math.floor(value / 256);
  }
  if (value) throw new RangeError("Recap video exceeds container limits");
  return bytes;
}

function element(id, ...parts) {
  const data = new Blob(
    parts.map((part) => (typeof part === "number" ? uint(part) : part)),
  );
  let width = 1;
  // All ones would denote an unknown length.
  while (data.size >= 2 ** (7 * width) - 1) width++;
  return new Blob([uint(id), uint(data.size + 2 ** (7 * width), width), data]);
}

// Remux only the bundled mono Ogg Opus scores (20 ms packets at 48 kHz).
// Ogg pages divide packets into segments of up to 255 bytes. Packet endings
// are marked by a shorter segment and need not coincide with page endings.
function opusScore(buffer, durationMs) {
  const samplesPerMs = 48;
  const packetMs = 20;
  const packetSamples = packetMs * samplesPerMs;
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer);
  const data = new Uint8Array(bytes.length);
  const packets = [];
  let offset = 0,
    start = 0,
    granule = 0;
  for (let page = 0; page < bytes.length; ) {
    if (page + 27 > bytes.length || view.getUint32(page) !== 0x4f676753)
      throw new Error("Invalid Ogg page");
    const table = page + 27;
    const end = table + bytes[page + 26];
    if (end > bytes.length) throw new Error("Truncated Ogg page");
    granule = Number(view.getBigUint64(page + 6, true));
    page = end;
    for (let i = table; i < end; i++) {
      const size = bytes[i];
      if (page + size > bytes.length) throw new Error("Truncated Ogg segment");
      data.set(bytes.subarray(page, page + size), offset);
      page += size;
      offset += size;
      if (size < 255) {
        packets.push(data.subarray(start, offset));
        start = offset;
      }
    }
  }
  const [head, tags, ...frames] = packets;
  if (
    start !== offset ||
    head?.length !== 19 ||
    String.fromCharCode(...head.subarray(0, 8)) !== "OpusHead" ||
    head[8] !== 1 ||
    head[9] !== 1 ||
    head[18] !== 0 ||
    !tags ||
    String.fromCharCode(...tags.subarray(0, 8)) !== "OpusTags"
  )
    throw new Error("Invalid Opus soundtrack");
  const skip = head[10] + head[11] * 256;
  const padding = frames.length * packetSamples - granule;
  if (
    granule - skip !== durationMs * samplesPerMs ||
    padding < 0 ||
    padding >= packetSamples
  )
    throw new Error("Opus soundtrack length does not match the movie");

  const ns = (samples) => Math.round((samples * 1e6) / samplesPerMs);
  const rate = new ArrayBuffer(4);
  new DataView(rate).setFloat32(0, samplesPerMs * 1000);
  const track = element(
    0xae,
    element(0xd7, 2),
    element(0x73c5, 2),
    element(0x83, 2),
    element(0x9c, 0),
    element(0x86, "A_OPUS"),
    element(0x63a2, head),
    element(0x56aa, ns(skip)), // CodecDelay
    element(0x56bb, 80000000), // SeekPreRoll, 80 ms
    element(0xe1, element(0xb5, rate), element(0x9f, 1)),
  );
  let next = 0;
  function blocks(time, until) {
    const result = [];
    while (next < frames.length && next * packetMs < until) {
      const delta = next * packetMs - time;
      const frame = frames[next++];
      if (next === frames.length && padding) {
        // DiscardPadding is signed, so use four bytes even for small values.
        result.push(
          element(
            0xa0,
            element(0xa1, Uint8Array.of(0x82, 0, delta, 0), frame),
            element(0x75a2, uint(ns(padding), 4)),
          ),
        );
      } else {
        result.push(element(0xa3, Uint8Array.of(0x82, 0, delta, 0x80), frame));
      }
    }
    return result;
  }
  return { track, blocks };
}

function webm(canvas, durationMs, clusters, score) {
  const header = element(
    0x1a45dfa3,
    element(0x4286, 1),
    element(0x42f7, 1),
    element(0x42f2, 4),
    element(0x42f3, 8),
    element(0x4282, "webm"),
    element(0x4287, score ? 4 : 2),
    element(0x4285, 2),
  );
  const duration = new ArrayBuffer(8);
  new DataView(duration).setFloat64(0, durationMs);
  const info = element(
    0x1549a966,
    element(0x2ad7b1, 1000000), // millisecond timecodes
    element(0x4489, duration),
    element(0x4d80, "ZoTracer"),
    element(0x5741, "ZoTracer"),
  );
  const tracks = element(
    0x1654ae6b,
    element(
      0xae,
      element(0xd7, 1),
      element(0x73c5, 1),
      element(0x83, 1),
      element(0x9c, 0),
      element(0x86, "V_VP8"),
      element(0x23e383, Math.round((durationMs * 1e6) / clusters.length)),
      element(0xe0, element(0xb0, canvas.width), element(0xba, canvas.height)),
    ),
    ...(score ? [score.track] : []),
  );

  // Fixed-width positions let us measure the index before filling in offsets.
  // All positions are relative to the start of the Segment payload.
  const seek = (offset) =>
    element(
      0x114d9b74,
      element(
        0x4dbb,
        element(0x53ab, 0x1c53bb6b),
        element(0x53ac, uint(offset, 4)),
      ),
    );
  const cues = (start) =>
    element(
      0x1c53bb6b,
      ...clusters.map(({ time, block }) => {
        const position = uint(start, 4);
        start += block.size;
        return element(
          0xbb,
          element(0xb3, time),
          element(0xb7, element(0xf7, 1), element(0xf1, position)),
        );
      }),
    );
  const cueStart = seek(0).size + info.size + tracks.size;
  const index = cues(cueStart + cues(0).size);
  const segment = element(
    0x18538067,
    seek(cueStart),
    info,
    tracks,
    index,
    ...clusters.map((c) => c.block),
  );
  return new Blob([header, segment], { type: "video/webm" });
}

async function encodeWebM({
  canvas,
  draw,
  durationMs,
  signal,
  onProgress,
  audio,
}) {
  const count = Math.max(2, Math.round((durationMs * FPS) / 1000));
  const score = audio && opusScore(audio, durationMs);
  const clusters = [];
  const timestamp = (i) => Math.round((i * durationMs) / count);
  // One cluster per keyframe. Encoding speed is independent of playback time.
  const flags = Uint8Array.of(0x81, 0, 0, 0x80); // track 1, relative time 0, keyframe
  for (let i = 0; i < count; i++) {
    if (signal?.aborted) return null;
    draw(i / (count - 1));
    const frame = await vp8Frame(canvas);
    if (signal?.aborted) return null;
    const time = timestamp(i);
    // The last audio packet can start exactly at durationMs due to pre-skip.
    const until = i + 1 === count ? Infinity : timestamp(i + 1);
    const block = element(
      0x1f43b675,
      element(0xe7, time),
      element(0xa3, flags, frame),
      ...(score ? score.blocks(time, until) : []),
    );
    clusters.push({ time, block });
    onProgress?.((i + 1) / count);
  }
  return signal?.aborted ? null : webm(canvas, durationMs, clusters, score);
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
      videoBitsPerSecond: 5500000,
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

/** Render a video with optional bundled Ogg Opus audio (ArrayBuffer). */
export async function encodeRecapVideo(options) {
  const {
    canvas,
    durationMs,
    signal,
    format = recapVideoFormat(canvas, !!options.audio),
  } = options;
  if (signal?.aborted) return null;
  if (!Number.isFinite(durationMs) || durationMs < 2) {
    throw new RangeError("Invalid recap video duration");
  }
  if (format === "webm" && canEncodeWebP(canvas)) return encodeWebM(options);
  const mime = recordingType(canvas, !!options.audio, format);
  if (!mime) throw unsupported();
  return record(options, mime);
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
    format = recapVideoFormat(canvas, !!options.audio),
  } = options;
  if (signal?.aborted) return false;
  if (!format) throw unsupported();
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
