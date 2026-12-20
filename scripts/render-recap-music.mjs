// Original score for ZoTracer. Only needed when changing the music.
// Run with Node 24 and FFmpeg (libopus and AAC). No synthesizer, samples, or
// third-party music are used. Each movie length gets a complete cadence.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { env } from "node:process";
import { fileURLToPath, URL } from "node:url";

const rate = 48000;
const dir = fileURLToPath(new URL("../addon/content/audio/", import.meta.url));
mkdirSync(dir, { recursive: true });
const tau = Math.PI * 2;
const hz = (note) => 440 * 2 ** ((note - 69) / 12);

// Two bars of 3/4 per four-second phrase at 90 bpm. Bass, strings, and a pentatonic
// melody on a soft struck tine. The last pair resolves to D in every cut.
const score = [
  [
    38,
    [50, 57, 61, 66],
    [
      [0, 69],
      [2, 74],
      [3, 78],
      [6, 76],
      [9, 69],
    ],
  ],
  [
    37,
    [52, 57, 59, 64],
    [
      [0, 73],
      [3, 76],
      [5, 81],
      [8, 76],
      [9, 74],
    ],
  ],
  [
    35,
    [50, 54, 57, 61],
    [
      [0, 71],
      [2, 74],
      [4, 78],
      [8, 81],
      [10, 78],
    ],
  ],
  [
    31,
    [50, 55, 59, 66],
    [
      [0, 79],
      [3, 78],
      [5, 74],
      [6, 71],
      [9, 69],
    ],
  ],
  [
    33,
    [52, 57, 62, 64],
    [
      [0, 71],
      [3, 76],
      [6, 81],
      [8, 76],
      [10, 73],
    ],
  ],
  // A rising arpeggio under the rings, resolving into the medal's D chord.
  [
    33,
    [49, 57, 59, 64],
    [
      [0, 73],
      [2, 76],
      [4, 81],
      [6, 83],
      [9, 81],
      [10, 76],
    ],
  ],
  [
    38,
    [50, 57, 59, 66],
    [
      [0, 74],
      [1, 78],
      [2, 81],
      [3, 86],
    ],
  ],
];

function render(length) {
  const pcm = new Float32Array(length * rate);
  const last = length / 4 - 1;
  function tone(start, note, gain, sustain) {
    const w = tau * hz(note);
    const offset = Math.round(start * rate);
    const end = Math.min(pcm.length - offset, rate * (sustain ? 5.7 : 3.8));
    for (let i = 0; i < end; i++) {
      const t = i / rate,
        a = t * w;
      if (sustain) {
        const envelope = Math.min(1, t / 1.22, (5.7 - t) / 2.35);
        const bow = a + 0.052 * Math.sin(t * 24.3 + note);
        pcm[i + offset] +=
          gain *
          Math.sin((envelope * Math.PI) / 2) ** 2 *
          (Math.sin(bow) +
            0.42 * Math.sin(bow * 1.002) +
            0.22 * Math.sin(2 * a) +
            0.065 * Math.sin(3 * bow));
      } else {
        const envelope = (1 - Math.exp(-t * 145)) * Math.exp(-t * 1.86);
        pcm[i + offset] +=
          gain *
          envelope *
          (Math.sin(a) +
            0.24 * Math.sin(a * 1.0018) +
            Math.exp(-3 * t) *
              (0.28 * Math.sin(2.002 * a) +
                0.14 * Math.sin(3.006 * a) +
                0.07 * Math.sin(5.09 * a)));
      }
    }
  }
  for (let i = 0; i <= last; ++i) {
    const [bass, chord, melody] = i === last ? score.at(-1) : score[i];
    const start = i * 4;
    tone(start, bass, 0.115, true);
    chord.forEach((note, k) =>
      tone(start + 0.055 * k, note, 0.064 - k * 0.006, true),
    );
    for (const [step, note] of melody)
      tone(start + 0.1 + step / 3, note, step === 0 ? 0.185 : 0.127, false);
    if (i !== last) {
      [0, 2, 1, 3].forEach((n, k) =>
        tone(start + 0.045 + (k * 2) / 3, chord[n], 0.066, false),
      );
      // A small swell leading into the next scene.
      const w =
        tau * hz((i + 1 === last ? score.at(-1) : score[i + 1])[2][0][1] + 12);
      for (let j = 0; j < rate; j++) {
        const t = j / rate;
        pcm[(start + 3) * rate + j] +=
          0.021 * t * t * t * Math.sin(Math.PI * t) * Math.sin(w * t);
      }
    }
  }
  // Diffuse early reflections and a quiet, low-passed room tail.
  for (const delay of [1777, 2659, 3499, 4909]) {
    let tail = 0;
    for (let i = delay; i < pcm.length; i++) {
      tail += 0.31 * (pcm[i - delay] - tail);
      pcm[i] += 0.21 * tail;
    }
  }
  for (let i = 0; i < pcm.length; i++) {
    const fade = Math.min(
      1,
      i / (rate * 0.05),
      (pcm.length - i) / (rate * 2.35),
    );
    pcm[i] = Math.tanh(pcm[i]) * Math.sin((fade * Math.PI) / 2) ** 2;
  }
  return pcm;
}

const ffmpeg = env.FFMPEG || "ffmpeg";
const quiet = ["-hide_banner", "-loglevel", "error"];
const bitexact = ["-fflags", "+bitexact", "-flags:a", "+bitexact"];
for (const length of [8, 12, 16, 20, 24, 28]) {
  if (env.RECAP_SECONDS && Number(env.RECAP_SECONDS) !== length) continue;
  const base = dir + "recap-" + length;
  execFileSync(
    ffmpeg,
    [
      ...quiet,
      "-f",
      "f32le",
      "-ar",
      String(rate),
      "-ac",
      "1",
      "-i",
      "pipe:0",
      "-c:a",
      "libopus",
      "-b:a",
      "56k",
      "-frame_duration",
      "20",
      ...bitexact,
      "-y",
      base + ".ogg",
    ],
    { input: render(length) },
  );

  // Use the exact preview cut for the MP4 track. The muxer accounts for
  // the native AAC encoder's 1024 priming samples and final frame padding.
  execFileSync(ffmpeg, [
    ...quiet,
    "-i",
    base + ".ogg",
    "-map",
    "0:a:0",
    "-c:a",
    "aac",
    "-profile:a",
    "aac_low",
    "-ar",
    String(rate),
    "-ac",
    "1",
    "-b:a",
    "96k",
    ...bitexact,
    "-f",
    "adts",
    "-y",
    base + ".aac",
  ]);
}
