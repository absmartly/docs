const SITE_URL = "https://docs.absmartly.com";
const LLMS_TXT_URL = `${SITE_URL}/llms.txt`;

// The pointer sentence as segments, shared by the Markdown line below and the
// React component (which renders the two URLs as links), so the wording lives
// in one place. `pageUrl` is the page's absolute URL without a trailing slash.
function pointerParts(pageUrl) {
  return {
    before: "For AI agents: this page is available as Markdown at ",
    markdownUrl: `${pageUrl}.md`,
    between: ". The full documentation index is at ",
    llmsUrl: LLMS_TXT_URL,
    after: ".",
  };
}

function pointerLine(pageUrl) {
  const p = pointerParts(pageUrl);
  return `> ${p.before}${p.markdownUrl}${p.between}${p.llmsUrl}${p.after}`;
}

module.exports = { pointerLine, pointerParts, LLMS_TXT_URL, SITE_URL };
