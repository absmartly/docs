const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const si = require("./spec-index");
const { renderOperationMarkdown, MAX_CHARS, SIZE_BUDGET } = require("./render-operation");
const { pointerLine } = require("../pointer");

const siteDir = path.resolve(__dirname, "../../..");
let cached;
async function load() {
  if (!cached) {
    const specs = await si.loadDereferencedSpecs(siteDir);
    const pages = new Map(si.listOperations(specs).map((o) => [`${o.method} ${o.path}`, `/docs/test/${o.operationId}`]));
    cached = si.buildOperationIndex(specs, pages, "https://docs.absmartly.com");
  }
  return cached;
}
const render = (e) => renderOperationMarkdown(e, { pageUrl: e.pageUrl, siteUrl: SITE });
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
  assert.ok(md.includes("# Goal archive"));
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
    assert.ok(md.length < SIZE_BUDGET, `${k} is ${md.length}`);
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
  const md = renderOperationMarkdown(entry, { pageUrl: "https://x/y", siteUrl: SITE });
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
  assert.ok(renderOperationMarkdown(entry, { pageUrl: "https://x/y", siteUrl: SITE }).includes("`a\\|b`"));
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
  const md = renderOperationMarkdown(entry, { pageUrl: "https://x/y", siteUrl: SITE });
  assert.ok(md.includes("| Filter by sample ratio mismatch. One of: `0`, `1`. |"), md);
  assert.ok(md.includes("| Ends in a stop. One of: `a`. |"));
  assert.ok(md.includes("| One of: `b`. |"));
});

const fixture = (specKey, op) => ({
  specKey,
  method: "PUT",
  path: "/a",
  operationId: "x",
  title: "X",
  publishedUrl: "https://docs.absmartly.com/openapi/x.yaml",
  op: { responses: {}, ...op },
});

test("the base URL depends on the spec", () => {
  const wc = renderOperationMarkdown(fixture("webConsole", {}), { pageUrl: "https://x/y", siteUrl: SITE });
  const collector = renderOperationMarkdown(fixture("collector", {}), { pageUrl: "https://x/y", siteUrl: SITE });
  assert.ok(wc.includes("`https://<your-subdomain>.absmartly.com/v1`"), wc);
  assert.ok(!wc.includes("absmartly.io"));
  assert.ok(collector.includes("`https://<your-subdomain>.absmartly.io/v1`"), collector);
});

const okSchema = {
  anyOf: [
    { type: "object", required: ["ok"], properties: { ok: { const: true }, id: { type: "integer" } } },
    { type: "object", required: ["ok"], properties: { ok: { const: false }, errors: { type: "array", items: { type: "string" } } } },
  ],
};
const okResponses = (examples) => ({
  responses: { 200: { description: "OK", content: { "application/json": { schema: okSchema, examples } } } },
});

