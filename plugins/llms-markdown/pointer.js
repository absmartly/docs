function encodeUrlPath(url) {
  return url.replace(/%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-._~!$&'()*+,;=:@/?#%]/gu, (c) =>
    encodeURIComponent(c),
  );
}

const POINTER_LEAD = "For AI agents: this page is available as Markdown at ";

function pointerParts(pageUrl, siteUrl) {
  if (!siteUrl) throw new Error("pointerParts: siteUrl is required");
  return {
    before: POINTER_LEAD,
    markdownUrl: encodeUrlPath(`${pageUrl}.md`),
    between: ". The full documentation index is at ",
    llmsUrl: `${siteUrl}/llms.txt`,
    after: ".",
  };
}

function pointerLine(pageUrl, siteUrl) {
  const p = pointerParts(pageUrl, siteUrl);
  return `> ${p.before}${p.markdownUrl}${p.between}${p.llmsUrl}${p.after}`;
}

module.exports = { pointerLine, pointerParts, encodeUrlPath, POINTER_LEAD };
