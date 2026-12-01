// Copies the Markdown at `url` to the clipboard. Safari drops the click's user
// activation once a fetch has been awaited, so where ClipboardItem exists the
// clipboard write starts synchronously with a promise for the text; otherwise
// (or if that write is refused) the text is fetched, then written. Rejects when
// the fetch or the copy fails. `deps` are for tests.
export async function copyMarkdown(url, deps = {}) {
  const fetchImpl = deps.fetch ?? ((...args) => window.fetch(...args));
  const clipboard = deps.clipboard ?? navigator.clipboard;
  const Item = "ClipboardItem" in deps ? deps.ClipboardItem : globalThis.ClipboardItem;

  const text = Promise.resolve()
    .then(() => fetchImpl(url))
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    });
  // Handled below on every path; avoid an unhandled-rejection report meanwhile.
  text.catch(() => {});

  if (Item && typeof clipboard.write === "function") {
    try {
      const blob = text.then((t) => new Blob([t], { type: "text/plain" }));
      blob.catch(() => {});
      await clipboard.write([new Item({ "text/plain": blob })]);
      return;
    } catch (e) {
      // Fall through to writeText (rethrows if the fetch itself failed).
    }
  }
  await clipboard.writeText(await text);
}
