// XHR reads chrome resources directly from the XPI. The public demo uses
// the same relative paths and only requests the encoder if it needs it.
export function loadRecapAsset(win, path) {
  return new Promise((resolve, reject) => {
    const request = new win.XMLHttpRequest();
    const url =
      win.location.protocol === "chrome:"
        ? "chrome://zotracer/content/" + path
        : path;
    request.open("GET", url, true);
    request.responseType = "arraybuffer";
    const failed = () =>
      reject(new Error("Unable to load recap asset: " + path));
    request.onerror = request.onabort = failed;
    request.onload = () => {
      // Packaged chrome: URLs can return status 0.
      if (
        (request.status === 200 || request.status === 0) &&
        request.response?.byteLength
      )
        resolve(request.response);
      else failed();
    };
    request.send();
  });
}

export function loadScore(win, durationMs, aac = false) {
  if (![8000, 12000, 16000, 20000, 24000, 28000].includes(durationMs))
    return Promise.reject(new RangeError("Unknown score length"));
  return loadRecapAsset(
    win,
    "audio/recap-" + durationMs / 1000 + (aac ? ".aac" : ".ogg"),
  );
}
