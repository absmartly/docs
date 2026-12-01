const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const si = require("./spec-index");

const siteDir = path.resolve(__dirname, "../../..");

test("listOperations covers both real specs without duplicates", () => {
  const ops = si.listOperations(si.loadRawSpecsSync(siteDir));
  const web = ops.filter((o) => o.specKey === "webConsole");
  const collector = ops.filter((o) => o.specKey === "collector");
  assert.ok(web.length > 0);
  assert.ok(collector.length > 0);
  // One page per operation, including the HEAD /files/... operation.
  assert.strictEqual(web.length, 278);
  assert.ok(web.some((o) => o.method === "HEAD" && o.path === "/files/{usage}/{id}/{action}/{filename}"));
  assert.strictEqual(collector.length, 6);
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

test("attachPageUrls sets page URLs from generated pages", async () => {
  const index = si.buildOperationIndex(await si.loadDereferencedSpecs(siteDir));
  si.attachPageUrls(index, siteDir);
  assert.strictEqual(
    index.get("PUT /goals/{goalId}/archive").pageUrl,
    "https://docs.absmartly.com/docs/APIs-and-SDKs/Web-Console-API/archive-goal",
  );
  for (const e of index.values()) assert.ok(e.pageUrl, e.operationId);
});
