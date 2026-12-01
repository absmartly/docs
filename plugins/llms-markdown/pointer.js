// Shared with the client bundle, so it takes the site URL as an argument
// (siteConfig.url there; plugins/site-url.js at build time).

// Percent-encodes characters that may not appear raw in a URL (spaces in
// permalinks such as ".../SSO/Okta SAML Setup", quotes, non-ASCII), so the URL
// survives being pasted into prose or a prompt. Existing %XX escapes and URL
// syntax characters are kept, so encoding twice changes nothing.
function encodeUrlPath(url) {
  return url.replace(/%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-._~!$&'()*+,;=:@/?#%]/gu, (c) =>
    encodeURIComponent(c),
  );
}

const POINTER_LEAD = "For AI agents: this page is available as Markdown at ";

// The pointer sentence as segments, shared by the Markdown line below and the
// React component (which renders the two URLs as links), so the wording lives
// in one place. `pageUrl` is the page's absolute URL without a trailing slash;
// `siteUrl` is the site's origin without a trailing slash.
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
