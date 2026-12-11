const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadTS } = require("./helpers/sqlite.cjs");

const { startUpdateScheduler } = loadTS("src/modules/updateScheduler.ts");

function fakeClock() {
  let now = 0;
  let nextId = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimer(fn, ms) {
      const id = ++nextId;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, timer] = due;
        timers.delete(id);
        now = timer.at;
        timer.fn();
      }
      now = target;
    },
  };
}

function setup(overrides = {}) {
  const clock = fakeClock();
  const runs = [];
  let notify = () => {};
  let unsubscribed = 0;
  const scheduler = startUpdateScheduler({
    run: (request) => {
      runs.push({ ...request, at: clock.now() });
    },
    subscribe: (listener) => {
      notify = listener;
      return () => {
        unsubscribed++;
        notify = () => {};
      };
    },
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    ...overrides,
  });
  return {
    clock,
    runs,
    scheduler,
    change: () => notify(),
    unsubscribed: () => unsubscribed,
  };
}

test("startup flush runs every check including the badge pass", () => {
  const ui = setup();
  ui.scheduler.flush();
  assert.deepEqual(ui.runs, [{ badges: true, at: 0 }]);
});

test("a burst of activity collapses into one check after a quiet period", () => {
  const ui = setup();
  ui.change();
  ui.clock.advance(20_000);
  ui.change();
  ui.clock.advance(20_000);
  ui.change();
  assert.equal(ui.runs.length, 0, "still inside the debounce window");
  ui.clock.advance(60_000);
  assert.equal(ui.runs.length, 1);
  assert.equal(ui.runs[0].at, 100_000);
});

test("a session that never goes quiet still checks every maxWait", () => {
  const ui = setup();
  for (let index = 0; index < 20; index++) {
    ui.change();
    ui.clock.advance(30_000);
  }
  assert.deepEqual(
    ui.runs.map((run) => run.at),
    [300_000, 600_000],
    "one check per maxWait window, not one per activity batch",
  );
});

test("the badge pass is throttled while the cheap checks keep running", () => {
  const ui = setup();
  ui.scheduler.flush();
  ui.change();
  ui.clock.advance(60_000);
  assert.equal(ui.runs.at(-1).badges, false, "one minute after a badge pass");
  ui.clock.advance(9 * 60_000);
  ui.change();
  ui.clock.advance(60_000);
  assert.equal(ui.runs.at(-1).badges, true, "past the badge interval");
});

test("the boundary tick catches a period that ends while the app stays open", () => {
  const ui = setup();
  ui.clock.advance(60 * 60_000);
  assert.equal(ui.runs.length, 1);
  ui.clock.advance(60 * 60_000);
  assert.equal(ui.runs.length, 2);
});

test("stopping clears every timer and unsubscribes", () => {
  const ui = setup();
  ui.scheduler.stop();
  ui.change();
  ui.clock.advance(2 * 60 * 60_000);
  assert.equal(ui.runs.length, 0);
  assert.equal(ui.unsubscribed(), 1);
});

test("a check that is still running queues exactly one follow-up", async () => {
  const clock = fakeClock();
  const runs = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let notify = () => {};
  const scheduler = startUpdateScheduler({
    run: () => {
      runs.push(clock.now());
      return gate;
    },
    subscribe: (listener) => {
      notify = listener;
      return () => {};
    },
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  scheduler.flush();
  notify();
  notify();
  clock.advance(60_000);
  assert.equal(runs.length, 1, "the second check waits for the first");

  release();
  await gate;
  await Promise.resolve();
  assert.equal(runs.length, 2);
});
