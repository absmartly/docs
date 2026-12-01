const test = require("node:test");
const assert = require("node:assert");
const {
  extractDescription,
  isTruncated,
  rewriteLlmsTxt,
  rewriteLlmsFull,
  apiDescriptionFor,
  markdownReader,
} = require("./postprocess-llms");

const SITE = "https://docs.absmartly.com";
const WC = `${SITE}/docs/APIs-and-SDKs/Web-Console-API`;
const pointer = (url) =>
  `> For AI agents: this page is available as Markdown at <${url}.md>. The full documentation index is at <${SITE}/llms.txt>.`;

// --- extractDescription -----------------------------------------------------

test("extractDescription returns the first full sentences, skipping the H1 and pointer", () => {
  const md = [
    pointer(`${SITE}/docs/a`),
    "",
    "# Authentication",
    "",
    "The ABsmartly MCP server supports two authentication methods. Both are configured per client — there are no server-side secrets, so credentials are always provided by your MCP client and isolated per connection.",
  ].join("\n");
  assert.strictEqual(
    extractDescription(md),
    "The ABsmartly MCP server supports two authentication methods.",
  );
});

test("extractDescription takes two sentences when they fit in 200 characters", () => {
  const md = "# T\n\nFirst sentence here. Second one [with a link](https://x.y/z.md) too! Third is left out.";
  assert.strictEqual(extractDescription(md), "First sentence here. Second one with a link too!");
});

test("extractDescription skips an image and an admonition before the prose", () => {
  const md = [
    "# Zuko Integration",
    "",
    "![A screenshot of Zuko](/assets/zuko.png)",
    "",
    "> **Note**",
    ">",
    "> This needs a Zuko account.",
    "",
    "Zuko is a form analytics tool. You can send its events to ABsmartly.",
  ].join("\n");
  assert.strictEqual(
    extractDescription(md),
    "Zuko is a form analytics tool. You can send its events to ABsmartly.",
  );
});

test("extractDescription skips headings, tables, code fences, lists and bold-only labels", () => {
  const md = [
    "# Global Options",
    "",
    "## Global options",
    "",
    "**Overview**",
    "",
    "| a | b |",
    "| - | - |",
    "| 1 | 2 |",
    "",
    "```bash",
    "abs doctor. Not a sentence.",
    "```",
    "",
    "- [Link one](https://x.y/one.md)",
    "- [Link two](https://x.y/two.md)",
    "",
    "Every command accepts these options.",
  ].join("\n");
  assert.strictEqual(extractDescription(md), "Every command accepts these options.");
});

test("extractDescription returns null for a page with only a table and code", () => {
  const md = "# Only data\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nconst x = 1.\n```\n";
  assert.strictEqual(extractDescription(md), null);
});

test("extractDescription does not split on e.g.", () => {
  assert.strictEqual(
    extractDescription("# T\n\nUse a key (e.g. Settings → API Keys) for this. Done."),
    "Use a key (e.g. Settings → API Keys) for this. Done.",
  );
});

test("an over-long first sentence is cut at a clause boundary, never replaced by a later paragraph", () => {
  const clause = "This release marks the start of the data retention rollout for every workspace on the platform";
  const long = `${clause}, ${"and it also changes many other things across reports ".repeat(3).trim()}.`;
  assert.ok(long.length > 200);
  assert.strictEqual(extractDescription(`# T\n\n${long}\n\nShort one.`), `${clause}.`);
  // No clause boundary to cut at: the caller falls back to the title.
  const unbroken = `${"word ".repeat(50).trim()}.`;
  assert.strictEqual(extractDescription(`# T\n\n${unbroken}\n\nShort one.`), null);
});

test("extractDescription joins hard-wrapped lines of a paragraph", () => {
  const md = "# T\n\nThe ABsmartly Model Context Protocol (MCP)\nserver connects AI assistants to ABsmartly.";
  assert.strictEqual(
    extractDescription(md),
    "The ABsmartly Model Context Protocol (MCP) server connects AI assistants to ABsmartly.",
  );
});

// --- isTruncated --------------------------------------------------------------

