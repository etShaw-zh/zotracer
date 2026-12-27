import L10n from "./l10n.mjs";

// The database manager shares each running import with plugin startup. Keep
// those promises for the dashboard, even if the user finishes setup first.
export function prepareHistory({ ui, manager, win, jobs, update, review }) {
  let timer;
  let generation = 0;
  let stopped = false;
  const number = (value) => ui.number(value);
  const done = () => jobs.every((job) => job.done);
  const failed = () => jobs.some((job) => job.failed);

  function render(job) {
    const state = job.state || {};
    const total = Number(state.total) || 0;
    const imported = Number(state.imported) || 0;
    const processed = Number(
      state.processed ?? imported + (Number(state.skipped) || 0),
    );
    const args = {
      processed: number(processed),
      total: number(total),
      imported: number(imported),
    };
    job.failed = job.error || state.status === "failed";
    job.done = !job.failed && state.status === "complete";
    const empty = job.done && !imported;
    const status = job.failed ? "failed" : job.done ? "done" : "running";
    job.row.setAttribute("data-state", status);
    job.bar.hidden = empty || job.failed;
    job.bar.max = Math.max(1, total);
    if (job.done) job.bar.value = job.bar.max;
    else if (total) job.bar.value = Math.min(job.bar.max, processed);
    else job.bar.removeAttribute("value");
    const source = job.chartero ? "chartero" : "data";
    let key = "data-waiting";
    if (job.failed) key = "data-failed";
    else if (empty) key = job.chartero ? "chartero-empty" : "data-nothing";
    else if (job.done) key = source + "-complete";
    else if (total) key = source + "-progress";
    const message = L10n.t("onboarding-" + key, args);
    if (job.status.textContent !== message) job.status.textContent = message;
  }

  function paint() {
    jobs.forEach(render);
    update({ failed: failed(), done: done() });
  }

  async function check(id) {
    if (stopped || id !== generation) return;
    await Promise.all(
      jobs.map(async (job) => {
        if (job.done || job.failed) return;
        try {
          const state = await job.read(manager());
          if (stopped || id !== generation) return;
          // A retry can read the previous failure before the first batch
          // saves its new cursor. Prefer the active job's own outcome.
          const stale =
            job.promise && !job.settled && state?.status !== "running";
          job.state = stale ? null : (job.result ?? state);
          if (job.settled && !job.state) job.error = true;
        } catch {
          if (!stopped && id === generation) job.error = true;
        }
      }),
    );
    if (stopped || id !== generation) return;
    paint();
    if (jobs.some((job) => !job.failed && !job.done))
      timer = win.setTimeout(() => void check(id), 600);
  }

  function run(retry = false) {
    if (timer !== undefined) win.clearTimeout(timer);
    const id = ++generation;
    for (const job of jobs) {
      if (retry && !job.failed) continue;
      job.failed = job.error = job.done = job.settled = false;
      job.state = job.result = null;
      // Reviewing the guide should never start imports by itself.
      if (review && !retry) continue;
      try {
        const promise = Promise.resolve(job.start(manager()));
        job.promise = promise;
        promise.then(
          (result) => {
            if (job.promise !== promise) return;
            job.result = result;
            job.settled = true;
          },
          () => {
            if (job.promise !== promise) return;
            job.error = job.settled = true;
          },
        );
      } catch {
        job.error = job.settled = true;
        job.promise = Promise.resolve({ status: "failed" });
      }
    }
    paint();
    return check(id);
  }

  return {
    run,
    paint,
    stop() {
      stopped = true;
      if (timer !== undefined) win.clearTimeout(timer);
    },
  };
}
