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

test("buildOperationIndex keys archiveGoal and dereferences", async () => {
  const index = si.buildOperationIndex(await si.loadDereferencedSpecs(siteDir));
  const entry = index.get("PUT /goals/{goalId}/archive");
  assert.ok(entry);
  assert.strictEqual(entry.operationId, "ArchiveGoal");
  assert.strictEqual(entry.specKey, "webConsole");
  assert.ok(entry.publishedUrl.endsWith("web-console-api.yaml"));
  assert.strictEqual(entry.title, undefined);
  assert.ok(!JSON.stringify(entry.op.parameters || []).includes('"$ref"'));
});

test("duplicate method+path across specs throws", () => {
  const op = { operationId: "x", summary: "s" };
  const spec = () => ({ paths: { "/a": { get: op } } });
  const specs = new Map([
    ["collector", spec()],
    ["webConsole", spec()],
  ]);
  assert.throws(() => si.buildOperationIndex(specs), /Duplicate operation/);
});

test("entries carry path-item parameters", async () => {
  const index = si.buildOperationIndex(await si.loadDereferencedSpecs(siteDir));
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

test("getLoadedIndex throws until set", () => {
  assert.throws(() => si.getLoadedIndex(), /API spec index not loaded/);
  const idx = new Map();
  si.setLoadedIndex(idx);
  assert.strictEqual(si.getLoadedIndex(), idx);
});

test("assertAllEndpointsReplaced counts distinct replaced operations and resets with the index", () => {
  si.setLoadedIndex(new Map([["GET /a", {}], ["GET /b", {}]]));
  assert.throws(() => si.assertAllEndpointsReplaced(), /0 of 2/);
  si.recordReplacedEndpoint("GET /a");
  si.recordReplacedEndpoint("GET /a");
  assert.throws(() => si.assertAllEndpointsReplaced(), /1 of 2[\s\S]*GET \/b/);
  si.recordReplacedEndpoint("GET /b");
  si.assertAllEndpointsReplaced();
  si.setLoadedIndex(new Map([["GET /a", {}]]));
  assert.throws(() => si.assertAllEndpointsReplaced(), /0 of 1/);
});

// Generated API pages (docs/…/*.api.mdx) are gitignored; `yarn gen:api` creates them.
function generatedPagesPresent() {
  return si.SPECS.every((spec) => {
    const dir = path.join(siteDir, spec.docsDir);
    return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith(".api.mdx"));
  });
}

test("attachPageUrls sets page URLs from generated pages", async (t) => {
  if (!generatedPagesPresent()) return t.skip("generated API pages absent: run yarn gen:api");
  const index = si.buildOperationIndex(await si.loadDereferencedSpecs(siteDir));
  si.attachPageUrls(index, siteDir);
  assert.strictEqual(
    index.get("PUT /goals/{goalId}/archive").pageUrl,
    "https://docs.absmartly.com/docs/APIs-and-SDKs/Web-Console-API/archive-goal",
  );
  for (const e of index.values()) assert.ok(e.pageUrl, e.operationId);
});

test("buildOperationIndex and attachPageUrls use the given site URL", async (t) => {
  if (!generatedPagesPresent()) return t.skip("generated API pages absent: run yarn gen:api");
  const site = "https://preview.example";
  const index = si.buildOperationIndex(await si.loadDereferencedSpecs(siteDir), site);
  si.attachPageUrls(index, siteDir, site);
  const entry = index.get("PUT /goals/{goalId}/archive");
  assert.strictEqual(entry.publishedUrl, `${site}/openapi/web-console-api.yaml`);
  assert.strictEqual(entry.pageUrl, `${site}/docs/APIs-and-SDKs/Web-Console-API/archive-goal`);
});
