const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { lowercaseInfoPath, lowercaseApiInfoPaths } = require("./lowercase-api-info-paths");
const { OUTPUT_DIRS } = require("./ensure-api-docs");

const root = path.resolve(__dirname, "..");
const page = (infoPath) =>
  `---\nid: archive-goal\ntitle: "Goal archive"\ninfo_path: ${infoPath}\ncustom_edit_url: null\n---\n\nBody with docs/APIs-and-SDKs in it.\n`;

test("lowercaseInfoPath lowercases only the info_path value", () => {
  assert.strictEqual(
    lowercaseInfoPath(page("docs/APIs-and-SDKs/Web-Console-API/absmartly-web-console-api")),
    page("docs/apis-and-sdks/web-console-api/absmartly-web-console-api"),
  );
  const noInfoPath = "---\nid: x\n---\n\nText\n";
  assert.strictEqual(lowercaseInfoPath(noInfoPath), noInfoPath);
});

test("lowercaseApiInfoPaths rewrites .mdx files in place and is idempotent", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "info-path-"));
  try {
    fs.writeFileSync(path.join(dir, "a.api.mdx"), page("docs/APIs-and-SDKs/SDK-API/absmartly-collector-api"));
    fs.writeFileSync(path.join(dir, "notes.txt"), page("docs/Keep/Case"));
    assert.strictEqual(lowercaseApiInfoPaths([dir, path.join(dir, "missing")]), 1);
    assert.match(fs.readFileSync(path.join(dir, "a.api.mdx"), "utf8"), /^info_path: docs\/apis-and-sdks\/sdk-api\/absmartly-collector-api$/m);
    assert.match(fs.readFileSync(path.join(dir, "notes.txt"), "utf8"), /info_path: docs\/Keep\/Case/);
    assert.strictEqual(lowercaseApiInfoPaths([dir]), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The API explorer renders info_path as a client-side link the build's link checks never see.
test("no generated .api.mdx has an info_path with uppercase letters", (t) => {
  const pages = OUTPUT_DIRS.flatMap((d) => {
    const abs = path.join(root, d);
    return fs.existsSync(abs) ? fs.readdirSync(abs).filter((f) => f.endsWith(".api.mdx")).map((f) => path.join(abs, f)) : [];
  });
  if (pages.length === 0) return t.skip("generated API pages absent: run yarn gen:api");
  const bad = pages
    .map((f) => [path.relative(root, f), (fs.readFileSync(f, "utf8").match(/^info_path:\s*(.*)$/m) || [])[1]])
    .filter(([, value]) => value === undefined || /[A-Z]/.test(value));
  assert.deepStrictEqual(bad.slice(0, 10), []);
});
