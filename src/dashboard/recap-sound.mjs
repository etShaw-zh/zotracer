// The only audio input is a score bundled in the add-on. Both the preview
// and the file encoder read the same cut, including its closing cadence.
export function loadScore(win, durationMs) {
  if (![8000, 12000, 16000, 20000, 24000].includes(durationMs))
    return Promise.reject(new RangeError("Unknown score length"));
  return new Promise((resolve, reject) => {
    const request = new win.XMLHttpRequest();
    const path = "audio/recap-" + durationMs / 1000 + ".ogg";
    const url =
      win.location.protocol === "chrome:"
        ? "chrome://zotracer/content/" + path
        : path;
    request.open("GET", url, true);
    request.responseType = "arraybuffer";
    const failed = () => reject(new Error("Unable to load the local score"));
    request.onerror = request.onabort = failed;
    request.onload = () => {
      // Packaged chrome: URLs can return status 0.
      if (
        (request.status === 200 || request.status === 0) &&
        request.response?.byteLength
      )
        resolve(request.response);
      else failed();
    };
    request.send();
  });
}

// Each visible reader or video dialog owns a single player. Its clock is
// also the preview clock, so dropping a frame doesn't delay the next scene.
export function createRecapSound(win, durationMs, onError) {
  const doc = win.document;
  let score,
    decoded,
    ctx,
    origin,
    source,
    gain,
    offset = 0;
  let enabled = false,
    paused = false,
    disposed = false;
  const bytes = () => (score ??= loadScore(win, durationMs));
  const time = () =>
    source ? (ctx.currentTime - origin) % (durationMs / 1000) : offset;
  function release() {
    const previous = ctx;
    ctx = source = gain = decoded = null;
    offset = 0;
    if (previous) void previous.close().catch(() => {});
  }
  function fail(error) {
    enabled = false;
    score = null;
    release();
    onError(error);
  }
  function visibility() {
    if (!ctx) return;
    const active = ctx;
    const change = doc.hidden ? active.suspend() : active.resume();
    void change.catch((error) => {
      if (ctx === active) fail(error);
    });
  }
  async function start() {
    if (!enabled || disposed || source) return;
    let active;
    try {
      if (!ctx) {
        ctx = new win.AudioContext();
        gain = ctx.createGain();
        gain.gain.value = 0.67;
        gain.connect(ctx.destination);
        visibility();
      }
      active = ctx;
      if (paused) return;
      const data = await bytes();
      if (active !== ctx || paused || source) return;
      decoded ??= active.decodeAudioData(data.slice(0));
      const buffer = await decoded;
      if (active !== ctx || paused || source) return;
      source = active.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      origin = active.currentTime - offset;
      source.start(0, offset);
    } catch (error) {
      if (!disposed && (!active || active === ctx)) fail(error);
    }
  }
  doc.addEventListener?.("visibilitychange", visibility);
  return {
    bytes,
    get enabled() {
      return enabled;
    },
    get elapsedMs() {
      return time() * 1000;
    },
    set(on) {
      if (disposed || on === enabled) return;
      enabled = on;
      if (!on) release();
      else {
        void start();
        if (paused) this.cue(0);
      }
    },
    pause(value) {
      paused = value;
      if (paused && source) {
        offset = time();
        source.stop();
        source = null;
      } else if (!paused) void start();
    },
    cue(index) {
      if (!enabled || !ctx || doc.hidden || disposed) return;
      // A soft D-major bell marks a turn, including the final seal.
      const t = ctx.currentTime;
      const bell = ctx.createOscillator(),
        level = ctx.createGain();
      bell.frequency.value = [
        587.33, 659.26, 739.99, 880, 987.77, 880, 1174.66,
      ][index % 7];
      level.gain.setValueAtTime(0, t);
      level.gain.linearRampToValueAtTime(0.044, t + 0.035);
      level.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
      bell.connect(level);
      level.connect(gain);
      bell.start(t);
      bell.stop(t + 1.25);
    },
    dispose() {
      disposed = true;
      enabled = false;
      doc.removeEventListener?.("visibilitychange", visibility);
      release();
    },
  };
}
