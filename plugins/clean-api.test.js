// `yarn clean:api` must delete only the generated API docs, never the tracked
// _category_.json files (they set the sidebar labels) or the hand-written examples/ pages.
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const OUTPUT_DIRS = ["docs/APIs-and-SDKs/SDK-API", "docs/APIs-and-SDKs/Web-Console-API"];
const script = require("../package.json").scripts["clean:api"];
const git = (...args) => execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] }).toString();

function gitOrSkip(t) {
  try {
    git("rev-parse", "--git-dir");
    return true;
  } catch {
    t.skip("not a git checkout");
    return false;
  }
}

test("clean:api is git clean -fdX on the two openapi output dirs only", () => {
  assert.strictEqual(script, `git clean -fdX -- ${OUTPUT_DIRS.join(" ")}`);
});

test("a clean:api dry run lists no tracked, _category_.json or examples/ path", (t) => {
  if (!gitOrSkip(t)) return;
  const args = script.split(" ").slice(1).map((a) => (a === "-fdX" ? "-ndX" : a));
  assert.ok(args.includes("-ndX"), "dry-run flag not substituted");
  const listed = git(...args).split("\n").filter(Boolean).map((l) => l.replace(/^Would remove /, ""));
  const tracked = new Set(git("ls-files", "--", ...OUTPUT_DIRS).split("\n").filter(Boolean));
  assert.ok([...tracked].some((f) => f.endsWith("/_category_.json")), "no tracked _category_.json");
  const bad = listed.filter((p) => tracked.has(p) || p.endsWith("_category_.json") || /\/examples(\/|$)/.test(p));
  assert.deepStrictEqual(bad, []);
});

test("the ignore rules cover generated files but not _category_.json or new examples/ pages", (t) => {
  if (!gitOrSkip(t)) return;
  const ignored = (p) => {
    try {
      git("check-ignore", "-q", "--no-index", p);
      return true;
    } catch (e) {
      if (e.status === 1) return false;
      throw e;
    }
  };
  for (const dir of OUTPUT_DIRS) {
    for (const f of ["x.api.mdx", "x.info.mdx", "x.tag.mdx", "x.StatusCodes.json", "x.RequestSchema.json", "sidebar.ts", "schemas/x.schema.mdx"]) {
      assert.ok(ignored(`${dir}/${f}`), `${dir}/${f} is not gitignored, so clean:api would keep it`);
    }
    assert.ok(!ignored(`${dir}/_category_.json`), `${dir}/_category_.json is gitignored`);
  }
  for (const f of ["_category_.json", "new-example/index.mdx"]) {
    const p = `docs/APIs-and-SDKs/Web-Console-API/examples/${f}`;
    assert.ok(!ignored(p), `${p} is gitignored, so clean:api would delete it while untracked`);
  }
});
