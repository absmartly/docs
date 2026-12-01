// Post-processes the llms-txt plugin's output (spec Part B2/B3):
// - llms.txt: "Start here" block, Web Console API entries moved to their own
//   index (docs/APIs-and-SDKs/Web-Console-API/llms.txt), API entries described
//   from the OpenAPI spec, link URLs percent-encoded.
// - llms-full.txt: Web Console API endpoint pages and the per-page agent
//   pointer lines dropped, a note added, and the index at the top replaced by
//   the new llms.txt.

const fs = require("fs");
const path = require("path");
const { getLoadedIndex } = require("./api/spec-index");
const { encodeUrlPath, POINTER_LEAD } = require("./pointer");

const { siteUrl: defaultSiteUrl } = require("../site-url");
const WEB_CONSOLE_API_DIR = "/docs/APIs-and-SDKs/Web-Console-API/";
const API_INDEX_PATH = "docs/APIs-and-SDKs/Web-Console-API/llms.txt";
const MAX_DESCRIPTION = 200;
const SECTION_SEPARATOR = "\n\n---\n\n";
const FULL_CONTENT_HEADING = "# Full Documentation Content\n\n";

// --- API descriptions -------------------------------------------------------

const PERMISSIONS = /\*\*Required Permissions\*\*:([^\n]*)/;

// "METHOD /path. <first prose sentence>." Permissions are left to the endpoint
// page (ruling R6: they pushed the API index over 50,000 characters).
function apiDescriptionFor(operation) {
  const endpoint = `${operation.method} ${operation.path}.`;
  const prose = (operation.description || "")
    .replace(/^:::[^\n]*\n[\s\S]*?^:::[ \t]*$/gm, "")
    .replace(PERMISSIONS, "")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*/g, "").replace(/\s+/g, " ").trim())
    .find((p) => p && !/^(#|[-*+] |\d+[.)] |\||>|```|:::|!|<)/.test(p));
  if (!prose) return endpoint;
  const sentence = firstSentence(prose) ?? `${prose.replace(/[:;,]$/, "")}.`;
  return sentence.length <= MAX_DESCRIPTION ? `${endpoint} ${sentence}` : endpoint;
}

const ABBREVIATION = /(?:^|\s)(?:e\.g|i\.e|etc|vs|cf)\.$/i;

function firstSentence(text) {
  for (const m of text.matchAll(/[.!?](?=\s|$)/g)) {
    const sentence = text.slice(0, m.index + 1);
    const next = text.slice(m.index + 1).trimStart();
    if (!ABBREVIATION.test(sentence) && !/^[a-z]/.test(next)) return sentence;
  }
  return null;
}

// --- llms.txt -----------------------------------------------------------------

const ENTRY = /^- \[(.*?)\]\((https?:\/\/[^)]*)\)(?:: (.*))?$/;

function renderLinks(links) {
  return links
    .map((l) => `- [${l.title}](${encodeUrlPath(l.url)})${l.description ? `: ${l.description}` : ""}`)
    .join("\n");
}

function rewriteLlmsTxt(llmsTxt, { apiDescription, apiIndexUrl, startHere, apiIndexHeader, siteUrl = defaultSiteUrl() }) {
  const webConsoleApiUrl = `${siteUrl}${WEB_CONSOLE_API_DIR}`;
  const main = [];
  const apiGuides = [];
  const apiEndpoints = [];
  let apiLinkAt = -1;
  let startHereAt = -1;

  for (const line of llmsTxt.split("\n")) {
    const m = line.match(ENTRY);
    if (!m) {
      if (startHereAt < 0 && line.startsWith("## ")) startHereAt = main.length;
      main.push(line);
      continue;
    }
    const entry = { title: m[1], url: m[2], description: m[3] || "" };
    const api = apiDescription(entry.url);
    const isOperation = api !== null;
    const rendered = renderLinks([{ ...entry, description: api ?? entry.description }]);
    if (entry.url.startsWith(webConsoleApiUrl)) {
      (isOperation ? apiEndpoints : apiGuides).push(rendered);
      if (apiLinkAt < 0) {
        apiLinkAt = main.length;
        main.push(null);
      }
    } else {
      main.push(rendered);
    }
  }

  if (apiLinkAt >= 0) {
    main[apiLinkAt] = renderLinks([
      {
        title: "Web Console API endpoint index",
        url: apiIndexUrl,
        description: `Index of the ${apiEndpoints.length} Web Console API endpoint pages, plus the API overview and examples.`,
      },
    ]);
  }
  if (startHereAt >= 0) {
    main.splice(startHereAt, 0, `## Start here\n\n${renderLinks(startHere)}\n`);
  }

  const apiIndex = [
    apiIndexHeader.trimEnd(),
    "",
    "## Overview and examples",
    "",
    ...apiGuides,
    "",
    "## Endpoints",
    "",
    ...apiEndpoints,
    "",
  ].join("\n");

  return { main: main.join("\n"), apiIndex };
}

// --- llms-full.txt ----------------------------------------------------------------

// Inserts `note` as its own paragraph after the header's H1 description blockquote.
function addNote(header, note) {
  const lines = header.trimEnd().split("\n");
  let at = lines.findIndex((l) => l.startsWith("> "));
  if (at < 0) at = 0;
  while (at + 1 < lines.length && lines[at + 1].startsWith(">")) at++;
  lines.splice(at + 1, 0, "", note);
  return `${lines.join("\n")}\n`;
}

