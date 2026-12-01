// Post-processes the llms-txt plugin's output (spec Part B2/B3):
// - llms.txt: "Start here" block, Web Console API entries moved to their own
//   index (docs/APIs-and-SDKs/Web-Console-API/llms.txt), truncated
//   descriptions replaced with full sentences from the page's Markdown, API
//   entries described from the OpenAPI spec.
// - llms-full.txt: Web Console API endpoint pages dropped, a note added, and
//   the index at the top replaced by the new llms.txt.

const fs = require("fs");
const path = require("path");
const { getLoadedIndex } = require("./api/spec-index");

const { siteUrl: defaultSiteUrl } = require("../site-url");
const WEB_CONSOLE_API_DIR = "/docs/APIs-and-SDKs/Web-Console-API/";
const API_INDEX_PATH = "docs/APIs-and-SDKs/Web-Console-API/llms.txt";
const MAX_DESCRIPTION = 200;
const SECTION_SEPARATOR = "\n\n---\n\n";
const FULL_CONTENT_HEADING = "# Full Documentation Content\n\n";

// --- sentences -------------------------------------------------------------

const ABBREVIATION = /\b(?:e\.g|i\.e|vs|cf)\.$/i;

// Splits prose into sentences. A sentence ends at . ! or ? (plus closing
// quotes/brackets) followed by whitespace and a character that isn't lower case.
function splitSentences(text) {
  const sentences = [];
  const re = /[.!?]["')\]`]*(?=\s|$)/g;
  let start = 0;
  let m;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    if (ABBREVIATION.test(text.slice(0, m.index + 1))) continue;
    if (/^\s+[a-z]/.test(text.slice(end))) continue;
    sentences.push(text.slice(start, end).trim());
    start = end;
  }
  return { sentences, rest: text.slice(start).trim() };
}

