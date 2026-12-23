const test = require("node:test");
const assert = require("node:assert/strict");
const { AbortController, Response, TextDecoder, ReadableStream } = globalThis;
const address = "https://publisher.test/rss.xml?topic=Learning";
let previewFeed, safeFeedURL;
test.before(async () => {
  ({ previewFeed, safeFeedURL } = await import(
    "../src/dashboard/journal-preview.mjs"
  ));
});

// Node has no native DOMParser. Supply the parsed XML tree, never a live URL.
function element(localName, content = "", attrs = {}) {
  const children = Array.isArray(content) ? content : [];
  return {
    localName,
    children,
    textContent: children.length
      ? children.map((c) => c.textContent).join("")
      : String(content),
    getAttribute: (key) => attrs[key] ?? null,
  };
}
const rss = (...items) => element("rss", [element("channel", items)]);
function setup(root = rss()) {
  const requests = [],
    parsed = [];
  const timers = new Map();
  const win = {
    AbortController,
    TextDecoder,
    setTimeout(callback, ms) {
      timers.set(callback, ms);
      return callback;
    },
    clearTimeout(callback) {
      timers.delete(callback);
    },
    DOMParser: class {
      parseFromString(xml, type) {
        parsed.push({ xml, type });
        return {
          documentElement: root,
          getElementsByTagName: (name) =>
            root.children.filter((e) => e.localName === name),
        };
      }
    },
    async fetch(url, options) {
      assert.equal(this, win);
      requests.push({ url, ...options });
      return new Response("<rss><channel/></rss>");
    },
  };
  return { win, requests, timers, parsed };
}

test("only public, credential-free HTTPS catalog addresses are eligible", async () => {
  const env = setup();
  assert.equal(safeFeedURL(address), address);
  const http = "http://publisher.test/rss";
  assert.equal(safeFeedURL(http, { allowHttp: true }), http);
  assert.equal(safeFeedURL("http://127.0.0.1/feed", { allowHttp: true }), "");
  for (const url of [
    null,
    "",
    "file:///private/rss",
    "http://publisher.test/rss",
    "https://user:secret@publisher.test/rss",
    "https://intranet/rss",
    "https://printer.local/rss",
    "https://a.internal/rss",
    "https://127.0.0.1/rss",
    "https://[::1]/rss",
    "https://0x7f000001/rss",
    "https://publisher.test:8080/rss",
    "https://publisher.test/rss\u0000",
    address + "#local",
    address + "&%74oken=private",
    address + "&X-Amz-Signature=private",
    "https://publisher.test/\\rss",
    "https://publisher.test/\nrss",
  ]) {
    assert.equal(safeFeedURL(url), "");
    await assert.rejects(previewFeed(url, env));
  }
  assert.deepEqual(env.requests, []);
});

test("RSS preview is one anonymous, bounded, text-only request", async () => {
  const paper = element("item", [
    element("title", "<em>Teaching</em> &amp; learning"),
    element("creator", "A. Smith"),
    element("creator", "张三"),
    element("pubDate", "2026-12-19"),
    element(
      "description",
      '<script>alert(1)</script><img src="bad"> <p>Analysis&nbsp; of data</p>',
    ),
    element("link", "http://publisher.test/paper"),
  ]);
  const env = setup(rss(...Array(20).fill(paper)));
  const rows = await previewFeed(address, env);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], {
    title: "Teaching & learning",
    authors: "A. Smith, 张三",
    date: "2026-12-19",
    abstract: "Analysis of data",
    url: "http://publisher.test/paper",
  });
  assert.equal(env.requests.length, 1);
  const [options] = env.requests;
  assert.equal(options.url, address);
  assert.equal(options.credentials, "omit");
  assert.equal(options.redirect, "error");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.cache, "no-store");
  assert.deepEqual(env.parsed, [
    { xml: "<rss><channel/></rss>", type: "application/xml" },
  ]);
  assert.equal(env.timers.size, 0);
});

test("Frontiers lowercase pubdate is a preview fallback after RSS pubDate", async () => {
  const date = element("pubdate", "2026-12-22T00:00:00Z");
  const rows = await previewFeed(
    address,
    setup(
      rss(
        element("item", [date]),
        element("item", [date, element("pubDate", "2026-12-21")]),
      ),
    ),
  );
  assert.deepEqual(
    rows.map((paper) => paper.date),
    ["2026-12-22T00:00:00Z", "2026-12-21"],
  );
});