function withoutPointer(section) {
  const lineEnd = section.indexOf("\n");
  const isPointer = section.startsWith(`> ${POINTER_LEAD}`) && section.startsWith("\n\n", lineEnd);
  return isPointer ? section.slice(lineEnd + 2) : section;
}

// The inner plugin writes llms-full.txt as: the llms.txt content, then
// "\n\n---\n\n# Full Documentation Content\n\n", then each page's .md file
// verbatim followed by "\n\n---\n\n". Pages are recognised by matching their
// known .md content at each position (`pages`: Map<.md URL, Markdown>), not by
// guessing from their first line; pages may contain "---" rules of their own.
// Pages for which isApiPage(url) is true are dropped; every other page is kept
// without its agent pointer line.
// Content that matches no known page throws rather than being guessed at.
function rewriteLlmsFull(full, { pages, isApiPage, note, header }) {
  const marker = `${SECTION_SEPARATOR}${FULL_CONTENT_HEADING}`;
  const at = full.indexOf(marker);
  if (at < 0) throw new Error("llms-full.txt: no Full Documentation Content section");
  const body = full.slice(at + marker.length);

  // Candidates by their first characters, longest content first.
  const PREFIX = 32;
  const byPrefix = new Map();
  for (const [url, markdown] of pages) {
    if (!markdown) continue;
    const key = markdown.slice(0, PREFIX);
    if (!byPrefix.has(key)) byPrefix.set(key, []);
    byPrefix.get(key).push({ url, section: `${markdown}${SECTION_SEPARATOR}` });
  }
  for (const list of byPrefix.values()) list.sort((a, b) => b.section.length - a.section.length);

  const kept = [];
  let pos = 0;
  while (pos < body.length) {
    const candidates = [...byPrefix.entries()]
      .filter(([key]) => body.startsWith(key, pos))
      .flatMap(([, list]) => list);
    const page = candidates.find((c) => body.startsWith(c.section, pos));
    if (!page) {
      throw new Error(`llms-full.txt: no known page at offset ${pos}: ${JSON.stringify(body.slice(pos, pos + 80))}`);
    }
    if (!isApiPage(page.url)) kept.push(withoutPointer(page.section));
    pos += page.section.length;
  }

  return `${addNote(header ?? full.slice(0, at), note)}${marker}${kept.join("")}`;
}

// --- build -------------------------------------------------------------------

function markdownReader(outDir, siteUrl = defaultSiteUrl()) {
  return (url) => {
    if (!url.startsWith(`${siteUrl}/`) || !url.endsWith(".md")) return null;
    let relative;
    try {
      relative = decodeURI(url.slice(siteUrl.length + 1));
    } catch (err) {
      if (err instanceof URIError) return null;
      throw err;
    }
    const file = path.join(outDir, relative);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  };
}

function operationsByMarkdownUrl() {
  const byMarkdownUrl = new Map();
  for (const entry of getLoadedIndex().values()) byMarkdownUrl.set(`${entry.pageUrl}.md`, entry);
  return byMarkdownUrl;
}

// .md URL -> Markdown for every page entry of the (original) llms.txt.
function pagesOf(llmsTxt, readMd) {
  const pages = new Map();
  for (const line of llmsTxt.split("\n")) {
    const m = line.match(ENTRY);
    const markdown = m && readMd(m[2]);
    if (markdown) pages.set(m[2], markdown);
  }
  return pages;
}

async function postProcessLlms(outDir, options, siteUrl = defaultSiteUrl()) {
  if (!options) throw new Error("llms-txt wrapper: missing postProcess options");
  const { startHere, apiIndexHeader, fullNote } = options;
  const llmsTxtPath = path.join(outDir, "llms.txt");
  const fullPath = path.join(outDir, "llms-full.txt");

  const readMd = markdownReader(outDir, siteUrl);
  const operations = operationsByMarkdownUrl();
  const llmsTxt = fs.readFileSync(llmsTxtPath, "utf8");
  const { main, apiIndex } = rewriteLlmsTxt(llmsTxt, {
    apiDescription: (url) => (operations.has(url) ? apiDescriptionFor(operations.get(url)) : null),
    apiIndexUrl: `${siteUrl}/${API_INDEX_PATH}`,
    siteUrl,
    startHere,
    apiIndexHeader,
  });
  fs.writeFileSync(llmsTxtPath, main);
  fs.mkdirSync(path.dirname(path.join(outDir, API_INDEX_PATH)), { recursive: true });
  fs.writeFileSync(path.join(outDir, API_INDEX_PATH), apiIndex);

  if (fs.existsSync(fullPath)) {
    const full = rewriteLlmsFull(fs.readFileSync(fullPath, "utf8"), {
      pages: pagesOf(llmsTxt, readMd),
      isApiPage: (url) => operations.get(url)?.specKey === "webConsole",
      note: fullNote,
      header: main,
    });
    fs.writeFileSync(fullPath, full);
  }
}

module.exports = {
  apiDescriptionFor,
  rewriteLlmsTxt,
  rewriteLlmsFull,
  markdownReader,
  postProcessLlms,
  API_INDEX_PATH,
};
