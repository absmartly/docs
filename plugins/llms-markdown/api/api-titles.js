// Readable titles for API reference pages. Spec summaries such as
// "Goal [UPDATE]" become "Archive goal" (from the operationId); the sidebar
// keeps the original summary.

const ACRONYMS = {
  api: "API",
  cors: "CORS",
  json: "JSON",
  id: "ID",
  url: "URL",
  sdk: "SDK",
  oidc: "OIDC",
  sql: "SQL",
  csv: "CSV",
  mcp: "MCP",
};

function formatWords(words) {
  const text = words.map((w) => w.toLowerCase()).map((w) => ACRONYMS[w] || w).join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function splitCamel(id) {
  return id.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) || [];
}

function readableApiTitle({ operationId, summary }) {
  const tag = /^(.*?)\s*\[([^\]]+)\]\s*$/.exec(summary || "");
  if (!tag) return summary;
  // e.g. "puteventsUsageAlertsById" has "events" glued onto the verb.
  const id = String(operationId || "")
    .replace(/^\d+(?:_\d+)?/, "")
    .replace(/^(get|put|post|patch|create|update|delete)events(?=[A-Z])/, "$1Events");
  if (/[A-Z]/.test(id)) return formatWords(splitCamel(id));
  const [, noun, verb] = tag;
  return formatWords([...verb.trim().split(/\s+/), ...noun.trim().split(/\s+/)]);
}

function buildTitleMap(ops) {
  const entries = ops.map((o) => ({
    key: `${o.method} ${o.path}`,
    method: o.method,
    path: o.path,
    title: readableApiTitle(o),
    sidebarLabel: o.summary,
  }));
  const counts = new Map();
  for (const e of entries) counts.set(e.title, (counts.get(e.title) || 0) + 1);
  const map = new Map();
  for (const e of entries) {
    const title = counts.get(e.title) > 1 ? `${e.title} (${e.method} ${e.path})` : e.title;
    map.set(e.key, { title, sidebarLabel: e.sidebarLabel });
  }
  return map;
}

function titleForMdx(fileContent, titleMap) {
  const method = (fileContent.match(/method=\{"([a-z]+)"\}/) || [])[1];
  const p = (fileContent.match(/path=\{"([^"]+)"\}/) || [])[1];
  if (!method || !p) return null;
  return titleMap.get(`${method.toUpperCase()} ${p}`) || null;
}

module.exports = { readableApiTitle, buildTitleMap, titleForMdx };
