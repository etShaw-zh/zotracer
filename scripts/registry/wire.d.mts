export function checkManifest(manifest: unknown): void;
export function checkCatalog(data: unknown): void;
export function checkWithdrawal(
  kind: "connectors" | "skills" | "journals",
  item: unknown,
): void;
