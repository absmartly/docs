const test = require("node:test");
const assert = require("node:assert");
const {
  rewriteLlmsTxt,
  resourceOf,
  resourceActions,
  rewriteLlmsFull,
  apiDescriptionFor,
  markdownReader,
  postProcessLlms,
} = require("./postprocess-llms");

const SITE = "https://docs.absmartly.com";
const WC = `${SITE}/docs/APIs-and-SDKs/Web-Console-API`;
const pointer = (url) =>
  `> For AI agents: this page is available as Markdown at <${url}.md>. The full documentation index is at <${SITE}/llms.txt>.`;

// --- apiDescriptionFor ----------------------------------------------------------

test("apiDescriptionFor skips fenced code blocks, blank lines inside them included", () => {
  for (const fence of ["```", "~~~~"]) {
    const description = `${fence}json\n{"a": 1}\n\n{"b": 2}\n${fence}\n\nReal prose here.`;
    assert.strictEqual(apiDescriptionFor({ method: "GET", path: "/x", description }), "GET /x. Real prose here.", fence);
  }
});

test("apiDescriptionFor is the endpoint and a prose sentence, without permissions", () => {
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
    apiDescriptionFor({ method: "HEAD", path: "/files/{id}", description: "**Required Permissions**: Access to the file based on its usage type." }),
    "HEAD /files/{id}.",
  );
});

test("apiDescriptionFor ends the sentence at \"etc.\" before a capital, not at other abbreviations", () => {
  assert.strictEqual(
    apiDescriptionFor({ method: "GET", path: "/goals", description: "Use e.g. this endpoint to list goals. Paginated." }),
    "GET /goals. Use e.g. this endpoint to list goals.",
  );
  assert.strictEqual(
    apiDescriptionFor({ method: "GET", path: "/teams", description: "Lists teams, i.e. groups of users. Sorted by name." }),
    "GET /teams. Lists teams, i.e. groups of users.",
  );
  assert.strictEqual(
    apiDescriptionFor({ method: "GET", path: "/units", description: "Returns approx. three units per page. Cached." }),
    "GET /units. Returns approx. three units per page.",
  );
  assert.strictEqual(
    apiDescriptionFor({ method: "GET", path: "/tags", description: "Lists goals, metrics, etc. and their tags. Sorted." }),
    "GET /tags. Lists goals, metrics, etc. and their tags.",
  );
  assert.strictEqual(
    apiDescriptionFor({ method: "GET", path: "/labels", description: "Lists goals, metrics, etc. Paginated." }),
    "GET /labels. Lists goals, metrics, etc.",
  );
});

test("apiDescriptionFor skips lead images and HTML", () => {
  assert.strictEqual(
    apiDescriptionFor({ method: "GET", path: "/a", description: "![Diagram](/img/a.png)\n\nLists things. More." }),
    "GET /a. Lists things.",
  );
  assert.strictEqual(
    apiDescriptionFor({ method: "GET", path: "/b", description: "<img src=\"b.png\" />\n\nGets a thing." }),
    "GET /b. Gets a thing.",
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
- [Good page](${SITE}/docs/a/good.md): Connect ABsmartly to Snowflake.
- [Experiment development start](${WC}/003-set-experiment-to-development.md): **Required Permissions**: \`Experiment Development\` or \`Experiment Admin\`
- [ABsmartly Web Console API](${WC}/absmartly-web-console-api.md): An OpenAPI Specification that describes the ABsmartly API for working wit
- [Experiment list](${WC}/0100-000-list-experiments.md): **Required Permissions**: \`Experiment List\` or \`Experiment Admin\`
- [Goal list](${WC}/0200-000-list-goals.md): **Required Permissions**: \`Goal List\`
- [Check Service Health](${SITE}/docs/APIs-and-SDKs/SDK-API/collector-health-check.md): A GET request to check that the service is running as expected.

### glossary

- [SAML SSO - Okta](${SITE}/docs/SSO/Okta SAML Setup.md): The ABsmartly Web Console supports SAML SSO with Okta.
- [Already encoded](${SITE}/docs/SSO/Azure%20SAML%20Setup.md): Encoded once.

## Optional
- [Web Console API OpenAPI spec](${SITE}/openapi/web-console-api.yaml): Full schemas
- [Missing page](${SITE}/docs/missing.md): Left as it is
`;

const WC_SPEC = `${SITE}/openapi/web-console-api.yaml`;
const API = {
  [`${WC}/003-set-experiment-to-development.md`]: {
    method: "PUT",
    path: "/experiments/{experimentId}/development",
    description: "**Required Permissions**: `Experiment Development`",
    publishedUrl: WC_SPEC,
  },
  [`${WC}/0100-000-list-experiments.md`]: { method: "GET", path: "/experiments", publishedUrl: WC_SPEC },
  [`${WC}/0200-000-list-goals.md`]: { method: "GET", path: "/goals", description: "Lists goals.", publishedUrl: WC_SPEC },
  [`${SITE}/docs/APIs-and-SDKs/SDK-API/collector-health-check.md`]: {
    method: "GET",
    path: "/healthy",
    description: "A GET request to check that the service is running as expected.",
    publishedUrl: `${SITE}/openapi/collector-api.yaml`,
  },
};

const API_INDEX_URL = `${WC}/llms.txt`;
const START_HERE = [
  { title: "Web Console API index", url: API_INDEX_URL, description: "Every endpoint." },
  { title: "Glossary", url: `${SITE}/docs/glossary.md`, description: "Key concepts." },
];

function rewrite() {
  return rewriteLlmsTxt(LLMS_TXT, {
    apiOperation: (url) => API[url] ?? null,
    apiIndexUrl: API_INDEX_URL,
    startHere: START_HERE,
    apiIndexHeader: "# ABsmartly Web Console API\n\n> Auth line. Spec link.\n",
    siteUrl: SITE,
  });
}

const entryLine = (text, title) => text.split("\n").find((l) => l.startsWith(`- [${title}](`));

test("rewriteLlmsTxt keeps the plugin's description for non-API entries", () => {
  const { main } = rewrite();
  assert.match(entryLine(main, "Authentication"), /\): The ABsmartly MCP server supports two authentication methods\. Both are$/);
  assert.match(entryLine(main, "Global Options & Configuration"), /\): Global options$/);
  assert.match(entryLine(main, "Good page"), /\): Connect ABsmartly to Snowflake\.$/);
});

