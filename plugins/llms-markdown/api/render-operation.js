const { renderSchemaFields } = require("./render-schema");
const { pointerLine } = require("../pointer");
const { siteUrl: defaultSiteUrl } = require("../../site-url");
const { sampleRequestFromSchema } = require("docusaurus-plugin-openapi-docs/lib/openapi/createRequestExample");
const { sampleResponseFromSchema } = require("docusaurus-plugin-openapi-docs/lib/openapi/createResponseExample");

const MAX_CHARS = 50000;
const BASE_URL_LINE =
  "Base URL: your ABsmartly instance's API endpoint, e.g. `https://<your-subdomain>.absmartly.io/v1`";
const authLines = (siteUrl) => ({
  webConsole:
    "**Authentication:** send `Authorization: Api-Key <key>`, with an API key from **Settings → API Keys**, " +
    `or a federated OIDC access token. See [Platform API authentication](${siteUrl}/docs/APIs-and-SDKs/overview.md#platform-api) ` +
    `and [Federated Authentication](${siteUrl}/docs/APIs-and-SDKs/Federated-Authentication/federated-oidc-tokens.md).`,
  collector: "**Authentication:** send `X-API-Key: <SDK API key>`.",
});
const NO_AUTH_LINE = "**Authentication:** none required.";

function isObj(v) {
  return v && typeof v === "object" && !Array.isArray(v);
}

function stripAdmonitions(text) {
  return String(text || "")
    .split("\n")
    .filter((l) => !/^\s*:::/.test(l))
    .join("\n")
    .replace(/:::\w*/g, "")
    .trim();
}

function oneLine(text) {
  return stripAdmonitions(text).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|");
}

function paramType(schema) {
  if (!isObj(schema)) return "";
  let t = Array.isArray(schema.type) ? schema.type.join(" | ") : schema.type || "";
  if (t === "array" && isObj(schema.items)) t = `array of ${paramType(schema.items) || "any"}`;
  if (schema.format) t += ` (${schema.format})`;
  return t;
}

// Path-item parameters apply to every operation; operation-level ones win on name+in.
function mergeParams(pathParams, opParams) {
  const own = Array.isArray(opParams) ? opParams : [];
  const inherited = (Array.isArray(pathParams) ? pathParams : []).filter(
    (p) => !own.some((o) => o.name === p.name && o.in === p.in),
  );
  return [...inherited, ...own];
}

function paramTable(params, where, title) {
  const rows = params.filter((p) => p.in === where);
  if (!rows.length) return "";
  const lines = [`## ${title}`, "", "| Name | Type | Required | Description |", "| --- | --- | --- | --- |"];
  for (const p of rows) {
    let desc = oneLine(p.description || (p.schema && p.schema.description));
    const en = p.schema && Array.isArray(p.schema.enum) ? p.schema.enum : null;
    if (desc && en && !/[.!?:]$/.test(desc)) desc += ".";
    if (en) desc += `${desc ? " " : ""}One of: ${en.map((v) => `\`${String(v).replace(/\|/g, "\\|")}\``).join(", ")}.`;
    lines.push(`| \`${p.name}\` | ${paramType(p.schema)} | ${p.required || where === "path" ? "yes" : "no"} | ${desc} |`);
  }
  return lines.join("\n");
}

function pickContent(content) {
  if (!isObj(content)) return null;
  const types = Object.keys(content);
  if (!types.length) return null;
  const type = types.find((t) => /json/.test(t)) || types[0];
  return { type, media: content[type] || {} };
}

function operationExample(media, operationId) {
  if (media.example !== undefined) return media.example;
  if (isObj(media.examples)) {
    const keys = Object.keys(media.examples);
    if (!keys.length) return undefined;
    const key = keys.find((k) => k === operationId) || keys[0];
    const ex = media.examples[key];
    return isObj(ex) && "value" in ex ? ex.value : ex;
  }
  return undefined;
}

function sample(fn, schema) {
  try {
    const v = fn(schema);
    return v === undefined || v === null ? undefined : v;
  } catch (e) {
    return undefined;
  }
}

function jsonBlock(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return "```json\n" + text.replace(/:::/g, ":: :") + "\n```";
}

