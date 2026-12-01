const LLMS_TXT_URL = "https://docs.absmartly.com/llms.txt";

// `pageUrl` is the page's absolute URL without a trailing slash.
function pointerLine(pageUrl) {
  return `> For AI agents: this page is available as Markdown at ${pageUrl}.md. The full documentation index is at ${LLMS_TXT_URL}.`;
}

module.exports = { pointerLine, LLMS_TXT_URL };
