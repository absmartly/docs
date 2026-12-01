const fs = require("fs");
const path = require("path");
const { encodeUrlPath, POINTER_LEAD } = require("./pointer");
const { PRODUCTION_URL } = require("../site-url");

const WEB_CONSOLE_API_DIR = "/docs/APIs-and-SDKs/Web-Console-API/";
const API_INDEX_PATH = "docs/APIs-and-SDKs/Web-Console-API/llms.txt";
const RESOURCE_DIR = "docs/APIs-and-SDKs/Web-Console-API/llms/";
const ACRONYMS = new Set(["api", "cors"]);
const ACTION_ORDER = ["list", "get", "create", "update", "delete", "archive"];
const MAX_RESOURCE_LINE = 300;
const OK_FALSE_NOTE = "Some endpoints return HTTP 200 with `ok: false` on failure; always check `ok`.";
const MAX_DESCRIPTION = 200;
const SECTION_SEPARATOR = "\n\n---\n\n";
const FULL_CONTENT_HEADING = "# Full Documentation Content\n\n";

const PERMISSIONS = /\*\*Required Permissions\*\*:([^\n]*)/;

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

// "etc." is left out: before a capitalised word it ends the sentence.
const ABBREVIATION = /(?:^|\s)(?:e\.g|i\.e|vs|cf)\.$/i;

function firstSentence(text) {
  for (const m of text.matchAll(/[.!?](?=\s|$)/g)) {
    const sentence = text.slice(0, m.index + 1);
    const next = text.slice(m.index + 1).trimStart();
    if (!ABBREVIATION.test(sentence) && !/^[a-z]/.test(next)) return sentence;
  }
  return null;
}

const ENTRY = /^- \[(.*?)\]\((https?:\/\/[^)]*)\)(?:: (.*))?$/;

function renderLinks(links) {
  return links
    .map((l) => `- [${l.title}](${encodeUrlPath(l.url)})${l.description ? `: ${l.description}` : ""}`)
    .join("\n");
}

function resourceOf(apiPath) {
  const slug = apiPath.split("/")[1] || "";
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(slug)) throw new Error(`No resource in API path ${apiPath}`);
  const words = slug.split(/[_-]/).map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w));
  const name = words.join(" ");
  return { slug, name: name.charAt(0).toUpperCase() + name.slice(1) };
}

const byTitle = (a, b) => a.title.localeCompare(b.title);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function resourceFile(resource, apiIndexUrl) {
  const endpoints = [...resource.endpoints].sort(byTitle);
  return [
    `# ABsmartly Web Console API: ${resource.name}`,
    "",
    `> ${plural(endpoints.length, "endpoint")}. Authentication, the \`ok: false\` note and the other resources: ` +
      `${apiIndexUrl}. Full schemas: ${resource.specUrl}.`,
    "",
    "## Endpoints",
    "",
    renderLinks(endpoints),
    "",
  ].join("\n");
}

// Titles outside the most common first word (e.g. "Team role list" among roles) are kept whole.
function resourceActions(titles) {
  const words = titles.map((t) => t.split(" "));
  const firstWordCount = (w) => words.filter((v) => v[0] === w[0]).length;
  const lead = words.reduce((best, w) => (firstWordCount(w) > firstWordCount(best) ? w : best))[0];
  const group = words.filter((w) => w[0] === lead);
  const shortest = Math.min(...group.map((w) => w.length));
  let common = 0;
  while (common < shortest - 1 && group.every((w) => w[common] === group[0][common])) common++;
  const actions = [...new Set(words.map((w) => (w[0] === lead ? w.slice(common) : w).join(" ")))];
  const rank = (action) => {
    const at = ACTION_ORDER.indexOf(action);
    return at < 0 ? ACTION_ORDER.length : at;
  };
  return actions.sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
}

// The cap is measured on the production URL, so preview builds list the same actions.
function resourceEntry(resource, slug, siteUrl) {
  const actions = resourceActions(resource.endpoints.map((e) => e.title));
  const entry = (shown, origin) => {
    const more = shown < actions.length ? ", …" : "";
    const list = `${actions.slice(0, shown).join(", ")}${more}`;
    const url = `${origin}/${RESOURCE_DIR}${slug}.txt`;
    return { title: resource.name, url, description: `${plural(resource.endpoints.length, "endpoint")}: ${list}` };
  };
  let shown = actions.length;
  while (shown > 1 && renderLinks([entry(shown, PRODUCTION_URL)]).length > MAX_RESOURCE_LINE) shown--;
  return entry(shown, siteUrl);
}

