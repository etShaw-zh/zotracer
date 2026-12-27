// The latest timestamp spans all pairings. Keep it for display, but use only
// receipts from the current pairing and activation to assess its state.
function connectorRow(client, device, time, since, enabled) {
  const { managed, detected, issue, delivery } = device || {};
  const paired = Math.max(since, device?.since || 0);
  const previous = !!time && (time < paired || issue === "other-profile");
  const received = enabled && !!time && !previous;
  const failed = !!(
    managed &&
    issue !== "other-profile" &&
    enabled &&
    delivery?.at >= paired &&
    delivery.at > (time || 0)
  );
  const repair =
    issue === "repair" ||
    (failed && !issue && ["auth", "port", "token"].includes(delivery.error));
  const missing =
    !!device && !managed && !detected && !issue && client !== "proxy";

  let status = !enabled ? "off" : received ? "received" : "waiting";
  if (issue === "manual") status = received ? "received" : "manual";
  else if (issue) status = issue;
  else if (failed) status = "delivery-error";
  else if (missing) status = "missing";
  else if (detected && !managed) status = "unpaired";

  return { client, device, time, status, failed, repair, previous, missing };
}

function priority({ status, device, failed, missing }) {
  if (
    failed ||
    ["conflict", "repair", "node", "hooks-disabled", "other-profile"].includes(
      status,
    )
  )
    return 0;
  if (status === "received") return 1;
  if (status === "manual") return 3;
  if (device?.managed) return 2;
  if (status === "unpaired") return 4;
  // The generic proxy has no installed client to detect.
  return missing ? 6 : 5;
}

export function connectorRows({ clients, devices, last, since = 0, enabled }) {
  return clients
    .map((client) =>
      connectorRow(
        client,
        devices.get(client),
        last.get(client),
        since,
        enabled,
      ),
    )
    .sort((a, b) => {
      const group = priority(a);
      return group - priority(b) || (group === 1 ? b.time - a.time : 0);
    });
}