test("Atom entries prefer alternate links and dates and limit abstract text", async () => {
  const env = setup(
    element("feed", [
      element("title", "Journal heading"),
      element("entry", [
        element("title", "Article"),
        element("author", [element("name", "A"), element("email", "private")]),
        element("author", [element("name", "B")]),
        element("updated", "2026-11-20"),
        element("published", "2026-10-01"),
        element("summary", "文".repeat(1000)),
        element("link", "", { rel: "self", href: address }),
        element("link", "", {
          rel: "alternate",
          href: "https://publisher.test/paper/123",
        }),
      ]),
      element("entry", [
        element("title", "Second"),
        element("link", "", { href: "javascript:evil()" }),
      ]),
    ]),
  );
  assert.deepEqual(await previewFeed(address, env), [
    {
      title: "Article",
      authors: "A, B",
      date: "2026-10-01",
      abstract: "文".repeat(600),
      url: "https://publisher.test/paper/123",
    },
    { title: "Second", authors: "", date: "", abstract: "", url: "" },
  ]);
});

test("RSS 1.0 supports Dublin Core fields without offering dangerous destinations", async () => {
  const urls = [
    "file:///etc/passwd",
    "http://localhost/path",
    "https://name@private.test",
    "https://publisher.test/path?api_key=secret",
  ];
  const env = setup(
    element(
      "RDF",
      urls.map((url) =>
        element("item", [
          element("title", "Title"),
          element("date", "2026-09-23"),
          element("link", url),
        ]),
      ),
    ),
  );
  const rows = await previewFeed(address, env);
  assert.equal(rows.length, urls.length);
  for (const row of rows) {
    assert.equal(row.url, "");
    assert.equal(row.date, "2026-09-23");
  }
});

test("invalid XML roots are failures and empty feeds are empty lists", async () => {
  for (const name of ["html", "parsererror", "rss"]) {
    await assert.rejects(previewFeed(address, setup(element(name))));
  }
  const damaged = rss();
  damaged.children.push(element("parsererror"));
  await assert.rejects(previewFeed(address, setup(damaged)));
  assert.deepEqual(await previewFeed(address, setup()), []);
});

test("aborting while waiting on a response stream cancels the reader before parsing", async () => {
  const env = setup();
  const controller = new AbortController();
  let cancelled = false;
  env.win.fetch = async () =>
    new Response(
      new ReadableStream({
        cancel() {
          cancelled = true;
        },
      }),
    );
  const pending = previewFeed(address, {
    win: env.win,
    signal: controller.signal,
  });
  await new Promise(setImmediate);
  controller.abort();
  await assert.rejects(pending);
  assert.equal(cancelled, true);
  assert.equal(env.parsed.length, 0);
});

test("reject unsafe XML, redirects, HTTP errors and oversized bodies before parsing", async () => {
  for (const response of [
    new Response('<!DOCTYPE rss SYSTEM "https://forbidden.test"><rss/>'),
    new Response("<!ENTITY bad 'bad'><rss/>"),
    new Response('<?xml-stylesheet href="https://forbidden.test" ?><rss/>'),
    new Response("bad", { status: 404 }),
    { ...new Response(), status: 200, redirected: true },
    new Response("xml", { headers: { "content-length": "1048577" } }),
    new Response("x".repeat(1048577)),
    new Response(new Uint8Array([0xff, 0xff])),
  ]) {
    const env = setup();
    env.win.fetch = async () => response;
    await assert.rejects(previewFeed(address, env));
    assert.equal(env.parsed.length, 0);
    assert.equal(env.timers.size, 0);
  }
});

test("timeout and cancellation abort transport without exposing private errors", async () => {
  for (const when of ["before", "during", "timeout"]) {
    const env = setup();
    const caller = new AbortController();
    let transport;
    env.win.fetch = (_, { signal }) =>
      new Promise((_, reject) => {
        transport = signal;
        signal.addEventListener("abort", () =>
          reject(Error("private details")),
        );
      });
    if (when === "before") caller.abort();
    const pending = previewFeed(address, {
      win: env.win,
      signal: caller.signal,
    });
    if (when === "during") caller.abort();
    if (when === "timeout") {
      const [[fire, ms]] = env.timers;
      assert.equal(ms, 10_000);
      fire();
    }
    await assert.rejects(pending, (e) => !e.message.includes("private"));
    if (when === "before") assert.equal(transport, undefined);
    else assert.equal(transport.aborted, true);
    assert.equal(env.timers.size, 0);
    assert.equal(env.parsed.length, 0);
  }
});