function rewriteLlmsTxt(llmsTxt, { apiOperation, apiIndexUrl, startHere, apiIndexHeader, siteUrl }) {
  const webConsoleApiUrl = `${siteUrl}${WEB_CONSOLE_API_DIR}`;
  const main = [];
  const apiGuides = [];
  const resourcesBySlug = new Map();
  let endpointCount = 0;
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
    const operation = apiOperation(entry.url);
    const described = operation ? { ...entry, description: apiDescriptionFor(operation) } : entry;
    if (!entry.url.startsWith(webConsoleApiUrl)) {
      main.push(renderLinks([described]));
      continue;
    }
    if (operation) {
      const { slug, name } = resourceOf(operation.path);
      if (!resourcesBySlug.has(slug)) {
        resourcesBySlug.set(slug, { name, specUrl: operation.publishedUrl, endpoints: [] });
      }
      resourcesBySlug.get(slug).endpoints.push(described);
      endpointCount++;
    } else {
      apiGuides.push(renderLinks([described]));
    }
    if (apiLinkAt < 0) {
      apiLinkAt = main.length;
      main.push(null);
    }
  }

  if (apiLinkAt >= 0) {
    main[apiLinkAt] = renderLinks([
      {
        title: "Web Console API endpoint index",
        url: apiIndexUrl,
        description: `Index of the ${endpointCount} Web Console API endpoints, grouped by resource, plus the API overview and examples.`,
      },
    ]);
  }
  if (startHereAt >= 0) {
    main.splice(startHereAt, 0, `## Start here\n\n${renderLinks(startHere)}\n`);
  }

  const sorted = [...resourcesBySlug].sort(([, a], [, b]) => a.name.localeCompare(b.name));
  const resources = new Map(sorted.map(([slug, r]) => [slug, resourceFile(r, apiIndexUrl)]));
  const resourceEntries = sorted.map(([slug, r]) => resourceEntry(r, slug, siteUrl));

  const apiIndex = [
    apiIndexHeader.trimEnd(),
    "",
    "## Overview and examples",
    "",
    ...apiGuides,
    "",
    "## Resources",
    "",
    renderLinks(resourceEntries),
    "",
  ].join("\n");

  return { main: main.join("\n"), apiIndex, resources };
}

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

// The inner plugin writes each page's .md verbatim plus SECTION_SEPARATOR, and pages may contain "---" themselves.
function rewriteLlmsFull(full, { pages, isApiPage, note, header }) {
  const marker = `${SECTION_SEPARATOR}${FULL_CONTENT_HEADING}`;
  const at = full.indexOf(marker);
  if (at < 0) throw new Error("llms-full.txt: no Full Documentation Content section");
  const body = full.slice(at + marker.length);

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

function markdownReader(outDir, siteUrl) {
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

function operationsByMarkdownUrl(index) {
  return new Map([...index.values()].map((entry) => [`${entry.pageUrl}.md`, entry]));
}

function pagesOf(llmsTxt, readMd) {
  const pages = new Map();
  for (const line of llmsTxt.split("\n")) {
    const m = line.match(ENTRY);
    const markdown = m && readMd(m[2]);
    if (markdown) pages.set(m[2], markdown);
  }
  return pages;
}

async function postProcessLlms(outDir, options, index, siteUrl) {
  if (!siteUrl) throw new Error("llms-txt wrapper: postProcessLlms: siteUrl is required");
  if (!options) throw new Error("llms-txt wrapper: missing postProcess options");
  const { startHere, apiIndexHeader, fullNote } = options;
  const llmsTxtPath = path.join(outDir, "llms.txt");
  const fullPath = path.join(outDir, "llms-full.txt");

  const readMd = markdownReader(outDir, siteUrl);
  const operations = operationsByMarkdownUrl(index);
  const llmsTxt = fs.readFileSync(llmsTxtPath, "utf8");
  const { main, apiIndex, resources } = rewriteLlmsTxt(llmsTxt, {
    apiOperation: (url) => operations.get(url) ?? null,
    apiIndexUrl: `${siteUrl}/${API_INDEX_PATH}`,
    siteUrl,
    startHere,
    apiIndexHeader,
  });
  fs.writeFileSync(llmsTxtPath, main);
  fs.mkdirSync(path.dirname(path.join(outDir, API_INDEX_PATH)), { recursive: true });
  fs.writeFileSync(path.join(outDir, API_INDEX_PATH), apiIndex);
  fs.rmSync(path.join(outDir, RESOURCE_DIR), { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, RESOURCE_DIR), { recursive: true });
  for (const [slug, text] of resources) fs.writeFileSync(path.join(outDir, RESOURCE_DIR, `${slug}.txt`), text);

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
  OK_FALSE_NOTE,
  apiDescriptionFor,
  rewriteLlmsTxt,
  resourceOf,
  resourceActions,
  rewriteLlmsFull,
  markdownReader,
  postProcessLlms,
  API_INDEX_PATH,
  RESOURCE_DIR,
};
