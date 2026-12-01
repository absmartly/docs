// Shared OpenAPI loader: indexes every operation of both API specs so the
// agent Markdown generators can look operations up by "METHOD /path".

const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const { siteUrl: defaultSiteUrl } = require("../../site-url");

// Every OpenAPI path-item method; docusaurus-plugin-openapi-docs generates a page for each.
const METHODS = ["get", "put", "post", "delete", "patch", "head", "options", "trace"];

const SPECS = [
  {
    key: "collector",
    source: "api-spec.yaml",
    publishedPath: "/openapi/collector-api.yaml",
    docsDir: "/docs/APIs-and-SDKs/SDK-API",
  },
  {
    key: "webConsole",
    source: "node_modules/@absmartly/api-mocks/openapi/openapi.bundle.yaml",
    publishedPath: "/openapi/web-console-api.yaml",
    docsDir: "/docs/APIs-and-SDKs/Web-Console-API",
  },
];

function readSpec(siteDir, spec) {
  return yaml.load(fs.readFileSync(path.resolve(siteDir, spec.source), "utf8"));
}

function loadRawSpecsSync(siteDir) {
  return new Map(SPECS.map((spec) => [spec.key, readSpec(siteDir, spec)]));
}

function listOperations(rawSpecs) {
  const ops = [];
  for (const { key } of SPECS) {
    const doc = rawSpecs.get(key);
    for (const [p, item] of Object.entries((doc && doc.paths) || {})) {
      for (const m of METHODS) {
        const op = item[m];
        if (!op) continue;
        ops.push({
          specKey: key,
          method: m.toUpperCase(),
          path: p,
          operationId: op.operationId,
          summary: op.summary,
          description: op.description,
          op,
          pathParameters: Array.isArray(item.parameters) ? item.parameters : [],
        });
      }
    }
  }
  return ops;
}

// The dereferenced result may contain object cycles (circular refs).
async function loadDereferencedSpecs(siteDir) {
  const { dereference } = await import("@apidevtools/json-schema-ref-parser");
  const specs = new Map();
  for (const spec of SPECS) {
    specs.set(
      spec.key,
      await dereference(readSpec(siteDir, spec), { dereference: { circular: true } }),
    );
  }
  return specs;
}

function buildOperationIndex(derefSpecs, siteUrl = defaultSiteUrl()) {
  const index = new Map();
  for (const o of listOperations(derefSpecs)) {
    const key = `${o.method} ${o.path}`;
    if (index.has(key)) throw new Error(`Duplicate operation ${key}`);
    const spec = SPECS.find((s) => s.key === o.specKey);
    index.set(key, {
      ...o,
      publishedUrl: `${siteUrl}${spec.publishedPath}`,
      pageUrl: undefined,
      title: undefined,
    });
  }
  return index;
}

let loadedIndex = null;
// Operation keys whose page content rehype-api-markdown replaced since the index was set.
let replacedEndpoints = new Set();

function setLoadedIndex(index) {
  loadedIndex = index;
  replacedEndpoints = new Set();
}

function getLoadedIndex() {
  if (!loadedIndex) throw new Error("API spec index not loaded");
  return loadedIndex;
}

function recordReplacedEndpoint(key) {
  replacedEndpoints.add(key);
}

// Every operation has a page, so every one must have been replaced. Fewer means
// the theme's endpoint markup changed and pages shipped as sparse Markdown.
function assertAllEndpointsReplaced() {
  const index = getLoadedIndex();
  if (replacedEndpoints.size >= index.size) return;
  const missing = [...index.keys()].filter((k) => !replacedEndpoints.has(k));
  throw new Error(
    `Only ${replacedEndpoints.size} of ${index.size} API endpoint pages got the spec-derived Markdown ` +
      `(is the openapi__method-endpoint markup unchanged?). Missing: ${missing.slice(0, 5).join(", ")}` +
      (missing.length > 5 ? ", …" : ""),
  );
}

function normaliseEndpointPath(displayPath) {
  return displayPath.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, "{$1}");
}

function attachPageUrls(index, siteDir, siteUrl = defaultSiteUrl()) {
  for (const spec of SPECS) {
    const dir = path.join(siteDir, spec.docsDir);
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".api.mdx")) continue;
      const text = fs.readFileSync(path.join(dir, file), "utf8");
      const id = (text.match(/^id:\s*["']?([^"'\n]+?)["']?\s*$/m) || [])[1];
      const method = (text.match(/method=\{"([a-z]+)"\}/) || [])[1];
      const p = (text.match(/path=\{"([^"]+)"\}/) || [])[1];
      if (!id || !method || !p) continue;
      const entry = index.get(`${method.toUpperCase()} ${p}`);
      if (entry && entry.specKey === spec.key) {
        entry.pageUrl = `${siteUrl}${spec.docsDir}/${id}`;
      }
    }
  }
  for (const [key, entry] of index) {
    if (!entry.pageUrl) throw new Error(`No generated API page for ${key}`);
  }
}

module.exports = {
  SPECS,
  loadRawSpecsSync,
  listOperations,
  loadDereferencedSpecs,
  buildOperationIndex,
  setLoadedIndex,
  getLoadedIndex,
  recordReplacedEndpoint,
  assertAllEndpointsReplaced,
  normaliseEndpointPath,
  attachPageUrls,
};
