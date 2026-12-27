// One action applies to (skill, agent) pairs. Counts, confirmations and
// retries must describe the same pairs that will reach the installer.
const actions = {
  install: ["available"],
  installLocal: ["available"],
  update: ["update"],
  remove: ["installed", "update"],
  adopt: ["existing"],
};
const installed = new Set(["installed", "update", "existing"]);

export function coverage(skills) {
  const copies = skills.flatMap((skill) => skill.agents);
  return {
    installed: copies.filter(({ status }) => installed.has(status)).length,
    total: copies.length,
  };
}

export function skillTargets(skills, clients, action) {
  const items = [];
  for (const skill of skills) {
    for (const agent of skill.agents) {
      const { client, status } = agent;
      if (!clients.has(client) || !actions[action].includes(status)) continue;
      const version =
        action === "install" || action === "update"
          ? skill.target
          : skill.version;
      if (!version) continue;
      const item = { client, id: skill.id, version };
      if (agent.version && status !== "available")
        item.installedVersion = agent.version;
      items.push(item);
    }
  }
  return items;
}

export function recoveryTargets(skills, action, results) {
  const retry = [];
  const local = new Map();
  for (const item of results) {
    if (item.result !== "failed") continue;
    const skill = skills.find((s) => s.id === item.id);
    if (!skill) continue;
    const client = new Set([item.client]);
    const [pair] = skillTargets([skill], client, action);
    // A refresh or another operation may have changed the release or the
    // installed copy. Require the user to inspect any new target first.
    if (
      !pair ||
      pair.version !== item.version ||
      pair.installedVersion !== item.installedVersion
    )
      continue;
    retry.push(pair);
    if (
      action !== "install" ||
      item.reason !== "download" ||
      !skill.version ||
      skill.version === item.version
    )
      continue;
    const localPairs = local.get(skill.id) ?? [];
    localPairs.push(...skillTargets([skill], client, "installLocal"));
    local.set(skill.id, localPairs);
  }
  return { retry, local };
}
