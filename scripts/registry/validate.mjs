import { validator } from "./schema.mjs";

// Only static checks here. Publisher ownership and availability are reviewed
// separately. Never echo a possibly private address in a validation error.
export function checkPublicUrl(raw, field) {
  if (!/^https?:\/\//.test(raw) || /[\\\s]/.test(raw))
    throw new Error(field + " invalid public URL");
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(field + " invalid public URL");
  }
  if (
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    url.hash ||
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname) ||
    /(?:^|\.)(?:localhost|local|internal|lan|home)$/i.test(url.hostname) ||
    [...url.searchParams.keys()].some((key) =>
      /^(?:(?:access[_-]?)?token|api[_-]?key|auth|password|secret|signature|x-amz-signature)$/i.test(
        key,
      ),
    )
  ) {
    throw new Error(field + " expected a public URL without credentials");
  }
}

export function validateRecord(kind, data, file = kind) {
  if (!["journal", "skill", "connector", "manifest", "taxonomy"].includes(kind))
    throw new Error("Unknown registry kind: " + kind);
  const check = validator(kind);
  if (!check(data)) {
    const issues = check.errors.map(({ dataPath, message, params }) => {
      const field = params.additionalProperty ?? params.missingProperty;
      return file + dataPath + (field ? "." + field : "") + " " + message;
    });
    throw new Error(issues.join("\n"));
  }
  if (kind === "journal") {
    checkPublicUrl(data.homepage, file + ".homepage");
    data.sources.forEach((source, i) => {
      const field = file + ".sources[" + i + "]";
      for (const key of ["officialUrl", "adaptedUrl"])
        if (source[key]) checkPublicUrl(source[key], field + "." + key);
      source.aliases?.forEach((url, j) =>
        checkPublicUrl(url, field + ".aliases[" + j + "]"),
      );
    });
  }
  if (kind === "connector" || kind === "skill") {
    for (const key of ["source", "homepage", "target"])
      if (data[key]?.startsWith("https://"))
        checkPublicUrl(data[key], file + "." + key);
    if (data.artifact)
      checkPublicUrl(data.artifact.url, file + ".artifact.url");
  }
  if (kind === "manifest") {
    for (const [key, shard] of Object.entries(data.files)) {
      if (shard.path !== "v1/" + key + "." + shard.sha256 + ".json")
        throw new Error(
          file +
            ".files." +
            key +
            ".path does not match the shard name and digest",
        );
    }
  }
  return data;
}
