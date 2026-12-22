import Ajv from "ajv";
import { dirname } from "node:path";
import { schema } from "./schema.mjs";

// Compile only the repository's trusted schemas. Firefox never runs the Ajv
// compiler or constructs functions from downloaded data. Ajv 6 exposes the
// validator source, but its reference table is private, so inline our two
// forms of non-recursive reference before code generation.
function expand(node, root = node) {
  if (node === null || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map((item) => expand(item, root));
  if (node.$ref === "tool.schema.json") return expand(schema("tool"));
  if (node.$ref) {
    const match = /^#\/definitions\/([\w-]+)$/.exec(node.$ref);
    if (
      !match ||
      !Object.hasOwn(root.definitions, match[1]) ||
      Object.keys(node).length !== 1
    )
      throw Error("Unsupported registry schema reference");
    return expand(root.definitions[match[1]], root);
  }
  return Object.fromEntries(
    Object.entries(node)
      .filter(([k]) => k !== "definitions")
      .map(([k, v]) => [k, expand(v, root)]),
  );
}

function compile() {
  const ajv = new Ajv({
    sourceCode: true,
    ownProperties: true,
    format: "full",
  });
  const output = [
    'const {equal,ucs2length}=require("ajv/lib/compile/util");',
    'const formats=require("ajv/lib/compile/formats")("full");',
    "const checks={};",
  ];
  for (const kind of [
    "manifest",
    "journal",
    "connector",
    "skill",
    "taxonomy",
  ]) {
    const data = expand(schema(kind));
    const check = ajv.compile(data);
    if (check.refVal.length !== 1)
      throw Error("Unexpected validator reference");
    output.push(
      "checks." +
        kind +
        "=Object.assign((function(){" +
        check.source.code +
        "})(),{schema:" +
        JSON.stringify(data) +
        "});",
    );
  }
  output.push("export function validator(kind){return checks[kind];}");
  return output.join("\n");
}

export const registryValidatorPlugin = {
  name: "registry-validators",
  setup(build) {
    build.onLoad(
      { filter: /[\\/]scripts[\\/]registry[\\/]schema\.mjs$/ },
      ({ path }) => ({
        contents: compile(),
        resolveDir: dirname(path),
        loader: "js",
      }),
    );
  },
};