test("isTruncated flags mid-sentence, :::, empty and heading descriptions", () => {
  assert.strictEqual(isTruncated("The ABsmartly MCP server supports two authentication methods. Both are"), true);
  assert.strictEqual(isTruncated("Global options"), true);
  assert.strictEqual(isTruncated("Read this first. :::"), true);
  assert.strictEqual(isTruncated(":::note Something."), true);
  assert.strictEqual(isTruncated(""), true);
  assert.strictEqual(isTruncated("Installation.", "# Slack\n\n## Installation.\n"), true);
  assert.strictEqual(isTruncated("Connect ABsmartly to Snowflake."), false);
  assert.strictEqual(isTruncated("Run it (authenticated only)"), false);
  assert.strictEqual(isTruncated("Use `abs doctor`"), false);
});

test("isTruncated flags a description that stops partway through the first paragraph", () => {
  const md = "# MCP\n\nThe ABsmartly [Model Context Protocol](https://m.io/) (MCP) server lets AI assistants operate ABsmartly.\n";
  assert.strictEqual(isTruncated("The ABsmartly Model Context Protocol (MCP)", md), true);
  assert.strictEqual(isTruncated("The ABsmartly Model Context Protocol (MCP)"), false);
  const full = "# T\n\nCommon issues and how to fix them. More text follows.\n";
  assert.strictEqual(isTruncated("Common issues and how to fix them.", full), false);
});

test("extractDescription turns a lead-in paragraph ending in a colon into a sentence", () => {
  const md = "# Global Options\n\n## Global options\n\nThese options are available on every command:\n\n| a |\n| - |\n\nThese flags write to stderr.\n";
  assert.strictEqual(extractDescription(md), "These options are available on every command.");
});

test("extractDescription drops dash asides from an over-long first sentence", () => {
  const md =
    "# MCP\n\nThe ABsmartly MCP server lets AI assistants — Claude, Cursor, VS Code, Windsurf, Gemini, ChatGPT and any other MCP-compatible client of your choosing, local or remote — operate the ABsmartly experimentation platform directly. The AI plans experiments.\n\nIt exposes 230+ commands.\n";
  assert.strictEqual(
    extractDescription(md),
    "The ABsmartly MCP server lets AI assistants operate the ABsmartly experimentation platform directly. The AI plans experiments.",
  );
});

test("extractDescription accepts an unpunctuated sentence-length paragraph, not a short label", () => {
  assert.strictEqual(
    extractDescription("# M\n\nTo create a new metric, open the catalog and click on `Create metric`\n"),
    "To create a new metric, open the catalog and click on `Create metric`.",
  );
  assert.strictEqual(extractDescription("# M\n\nWhat is an experiment\n"), null);
});

// --- apiDescriptionFor ----------------------------------------------------------

test("apiDescriptionFor is the endpoint and a prose sentence, without permissions (ruling R6)", () => {
  assert.strictEqual(
    apiDescriptionFor({
      method: "PUT",
      path: "/experiments/{experimentId}/development",
      summary: "Start Experiment in Development [UPDATE]",
      description: "**Required Permissions**: `Experiment Development` or `Experiment Admin`",
    }),
    "PUT /experiments/{experimentId}/development.",
  );
  assert.strictEqual(
    apiDescriptionFor({
      method: "POST",
      path: "/datasources/{datasourceId}/json_layouts/recreate",
      description: "Drops and recreates the json_layouts table. Destructive.\n**Required Permissions**: `EventDatasourceConfig Edit`",
    }),
    "POST /datasources/{datasourceId}/json_layouts/recreate. Drops and recreates the json_layouts table.",
  );
});

test("apiDescriptionFor drops admonitions and permission text, keeps unterminated prose", () => {
  const d = apiDescriptionFor({
    method: "PUT",
    path: "/goals/{goalId}",
    description:
      "**Required Permissions**: `Goal Edit` or `Goal Admin`\n\n:::caution\nOnly fields provided will be updated.\n:::\n",
  });
  assert.strictEqual(d, "PUT /goals/{goalId}.");
  assert.ok(!d.includes(":::") && !d.includes("**"));
  assert.strictEqual(
    apiDescriptionFor({
      method: "POST",
      path: "/experiments/import",
      description:
        "**Required Permissions**: `Experiment Admin` and (`Experiment Create` or `Experiment CreateFromTemplate`). Importing a feature requires more.\n\nImports an experiment.",
    }),
    "POST /experiments/import. Imports an experiment.",
  );
  assert.strictEqual(
    apiDescriptionFor({ method: "GET", path: "/notifications/summary", description: "Get user notifications with counts and pagination" }),
    "GET /notifications/summary. Get user notifications with counts and pagination.",
  );
  assert.strictEqual(
    apiDescriptionFor({ method: "GET", path: "/events/quota", description: "Get monthly events quota. **Required Permissions**: `List`" }),
    "GET /events/quota. Get monthly events quota.",
  );
  assert.strictEqual(apiDescriptionFor({ method: "GET", path: "/x" }), "GET /x.");
  assert.strictEqual(
    apiDescriptionFor({ method: "PUT", path: "/goals/{goalId}/archive", description: "**Required Permissions**: `Goal Archive` or `Goal Admin` :::\n" }),
    "PUT /goals/{goalId}/archive.",
  );
  assert.strictEqual(
    apiDescriptionFor({ method: "HEAD", path: "/files/{id}", description: "**Required Permissions**: Access to the file based on its usage type." }),
    "HEAD /files/{id}.",
  );
});