test("rewriteLlmsTxt percent-encodes URLs with spaces, without encoding twice", () => {
  const { main } = rewrite();
  assert.strictEqual(
    entryLine(main, "SAML SSO - Okta"),
    `- [SAML SSO - Okta](${SITE}/docs/SSO/Okta%20SAML%20Setup.md): The ABsmartly Web Console supports SAML SSO with Okta.`,
  );
  assert.match(entryLine(main, "Already encoded"), /\/Azure%20SAML%20Setup\.md\)/);
  for (const line of main.split("\n")) assert.ok(!/\]\([^)]* /.test(line), line);
});

test("rewriteLlmsTxt leaves spec links and other entries untouched", () => {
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
  assert.match(main, /Index of the 3 Web Console API endpoints, grouped by resource/);
  assert.match(
    entryLine(main, "Check Service Health"),
    /\): GET \/healthy\. A GET request to check that the service is running as expected\.$/,
  );

  assert.ok(apiIndex.startsWith("# ABsmartly Web Console API\n\n> Auth line. Spec link.\n"));
  assert.match(
    entryLine(apiIndex, "ABsmartly Web Console API"),
    /\): An OpenAPI Specification that describes the ABsmartly API for working wit$/,
  );
  assert.ok(apiIndex.indexOf("## Overview and examples") < apiIndex.indexOf("## Resources"));
  assert.ok(!apiIndex.includes("**"));
});

test("the API index lists one entry per resource and no endpoint pages", () => {
  const { apiIndex } = rewrite();
  assert.ok(!apiIndex.includes("## Endpoints"));
  assert.ok(!/\/0\d{2}[^)]*\.md\)/.test(apiIndex), "endpoint page linked from the API index");
  const resources = apiIndex.split("\n## Resources\n\n")[1].trimEnd().split("\n");
  assert.deepStrictEqual(resources, [
    `- [Experiments](${WC}/llms/experiments.txt): 2 endpoints: list, development start`,
    `- [Goals](${WC}/llms/goals.txt): 1 endpoint: list`,
  ]);
});

test("each resource file lists its endpoints sorted by title and points back to the index and spec", () => {
  const { resources } = rewrite();
  assert.deepStrictEqual([...resources.keys()], ["experiments", "goals"]);
  assert.strictEqual(
    resources.get("experiments"),
    [
      "# ABsmartly Web Console API: Experiments",
      "",
      `> 2 endpoints. Authentication, the \`ok: false\` note and the other resources: ${API_INDEX_URL}. Full schemas: ${WC_SPEC}.`,
      "",
      "## Endpoints",
      "",
      `- [Experiment development start](${WC}/003-set-experiment-to-development.md): PUT /experiments/{experimentId}/development.`,
      `- [Experiment list](${WC}/0100-000-list-experiments.md): GET /experiments.`,
      "",
    ].join("\n"),
  );
  assert.match(resources.get("goals"), /\n- \[Goal list\]\([^)]*\): GET \/goals\. Lists goals\.\n$/);
});

