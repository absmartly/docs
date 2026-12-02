// Unit tests for src/utils/copyMarkdown.js (the "Copy page as Markdown" action).
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { pathToFileURL } = require("url");

const load = () => import(pathToFileURL(path.resolve(__dirname, "../src/utils/copyMarkdown.js")).href);
const okFetch = (text) => async () => ({ ok: true, status: 200, text: async () => text });

test("uses clipboard.write with a promised ClipboardItem when available (keeps Safari's gesture)", async () => {
  const { copyMarkdown } = await load();
  const calls = [];
  class FakeItem {
    constructor(items) {
      this.items = items;
    }
  }
  const clipboard = {
    // The item must be handed over synchronously, before the fetch resolves.
    write: async (items) => {
      calls.push("write");
      assert.ok(items[0] instanceof FakeItem);
      const blob = await items[0].items["text/plain"];
      calls.push(await blob.text());
    },
    writeText: async () => calls.push("writeText"),
  };
  let resolveFetch;
  const response = new Promise((resolve) => {
    resolveFetch = resolve;
  });
  const done = copyMarkdown("/docs/x.md", { fetch: async () => response, clipboard, ClipboardItem: FakeItem });
  assert.deepStrictEqual(calls, ["write"]);
  resolveFetch({ ok: true, status: 200, text: async () => "# X" });
  await done;
  assert.deepStrictEqual(calls, ["write", "# X"]);
});

test("falls back to writeText without ClipboardItem", async () => {
  const { copyMarkdown } = await load();
  const written = [];
  const clipboard = { writeText: async (t) => written.push(t) };
  await copyMarkdown("/docs/x.md", { fetch: okFetch("# X"), clipboard, ClipboardItem: undefined });
  assert.deepStrictEqual(written, ["# X"]);
});

test("falls back to writeText when clipboard.write rejects", async () => {
  const { copyMarkdown } = await load();
  const written = [];
  const clipboard = {
    write: async () => {
      throw new Error("NotAllowedError");
    },
    writeText: async (t) => written.push(t),
  };
  await copyMarkdown("/docs/x.md", { fetch: okFetch("# X"), clipboard, ClipboardItem: class {} });
  assert.deepStrictEqual(written, ["# X"]);
});

test("rejects on an HTTP error, whichever path is used", async () => {
  const { copyMarkdown } = await load();
  const fetch = async () => ({ ok: false, status: 404, text: async () => "nope" });
  const writeText = async () => assert.fail("must not write");
  const write = async (items) => {
    await items[0].items["text/plain"];
  };
  class Item {
    constructor(items) {
      this.items = items;
    }
  }
  await assert.rejects(copyMarkdown("/x.md", { fetch, clipboard: { writeText }, ClipboardItem: undefined }), /HTTP 404/);
  await assert.rejects(copyMarkdown("/x.md", { fetch, clipboard: { write, writeText }, ClipboardItem: Item }), /HTTP 404/);
});

test("an HTTP error leaves no unhandled rejection when clipboard.write fails without reading the item", async () => {
  const { copyMarkdown } = await load();
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const fetch = async () => ({ ok: false, status: 404, text: async () => "nope" });
    const write = async () => {
      throw new Error("NotAllowedError");
    };
    const writeText = async () => assert.fail("must not write");
    class Item {}
    await assert.rejects(copyMarkdown("/x.md", { fetch, clipboard: { write, writeText }, ClipboardItem: Item }), /HTTP 404/);
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
  assert.deepStrictEqual(unhandled, []);
});

test("an HTTP error leaves no unhandled rejection when there is no clipboard", async () => {
  const { copyMarkdown } = await load();
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const fetch = async () => ({ ok: false, status: 404, text: async () => "nope" });
    await assert.rejects(copyMarkdown("/x.md", { fetch, clipboard: undefined, ClipboardItem: undefined }));
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
  assert.deepStrictEqual(unhandled, []);
});
