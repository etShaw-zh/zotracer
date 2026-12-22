export function normalizeIssn(raw) {
  if (typeof raw !== "string") return null;
  const text = raw.trim().toUpperCase();
  if (!/^\d{4}-?\d{3}[\dX]$/.test(text)) return null;
  const digits = text.replace("-", "");
  const sum = [...digits].reduce(
    (acc, d, i) => acc + (d === "X" ? 10 : Number(d)) * (8 - i),
    0,
  );
  if (!sum || sum % 11 !== 0) return null;
  return digits.slice(0, 4) + "-" + digits.slice(4);
}
