const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const si = require("./spec-index");
const t = require("./api-titles");

const siteDir = path.resolve(__dirname, "../../..");

test("readableApiTitle passes through untagged summaries", () => {
  assert.strictEqual(
    t.readableApiTitle({
      operationId: "0100_070getExperimentAssetRoleUsers",
      summary: "List Asset Role Users for Experiment",
    }),
    "List Asset Role Users for Experiment",
  );
});

test("readableApiTitle humanises operationIds", () => {
  const h = (operationId) => t.readableApiTitle({ operationId, summary: "X [LIST]" });
  assert.strictEqual(h("0100_006restartExperiment"), "Restart experiment");
  assert.strictEqual(h("0200_030getApiKey"), "Get API key");
  assert.strictEqual(h("0100_076patchExperiment"), "Patch experiment");
  assert.strictEqual(h("ArchiveGoal"), "Archive goal");
  assert.strictEqual(
    h("048updateExperimentCustomSectionsOrder"),
    "Update experiment custom sections order",
  );
});

test("readableApiTitle falls back to summary when operationId has no word boundaries", () => {
  assert.strictEqual(
    t.readableApiTitle({ operationId: "createevents", summary: "Events [LIST]" }),
    "List events",
  );
});

test("buildTitleMap is unique and covers every real operation", () => {
  const ops = si.listOperations(si.loadRawSpecsSync(siteDir));
  const map = t.buildTitleMap(ops);
  assert.strictEqual(map.size, ops.length);
  const titles = [...map.values()].map((v) => v.title);
  assert.strictEqual(new Set(titles).size, titles.length);
  assert.deepStrictEqual(map.get("PUT /goals/{goalId}/archive"), {
    title: "Archive goal",
    sidebarLabel: "Goal [UPDATE]",
  });
});

test("buildTitleMap disambiguates duplicate titles", () => {
  const map = t.buildTitleMap([
    { method: "GET", path: "/a", operationId: "cancelExportHistory", summary: "A [GET]" },
    { method: "DELETE", path: "/b", operationId: "cancelExportHistory", summary: "B [DELETE]" },
  ]);
  assert.strictEqual(map.get("GET /a").title, "Cancel export history (GET /a)");
  assert.strictEqual(map.get("DELETE /b").title, "Cancel export history (DELETE /b)");
  assert.strictEqual(map.get("GET /a").sidebarLabel, "A [GET]");
});

test("titleForMdx reads method and path from generated mdx", () => {
  const map = t.buildTitleMap(si.listOperations(si.loadRawSpecsSync(siteDir)));
  const mdx = `---\nid: archive-goal\n---\n\n<MethodEndpoint\n  method={"put"}\n  path={"/goals/{goalId}/archive"}\n  context={"endpoint"}\n>\n`;
  assert.deepStrictEqual(t.titleForMdx(mdx, map), {
    title: "Archive goal",
    sidebarLabel: "Goal [UPDATE]",
  });
  assert.strictEqual(t.titleForMdx("no endpoint here", map), null);
  assert.strictEqual(t.titleForMdx(`method={"get"} path={"/nope"}`, map), null);
});
