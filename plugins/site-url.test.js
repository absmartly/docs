const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { siteUrl, PRODUCTION_URL } = require("./site-url");

test("siteUrl defaults to production", () => {
  assert.strictEqual(siteUrl({}), "https://docs.absmartly.com");
  assert.strictEqual(PRODUCTION_URL, "https://docs.absmartly.com");
});

test("siteUrl uses DEPLOY_PRIME_URL (no trailing slash) on deploy previews and branch deploys", () => {
  const prime = "https://deploy-preview-9--x.netlify.app/";
  const expected = "https://deploy-preview-9--x.netlify.app";
  assert.strictEqual(siteUrl({ CONTEXT: "deploy-preview", DEPLOY_PRIME_URL: prime }), expected);
  assert.strictEqual(siteUrl({ CONTEXT: "branch-deploy", DEPLOY_PRIME_URL: prime }), expected);
});

test("siteUrl stays production in the production context or without DEPLOY_PRIME_URL", () => {
  const prime = "https://main--x.netlify.app";
  assert.strictEqual(siteUrl({ CONTEXT: "production", DEPLOY_PRIME_URL: prime }), PRODUCTION_URL);
  assert.strictEqual(siteUrl({ CONTEXT: "dev", DEPLOY_PRIME_URL: prime }), PRODUCTION_URL);
  assert.strictEqual(siteUrl({ CONTEXT: "deploy-preview" }), PRODUCTION_URL);
});

test("no hard-coded production URL in plugins/ or src/ outside site-url.js and tests", () => {
  const root = path.resolve(__dirname, "..");
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return e.name === "node_modules" ? [] : walk(p);
      return /\.(js|jsx|mjs|cjs|ts|tsx)$/.test(e.name) ? [p] : [];
    });
  const offenders = [...walk(path.join(root, "plugins")), ...walk(path.join(root, "src"))]
    .filter((f) => !f.endsWith(".test.js") && f !== path.join(__dirname, "site-url.js"))
    .filter((f) => fs.readFileSync(f, "utf8").includes("https://docs.absmartly.com"))
    .map((f) => path.relative(root, f));
  assert.deepStrictEqual(offenders, []);
});
