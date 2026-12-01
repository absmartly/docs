const SITE_URL = "https://docs.absmartly.com";
const LLMS_TXT_URL = `${SITE_URL}/llms.txt`;

// Percent-encodes characters that may not appear raw in a URL (spaces in
// permalinks such as ".../SSO/Okta SAML Setup", quotes, non-ASCII), so the URL
// survives being pasted into prose or a prompt. Existing %XX escapes and URL
// syntax characters are kept, so encoding twice changes nothing.
function encodeUrlPath(url) {
  return url.replace(/%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-._~!$&'()*+,;=:@/?#%]/gu, (c) =>
    encodeURIComponent(c),
  );
}

// The pointer sentence as segments, shared by the Markdown line below and the
// React component (which renders the two URLs as links), so the wording lives
// in one place. `pageUrl` is the page's absolute URL without a trailing slash.
function pointerParts(pageUrl) {
  return {
    before: "For AI agents: this page is available as Markdown at ",
    markdownUrl: encodeUrlPath(`${pageUrl}.md`),
    between: ". The full documentation index is at ",
    llmsUrl: LLMS_TXT_URL,
    after: ".",
  };
}

function pointerLine(pageUrl) {
  const p = pointerParts(pageUrl);
  return `> ${p.before}${p.markdownUrl}${p.between}${p.llmsUrl}${p.after}`;
}

module.exports = { pointerLine, pointerParts, encodeUrlPath, LLMS_TXT_URL, SITE_URL };
