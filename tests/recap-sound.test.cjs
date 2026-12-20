const { test, before } = require("node:test");
const assert = require("node:assert/strict");
let createRecapSound;
before(async () => {
  ({ createRecapSound } = await import("../src/dashboard/recap-sound.mjs"));
});

function reader() {
  const listeners = new Map(),
    requests = [],
    contexts = [],
    errors = [];
  const win = {
    location: { protocol: "chrome:" },
    document: {
      hidden: false,
      addEventListener: (event, fn) => listeners.set(event, fn),
      removeEventListener: (event, fn) => {
        assert.equal(listeners.get(event), fn);
        listeners.delete(event);
      },
    },
    XMLHttpRequest: class {
      open(method, url) {
        this.url = url;
        assert.equal(method, "GET");
      }
      send() {
        requests.push(this);
      }
      complete() {
        this.status = 0;
        this.response = new ArrayBuffer(22);
        this.onload();
      }
    },
    AudioContext: class {
      currentTime = 0;
      started = [];
      decodes = 0;
      cues = [];
      constructor() {
        contexts.push(this);
      }
      async resume() {
        this.state = "running";
      }
      async suspend() {
        this.state = "suspended";
      }
      async close() {
        this.state = "closed";
      }
      async decodeAudioData(data) {
        this.decodes++;
        // Browsers detach the input to decodeAudioData.
        data.transfer();
        return { duration: 12 };
      }
      createGain() {
        return {
          connect() {},
          gain: {
            setValueAtTime() {},
            linearRampToValueAtTime() {},
            exponentialRampToValueAtTime() {},
          },
        };
      }
      createOscillator() {
        return {
          connect() {},
          frequency: {},
          start: (t) => this.cues.push(t),
          stop() {},
        };
      }
      createBufferSource() {
        const source = {
          connect() {},
          start: (_t, offset) => this.started.push({ source, offset }),
          stop() {
            this.stopped = true;
          },
        };
        return source;
      }
    },
  };
  const sound = createRecapSound(win, 12000, (e) => errors.push(e));
  function hide(hidden) {
    win.document.hidden = hidden;
    listeners.get("visibilitychange")();
  }
  return { sound, requests, contexts, errors, listeners, hide };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("music is opt-in, follows playback and visibility, and preserves the score bytes for export", async () => {
  const { sound, requests, contexts, errors, hide, listeners } = reader();
  sound.pause(false);
  sound.cue(1);
  assert.equal(sound.enabled, false);
  assert.equal(requests.length, 0);
  assert.equal(contexts.length, 0);
  sound.set(true);
  const ctx = contexts[0];
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "chrome://zotracer/content/audio/recap-12.ogg");
  requests[0].complete();
  await flush();
  assert.equal((await sound.bytes()).byteLength, 22);
  assert.equal(ctx.started.length, 1);
  assert.equal(ctx.started[0].source.loop, true);
  ctx.currentTime = 14.5;
  assert.equal(sound.elapsedMs, 2500);
  sound.pause(true);
  ctx.currentTime = 20;
  assert.ok(ctx.started[0].source.stopped);
  assert.equal(sound.elapsedMs, 2500);
  sound.pause(false);
  await flush();
  assert.equal(ctx.started[1].offset, 2.5);
  assert.equal(ctx.decodes, 1);
  hide(true);
  assert.equal(ctx.state, "suspended");
  sound.cue(1);
  assert.equal(ctx.cues.length, 0);
  hide(false);
  assert.equal(ctx.state, "running");
  sound.cue(2);
  assert.equal(ctx.cues.length, 1);
  sound.set(false);
  assert.equal(ctx.state, "closed");
  sound.cue(2);
  assert.equal(ctx.cues.length, 1);
  sound.dispose();
  assert.equal(listeners.size, 0);
  assert.deepEqual(errors, []);
});

test("leaving, muting or pausing while music is loading prevents delayed playback", async () => {
  for (const action of ["dispose", "mute", "pause"]) {
    const { sound, requests, contexts, errors } = reader();
    sound.set(true);
    if (action === "dispose") sound.dispose();
    if (action === "mute") sound.set(false);
    if (action === "pause") sound.pause(true);
    requests[0].complete();
    await flush();
    assert.equal(contexts[0].started.length, 0);
    assert.deepEqual(errors, []);
    if (action === "pause") {
      sound.pause(false);
      await flush();
      assert.equal(contexts[0].started.length, 1);
    }
    if (action !== "dispose") sound.dispose();
  }
});

test("unavailable audio restores a muted reader and allows retry", async () => {
  const { sound, requests, contexts, errors } = reader();
  sound.set(true);
  requests[0].onerror();
  await flush();
  assert.equal(errors.length, 1);
  assert.equal(sound.enabled, false);
  assert.equal(contexts[0].state, "closed");
  sound.set(true);
  requests[1].complete();
  await flush();
  assert.equal(contexts[1].started.length, 1);
  sound.dispose();
});
