// Safari drops the click's user activation after an awaited fetch, so the ClipboardItem write starts first.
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
  // Awaited below on every path; this only prevents an early unhandled-rejection report.
  text.catch(() => {});

  if (Item && typeof clipboard.write === "function") {
    try {
      const blob = text.then((t) => new Blob([t], { type: "text/plain" }));
      blob.catch(() => {});
      await clipboard.write([new Item({ "text/plain": blob })]);
      return;
    } catch {}
  }
  await clipboard.writeText(await text);
}
