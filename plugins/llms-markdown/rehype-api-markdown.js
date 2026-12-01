// API reference pages render their schemas client-side, so the built HTML has
// only the endpoint. This replaces such a page's content with the reference
// generated from the OpenAPI spec (as hast, so the llms-txt pipeline turns it
// back into Markdown). Pages without an endpoint pass through untouched.

const { getLoadedIndex, normaliseEndpointPath, recordReplacedEndpoint } = require("./api/spec-index");
const { renderOperationMarkdown } = require("./api/render-operation");
const { siteUrl: defaultSiteUrl } = require("../site-url");

const isEl = (node) => node && node.type === "element";
const hasClass = (node, name) => {
  const c = node.properties && node.properties.className;
  return (Array.isArray(c) ? c : typeof c === "string" ? c.split(/\s+/) : []).includes(name);
};

function find(node, pred) {
  if (pred(node)) return node;
  for (const child of node.children || []) {
    const hit = find(child, pred);
    if (hit) return hit;
  }
  return null;
}

function toText(node) {
  if (node.type === "text") return node.value;
  return (node.children || []).map(toText).join("");
}

// ESM-only packages; require() of ESM works on Node >= 22.12.
function markdownToHast(markdown) {
  const { fromMarkdown } = require("mdast-util-from-markdown");
  const { gfm } = require("micromark-extension-gfm");
  const { gfmFromMarkdown } = require("mdast-util-gfm");
  const { toHast } = require("mdast-util-to-hast");
  const mdast = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  return toHast(mdast);
}

function endpointOf(tree) {
  const pre = find(tree, (n) => isEl(n) && n.tagName === "pre" && hasClass(n, "openapi__method-endpoint"));
  if (!pre) return null;
  const badge = find(pre, (n) => isEl(n) && hasClass(n, "badge"));
  const pathEl = find(pre, (n) => isEl(n) && hasClass(n, "openapi__method-endpoint-path"));
  if (!badge || !pathEl) throw new Error("Malformed openapi__method-endpoint element");
  return {
    method: toText(badge).trim().toUpperCase(),
    path: normaliseEndpointPath(toText(pathEl).trim()),
  };
}

// Options: `siteUrl` (the config's `url`; defaults to plugins/site-url.js).
module.exports = function rehypeApiMarkdown(options = {}) {
  const siteUrl = options.siteUrl || defaultSiteUrl();
  return (tree) => {
    const endpoint = endpointOf(tree);
    if (!endpoint) return;
    const key = `${endpoint.method} ${endpoint.path}`;
    const entry = getLoadedIndex().get(key);
    if (!entry) throw new Error(`No OpenAPI operation for ${endpoint.method} ${endpoint.path}`);
    const hast = markdownToHast(renderOperationMarkdown(entry, { pageUrl: entry.pageUrl, siteUrl }));
    tree.children = hast.type === "root" ? hast.children : [hast];
    recordReplacedEndpoint(key);
  };
};
