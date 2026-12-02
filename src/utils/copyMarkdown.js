// Safari drops the click's user activation after an awaited fetch, so the ClipboardItem write starts first.
export async function copyMarkdown(url, deps = {}) {
  const fetchImpl = deps.fetch ?? ((...args) => window.fetch(...args));
  const clipboard = "clipboard" in deps ? deps.clipboard : navigator.clipboard;
  const Item = "ClipboardItem" in deps ? deps.ClipboardItem : globalThis.ClipboardItem;
  if (!clipboard) throw new Error("Clipboard unavailable");

  const text = Promise.resolve()
    .then(() => fetchImpl(url))
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    });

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
