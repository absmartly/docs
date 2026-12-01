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

const SITE_URL = "https://docs.absmartly.com";
const WEB_CONSOLE_API_URL = `${SITE_URL}/docs/APIs-and-SDKs/Web-Console-API/`;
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

// Drops " — … — " asides from a sentence that is too long to use whole.
function shorten(sentence) {
  if (sentence.length <= MAX_DESCRIPTION) return sentence;
  return sentence.replace(/ — [^—]+? — /g, " ");
}

// Up to two sentences from the start of `prose`, at most MAX_DESCRIPTION chars.
function leadingSentences(prose) {
  const split = splitSentences(prose);
  let sentences = split.sentences;
  if (!sentences.length) {
    const lone = unterminatedSentence(split.rest);
    sentences = lone ? [lone] : [];
  }
  let out = "";
  for (const s of sentences.slice(0, 2).map(shorten)) {
    const next = out ? `${out} ${s}` : s;
    if (next.length > MAX_DESCRIPTION) break;
    out = next;
  }
  return out || null;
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
    if (sentences) return sentences;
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

// "METHOD /path. <first prose sentence>. Required permissions: A or B."
function apiDescriptionFor(operation) {
  let text = (operation.description || "").replace(/^:::[^\n]*\n[\s\S]*?^:::[ \t]*$/gm, "");
  const parts = [`${operation.method} ${operation.path}.`];

  let permissions = null;
  const m = text.match(PERMISSIONS);
  if (m) {
    const { sentences, rest } = splitSentences(m[1].trim());
    permissions = plainInline(sentences[0] || rest).replace(/`/g, "").replace(/\.$/, "");
    text = text.replace(PERMISSIONS, "");
  }

  const firstParagraph = markdownBlocks(text).find((b) => b.kind === "paragraph");
  if (firstParagraph) {
    const prose = plainInline(firstParagraph.text);
    const { sentences, rest } = splitSentences(prose);
    const sentence = sentences[0] || (rest ? `${rest.replace(/[:;,]$/, "")}.` : null);
    if (sentence && sentence.length <= MAX_DESCRIPTION) parts.push(sentence);
  }
  if (permissions) parts.push(`Required permissions: ${permissions}.`);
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

function rewriteLlmsTxt(llmsTxt, { readMd, apiDescription, apiIndexUrl, startHere, apiIndexHeader }) {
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
    if (entry.url.startsWith(WEB_CONSOLE_API_URL)) {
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

const POINTER = /^> For AI agents: this page is available as Markdown at <?(https?:\/\/[^>\s]+?)>?\. /;

function isWebConsoleApiSection(sectionText) {
  const m = sectionText.match(POINTER);
  return Boolean(m && m[1].startsWith(WEB_CONSOLE_API_URL));
}

// Inserts `note` as its own paragraph after the header's H1 description blockquote.
function addNote(header, note) {
  const lines = header.trimEnd().split("\n");
  let at = lines.findIndex((l) => l.startsWith("> "));
  if (at < 0) at = 0;
  while (at + 1 < lines.length && lines[at + 1].startsWith(">")) at++;
  lines.splice(at + 1, 0, "", note);
  return `${lines.join("\n")}\n`;
}

// Page sections are joined by "\n\n---\n\n"; a page may contain a horizontal
// rule of its own, so a chunk that doesn't start a page (pointer line or H1)
// belongs to the previous page.
function rewriteLlmsFull(full, { isApiPage, note, header }) {
  const chunks = full.split(SECTION_SEPARATOR);
  const out = [addNote(header ?? chunks[0], note)];
  let dropping = false;
  for (let i = 1; i < chunks.length; i++) {
    let chunk = chunks[i];
    let prefix = "";
    if (chunk.startsWith(FULL_CONTENT_HEADING)) {
      prefix = FULL_CONTENT_HEADING;
      chunk = chunk.slice(prefix.length);
    }
    const startsPage = POINTER.test(chunk) || /^# /.test(chunk);
    if (startsPage) dropping = isApiPage(chunk);
    if (dropping) {
      if (prefix) out.push(prefix.trimEnd());
      continue;
    }
    out.push(prefix + chunk);
  }
  return out.join(SECTION_SEPARATOR);
}

// --- build -------------------------------------------------------------------

function markdownReader(outDir) {
  return (url) => {
    if (!url.startsWith(`${SITE_URL}/`) || !url.endsWith(".md")) return null;
    const file = path.join(outDir, decodeURI(url.slice(SITE_URL.length + 1)));
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  };
}

function apiDescriber() {
  const byMarkdownUrl = new Map();
  for (const entry of getLoadedIndex().values()) byMarkdownUrl.set(`${entry.pageUrl}.md`, entry);
  return (url) => {
    const entry = byMarkdownUrl.get(url);
    return entry ? apiDescriptionFor(entry) : null;
  };
}

async function postProcessLlms(outDir, options) {
  if (!options) throw new Error("llms-txt wrapper: missing postProcess options");
  const { startHere, apiIndexHeader, fullNote } = options;
  const llmsTxtPath = path.join(outDir, "llms.txt");
  const fullPath = path.join(outDir, "llms-full.txt");

  const { main, apiIndex } = rewriteLlmsTxt(fs.readFileSync(llmsTxtPath, "utf8"), {
    readMd: markdownReader(outDir),
    apiDescription: apiDescriber(),
    apiIndexUrl: `${SITE_URL}/${API_INDEX_PATH}`,
    startHere,
    apiIndexHeader,
  });
  fs.writeFileSync(llmsTxtPath, main);
  fs.mkdirSync(path.dirname(path.join(outDir, API_INDEX_PATH)), { recursive: true });
  fs.writeFileSync(path.join(outDir, API_INDEX_PATH), apiIndex);

  if (fs.existsSync(fullPath)) {
    const full = rewriteLlmsFull(fs.readFileSync(fullPath, "utf8"), {
      isApiPage: isWebConsoleApiSection,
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
  isWebConsoleApiSection,
  postProcessLlms,
  API_INDEX_PATH,
};