// Markdown inline syntax to plain text (inline code is kept).
function plainInline(text) {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/\*\*|__/g, "")
    .replace(/:::\S*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// A paragraph with no sentence punctuation still counts as one sentence when it
// reads like one: a lead-in ending in a colon ("These options are available on
// every command:") or at least six words (not a label such as "Overview").
function unterminatedSentence(rest) {
  if (/:$/.test(rest)) return rest.replace(/:$/, ".");
  if (/^[A-Z`]/.test(rest) && rest.split(/\s+/).length >= 6 && !/[,;]$/.test(rest)) return `${rest}.`;
  return null;
}

const MIN_CLAUSE = 40;

// Fits a sentence into MAX_DESCRIPTION: drops " — … — " asides, then cuts at
// the last clause boundary (", ", "; " or " — ") that fits, ending with ".".
// Returns { text, cut } (cut: ended at a clause), or null when there is no
// usable boundary.
function shorten(sentence) {
  if (sentence.length <= MAX_DESCRIPTION) return { text: sentence, cut: false };
  const withoutAsides = sentence.replace(/ — [^—]+? — /g, " ");
  if (withoutAsides.length <= MAX_DESCRIPTION) return { text: withoutAsides, cut: false };
  const head = withoutAsides.slice(0, MAX_DESCRIPTION);
  let at = -1;
  for (const m of head.matchAll(/(?:[,;]| —) /g)) at = m.index;
  return at >= MIN_CLAUSE ? { text: `${withoutAsides.slice(0, at)}.`, cut: true } : null;
}

// Up to two sentences from the start of `prose`, at most MAX_DESCRIPTION chars.
// Returns undefined when the paragraph has no sentence (the caller tries the
// next one) and null when its first sentence cannot be shortened (the caller
// falls back to the title rather than describing the page with a later,
// possibly unrelated, paragraph).
function leadingSentences(prose) {
  const split = splitSentences(prose);
  let sentences = split.sentences;
  if (!sentences.length) {
    const lone = unterminatedSentence(split.rest);
    if (!lone) return undefined;
    sentences = [lone];
  }
  const first = shorten(sentences[0]);
  if (!first) return null;
  const two = `${first.text} ${sentences[1]}`;
  return sentences[1] && !first.cut && two.length <= MAX_DESCRIPTION ? two : first.text;
}

// --- page Markdown -----------------------------------------------------------

// Splits Markdown into blocks: { kind, text } where kind is "paragraph" or a
// kind that never yields a description (heading, quote, table, code, list…).
function markdownBlocks(markdown) {
  const blocks = [];
  let current = null;
  let fence = null;
  const close = () => {
    if (current) blocks.push(current);
    current = null;
  };
  for (const line of markdown.split("\n")) {
    if (fence) {
      if (line.trim().startsWith(fence)) fence = null;
      continue;
    }
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      close();
      fence = fenceMatch[1];
      blocks.push({ kind: "code", text: "" });
      continue;
    }
    if (!line.trim()) {
      close();
      continue;
    }
    if (current) {
      current.text += `\n${line}`;
      continue;
    }
    current = { kind: blockKind(line), text: line };
  }
  close();
  return blocks;
}

function blockKind(line) {
  if (/^#{1,6}\s/.test(line)) return "heading";
  if (/^\s{0,3}>/.test(line)) return "quote";
  if (/^\s*\|/.test(line)) return "table";
  if (/^\s*([-*+]|\d+[.)])\s/.test(line)) return "list";
  if (/^\s{2,}|^\t/.test(line)) return "indented";
  if (/^:::/.test(line)) return "admonition";
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) return "rule";
  if (/^\s*(!\[|<)/.test(line)) return "html-or-image";
  return "paragraph";
}

function proseParagraphs(markdown) {
  return markdownBlocks(markdown || "")
    .filter((b) => b.kind === "paragraph")
    .map((b) => plainInline(b.text))
    .filter(Boolean);
}

// First one or two prose sentences of a page's Markdown (≤ 200 chars), or null.
function extractDescription(markdown) {
  for (const paragraph of proseParagraphs(markdown)) {
    const sentences = leadingSentences(paragraph);
    if (sentences !== undefined) return sentences;
  }
  return null;
}

function pageHeadings(markdown) {
  return markdownBlocks(markdown || "")
    .filter((b) => b.kind === "heading")
    .map((b) => plainInline(b.text.replace(/^#+\s*/, "")).toLowerCase());
}

// A description is truncated when it doesn't end like a sentence, carries a
// stray admonition marker, is just one of the page's headings, or (Docusaurus
// takes the first source line of hard-wrapped prose) stops partway through the
// page's first paragraph.
function isTruncated(description, markdown) {
  const d = (description || "").trim();
  if (!d || d.includes(":::")) return true;
  if (!/[.!?)`]$/.test(d)) return true;
  if (!markdown) return false;
  if (pageHeadings(markdown).includes(d.toLowerCase())) return true;
  const first = proseParagraphs(markdown)[0] || "";
  return !/[.!?]$/.test(d) && first.length > d.length && first.startsWith(d);
}

// --- API descriptions -------------------------------------------------------

const PERMISSIONS = /\*\*Required Permissions\*\*:([^\n]*)/;

// "METHOD /path. <first prose sentence>." Permissions are left to the endpoint
// page (ruling R6: they pushed the API index over 50,000 characters).
function apiDescriptionFor(operation) {
  const text = (operation.description || "")
    .replace(/^:::[^\n]*\n[\s\S]*?^:::[ \t]*$/gm, "")
    .replace(PERMISSIONS, "");
  const parts = [`${operation.method} ${operation.path}.`];

  const firstParagraph = markdownBlocks(text).find((b) => b.kind === "paragraph");
  if (firstParagraph) {
    const prose = plainInline(firstParagraph.text);
    const { sentences, rest } = splitSentences(prose);
    const sentence = sentences[0] || (rest ? `${rest.replace(/[:;,]$/, "")}.` : null);
    if (sentence && sentence.length <= MAX_DESCRIPTION) parts.push(sentence);
  }
  return parts.join(" ");
}

// --- llms.txt -----------------------------------------------------------------

const ENTRY = /^- \[(.*?)\]\((https?:\/\/[^)]*)\)(?:: (.*))?$/;

function renderLinks(links) {
  return links.map((l) => `- [${l.title}](${l.url})${l.description ? `: ${l.description}` : ""}`).join("\n");
}

function describeEntry({ title, url, description }, { readMd, apiDescription }) {
  const api = apiDescription(url);
  if (api) return { description: api, isOperation: true };
  const markdown = readMd(url);
  // Not a docs page with a Markdown file (e.g. the OpenAPI spec links).
  if (markdown === null) return { description, isOperation: false };
  if (!isTruncated(description, markdown)) return { description, isOperation: false };
  return { description: extractDescription(markdown) ?? title, isOperation: false };
}

function rewriteLlmsTxt(
  llmsTxt,
  { readMd, apiDescription, apiIndexUrl, startHere, apiIndexHeader, siteUrl = defaultSiteUrl() },
) {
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
    const { description, isOperation } = describeEntry(entry, { readMd, apiDescription });
    const rendered = renderLinks([{ ...entry, description }]);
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

// The inner plugin writes llms-full.txt as: the llms.txt content, then
// "\n\n---\n\n# Full Documentation Content\n\n", then each page's .md file
// verbatim followed by "\n\n---\n\n". Pages are recognised by matching their
// known .md content at each position (`pages`: Map<.md URL, Markdown>), not by
// guessing from their first line; pages may contain "---" rules of their own.
// Pages for which isApiPage(url) is true are dropped; every other page is kept.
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
    if (!isApiPage(page.url)) kept.push(page.section);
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
    readMd,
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
  extractDescription,
  isTruncated,
  apiDescriptionFor,
  rewriteLlmsTxt,
  rewriteLlmsFull,
  markdownReader,
  postProcessLlms,
  API_INDEX_PATH,
};