// --- rewriteLlmsTxt ---------------------------------------------------------------

const LLMS_TXT = `# The ABsmartly Docs

> ABsmartly product documentation.

Every page is available as Markdown.


## docs


### APIs-and-SDKs

- [Authentication](${SITE}/docs/APIs-and-SDKs/MCP-Server/authentication.md): The ABsmartly MCP server supports two authentication methods. Both are
- [Global Options & Configuration](${SITE}/docs/APIs-and-SDKs/CLI-Documentation/configuration.md): Global options
- [Admonition page](${SITE}/docs/a/admonition.md): :::note
- [Data only](${SITE}/docs/a/data-only.md): Overview
- [Good page](${SITE}/docs/a/good.md): Connect ABsmartly to Snowflake.
- [Set experiment to development](${WC}/003-set-experiment-to-development.md): **Required Permissions**: \`Experiment Development\` or \`Experiment Admin\`
- [ABsmartly Web Console API](${WC}/absmartly-web-console-api.md): An OpenAPI Specification that describes the ABsmartly API for working wit
- [List experiments](${WC}/0100-000-list-experiments.md): **Required Permissions**: \`Experiment List\` or \`Experiment Admin\`
- [Check Service Health](${SITE}/docs/APIs-and-SDKs/SDK-API/collector-health-check.md): A GET request to check that the service is running as expected.

### glossary

- [SAML SSO - Okta](${SITE}/docs/SSO/Okta SAML Setup.md): The ABsmartly Web Console supports SAML SSO with Okta.

## Optional
- [Web Console API OpenAPI spec](${SITE}/openapi/web-console-api.yaml): Full schemas
- [Missing page](${SITE}/docs/missing.md): Left as it is
`;

const MDS = {
  [`${SITE}/docs/APIs-and-SDKs/MCP-Server/authentication.md`]:
    `${pointer(`${SITE}/docs/APIs-and-SDKs/MCP-Server/authentication`)}\n\n# Authentication\n\nThe ABsmartly MCP server supports two authentication methods. Both are configured per client — there are no server-side secrets, so credentials are always provided by your MCP client and isolated per connection.\n`,
  [`${SITE}/docs/APIs-and-SDKs/CLI-Documentation/configuration.md`]:
    "# Global Options & Configuration\n\n## Global options\n\nEvery command accepts these options.\n",
  [`${SITE}/docs/a/admonition.md`]: "# Admonition page\n\n> **Note**\n>\n> Careful.\n\nThis page explains admonitions.\n",
  [`${SITE}/docs/a/data-only.md`]: "# Data only\n\n## Overview\n\n| a | b |\n| - | - |\n",
  [`${SITE}/docs/a/good.md`]: "# Good\n\nSomething else entirely.\n",
  [`${WC}/absmartly-web-console-api.md`]:
    "# ABsmartly Web Console API\n\nAn OpenAPI Specification that describes the ABsmartly API for working with experiments. More here.\n",
  [`${SITE}/docs/SSO/Okta SAML Setup.md`]: "# Okta\n\nUnused.\n",
};

const API = {
  [`${WC}/003-set-experiment-to-development.md`]:
    "PUT /experiments/{experimentId}/development.",
  [`${WC}/0100-000-list-experiments.md`]:
    "GET /experiments.",
  [`${SITE}/docs/APIs-and-SDKs/SDK-API/collector-health-check.md`]:
    "GET /healthy. A GET request to check that the service is running as expected.",
};

