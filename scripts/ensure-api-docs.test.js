const test = require("node:test");
const assert = require("node:assert");
const { dirsMissingApiDocs, OUTPUT_DIRS } = require("./ensure-api-docs");

const [sdk, wc] = OUTPUT_DIRS;

test("generates when an output dir has no generated overview page", () => {
  // A fresh clone: only the tracked files are there.
  assert.deepStrictEqual(
    dirsMissingApiDocs({ [sdk]: ["_category_.json"], [wc]: ["_category_.json", "examples"] }),
    [sdk, wc],
  );
  assert.deepStrictEqual(
    dirsMissingApiDocs({ [sdk]: ["_category_.json", "absmartly-collector-api.info.mdx"], [wc]: null }),
    [wc],
  );
});

test("skips when both output dirs have their generated pages", () => {
  assert.deepStrictEqual(
    dirsMissingApiDocs({
      [sdk]: ["_category_.json", "absmartly-collector-api.info.mdx", "context-get.api.mdx"],
      [wc]: ["_category_.json", "absmartly-web-console-api.info.mdx", "sidebar.ts"],
    }),
    [],
  );
});
