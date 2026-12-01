const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const si = require("./spec-index");
const { buildTitleMap } = require("./api-titles");
const { renderOperationMarkdown, MAX_CHARS } = require("./render-operation");
const { pointerLine } = require("../pointer");

const siteDir = path.resolve(__dirname, "../../..");
let cached;
async function load() {
  if (!cached) {
    const index = si.buildOperationIndex(await si.loadDereferencedSpecs(siteDir));
    const titles = buildTitleMap(si.listOperations(si.loadRawSpecsSync(siteDir)));
    for (const [k, e] of index) {
      e.title = titles.get(k).title;
      e.pageUrl = `https://docs.absmartly.com/docs/test/${e.operationId}`;
    }
    cached = index;
  }
  return cached;
}
const render = (e) => renderOperationMarkdown(e, { pageUrl: e.pageUrl });
// An empty section is a heading directly followed by a heading of the same or higher level.
const noEmptySections = (md) => {
  const re = /^(#+) .*\n\n(#+) /gm;
  let m;
  while ((m = re.exec(md))) assert.ok(m[2].length > m[1].length, `empty section: ${m[0]}`);
};

const SITE = "https://docs.absmartly.com";

test("pointerLine wording", () => {
  assert.strictEqual(
    pointerLine(`${SITE}/docs/x`, SITE),
    "> For AI agents: this page is available as Markdown at https://docs.absmartly.com/docs/x.md. The full documentation index is at https://docs.absmartly.com/llms.txt.",
  );
});

test("archive goal page", async () => {
  const e = (await load()).get("PUT /goals/{goalId}/archive");
  const md = render(e);
  assert.ok(md.startsWith(pointerLine(e.pageUrl, SITE)));
  assert.ok(md.includes("# Archive goal"));
  assert.ok(md.includes("`PUT /goals/{goalId}/archive`"));
  assert.match(md, /## Path parameters[\s\S]*\| `goalId` \|/);
  assert.ok(md.includes("Api-Key"));
  // Internal links in agent Markdown use the .md form, like every other page.
  assert.ok(md.includes("(https://docs.absmartly.com/docs/APIs-and-SDKs/overview.md#platform-api)"));
  assert.ok(md.includes("(https://docs.absmartly.com/docs/APIs-and-SDKs/Federated-Authentication/federated-oidc-tokens.md)"));
  assert.ok(!/absmartly\.com\/docs\/[^)\s]*\/[#)]/.test(md), "HTML-form docs link in agent Markdown");
  assert.ok(md.includes("operationId `ArchiveGoal`"));
  assert.ok(md.includes("Base URL: "));
  noEmptySections(md);
});

test("links use the given site URL", async () => {
  const site = "https://preview.example";
  const e = {
    ...(await load()).get("PUT /goals/{goalId}/archive"),
    pageUrl: `${site}/docs/x`,
    publishedUrl: `${site}/openapi/web-console-api.yaml`,
  };
  const md = renderOperationMarkdown(e, { pageUrl: e.pageUrl, siteUrl: site });
  assert.ok(md.startsWith(pointerLine(e.pageUrl, site)));
  assert.ok(md.includes(`(${site}/docs/APIs-and-SDKs/overview.md#platform-api)`));
  assert.ok(md.includes(`(${site}/docs/APIs-and-SDKs/Federated-Authentication/federated-oidc-tokens.md)`));
  assert.ok(!md.includes("docs.absmartly.com"), md.slice(0, 600));
});

test("create experiment page", async () => {
  const md = render((await load()).get("POST /experiments"));
  assert.ok(md.includes("## Request body"));
  assert.ok(md.includes("unit_type_id"));
  const m = md.match(/### Example request body[^\n]*\n\n```json\n([\s\S]*?)\n```/);
  assert.ok(m);
  JSON.parse(m[1]);
});

test("collector context create", async () => {
  const md = render((await load()).get("POST /context"));
  assert.ok(md.includes("X-API-Key"));
  assert.ok(md.includes("(generated from the schema)"));
});

test("sparse operations have no empty sections", async () => {
  const idx = await load();
  for (const k of ["GET /healthy", "DELETE /events/unit_data"]) {
    const e = idx.get(k);
    assert.ok(e, k);
    const md = render(e);
    noEmptySections(md);
    assert.doesNotMatch(md, /\n## [^\n]*\n*$/);
  }
});

test("every operation renders under the cap without :::", async () => {
  const idx = await load();
  for (const [k, e] of idx) {
    const md = render(e);
    assert.ok(md.length <= MAX_CHARS, `${k} is ${md.length}`);
    assert.ok(!md.includes(":::"), k);
    noEmptySections(md);
  }
});

test("every {placeholder} in every path has a parameter row", async () => {
  const idx = await load();
  for (const [k, e] of idx) {
    const md = render(e);
    for (const [, name] of e.path.matchAll(/\{([^}]+)\}/g)) {
      assert.ok(md.includes(`| \`${name}\` |`), `${k} is missing a row for ${name}`);
    }
  }
});

test("operation-level parameters override path-level ones", () => {
  const entry = {
    specKey: "webConsole",
    method: "GET",
    path: "/a/{id}",
    operationId: "x",
    title: "X",
    publishedUrl: "u",
    pathParameters: [
      { name: "id", in: "path", required: true, schema: { type: "integer" }, description: "path-level" },
      { name: "q", in: "query", schema: { type: "string" }, description: "inherited" },
    ],
    op: {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" }, description: "op-level" }],
      responses: {},
    },
  };
  const md = renderOperationMarkdown(entry, { pageUrl: "https://x/y" });
  assert.ok(md.includes("op-level"));
  assert.ok(!md.includes("path-level"));
  assert.ok(md.includes("| `q` |"));
});

test("enum values escape pipes", () => {
  const entry = {
    specKey: "collector",
    method: "GET",
    path: "/a",
    operationId: "x",
    title: "X",
    publishedUrl: "u",
    op: { parameters: [{ name: "q", in: "query", schema: { type: "string", enum: ["a|b"] } }], responses: {} },
  };
  assert.ok(renderOperationMarkdown(entry, { pageUrl: "https://x/y" }).includes("`a\\|b`"));
});

test("param descriptions and enum lists are separate sentences", () => {
  const entry = {
    specKey: "collector",
    method: "GET",
    path: "/a",
    operationId: "x",
    title: "X",
    publishedUrl: "u",
    op: {
      parameters: [
        { name: "q", in: "query", description: "Filter by sample ratio mismatch", schema: { type: "integer", enum: [0, 1] } },
        { name: "r", in: "query", description: "Ends in a stop.", schema: { type: "string", enum: ["a"] } },
        { name: "s", in: "query", schema: { type: "string", enum: ["b"] } },
      ],
      responses: {},
    },
  };
  const md = renderOperationMarkdown(entry, { pageUrl: "https://x/y" });
  assert.ok(md.includes("| Filter by sample ratio mismatch. One of: `0`, `1`. |"), md);
  assert.ok(md.includes("| Ends in a stop. One of: `a`. |"));
  assert.ok(md.includes("| One of: `b`. |"));
});
