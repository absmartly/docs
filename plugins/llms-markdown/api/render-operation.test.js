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

test("pointerLine wording", () => {
  assert.strictEqual(
    pointerLine("https://docs.absmartly.com/docs/x"),
    "> For AI agents: this page is available as Markdown at https://docs.absmartly.com/docs/x.md. The full documentation index is at https://docs.absmartly.com/llms.txt.",
  );
});

test("archive goal page", async () => {
  const e = (await load()).get("PUT /goals/{goalId}/archive");
  const md = render(e);
  assert.ok(md.startsWith(pointerLine(e.pageUrl)));
  assert.ok(md.includes("# Archive goal"));
  assert.ok(md.includes("`PUT /goals/{goalId}/archive`"));
  assert.match(md, /## Path parameters[\s\S]*\| `goalId` \|/);
  assert.ok(md.includes("Api-Key"));
  assert.ok(md.includes("operationId `ArchiveGoal`"));
  assert.ok(md.includes("Base URL: "));
  noEmptySections(md);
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
