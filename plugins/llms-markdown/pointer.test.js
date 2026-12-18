const test = require("node:test");
const assert = require("node:assert");
const { encodeUrlPath, pointerParts, pointerLine } = require("./pointer");

test("encodeUrlPath percent-encodes spaces and other unsafe characters", () => {
  assert.strictEqual(
    encodeUrlPath("https://docs.absmartly.com/docs/SSO/Azure SAML Setup"),
    "https://docs.absmartly.com/docs/SSO/Azure%20SAML%20Setup",
  );
  assert.strictEqual(encodeUrlPath("/docs/a\"b<c>é"), "/docs/a%22b%3Cc%3E%C3%A9");
});

test("encodeUrlPath does not double-encode and keeps URL syntax", () => {
  const url = "https://docs.absmartly.com/docs/SSO/Azure%20SAML%20Setup.md#a-b?x=1&y=(2)";
  assert.strictEqual(encodeUrlPath(url), url);
  assert.strictEqual(encodeUrlPath("/docs/50%off"), "/docs/50%25off");
  assert.strictEqual(encodeUrlPath(encodeUrlPath("/a b")), "/a%20b");
});

test("the pointer uses the encoded Markdown URL", () => {
  const site = "https://docs.absmartly.com";
  const p = pointerParts(`${site}/docs/SSO/Okta SAML Setup`, site);
  assert.strictEqual(p.markdownUrl, "https://docs.absmartly.com/docs/SSO/Okta%20SAML%20Setup.md");
  assert.ok(!pointerLine(`${site}/docs/SSO/Okta SAML Setup`, site).includes("Okta SAML"));
});

test("the pointer's index URL uses the given site URL", () => {
  const site = "https://preview.example";
  assert.strictEqual(pointerParts(`${site}/docs/x`, site).llmsUrl, "https://preview.example/llms.txt");
  assert.strictEqual(
    pointerLine(`${site}/docs/x`, site),
    "> For AI agents: this page is available as Markdown at https://preview.example/docs/x.md. " +
      "The full documentation index is at https://preview.example/llms.txt.",
  );
});