test("every named response example is rendered with its summary or key", () => {
  const md = renderOperationMarkdown(
    fixture(
      "webConsole",
      okResponses({
        failed: { value: { ok: false, errors: ["Internal Server Error"] } },
        succeeded: { summary: "Success", value: { ok: true, id: 7 } },
      }),
    ),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(md.includes("Example: `failed`"), md);
  assert.ok(md.includes("Example: Success"), md);
  assert.ok(md.includes('"Internal Server Error"'));
  assert.ok(md.includes('"id": 7'));
});

const NOT_OK = "This endpoint can return HTTP 200 with `ok: false` on failure; always check `ok`.";

test("endpoints whose 200 can carry ok: false say so", () => {
  const md = renderOperationMarkdown(fixture("webConsole", okResponses(undefined)), { pageUrl: "https://x/y", siteUrl: SITE });
  assert.ok(md.includes("This endpoint can return HTTP 200 with `ok: false` on failure; always check `ok`."), md);
  const plain = renderOperationMarkdown(
    fixture("webConsole", {
      responses: {
        200: { description: "OK", content: { "application/json": { schema: { type: "object", properties: { id: { type: "integer" } } } } } },
      },
    }),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(!plain.includes("ok: false"));
});

test("the size guard drops extra examples before the first one", () => {
  const big = { ok: false, errors: ["x".repeat(MAX_CHARS)] };
  const md = renderOperationMarkdown(
    fixture("webConsole", okResponses({ first: { value: { ok: true, id: 1 } }, second: { value: big } })),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(md.includes('"id": 1'), md.slice(0, 2000));
  assert.ok(!md.includes("xxxxxxxxxx"));
  assert.ok(md.length < SIZE_BUDGET);
});

const plainResponses = (examples) => ({
  responses: {
    200: {
      description: "OK",
      content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" } } }, examples } },
    },
  },
});

test("an ok: false 200 example triggers the note even when the schema does not model it", () => {
  const md = renderOperationMarkdown(
    fixture("webConsole", plainResponses({ failed: { value: { ok: false, errors: ["nope"] } } })),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(md.includes(NOT_OK), md);
});

test("the example-driven note survives the size guard dropping every response example", () => {
  const huge = "x".repeat(MAX_CHARS);
  const md = renderOperationMarkdown(
    fixture("webConsole", plainResponses({ failed: { value: { ok: false, errors: [huge] } } })),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(!md.includes("xxxxxxxxxx"));
  assert.ok(md.includes(NOT_OK), md.slice(0, 2000));
});

test("with only one example per response the size guard keeps a success example", () => {
  const md = renderOperationMarkdown(
    fixture(
      "webConsole",
      okResponses({
        failed: { value: { ok: false, errors: ["first error"] } },
        succeeded: { value: { ok: true, id: 1 } },
        huge: { value: { ok: false, errors: ["x".repeat(MAX_CHARS)] } },
      }),
    ),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(md.includes('"id": 1'), md.slice(0, 2000));
  assert.ok(!md.includes("first error"));
  assert.ok(!md.includes("xxxxxxxxxx"));
});

test("example captions keep pipes unescaped", () => {
  const md = renderOperationMarkdown(
    fixture("webConsole", okResponses({ a: { summary: "on | off", value: { ok: true, id: 1 } } })),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(md.includes("Example: on | off"), md);
});

test("real endpoints that return ok: false in a 200 carry the note", async () => {
  const idx = await load();
  for (const k of [
    "PUT /experiment_custom_sections/order",
    "POST /experiments/{experimentId}/activity/{commentId}/reply",
    "POST /experiments",
  ]) {
    assert.ok(idx.get(k), k);
    assert.ok(render(idx.get(k)).includes(NOT_OK), k);
  }
});

test("type arrays read 'a or b' in parameter tables", () => {
  const md = renderOperationMarkdown(
    fixture("collector", { parameters: [{ name: "q", in: "query", schema: { type: ["integer", "string"] } }] }),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(md.includes("| `q` | integer or string | no |"), md);
});

test("the full-on page shows the success example and the ok discriminator", async () => {
  const md = render((await load()).get("PUT /experiments/{experimentId}/full_on"));
  assert.ok(md.includes("`https://<your-subdomain>.absmartly.com/v1`"));
  assert.ok(md.includes("### Example request body\n"), md);
  const labels = md.split("\n").filter((l) => l.startsWith("Example: "));
  assert.strictEqual(labels[0], "Example: Success");
  assert.ok(labels.slice(1).length >= 1 && labels.slice(1).every((l) => l.startsWith("Example: Error: ")), labels.join("\n"));
  assert.match(md, /"ok": true/);
  assert.match(md, /"ok": false/);
  assert.ok(md.includes("Option 1 (`ok: true`)"));
  assert.ok(md.includes("Always `false`."));
});

test("admonitions in the description become labelled blockquotes", () => {
  const md = renderOperationMarkdown(
    fixture("webConsole", {
      description: "**Required**: x\n\n:::caution\nFirst line.\n\nSecond line.\n:::\n\n:::note Heads up\nA note.\n:::",
    }),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(md.includes("**Required**: x\n\n> **Caution:** First line.\n>\n> Second line.\n\n> **Note:** A note."), md);
  assert.ok(!md.includes(":::"));
});

test("an admonition in a parameter description keeps its label", () => {
  const md = renderOperationMarkdown(
    fixture("webConsole", {
      parameters: [{ name: "force", in: "query", schema: { type: "boolean" }, description: ":::caution\nDeletes rows.\n:::" }],
    }),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(md.includes("| `force` | boolean | no | **Caution:** Deletes rows. |"), md);
});

test("the size guard shrinks the response before the request", () => {
  const deep = (n) =>
    n ? { type: "object", properties: { [`level${n}`]: deep(n - 1) } } : { type: "string", description: "deepleaf" };
  const inner = Object.fromEntries(
    Array.from({ length: 5 }, (_, i) => [`f${i}`, { type: "string", description: "d".repeat(100) }]),
  );
  const wide = {
    type: "object",
    properties: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`p${i}`, { type: "object", properties: inner }])),
  };
  const md = renderOperationMarkdown(
    fixture("webConsole", {
      requestBody: { content: { "application/json": { schema: deep(4), example: { level4: {} } } } },
      responses: { 200: { description: "OK", content: { "application/json": { schema: wide } } } },
    }),
    { pageUrl: "https://x/y", siteUrl: SITE },
  );
  assert.ok(md.length < SIZE_BUDGET, `${md.length}`);
  assert.ok(md.includes("deepleaf"), md.slice(0, 1500));
  assert.ok(md.includes("`p299`"));
});

test("real pages: root shapes, maps, cautions, request depth and back-references", async () => {
  const idx = await load();
  const summary = render(idx.get("GET /metrics/{metricId}/usage/summary"));
  assert.ok(summary.includes("Aggregate usage totals and breakdowns for the metric.\n\nJSON object (free-form)."), summary);
  assert.ok(!summary.includes("No response body"));
  const alerts = render(idx.get("GET /platform_alerts"));
  assert.match(alerts, /Array of:\n\n- `id`[\s\S]*- `message`/);
  const goal = render(idx.get("PUT /goals/{goalId}"));
  assert.match(goal, /^> \*\*Caution:\*\* Regular fields provided/m);
  assert.match(goal, /^> However, if relationship fields .*ALL existing related records will be DELETED/m);
  const create = render(idx.get("POST /experiments"));
  const request = create.split("\n## Responses\n")[0];
  assert.ok(!request.includes("nested fields omitted"), "request fields dropped on POST /experiments");
  assert.match(
    request,
    /- `custom_section_field_values` \(map of object, required\)\n {2}- `<key>` \(object\)\. Key pattern: `\^\[0-9\]\+\$`\.\n {4}- `experiment_id`/,
  );
  const fullOn = render(idx.get("PUT /experiments/{experimentId}/full_on"));
  assert.ok(!fullOn.includes("(option"), "option numbers in back-references");
  assert.match(fullOn, /`seed` \(integer or string\)/);
});

test("renderOperationMarkdown requires a site URL", () => {
  assert.throws(() => renderOperationMarkdown(fixture("collector", {}), { pageUrl: "https://x/y" }), /siteUrl/);
});
