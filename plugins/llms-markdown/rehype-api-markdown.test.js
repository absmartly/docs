const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const si = require("./api/spec-index");
const rehypeApiMarkdown = require("./rehype-api-markdown");

const siteDir = path.resolve(__dirname, "../..");
const builtArchiveGoal = path.join(
  siteDir,
  "build/docs/APIs-and-SDKs/Web-Console-API/archive-goal/index.html",
);
const PAGE_URL = "https://docs.absmartly.com/docs/APIs-and-SDKs/Web-Console-API/archive-goal";

const endpointHtml = (method, displayPath) =>
  `<div class="theme-doc-markdown markdown"><h1>Old title</h1>` +
  `<pre class="openapi__method-endpoint"><span class="badge badge--info">${method}</span> ` +
  `<h2 class="openapi__method-endpoint-path">${displayPath}</h2></pre><p>client-side stub</p></div>`;

let stubIndex;
async function loadStubIndex() {
  if (!stubIndex) {
    const full = si.buildOperationIndex(await si.loadDereferencedSpecs(siteDir));
    const entry = full.get("PUT /goals/{goalId}/archive");
    entry.title = "Archive goal";
    entry.pageUrl = PAGE_URL;
    stubIndex = new Map([["PUT /goals/{goalId}/archive", entry]]);
  }
  si.setLoadedIndex(stubIndex);
}

// Mirrors what the llms-txt plugin hands to rehype plugins: a root wrapping
// the first `.theme-doc-markdown` element.
async function contentRoot(html) {
  const { fromHtml } = await import("hast-util-from-html");
  const { select } = await import("hast-util-select");
  const doc = fromHtml(html);
  const el = select(".theme-doc-markdown", doc);
  assert.ok(el, "no .theme-doc-markdown element");
  return { type: "root", children: [el] };
}

async function run(tree) {
  rehypeApiMarkdown()(tree);
  const { toHtml } = await import("hast-util-to-html");
  return toHtml(tree);
}

test("replaces an API page's content with the spec-derived reference", async () => {
  await loadStubIndex();
  const html = await run(await contentRoot(endpointHtml("PUT", "/goals/:goalId/archive")));
  assert.match(html, /<td><code>goalId<\/code><\/td>/);
  assert.match(html, /<h1>Archive goal<\/h1>/);
  assert.match(html, /<blockquote>[\s\S]*For AI agents/);
  assert.ok(!html.includes("client-side stub"));
  assert.ok(!html.includes("Old title"));
});

test("real built archive-goal page", async (t) => {
  if (!fs.existsSync(builtArchiveGoal)) return t.skip("build/ absent");
  await loadStubIndex();
  const html = await run(await contentRoot(fs.readFileSync(builtArchiveGoal, "utf8")));
  assert.match(html, /<td><code>goalId<\/code><\/td>/);
  assert.match(html, /<h2>Responses<\/h2>/);
});

test("JSON code fences keep their language", async () => {
  const full = si.buildOperationIndex(await si.loadDereferencedSpecs(siteDir));
  const entry = full.get("POST /experiments");
  entry.title = "Create experiment";
  entry.pageUrl = "https://docs.absmartly.com/docs/x";
  si.setLoadedIndex(new Map([["POST /experiments", entry]]));
  const html = await run(await contentRoot(endpointHtml("POST", "/experiments")));
  assert.match(html, /<code class="language-json">/);
});

test("unknown endpoint throws naming method and path", async () => {
  await loadStubIndex();
  const tree = await contentRoot(endpointHtml("GET", "/nope/:id"));
  assert.throws(() => rehypeApiMarkdown()(tree), /No OpenAPI operation for GET \/nope\/\{id\}/);
});

test("records each replaced endpoint for the completeness check", async () => {
  await loadStubIndex();
  assert.throws(() => si.assertAllEndpointsReplaced(), /0 of 1/);
  rehypeApiMarkdown()(await contentRoot(endpointHtml("PUT", "/goals/:goalId/archive")));
  si.assertAllEndpointsReplaced();
});

test("pages without an endpoint pass through untouched", async () => {
  si.setLoadedIndex(new Map());
  const tree = await contentRoot(
    `<div class="theme-doc-markdown"><h1>Web Console API</h1><p>Intro</p></div>`,
  );
  const before = JSON.stringify(tree);
  rehypeApiMarkdown()(tree);
  assert.strictEqual(JSON.stringify(tree), before);
});
