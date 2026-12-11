// Checks the static header rules in netlify.toml for the agent-facing files.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const toml = fs.readFileSync(path.resolve(__dirname, "../netlify.toml"), "utf8");

// `for` pattern -> header values, from each [[headers]] block.
function headerRules() {
  const rules = new Map();
  for (const block of toml.split("[[headers]]").slice(1)) {
    const pattern = block.match(/^\s*for\s*=\s*"([^"]+)"/m)[1];
    const values = {};
    for (const m of block.matchAll(/^\s*([A-Za-z-]+)\s*=\s*"([^"]*)"\s*$/gm)) {
      if (m[1] !== "for") values[m[1]] = m[2];
    }
    rules.set(pattern, { ...(rules.get(pattern) || {}), ...values });
  }
  return rules;
}

test("every llms.txt index is served as UTF-8 plain text with open CORS", () => {
  const rules = headerRules();
  for (const file of ["/llms*.txt", "/docs/apis-and-sdks/web-console-api/llms.txt", "/docs/apis-and-sdks/web-console-api/llms/*.txt"]) {
    const rule = rules.get(file);
    assert.ok(rule, `no [[headers]] rule for ${file}`);
    assert.strictEqual(rule["Content-Type"], "text/plain; charset=utf-8", file);
    assert.strictEqual(rule["Access-Control-Allow-Origin"], "*", file);
  }
  assert.ok(!rules.has("/docs/apis-and-sdks/web-console-api/llms/*"), "the 404 page would be labelled text/plain");
});