const API_INDEX_URL = `${WC}/llms.txt`;
const START_HERE = [
  { title: "Web Console API index", url: API_INDEX_URL, description: "Every endpoint." },
  { title: "Glossary", url: `${SITE}/docs/glossary.md`, description: "Key concepts." },
];

function rewrite() {
  return rewriteLlmsTxt(LLMS_TXT, {
    readMd: (url) => MDS[url] ?? null,
    apiDescription: (url) => API[url] ?? null,
    apiIndexUrl: API_INDEX_URL,
    startHere: START_HERE,
    apiIndexHeader: "# ABsmartly Web Console API\n\n> Auth line. Spec link.\n",
  });
}

const entryLine = (text, title) => text.split("\n").find((l) => l.startsWith(`- [${title}](`));

test("rewriteLlmsTxt replaces a truncated description with full sentences from the page", () => {
  const { main } = rewrite();
  assert.strictEqual(
    entryLine(main, "Authentication"),
    `- [Authentication](${SITE}/docs/APIs-and-SDKs/MCP-Server/authentication.md): The ABsmartly MCP server supports two authentication methods.`,
  );
});

test("rewriteLlmsTxt replaces heading-only and ::: descriptions, falls back to the title", () => {
  const { main } = rewrite();
  assert.match(entryLine(main, "Global Options & Configuration"), /\): Every command accepts these options\.$/);
  assert.match(entryLine(main, "Admonition page"), /\): This page explains admonitions\.$/);
  assert.match(entryLine(main, "Data only"), /\): Data only$/);
  assert.ok(!main.includes(":::"));
});

test("rewriteLlmsTxt leaves good descriptions untouched and handles URLs with spaces", () => {
  const { main } = rewrite();
  assert.match(entryLine(main, "Good page"), /\): Connect ABsmartly to Snowflake\.$/);
  assert.match(entryLine(main, "SAML SSO - Okta"), /Okta SAML Setup\.md\): The ABsmartly Web Console supports SAML SSO with Okta\.$/);
});

test("rewriteLlmsTxt leaves entries without a page Markdown file (spec links) untouched", () => {
  const { main } = rewrite();
  assert.match(entryLine(main, "Web Console API OpenAPI spec"), /\): Full schemas$/);
  assert.match(entryLine(main, "Missing page"), /\): Left as it is$/);
});

test("rewriteLlmsTxt moves Web Console entries to the API index and links it once", () => {
  const { main, apiIndex } = rewrite();
  assert.ok(!main.includes(`${WC}/0`), "endpoint entries left in main");
  assert.ok(!main.includes("absmartly-web-console-api.md"));
  assert.ok(!main.includes("**"));
  const link = main.split("\n").filter((l) => l.startsWith("- [") && l.includes(`](${API_INDEX_URL})`));
  assert.strictEqual(link.length, 2, "Start here link + section link");
  assert.match(main, /Index of the 2 Web Console API endpoint pages/);
  assert.match(
    entryLine(main, "Check Service Health"),
    /\): GET \/healthy\. A GET request to check that the service is running as expected\.$/,
  );

  assert.ok(apiIndex.startsWith("# ABsmartly Web Console API\n\n> Auth line. Spec link.\n"));
  assert.match(apiIndex, /\n## Endpoints\n\n- \[Set experiment to development\]/);
  assert.match(
    entryLine(apiIndex, "List experiments"),
    /\): GET \/experiments\.$/,
  );
  assert.match(
    entryLine(apiIndex, "ABsmartly Web Console API"),
    /\): An OpenAPI Specification that describes the ABsmartly API for working with experiments\. More here\.$/,
  );
  assert.ok(apiIndex.indexOf("## Overview and examples") < apiIndex.indexOf("## Endpoints"));
  assert.ok(!apiIndex.includes("**"));
});

