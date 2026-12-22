import { fileURLToPath } from "node:url";

// Runs are listed in creation order. Retrying an old run can produce a
// newer deployment, and an in-progress retry hides its last good attempt.
export async function previousRun(list, { perPage = 100, getAttempt } = {}) {
  let latest = null;
  let latestTime = -Infinity;
  for (let page = 1; ; page++) {
    const runs = await list(page, perPage);
    if (!Array.isArray(runs)) throw new Error("Missing Pages workflow history");
    for (const run of runs) {
      if (
        run.display_title !== "Publish Pages and community registry v1" ||
        !["push", "workflow_dispatch", "workflow_run"].includes(run.event) ||
        run.head_branch !== "main"
      )
        continue;
      const { id, run_attempt: attempt } = run;
      if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        !Number.isSafeInteger(attempt) ||
        attempt <= 0
      )
        throw new Error("Invalid Pages run or attempt");
      let candidate = run;
      for (let n = attempt; n >= 1; n--) {
        if (n < attempt) candidate = await getAttempt(id, n);
        if (
          candidate?.id !== id ||
          candidate.run_attempt !== n ||
          !Number.isFinite(Date.parse(candidate.updated_at))
        )
          throw new Error("Invalid Pages attempt history");
        const time = Date.parse(candidate.updated_at);
        if (time <= latestTime) break;
        if (candidate.conclusion === "success") {
          latest = { id, attempt: n };
          latestTime = time;
          break;
        }
      }
    }
    if (runs.length < perPage) return latest;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  async function request(path) {
    const url = `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/${path}`;
    const response = await fetch(url, {
      headers: {
        Authorization: "Bearer " + GITHUB_TOKEN,
        Accept: "application/vnd.github+json",
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok)
      throw new Error("Cannot read Pages history: HTTP " + response.status);
    return response.json();
  }
  const prior = await previousRun(
    async (page, size) => {
      const result = await request(
        `workflows/pages.yml/runs?per_page=${size}&page=${page}`,
      );
      return result.workflow_runs;
    },
    { getAttempt: (id, n) => request(`runs/${id}/attempts/${n}`) },
  );
  console.log("run_id=" + (prior?.id ?? ""));
  console.log("attempt=" + (prior?.attempt ?? ""));
}
