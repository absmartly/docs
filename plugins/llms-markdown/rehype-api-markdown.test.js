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

const keyOf = (o) => `${o.method} ${o.path}`;
let fullIndex;
async function loadIndex() {
  if (!fullIndex) {
    const specs = await si.loadDereferencedSpecs(siteDir);
    const ops = si.listOperations(specs);
    const pages = new Map(ops.map((o) => [keyOf(o), `/docs/test/${o.operationId}`]));
    pages.set("PUT /goals/{goalId}/archive", "/docs/APIs-and-SDKs/Web-Console-API/archive-goal");
    const titles = new Map(ops.map((o) => [keyOf(o), { title: `Title ${o.operationId}` }]));
    titles.set("PUT /goals/{goalId}/archive", { title: "Archive goal" });
    fullIndex = si.buildOperationIndex(specs, pages, titles);
  }
  return fullIndex;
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

async function run(tree, onReplaced = () => {}) {
  rehypeApiMarkdown({ index: await loadIndex(), onReplaced })(tree);
  const { toHtml } = await import("hast-util-to-html");
  return toHtml(tree);
}

test("replaces an API page's content with the spec-derived reference", async () => {
  const html = await run(await contentRoot(endpointHtml("PUT", "/goals/:goalId/archive")));
  assert.match(html, /<td><code>goalId<\/code><\/td>/);
  assert.match(html, /<h1>Archive goal<\/h1>/);
  assert.match(html, /<blockquote>[\s\S]*For AI agents/);
  assert.ok(html.includes(`${PAGE_URL}.md`));
  assert.ok(!html.includes("client-side stub"));
  assert.ok(!html.includes("Old title"));
});

test("real built archive-goal page", async (t) => {
  if (!fs.existsSync(builtArchiveGoal)) return t.skip("build/ absent");
  const html = await run(await contentRoot(fs.readFileSync(builtArchiveGoal, "utf8")));
  assert.match(html, /<td><code>goalId<\/code><\/td>/);
  assert.match(html, /<h2>Responses<\/h2>/);
});

test("JSON code fences keep their language", async () => {
  const html = await run(await contentRoot(endpointHtml("POST", "/experiments")));
  assert.match(html, /<code class="language-json">/);
});

test("unknown endpoint throws naming method and path", async () => {
  const tree = await contentRoot(endpointHtml("GET", "/nope/:id"));
  await assert.rejects(run(tree), /No OpenAPI operation for GET \/nope\/\{id\}/);
});

test("reports each replaced endpoint", async () => {
  const replaced = [];
  await run(await contentRoot(endpointHtml("PUT", "/goals/:goalId/archive")), (key) => replaced.push(key));
  assert.deepStrictEqual(replaced, ["PUT /goals/{goalId}/archive"]);
});

test("pages without an endpoint pass through untouched", async () => {
  const tree = await contentRoot(
    `<div class="theme-doc-markdown"><h1>Web Console API</h1><p>Intro</p></div>`,
  );
  const before = JSON.stringify(tree);
  const replaced = [];
  await run(tree, (key) => replaced.push(key));
  assert.strictEqual(JSON.stringify(tree), before);
  assert.deepStrictEqual(replaced, []);
});