test("resourceActions strips the common prefix and orders list, get, create, update, delete, archive first", () => {
  assert.deepStrictEqual(
    resourceActions(["API key update", "API key delete", "API key list", "API key create", "API key get"]),
    ["list", "get", "create", "update", "delete"],
  );
  assert.deepStrictEqual(
    resourceActions(["Datasource connection test", "Datasource archive", "Datasource list", "Datasource introspect"]),
    ["list", "archive", "connection test", "introspect"],
  );
  assert.deepStrictEqual(resourceActions(["Permission list"]), ["list"]);
  assert.deepStrictEqual(resourceActions(["Config update", "Config bulk update", "Config update"]), ["update", "bulk update"]);
  assert.deepStrictEqual(
    resourceActions(["Role create", "Role list", "Team role list", "Role get"]),
    ["list", "get", "create", "Team role list"],
  );
});

test("a resource entry ends in … only when the full action list would pass 300 characters", () => {
  const actions = Array.from({ length: 40 }, (_, i) => `step${String(i).padStart(2, "0")} run`);
  const lines = actions.map((a, i) => `- [Widget ${a}](${WC}/w-${i}.md): x`).join("\n");
  const ops = Object.fromEntries(
    actions.map((a, i) => [`${WC}/w-${i}.md`, { method: "GET", path: `/widgets/${i}`, publishedUrl: WC_SPEC }]),
  );
  const { apiIndex } = rewriteLlmsTxt(`# T\n\n## docs\n\n${lines}\n`, {
    apiOperation: (url) => ops[url] ?? null,
    apiIndexUrl: API_INDEX_URL,
    startHere: [],
    apiIndexHeader: "# H\n",
    siteUrl: SITE,
  });
  const line = entryLine(apiIndex, "Widgets");
  assert.ok(line.length <= 300, `${line.length} chars`);
  assert.match(line, /\): 40 endpoints: step00 run, step01 run, .*, …$/);
  const short = entryLine(rewrite().apiIndex, "Experiments");
  assert.ok(!short.includes("…"));
});

test("a resource entry lists the same actions whatever the site URL's length", () => {
  const actions = Array.from({ length: 40 }, (_, i) => `step${String(i).padStart(2, "0")} run`);
  const widgetsLine = (site) => {
    const wc = `${site}/docs/APIs-and-SDKs/Web-Console-API`;
    const ops = Object.fromEntries(
      actions.map((a, i) => [`${wc}/w-${i}.md`, { method: "GET", path: `/widgets/${i}`, publishedUrl: `${site}/openapi/x.yaml` }]),
    );
    const lines = actions.map((a, i) => `- [Widget ${a}](${wc}/w-${i}.md): x`).join("\n");
    const { apiIndex } = rewriteLlmsTxt(`# T\n\n## docs\n\n${lines}\n`, {
      apiOperation: (url) => ops[url] ?? null,
      apiIndexUrl: `${wc}/llms.txt`,
      startHere: [],
      apiIndexHeader: "# H\n",
      siteUrl: site,
    });
    return entryLine(apiIndex, "Widgets").split("): ")[1];
  };
  assert.strictEqual(widgetsLine("https://deploy-preview-99999--absmartly-docs.netlify.app"), widgetsLine(SITE));
  assert.strictEqual(widgetsLine("http://a.b"), widgetsLine(SITE));
});

test("resourceOf groups by the path's first segment", () => {
  assert.deepStrictEqual(resourceOf("/experiments/{experimentId}/start"), { slug: "experiments", name: "Experiments" });
  assert.deepStrictEqual(resourceOf("/experiment_custom_sections/order"), {
    slug: "experiment_custom_sections",
    name: "Experiment custom sections",
  });
  assert.deepStrictEqual(resourceOf("/stop-reasons"), { slug: "stop-reasons", name: "Stop reasons" });
  assert.deepStrictEqual(resourceOf("/api_keys/{id}"), { slug: "api_keys", name: "API keys" });
  assert.deepStrictEqual(resourceOf("/cors"), { slug: "cors", name: "CORS" });
  assert.throws(() => resourceOf("/{id}"), /resource/);
  assert.throws(() => resourceOf("/"), /resource/);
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

test("rewriteLlmsFull strips the agent pointer line from every page", () => {
  const out = rewriteFull();
  assert.ok(!out.includes("For AI agents"));
  assert.match(out, /# Full Documentation Content\n\n# ABsmartly CLI\n\nCLI body\.\n\n---\n\n# Check Service Health\n\nCollector body\./);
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
  const read = markdownReader(__dirname, SITE);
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

test("postProcessLlms requires a site URL", async () => {
  await assert.rejects(postProcessLlms(__dirname, {}, new Map()), /siteUrl/);
});
