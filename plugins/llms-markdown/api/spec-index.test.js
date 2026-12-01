const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const si = require("./spec-index");

const siteDir = path.resolve(__dirname, "../../..");

test("listOperations covers both real specs without duplicates", () => {
  const ops = si.listOperations(si.loadRawSpecsSync(siteDir));
  const web = ops.filter((o) => o.specKey === "webConsole");
  const collector = ops.filter((o) => o.specKey === "collector");
  // Sanity bounds rather than exact counts, so api-mocks upgrades don't break the test.
  assert.ok(web.length >= 250, `${web.length} Web Console operations`);
  assert.ok(web.some((o) => o.method === "HEAD" && o.path === "/files/{usage}/{id}/{action}/{filename}"));
  assert.ok(collector.length >= 5, `${collector.length} Collector operations`);
  const keys = ops.map((o) => `${o.method} ${o.path}`);
  assert.strictEqual(new Set(keys).size, keys.length);
  for (const o of ops) assert.match(o.method, /^(GET|PUT|POST|DELETE|PATCH|HEAD|OPTIONS|TRACE)$/);
});

const keyOf = (o) => `${o.method} ${o.path}`;
const pagesFor = (specs) =>
  new Map(si.listOperations(specs).map((o) => [keyOf(o), `/docs/test/${o.operationId}`]));
const titlesFor = (specs) => new Map(si.listOperations(specs).map((o) => [keyOf(o), { title: `Title ${o.operationId}` }]));
const indexFor = (specs, siteUrl) => si.buildOperationIndex(specs, pagesFor(specs), titlesFor(specs), siteUrl);

test("buildOperationIndex builds complete, dereferenced entries", async () => {
  const index = indexFor(await si.loadDereferencedSpecs(siteDir));
  const entry = index.get("PUT /goals/{goalId}/archive");
  assert.strictEqual(entry.operationId, "ArchiveGoal");
  assert.strictEqual(entry.specKey, "webConsole");
  assert.strictEqual(entry.publishedUrl, "https://docs.absmartly.com/openapi/web-console-api.yaml");
  assert.strictEqual(entry.pageUrl, "https://docs.absmartly.com/docs/test/ArchiveGoal");
  assert.strictEqual(entry.title, "Title ArchiveGoal");
  assert.ok(!JSON.stringify(entry.op.parameters || []).includes('"$ref"'));
});

test("buildOperationIndex uses the given site URL", async () => {
  const entry = indexFor(await si.loadDereferencedSpecs(siteDir), "https://preview.example").get("PUT /goals/{goalId}/archive");
  assert.strictEqual(entry.publishedUrl, "https://preview.example/openapi/web-console-api.yaml");
  assert.strictEqual(entry.pageUrl, "https://preview.example/docs/test/ArchiveGoal");
});

const tinySpecs = (collectorPaths, webConsolePaths) =>
  new Map([
    ["collector", { paths: collectorPaths }],
    ["webConsole", { paths: webConsolePaths }],
  ]);
const op = { operationId: "x", summary: "s" };

test("duplicate method+path across specs throws", () => {
  const specs = tinySpecs({ "/a": { get: op } }, { "/a": { get: op } });
  assert.throws(() => indexFor(specs), /Duplicate operation/);
});

test("buildOperationIndex throws for an operation without a page or a title", () => {
  const specs = tinySpecs({}, { "/a": { get: op } });
  const titles = titlesFor(specs);
  assert.throws(() => si.buildOperationIndex(specs, new Map(), titles), /No generated API page for GET \/a/);
  assert.throws(() => si.buildOperationIndex(specs, pagesFor(specs), new Map()), /No title for GET \/a/);
});

test("entries carry path-item parameters", async () => {
  const index = indexFor(await si.loadDereferencedSpecs(siteDir));
  const entry = index.get("GET /experiments/{experimentId}");
  assert.ok(entry.pathParameters.some((p) => p.name === "experimentId" && p.in === "path"));
  assert.deepStrictEqual(index.get("GET /healthy").pathParameters, []);
});

test("normaliseEndpointPath converts colon params", () => {
  assert.strictEqual(
    si.normaliseEndpointPath("/goals/:goalId/archive"),
    "/goals/{goalId}/archive",
  );
});

test("assertAllEndpointsReplaced names the operations whose pages were not replaced", () => {
  const index = new Map([["GET /a", {}], ["GET /b", {}]]);
  assert.throws(() => si.assertAllEndpointsReplaced(index, new Set()), /0 of 2/);
  assert.throws(() => si.assertAllEndpointsReplaced(index, new Set(["GET /a"])), /1 of 2[\s\S]*GET \/b/);
  si.assertAllEndpointsReplaced(index, new Set(["GET /a", "GET /b"]));
});

// Generated API pages (docs/…/*.api.mdx) are gitignored; `yarn gen:api` creates them.
function generatedPagesPresent() {
  return si.SPECS.every((spec) => {
    const dir = path.join(siteDir, spec.docsDir);
    return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith(".api.mdx"));
  });
}

test("readApiPages finds a generated page for every operation", async (t) => {
  if (!generatedPagesPresent()) return t.skip("generated API pages absent: run yarn gen:api");
  const pages = si.readApiPages(siteDir);
  assert.strictEqual(pages.get("PUT /goals/{goalId}/archive"), "/docs/APIs-and-SDKs/Web-Console-API/archive-goal");
  for (const o of si.listOperations(si.loadRawSpecsSync(siteDir))) {
    const docsDir = si.SPECS.find((s) => s.key === o.specKey).docsDir;
    assert.ok(pages.get(keyOf(o))?.startsWith(`${docsDir}/`), keyOf(o));
  }
});
