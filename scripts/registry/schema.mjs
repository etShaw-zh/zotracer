// Offline validation of reviewed source files. No schemas are loaded from data.
import { readFileSync } from "node:fs";
import Ajv from "ajv";

export const schema = (name) =>
  JSON.parse(
    readFileSync(
      new URL(
        "../../registry/schemas/" + name + ".schema.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
const ajv = new Ajv({ allErrors: true, ownProperties: true, format: "full" });
ajv.addSchema(schema("tool"), "tool.schema.json");
const checks = new Map();

export function validator(kind) {
  if (!checks.has(kind)) checks.set(kind, ajv.compile(schema(kind)));
  return checks.get(kind);
}
