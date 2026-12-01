const { renderSchemaFields, canReturnNotOk } = require("./render-schema");
const { pointerLine } = require("../pointer");
const { siteUrl: defaultSiteUrl } = require("../../site-url");
const { sampleRequestFromSchema } = require("docusaurus-plugin-openapi-docs/lib/openapi/createRequestExample");
const { sampleResponseFromSchema } = require("docusaurus-plugin-openapi-docs/lib/openapi/createResponseExample");

const MAX_CHARS = 50000;
const HTML_ROUND_TRIP_MARGIN = 5000;
const SIZE_BUDGET = MAX_CHARS - HTML_ROUND_TRIP_MARGIN;
const MAX_DEPTH = 6;
const ALL_EXAMPLES = "all";
const ONE_EXAMPLE_EACH = "one-each";
const REQUEST_EXAMPLE_ONLY = "request-only";
const BASE_URLS = {
  webConsole: "https://<your-subdomain>.absmartly.com/v1",
  collector: "https://<your-subdomain>.absmartly.io/v1",
};
const NOT_OK_LINE = "This endpoint can return HTTP 200 with `ok: false` on failure; always check `ok`.";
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

function admonitionQuote(type, lines) {
  const body = lines.map((l) => l.trim());
  while (body.length && !body[0]) body.shift();
  while (body.length && !body[body.length - 1]) body.pop();
  const label = `**${type[0].toUpperCase()}${type.slice(1).toLowerCase()}:**`;
  return body.map((l, i) => (i === 0 ? `> ${label} ${l}` : l ? `> ${l}` : ">")).join("\n");
}

function quoteAdmonitions(text) {
  const out = [];
  let open = null;
  for (const line of String(text || "").split("\n")) {
    const start = !open && line.match(/^\s*:::(\w+)/);
    if (start) open = { type: start[1], lines: [] };
    else if (open && /^\s*:::\s*$/.test(line)) {
      out.push(admonitionQuote(open.type, open.lines));
      open = null;
    } else (open ? open.lines : out).push(line);
  }
  if (open) out.push(admonitionQuote(open.type, open.lines));
  return out
    .join("\n")
    .replace(/:::\w*/g, "")
    .replace(/[ \t]+$/gm, "")
    .trim();
}

function flatten(text) {
  return stripAdmonitions(text).replace(/\s*\n\s*/g, " ");
}

function oneLine(text) {
  return flatten(text).replace(/\|/g, "\\|");
}

function paramType(schema) {
  if (!isObj(schema)) return "";
  let t = Array.isArray(schema.type) ? schema.type.join(" or ") : schema.type || "";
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

function ownExamples(media) {
  if (media.example !== undefined) return [{ label: null, value: media.example }];
  if (!isObj(media.examples)) return [];
  const named = Object.entries(media.examples);
  return named.map(([key, ex]) => ({
    label: isObj(ex) && ex.summary ? flatten(ex.summary) : named.length > 1 ? `\`${key}\`` : null,
    value: isObj(ex) && "value" in ex ? ex.value : ex,
  }));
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

function isNotOk(value) {
  return isObj(value) && value.ok === false;
}

function examplesFor(media, sampler, schema, examples) {
  const own = ownExamples(media);
  if (own.length) {
    if (examples === ALL_EXAMPLES) return own;
    return [own.find((ex) => !isNotOk(ex.value)) || own[0]];
  }
  const gen = sample(sampler, schema);
  if (gen === undefined || (isObj(gen) && !Object.keys(gen).length)) return [];
  return [{ label: null, value: gen, generated: true }];
}

function exampleCaption(ex) {
  if (ex.generated) return "Example (generated from the schema):";
  return ex.label ? `Example: ${ex.label}` : "Example:";
}

function fieldList(schema, maxDepth) {
  if (!isObj(schema)) return "";
  return stripAdmonitions(renderSchemaFields(schema, { maxDepth }));
}

function build(entry, pageUrl, { requestDepth, responseDepth, examples, siteUrl }) {
  const op = entry.op || {};
  const params = mergeParams(entry.pathParameters, op.parameters);
  const sections = [];
  const push = (s) => s && sections.push(s);

  push(pointerLine(pageUrl, siteUrl));
  push(`# ${entry.title || entry.summary || entry.operationId}`);
  push(`\`${entry.method} ${entry.path}\``);
  push(`Base URL: your ABsmartly instance's API endpoint, e.g. \`${BASE_URLS[entry.specKey]}\``);
  push(Array.isArray(op.security) && op.security.length === 0 ? NO_AUTH_LINE : authLines(siteUrl)[entry.specKey]);
  push(quoteAdmonitions(op.description || entry.description));
  push(paramTable(params, "path", "Path parameters"));
  push(paramTable(params, "query", "Query parameters"));
  push(paramTable(params, "header", "Header parameters"));

  const body = op.requestBody && pickContent(op.requestBody.content);
  if (body) {
    const fields = fieldList(body.media.schema, requestDepth);
    const exs = examplesFor(body.media, sampleRequestFromSchema, body.media.schema, examples);
    const note = fields || exs.length ? fields : "No schema is defined for this body.";
    push(`## Request body (\`${body.type}\`)` + (note ? `\n\n${note}` : ""));
    for (const ex of exs) {
      const suffix = ex.generated ? " (generated from the schema)" : ex.label ? `: ${ex.label}` : "";
      push(`### Example request body${suffix}\n\n${jsonBlock(ex.value)}`);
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
        const schemaNotOk = isObj(content.media.schema) && canReturnNotOk(content.media.schema);
        if (schemaNotOk || ownExamples(content.media).some((ex) => isNotOk(ex.value))) parts.push(NOT_OK_LINE);
        const fields = fieldList(content.media.schema, responseDepth);
        if (fields) parts.push(fields);
        if (examples !== REQUEST_EXAMPLE_ONLY) {
          const exs = examplesFor(content.media, sampleResponseFromSchema, content.media.schema, examples);
          for (const ex of exs) parts.push(`${exampleCaption(ex)}\n\n${jsonBlock(ex.value)}`);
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

// Size guard: drop extra examples, then response examples, then reduce response depth, then request depth.
function renderOperationMarkdown(entry, { pageUrl, siteUrl = defaultSiteUrl() }) {
  const attempts = [
    { requestDepth: MAX_DEPTH, responseDepth: MAX_DEPTH, examples: ALL_EXAMPLES },
    { requestDepth: MAX_DEPTH, responseDepth: MAX_DEPTH, examples: ONE_EXAMPLE_EACH },
    { requestDepth: MAX_DEPTH, responseDepth: MAX_DEPTH, examples: REQUEST_EXAMPLE_ONLY },
  ];
  for (let d = MAX_DEPTH - 1; d >= 1; d--) {
    attempts.push({ requestDepth: MAX_DEPTH, responseDepth: d, examples: REQUEST_EXAMPLE_ONLY });
  }
  for (let d = MAX_DEPTH - 1; d >= 1; d--) attempts.push({ requestDepth: d, responseDepth: 1, examples: REQUEST_EXAMPLE_ONLY });
  let out;
  for (const a of attempts) {
    out = build(entry, pageUrl, { ...a, siteUrl });
    if (out.length < SIZE_BUDGET) return out;
  }
  console.warn(`${entry.method} ${entry.path}: ${out.length} chars, still over ${SIZE_BUDGET} after the size guard`);
  return out;
}

module.exports = { renderOperationMarkdown, MAX_CHARS, SIZE_BUDGET, _build: build };
