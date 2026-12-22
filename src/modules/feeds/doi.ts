// One complete identifier format for native values, RSS supplements and Radar identity.
export function doiValue(value: string) {
  const doi = String(value || "")
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "")
    .toLowerCase();
  return /^10\.\d{4,9}\/[^\s<>]{1,500}$/.test(doi) ? doi : "";
}