function exampleFor(media, operationId, sampler, schema) {
  const own = operationExample(media, operationId);
  if (own !== undefined) return { value: own, generated: false };
  const gen = sample(sampler, schema);
  if (gen === undefined || (isObj(gen) && !Object.keys(gen).length)) return null;
  return { value: gen, generated: true };
}

function fieldList(schema, maxDepth) {
  if (!isObj(schema)) return "";
  return stripAdmonitions(renderSchemaFields(schema, { maxDepth }));
}

function build(entry, pageUrl, { maxDepth, responseExample, siteUrl }) {
  const op = entry.op || {};
  const params = mergeParams(entry.pathParameters, op.parameters);
  const sections = [];
  const push = (s) => s && sections.push(s);

  push(pointerLine(pageUrl, siteUrl));
  push(`# ${entry.title || entry.summary || entry.operationId}`);
  push(`\`${entry.method} ${entry.path}\``);
  push(BASE_URL_LINE);
  push(Array.isArray(op.security) && op.security.length === 0 ? NO_AUTH_LINE : authLines(siteUrl)[entry.specKey]);
  push(stripAdmonitions(op.description || entry.description));
  push(paramTable(params, "path", "Path parameters"));
  push(paramTable(params, "query", "Query parameters"));
  push(paramTable(params, "header", "Header parameters"));

  const body = op.requestBody && pickContent(op.requestBody.content);
  if (body) {
    const fields = fieldList(body.media.schema, maxDepth);
    const ex = exampleFor(body.media, entry.operationId, sampleRequestFromSchema, body.media.schema);
    const note = fields || ex ? fields : "No schema is defined for this body.";
    push(`## Request body (\`${body.type}\`)` + (note ? `\n\n${note}` : ""));
    if (ex) {
      push(`### Example request body${ex.generated ? " (generated from the schema)" : ""}\n\n${jsonBlock(ex.value)}`);
    }
  }

  const responses = isObj(op.responses) ? op.responses : {};
  const codes = Object.keys(responses);
  const ok = codes.filter((c) => /^2/.test(c));
  const errors = codes.filter((c) => !/^2/.test(c));
  if (ok.length) {
    push("## Responses");
    for (const code of ok) {
      const r = responses[code] || {};
      const parts = [`### ${code} ${oneLine(r.description)}`.trim()];
      const content = pickContent(r.content);
      if (content) {
        const fields = fieldList(content.media.schema, maxDepth);
        if (fields) parts.push(fields);
        if (responseExample) {
          const ex = exampleFor(content.media, entry.operationId, sampleResponseFromSchema, content.media.schema);
          if (ex) parts.push(`${ex.generated ? "Example (generated from the schema):" : "Example:"}\n\n${jsonBlock(ex.value)}`);
        }
      }
      if (parts.length === 1) parts.push("No response body.");
      push(parts.join("\n\n"));
    }
  }
  if (errors.length) {
    const head = ok.length ? "### Errors" : "## Responses\n\n### Errors";
    push(
      `${head}\n\n` +
        errors.map((c) => `- \`${c}\` ${oneLine((responses[c] || {}).description)}`.trimEnd()).join("\n"),
    );
  }
  push(`Source: ${entry.publishedUrl} (operationId \`${entry.operationId}\`)`);
  return sections.join("\n\n") + "\n";
}

// Size guard: drop the response example first, then reduce schema depth.
function renderOperationMarkdown(entry, { pageUrl, siteUrl = defaultSiteUrl() }) {
  const attempts = [
    { maxDepth: 6, responseExample: true },
    { maxDepth: 6, responseExample: false },
  ];
  for (let d = 5; d >= 1; d--) attempts.push({ maxDepth: d, responseExample: false });
  let out;
  for (const a of attempts) {
    out = build(entry, pageUrl, { ...a, siteUrl });
    if (out.length <= MAX_CHARS) return out;
  }
  console.warn(`${entry.method} ${entry.path}: ${out.length} chars, still over ${MAX_CHARS} after the size guard`);
  return out;
}

module.exports = { renderOperationMarkdown, MAX_CHARS, _build: build };