test("rewriteLlmsTxt inserts the Start here block before the first section", () => {
  const { main } = rewrite();
  const startHere = main.indexOf("## Start here");
  assert.ok(startHere > main.indexOf("Every page is available as Markdown."));
  assert.ok(startHere < main.indexOf("## docs"));
  assert.match(main, /## Start here\n\n- \[Web Console API index\]\(https:\/\/docs\.absmartly\.com\/docs\/APIs-and-SDKs\/Web-Console-API\/llms\.txt\): Every endpoint\.\n- \[Glossary\]/);
});

// --- rewriteLlmsFull ----------------------------------------------------------------

// The inner plugin writes: llms.txt, then "\n\n---\n\n# Full Documentation Content\n\n",
// then each page's .md content followed by "\n\n---\n\n".
const PAGES = new Map([
  [`${SITE}/docs/cli.md`, "# ABsmartly CLI\n\nCLI body."],
  [
    `${SITE}/docs/APIs-and-SDKs/SDK-API/collector-health-check.md`,
    `${pointer(`${SITE}/docs/APIs-and-SDKs/SDK-API/collector-health-check`)}\n\n# Check Service Health\n\nCollector body.`,
  ],
  [
    `${WC}/archive-goal.md`,
    `${pointer(`${WC}/archive-goal`)}\n\n# Archive goal\n\nWeb Console body.\n\n---\n\nContinuation of the Web Console page after a horizontal rule.`,
  ],
  [`${WC}/absmartly-web-console-api.md`, "Version: 1.0.0\n\n# ABsmartly Web Console API\n\nAPI overview body."],
  [`${WC}/list-goals.md`, `${pointer(`${WC}/list-goals`)}\n\n# List goals\n\nAnother endpoint body.`],
  [`${SITE}/docs/glossary.md`, "# Glossary\n\nGlossary body.\n\n---\n\nGlossary continuation."],
]);
const FULL =
  "# The ABsmartly Docs\n\n> Old description.\n\n## docs\n\n- [x](y): z\n" +
  "\n\n---\n\n# Full Documentation Content\n\n" +
  [...PAGES.values()].map((md) => `${md}\n\n---\n\n`).join("");
const OPERATION_URLS = new Set([`${WC}/archive-goal.md`, `${WC}/list-goals.md`]);

function rewriteFull(full = FULL) {
  return rewriteLlmsFull(full, {
    pages: PAGES,
    isApiPage: (url) => OPERATION_URLS.has(url),
    note: "Web Console API endpoints are not included here.",
    header: "# The ABsmartly Docs\n\n> New description.\n\n## Start here\n\n- [a](b): c\n",
  });
}

test("rewriteLlmsFull drops Web Console endpoint pages and keeps every other page", () => {
  const out = rewriteFull();
  assert.ok(out.includes("Collector body."));
  assert.ok(!out.includes("Web Console body."));
  assert.ok(!out.includes("Continuation of the Web Console page"));
  assert.ok(!out.includes("Another endpoint body."));
  assert.ok(out.includes("Glossary body.") && out.includes("Glossary continuation."));
  assert.ok(out.includes("CLI body."));
  assert.ok(out.includes("# Full Documentation Content"));
  assert.ok(!out.includes("Old description."));
  assert.ok(out.startsWith("# The ABsmartly Docs\n\n> New description.\n\nWeb Console API endpoints are not included here.\n\n## Start here"));
  assert.ok(!out.includes("---\n\n---"));
});

test("rewriteLlmsFull keeps a page starting with `Version:` that follows an endpoint page", () => {
  const out = rewriteFull();
  assert.ok(out.includes("Version: 1.0.0\n\n# ABsmartly Web Console API\n\nAPI overview body."));
  assert.match(out, /Collector body\.\n\n---\n\nVersion: 1\.0\.0/);
});

test("rewriteLlmsFull throws on content that matches no known page", () => {
  assert.throws(
    () => rewriteFull(FULL.replace("Glossary body.", "Changed body.")),
    /llms-full\.txt: no known page at .*# Glossary/,
  );
});

// --- markdownReader -----------------------------------------------------------------

test("markdownReader returns null for a malformed percent-encoded URL", () => {
  const read = markdownReader(__dirname);
  assert.strictEqual(read(`${SITE}/docs/bad%E0%A4%A.md`), null);
  assert.strictEqual(read(`${SITE}/openapi/web-console-api.yaml`), null);
});

test("markdownReader reads URLs under the given site URL", () => {
  const fs = require("fs");
  const path = require("path");
  const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "mdreader-"));
  fs.writeFileSync(path.join(tmp, "page.md"), "# Page");
  const read = markdownReader(tmp, "https://preview.example");
  assert.strictEqual(read("https://preview.example/page.md"), "# Page");
  assert.strictEqual(read(`${SITE}/page.md`), null);
  fs.rmSync(tmp, { recursive: true });
});