test("stop a streaming response that crosses the cap even with a small content-length", async () => {
  const env = setup();
  let cancelled = false;
  env.win.fetch = async () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          controller.enqueue(new Uint8Array(600_000));
        },
        cancel() {
          cancelled = true;
        },
      }),
      { headers: { "content-length": "50" } },
    );
  await assert.rejects(previewFeed(address, env));
  assert.equal(cancelled, true);
  assert.equal(env.parsed.length, 0);
});

test("preview details keep DOI, count total items and report bounded categories", async () => {
  const { previewFeedDetails } = await import(
    "../src/dashboard/journal-preview.mjs"
  );
  const items = Array.from({ length: 20 }, (_, index) =>
    element("item", [
      element("title", "Paper " + index),
      element("link", "https://publisher.test/paper/" + index),
      element("prism:doi", "10.1234/test." + index),
      element("creator", "A. Smith"),
      element("pubDate", "2026-12-19"),
    ]),
  );
  const env = setup(rss(...items));
  const details = await previewFeedDetails(address, env);
  assert.equal(details.items.length, 5);
  assert.equal(details.total, 20);
  assert.equal(details.truncated, true);
  assert.equal(details.items[0].doi, "10.1234/test.0");
  assert.equal(details.items[0].title, "Paper 0");
  const small = await previewFeedDetails(
    address,
    setup(rss(items[0], items[1])),
  );
  assert.equal(small.truncated, false);
  assert.equal(small.total, 2);

  const categories = {};
  const cases = [
    ["rate-limited", async () => new Response("slow down", { status: 429 })],
    ["login-page", async () => new Response("sign in", { status: 403 })],
    [
      "login-page",
      async () =>
        new Response("<html>sign in</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    ],
    [
      "redirect",
      async () => ({ ...new Response(), status: 200, redirected: true }),
    ],
    [
      "too-large",
      async () =>
        new Response("xml", { headers: { "content-length": "1048577" } }),
    ],
    [
      "invalid-xml",
      async () =>
        new Response('<!DOCTYPE rss SYSTEM "https://forbidden.test"><rss/>'),
    ],
    [
      "network",
      async () => {
        throw new Error("private endpoint detail");
      },
    ],
    ["other", async () => new Response("missing", { status: 404 })],
  ];
  for (const [code, fetch] of cases) {
    const local = setup();
    local.win.fetch = fetch;
    await assert.rejects(previewFeedDetails(address, local), (error) => {
      assert.equal(error.code, code);
      assert.equal(error.message.includes("private"), false);
      return true;
    });
    assert.equal(local.timers.size, 0);
  }
  const timeoutEnv = setup();
  const caller = new AbortController();
  timeoutEnv.win.fetch = (_, { signal }) =>
    new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(Error("aborted")));
    });
  const pending = previewFeedDetails(address, {
    win: timeoutEnv.win,
    signal: caller.signal,
  });
  const [[fire, ms]] = timeoutEnv.timers;
  assert.equal(ms, 10_000);
  fire();
  await assert.rejects(pending, (error) => error.code === "timeout");
  const cancelledEnv = setup();
  const cancelCaller = new AbortController();
  cancelCaller.abort();
  await assert.rejects(
    previewFeedDetails(address, {
      win: cancelledEnv.win,
      signal: cancelCaller.signal,
    }),
    (error) => error.code === "cancelled",
  );
});

test("the normalized preview stays bounded, plain and safe to open", async () => {
  const { previewItems } = await import("../src/dashboard/journal-preview.mjs");
  const rows = previewItems(
    Array(20).fill({
      title: "<b>Title</b>",
      url: "file:///private/location",
      authors: ["A", "B"],
      date: "2026-12-23",
      abstract: "a".repeat(1024),
      doi: "10.1234/test",
      journal: "Journal",
      issn: "0000-0000",
    }),
  );
  assert.equal(rows.length, 5);
  assert.equal(rows[0].title, "Title");
  assert.equal(rows[0].authors, "A, B");
  assert.equal(rows[0].url, "");
  assert.equal(rows[0].abstract.length, 600);
});
