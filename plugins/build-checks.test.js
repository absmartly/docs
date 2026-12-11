// Checks on the built site (yarn build).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { OK_FALSE_NOTE } = require("./llms-markdown/postprocess-llms");
const { pointerLine } = require("./llms-markdown/pointer");
const { siteUrl, PRODUCTION_URL } = require("./site-url");

const buildDir = path.resolve(__dirname, "../build");
const read = (rel) => fs.readFileSync(path.join(buildDir, rel), "utf8");
const API_INDEX = "docs/apis-and-sdks/web-console-api/llms.txt";
const RESOURCE_DIR = "docs/apis-and-sdks/web-console-api/llms/";
const SITE = siteUrl();
const SITE_PATTERN = SITE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const WC_URL = `${SITE}/docs/apis-and-sdks/web-console-api/`;
const LONGEST_PREVIEW_URL = "https://deploy-preview-99999--absmartly-docs.netlify.app";

const resourceFiles = () =>
  fs.readdirSync(path.join(buildDir, RESOURCE_DIR)).map((f) => `${RESOURCE_DIR}${f}`);

const agentIndexes = () =>
  Object.fromEntries(["llms.txt", API_INDEX, ...resourceFiles()].map((rel) => [rel, read(rel)]));

const linkLines = (text) => text.split("\n").filter((l) => l.startsWith("- ["));

function buildTest(name, fn) {
  test(name, (t) => {
    if (!fs.existsSync(buildDir)) return t.skip("build/ absent");
    assert.ok(fs.existsSync(path.join(buildDir, "llms.txt")), "build/ exists but llms.txt is missing");
    return fn(t);
  });
}

buildTest("main llms.txt is under 50,000 characters and has no Web Console endpoints", () => {
  const main = read("llms.txt");
  assert.ok(main.length < 50000, `llms.txt is ${main.length} chars`);
  assert.match(main, /\n## Start here\n/);
  assert.ok(main.includes(`(${WC_URL}llms.txt)`));
  const wcEntries = main.split("\n").filter((l) => l.startsWith("- [") && l.includes(`](${WC_URL}`) && !l.includes("llms.txt)"));
  assert.deepStrictEqual(wcEntries, []);
});

buildTest("API endpoint descriptions in the resource files are not Markdown-formatted", () => {
  for (const rel of resourceFiles()) {
    for (const line of linkLines(read(rel))) assert.ok(!line.includes("**") && !line.includes(":::"), `${rel}: ${line}`);
  }
});

buildTest("link URLs in the agent indexes contain no raw spaces", () => {
  const linkLists = {
    ...agentIndexes(),
    "llms-full.txt": read("llms-full.txt").split("\n# Full Documentation Content\n")[0],
  };
  for (const [file, text] of Object.entries(linkLists)) {
    const raw = text.split("\n").filter((l) => /\]\(<https?:[^>]* [^>]*>\)|\]\(https?:[^)]* [^)]*\.md\)/.test(l));
    assert.deepStrictEqual(raw, [], `${file}: raw spaces in link URLs`);
  }
});

buildTest("the search page stays out of the agent files", () => {
  for (const file of ["llms.txt", "llms-full.txt"]) {
    assert.ok(!read(file).includes("/search.md"), `${file} links the search page`);
    assert.ok(!read(file).includes("# Search the documentation"), `${file} has the search page`);
  }
  assert.ok(!fs.existsSync(path.join(buildDir, "search.md")), "build/search.md published");
});

buildTest("every API endpoint .md has the spec-derived reference and no admonition markers", () => {
  const api = path.join(buildDir, "docs/apis-and-sdks");
  let endpoints = 0;
  for (const dir of ["web-console-api", "sdk-api"]) {
    for (const f of fs.readdirSync(path.join(api, dir), { recursive: true }).map(String)) {
      if (!f.endsWith(".md")) continue;
      const md = fs.readFileSync(path.join(api, dir, f), "utf8");
      assert.ok(!md.includes(":::"), `${dir}/${f}: contains :::`);
      if (dir === "web-console-api") assert.ok(!md.includes("absmartly.io/v1"), `${dir}/${f}: Collector base URL`);
      if (f.endsWith("-api.md") || f.startsWith("examples")) continue;
      assert.match(md, /^Source: <https?:.*> \(operationId `/m, `${dir}/${f}: not rendered from the spec`);
      const glued = md.match(/^( *)[*-] [^\n]*One of:\n\1[*-] Option /m);
      assert.ok(!glued, `${dir}/${f}: options run on from a field: ${glued && glued[0]}`);
      endpoints++;
    }
  }
  assert.ok(endpoints >= 255, `only ${endpoints} endpoint pages`);
});

buildTest("the Web Console API index links each resource file once", () => {
  const index = read(API_INDEX);
  assert.match(index, /^# ABsmartly Web Console API\n/);
  assert.ok(index.includes(OK_FALSE_NOTE));
  const linked = linkLines(index.split("\n## Resources\n")[1]).map((l) => l.match(/\]\(([^)]*)\)/)[1]);
  assert.deepStrictEqual(linked, [...new Set(linked)]);
  assert.deepStrictEqual(linked.sort(), resourceFiles().map((rel) => `${SITE}/${rel}`).sort());
  for (const line of linkLines(index.split("\n## Resources\n")[1])) {
    assert.match(line, /\): \d+ endpoints?: \S/);
    const normalised = line.replaceAll(SITE, PRODUCTION_URL);
    assert.ok(normalised.length <= 300, `${normalised.length} chars: ${line}`);
  }
});

buildTest("the resource files list every Web Console endpoint page exactly once", () => {
  const dir = path.join(buildDir, "docs/apis-and-sdks/web-console-api");
  const pages = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md") && /^Source: <[^>]*web-console-api\.yaml>/m.test(fs.readFileSync(path.join(dir, f), "utf8")))
    .map((f) => `${WC_URL}${f}`);
  const listed = resourceFiles().flatMap((rel) => {
    const text = read(rel);
    assert.match(text, /^# ABsmartly Web Console API: .+\n\n> .*\n\n## Endpoints\n\n/, rel);
    return linkLines(text).map((l) => {
      assert.match(l, /\): (GET|PUT|POST|DELETE|PATCH|HEAD|OPTIONS) \//, `${rel}: ${l}`);
      return l.match(/\]\(([^)]*)\)/)[1];
    });
  });
  assert.ok(pages.length >= 270, `${pages.length} endpoint pages`);
  assert.strictEqual(listed.length, new Set(listed).size, "an endpoint is listed twice");
  assert.deepStrictEqual(listed.sort(), pages.sort());
});

buildTest("the resource files cannot collide with a page route", () => {
  for (const f of ["index.html", "../llms.md", "../llms/index.html"]) {
    assert.ok(!fs.existsSync(path.join(buildDir, RESOURCE_DIR, f)), `${RESOURCE_DIR}${f} exists`);
  }
});

buildTest("every agent index stays under 50,000 characters on the longest preview origin", () => {
  for (const [rel, text] of Object.entries(agentIndexes())) {
    const urls = text.split(SITE).length - 1;
    const size = text.length + urls * (LONGEST_PREVIEW_URL.length - SITE.length);
    assert.ok(size < 50000, `${rel} would be ${size} chars (${text.length} on this origin)`);
  }
});

buildTest("llms-full.txt excludes Web Console endpoint pages but keeps Collector ones", () => {
  const full = read("llms-full.txt");
  const sources = [...full.matchAll(/^Source: <([^>]*)> \(operationId `/gm)].map((m) => m[1]);
  assert.deepStrictEqual(sources.filter((u) => u.includes("web-console")), [], "Web Console endpoint pages left in llms-full.txt");
  assert.ok(sources.some((u) => u.includes("collector")), "Collector endpoint pages missing");
  assert.ok(full.includes("# Check Service Health"));
  const withoutPointer = (md) => md.replace(/^> For AI agents:.*\n\n/, "");
  const overview = withoutPointer(read("docs/apis-and-sdks/web-console-api/absmartly-web-console-api.md"));
  const collectorOverview = withoutPointer(read("docs/apis-and-sdks/sdk-api/absmartly-collector-api.md"));
  assert.ok(full.includes(`${overview}\n\n---\n\n`), "Web Console API overview page missing");
  assert.ok(full.includes(`${collectorOverview}\n\n---\n\n`), "Collector API overview page missing");
  assert.ok(full.includes(`${WC_URL}llms.txt`), "note pointing to the API index");
});

buildTest("llms-full.txt has at most one agent pointer line", () => {
  const pointers = read("llms-full.txt").split("For AI agents:").length - 1;
  assert.ok(pointers <= 1, `${pointers} pointer lines`);
});

buildTest("every generated .md page is under 50,000 characters", () => {
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      return e.isDirectory() ? walk(p) : e.name.endsWith(".md") ? [p] : [];
    });
  for (const file of walk(path.join(buildDir, "docs"))) {
    const size = fs.readFileSync(file, "utf8").length;
    assert.ok(size < 50000, `${path.relative(buildDir, file)} is ${size} chars`);
  }
});

buildTest("page Markdown starts with the agent pointer line (before the H1) and the HTML carries it", () => {
  const md = read("docs/glossary.md");
  const lines = md.split("\n");
  assert.match(lines[2], /^# /);
  // Markdown conversion renders bare URLs as autolinks.
  const autolinked = pointerLine(`${SITE}/docs/glossary`, SITE).replace(/https:[^ ]*?(\.md|\.txt)/g, "<$&>");
  assert.strictEqual(lines[0], autolinked);
  assert.strictEqual(md.split("For AI agents:").length - 1, 1);
  const html = read("docs/glossary/index.html");
  assert.ok(html.includes("For AI agents: this page is available as Markdown at"));
  assert.ok(html.includes(`${SITE}/docs/glossary.md`) && html.includes(`${SITE}/llms.txt`));
  assert.ok(!/<p[^>]*>For AI agents/.test(html), "pointer must not be a <p> (Algolia)");
  assert.match(html, /<div[^>]*class="agent-pointer[^"]*"[^>]*aria-hidden="true"|<div[^>]*aria-hidden="true"[^>]*class="agent-pointer/, "pointer must be aria-hidden");
});

buildTest("the SSO page's Markdown URL matches the llms.txt entry, the pointer and the alternate link", () => {
  const rel = "docs/third-party-integrations/sso/okta-saml-setup";
  const listed = read("llms.txt").match(/\[SAML SSO - Okta\]\((https:[^)]*)\)/);
  assert.ok(listed, "Okta page listed in llms.txt");
  const mdUrl = `${SITE}/${rel}.md`;
  assert.strictEqual(listed[1], mdUrl);
  assert.ok(fs.existsSync(path.join(buildDir, `${rel}.md`)), ".md URL does not resolve");
  const pointer = read(`${rel}.md`).split("\n")[0];
  assert.ok(pointer.includes(`<${mdUrl}>`), pointer);
  const html = read(`${rel}/index.html`);
  assert.ok(html.includes(`type="text/markdown" href="${mdUrl}"`), "alternate link");
});

buildTest("an API endpoint .md has exactly one pointer line", () => {
  const md = read("docs/apis-and-sdks/sdk-api/collector-health-check.md");
  assert.strictEqual(md.split("For AI agents:").length - 1, 1);
});

buildTest("llms.txt descriptions never start with the pointer", () => {
  for (const [rel, text] of Object.entries(agentIndexes())) assert.ok(!/: For AI agents/.test(text), rel);
});

buildTest("doc and API pages render the Copy page menu; it stays out of the Markdown", () => {
  for (const rel of ["docs/glossary/index.html", "docs/apis-and-sdks/sdk-api/collector-health-check/index.html"]) {
    const html = read(rel);
    assert.ok(html.includes("page-ai-actions"), `${rel}: menu wrapper`);
    assert.ok(/<button[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"/.test(html), `${rel}: trigger`);
    assert.ok(html.includes("Copy page"), `${rel}: label`);
    assert.ok(!/<li[^>]*>[^<]*Copy page/.test(html), `${rel}: must not be an li (Algolia)`);
  }
  for (const rel of ["docs/glossary.md", "docs/apis-and-sdks/sdk-api/collector-health-check.md"]) {
    const md = read(rel);
    assert.ok(!md.includes("Copy page") && !md.includes("Open in Claude"), `${rel}: menu leaked into Markdown`);
  }
});

buildTest("canonical URLs and sitemap entries use the trailing-slash form", () => {
  const html = read("docs/glossary/index.html");
  assert.match(html, new RegExp(`<link[^>]*rel="canonical"[^>]*href="${SITE_PATTERN}/docs/glossary/"`));
  const locs = [...read("sitemap.xml").matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  const docs = locs.filter((u) => u.startsWith(`${SITE}/docs/`));
  assert.ok(docs.length > 100, `only ${docs.length} docs URLs in sitemap`);
  assert.deepStrictEqual(docs.filter((u) => !u.endsWith("/")), []);
});

buildTest("config-api's SDK Guide overview link points at the SDK docs index, not itself", () => {
  const html = read("docs/apis-and-sdks/sdk-documentation/config-api/index.html");
  assert.match(html, /<a [^>]*href="\/docs\/apis-and-sdks\/sdk-documentation\/">SDK Guide overview<\/a>/);
  const md = read("docs/apis-and-sdks/sdk-documentation/config-api.md");
  assert.ok(md.includes(`[SDK Guide overview](${SITE}/docs/apis-and-sdks/sdk-documentation.md)`));
});

buildTest("Markdown copies stay at <route>.md and link to <route>.md", () => {
  assert.ok(fs.existsSync(path.join(buildDir, "docs/glossary.md")));
  assert.ok(!fs.existsSync(path.join(buildDir, "docs/glossary/.md")));
  assert.ok(!fs.existsSync(path.join(buildDir, "docs/glossary/index.md")));
  const md = read("docs/apis-and-sdks/sdk-documentation/getting-started.md");
  assert.ok(!/\/\.md(?=[)?#\s])/.test(md), "found a /.md link");
  assert.match(md, new RegExp(`\\(${SITE_PATTERN}/docs/[^)\\s]*\\.md(?:#[^)\\s]*)?\\)`));
});

buildTest("robots.txt allows crawling, blocks /search and points at the sitemap", () => {
  const robots = read("robots.txt");
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Disallow: \/search$/m);
  assert.match(robots, /^Allow: \/$/m);
  assert.ok(robots.includes("Sitemap: https://docs.absmartly.com/sitemap.xml"));
  assert.ok(robots.includes("https://docs.absmartly.com/llms.txt"));
});

buildTest("sitemap has no /search or /blog URLs", () => {
  const locs = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  assert.deepStrictEqual(locs.filter((p) => /^\/(search|blog)(\/|$)/.test(p)), []);
});

buildTest("hand-written docs have lastmod and generated API pages do not (full history only)", (t) => {
  const { execSync } = require("child_process");
  let shallow;
  try {
    shallow = execSync("git rev-parse --is-shallow-repository", { cwd: buildDir, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return t.skip("no git");
  }
  if (shallow !== "false") return t.skip("shallow clone: dates disabled by config");
  const entries = [...read("sitemap.xml").matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1]);
  const hasLastmod = (e) => /<lastmod>/.test(e);
  const loc = (e) => e.match(/<loc>([^<]+)/)[1];
  const glossary = entries.find((e) => loc(e).endsWith("/docs/glossary/"));
  assert.ok(glossary && hasLastmod(glossary), "glossary has no lastmod");
  const api = entries.filter((e) => /\/apis-and-sdks\/(web-console-api|sdk-api)\/[^/]+\/$/.test(loc(e)));
  assert.ok(api.length > 50, `${api.length} API entries`);
  assert.deepStrictEqual(api.filter(hasLastmod).map(loc), []);
  const html = read("docs/apis-and-sdks/web-console-api/0100-000-list-experiments/index.html");
  assert.ok(!html.includes("Last updated"));
  assert.ok(read("docs/glossary/index.html").includes("Last updated"));
});

buildTest("hand-written page titles are unique", () => {
  const seen = new Map();
  for (const f of fs.readdirSync(path.join(buildDir, "docs"), { recursive: true })) {
    if (!String(f).endsWith("index.html")) continue;
    const m = read(path.join("docs", String(f))).match(/<title[^>]*>([^<]*)/);
    if (!m) continue;
    seen.set(m[1], [...(seen.get(m[1]) || []), String(f)]);
  }
  assert.deepStrictEqual([...seen].filter(([, v]) => v.length > 1), []);
});

buildTest("Web Console API page titles are the readable spec summaries, unique", () => {
  const dir = path.join(buildDir, "docs/apis-and-sdks/web-console-api");
  const titles = fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, "index.html")))
    .map((d) => fs.readFileSync(path.join(dir, d.name, "index.html"), "utf8").match(/<title[^>]*>([^<]*)/)[1]);
  assert.ok(titles.length >= 270, `${titles.length} pages`);
  assert.deepStrictEqual(titles.filter((t) => t.includes("[")), []);
  assert.deepStrictEqual(titles.filter((t, i) => titles.indexOf(t) !== i), []);
});

buildTest("redirects of renamed API pages point from a missing page to a built one", () => {
  const rules = read("_redirects").split("\n")
    .map((l) => l.trim().split(/\s+/))
    .filter(([from]) => from && from.startsWith("/docs/apis-and-sdks/web-console-api/0"));
  assert.ok(rules.length >= 2, "no API rename redirects");
  const built = (p) => fs.existsSync(path.join(buildDir, p.endsWith("/") ? `${p}index.html` : p));
  for (const [from, to] of rules) {
    assert.ok(!built(from) && !built(`${from}/`), `${from} still exists`);
    assert.ok(built(to), `${to} missing`);
  }
});

const redirectRules = () => read("_redirects").split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => l.split(/\s+/));

// Netlify serves pages case-insensitively (mixed-case URLs 301 to lowercase), so redirect paths
// are compared with built paths in lowercase, without the trailing slash.
const pathKey = (p) => decodeURI(p.split("#")[0]).replace(/\/$/, "").toLowerCase();

let builtPaths;
let builtPages;
// Lowercase "/docs/..." path -> path on disk, for every file and directory under build/docs.
function builtPathMap() {
  builtPaths ??= new Map(fs.readdirSync(path.join(buildDir, "docs"), { recursive: true }).map(String)
    .map((rel) => [`/docs/${rel.split(path.sep).join("/")}`.toLowerCase(), path.join(buildDir, "docs", rel)]));
  return builtPaths;
}
// Lowercase paths that Netlify serves: files, and directories with an index.html.
function builtPathsLower() {
  builtPages ??= new Set([...builtPathMap()].filter(([, abs]) =>
    fs.statSync(abs).isFile() || fs.existsSync(path.join(abs, "index.html"))).map(([p]) => p));
  return builtPages;
}
// Whether a source would match a built page: the page itself or, for a splat, a page under it.
function coversBuiltPage(from) {
  if (!from.endsWith("/*")) return builtPathsLower().has(pathKey(from));
  const prefix = `${pathKey(from.slice(0, -2))}/`;
  return [...builtPathsLower()].some((p) => p.startsWith(prefix));
}

buildTest("every _redirects target under /docs/ is a built page, and none is itself redirected", () => {
  const rules = redirectRules();
  assert.ok(rules.length >= 100, `${rules.length} rules`);
  // A target that is another rule's source would chain. Sources that are built pages are left
  // out: the rules are not forced, so Netlify serves the page and the rule never fires.
  const froms = new Set(rules.filter(([from]) => !from.endsWith("*")).map(([from]) => pathKey(from))
    .filter((key) => !builtPathsLower().has(key)));
  const missing = [];
  const chained = [];
  for (const [from, to] of rules) {
    if (!to.startsWith("/docs/")) continue;
    const [target, anchor] = decodeURI(to).split("#");
    if (target.includes(":splat")) {
      // A splat target can only be checked as far as its section: that directory must be built.
      const dir = builtPathMap().get(pathKey(target.replace(/:splat.*$/, "")));
      if (!dir || !fs.statSync(dir).isDirectory()) missing.push(`${from} -> ${to}`);
      continue;
    }
    const onDisk = builtPathMap().get(pathKey(target));
    const file = onDisk && (fs.statSync(onDisk).isDirectory() ? path.join(onDisk, "index.html") : onDisk);
    if (!file || !fs.existsSync(file)) missing.push(`${from} -> ${to}`);
    else if (anchor && !fs.readFileSync(file, "utf8").includes(`id="${anchor}"`)) missing.push(`${from} -> ${to} (no #${anchor})`);
    if (froms.has(pathKey(target))) chained.push(`${from} -> ${to}`);
  }
  assert.deepStrictEqual(missing, [], "redirect targets that are not built pages");
  assert.deepStrictEqual(chained, [], "redirect targets that are themselves redirected");
});

// Page routes are lowercase, and Netlify would 301 a mixed-case target again.
buildTest("every _redirects target under /docs/ is lowercase", () => {
  const mixed = redirectRules().map(([, to]) => to)
    .filter((to) => to.startsWith("/docs/") && /[A-Z]/.test(to.split("#")[0]));
  assert.deepStrictEqual(mixed, []);
});

// Netlify 301s a mixed-case page URL to its lowercase form, but matches _redirects sources
// case-sensitively, so a rule with a mixed-case source also needs a lowercase twin.
buildTest("every _redirects source with uppercase letters has a lowercase twin", () => {
  const rules = redirectRules();
  const sources = new Set(rules.map(([from]) => from));
  const untwinned = rules
    .map(([from]) => from)
    .filter((from) => from !== from.toLowerCase() && !sources.has(from.toLowerCase()))
    // No twin when the lowercase source is a built page or a splat over built pages.
    .filter((from) => !coversBuiltPage(from.toLowerCase()));
  assert.deepStrictEqual(untwinned, []);
});

buildTest("no all-lowercase _redirects source is a built page or a splat over built pages", () => {
  const shadowing = redirectRules().map(([from]) => from)
    .filter((from) => from === from.toLowerCase() && coversBuiltPage(from));
  assert.deepStrictEqual(shadowing, []);
});

buildTest("no hand-written page's H1 is a bare generic heading", () => {
  const generic = new Set(["# Overview", "# Authentication", "# Experiment Templates"]);
  const apiDir = /^apis-and-sdks\/(web-console-api|sdk-api)\//;
  const bare = fs.readdirSync(path.join(buildDir, "docs"), { recursive: true }).map(String)
    .filter((f) => f.endsWith(".md") && !apiDir.test(f))
    .filter((f) => generic.has(read(path.join("docs", f)).split("\n").find((l) => l.startsWith("# "))));
  assert.deepStrictEqual(bare, []);
});

// Spaces in a URL are percent-encoded as %20, which is easy to break when a link is copied.
buildTest("no sitemap URL or internal /docs/ link contains a space", () => {
  const locs = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepStrictEqual(locs.filter((u) => /%20| /.test(u)), []);
  const bad = [];
  for (const rel of fs.readdirSync(buildDir, { recursive: true }).map(String).filter((f) => f.endsWith("index.html"))) {
    for (const m of read(rel).matchAll(/href="(\/docs\/[^"#]*)/g)) {
      if (/%20| /.test(m[1])) bad.push(`${rel}: ${m[1]}`);
    }
  }
  assert.deepStrictEqual(bad.slice(0, 20), []);
});

// Source check (runs without build/): a file name with a space gives its page a %20 URL.
test("no tracked file under docs/ has a space in its name", () => {
  const { execFileSync } = require("child_process");
  const files = execFileSync("git", ["ls-files", "-z", "docs"], { cwd: path.resolve(__dirname, "..") })
    .toString().split("\0").filter(Boolean);
  assert.ok(files.length > 100, `${files.length} files`);
  assert.deepStrictEqual(files.filter((f) => f.includes(" ")), []);
});

// Netlify 301-redirects any HTML URL with an uppercase letter to its lowercase form.
buildTest("sitemap URLs, canonical tags and internal page links are lowercase", () => {
  const locs = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  assert.ok(locs.length > 300, `${locs.length} sitemap URLs`);
  assert.deepStrictEqual(locs.filter((p) => /[A-Z]/.test(p)), []);
  const pages = fs.readdirSync(buildDir, { recursive: true }).map(String).filter((f) => f.endsWith("index.html"));
  const bad = [];
  for (const rel of pages) {
    const html = read(rel);
    for (const m of html.matchAll(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/g)) {
      if (/[A-Z]/.test(new URL(m[1]).pathname)) bad.push(`${rel}: canonical ${m[1]}`);
    }
    for (const m of html.matchAll(/href="(\/docs\/[^"#]*)/g)) {
      if (/[A-Z]/.test(m[1])) bad.push(`${rel}: link ${m[1]}`);
    }
  }
  assert.deepStrictEqual(bad.slice(0, 20), []);
});

// The API category labels come from the tracked _category_.json files, which `yarn clean:api`
// must keep (the openapi plugin's own clean deleted them, so the sidebar showed the dir names).
buildTest("sidebar labels the API reference categories 'SDK API' and 'Web Console API'", () => {
  const html = read("docs/apis-and-sdks/overview/index.html");
  const label = (dir) => {
    const m = html.match(
      new RegExp(`class="[^"]*menu__link--sublist[^"]*"[^>]*href="/docs/apis-and-sdks/${dir}/[^"]*"><span[^>]*>([^<]*)</span>`),
    );
    assert.ok(m, `no sidebar category linking into ${dir}`);
    return m[1];
  };
  assert.strictEqual(label("sdk-api"), "SDK API");
  assert.strictEqual(label("web-console-api"), "Web Console API");
});

// Source check (runs without build/): llms.txt, the meta description and og:description all
// fall back to the page's first source line when a page has no `description:` front matter.
test("every hand-written docs page has a one-sentence description", () => {
  const { execFileSync } = require("child_process");
  const yaml = require("js-yaml");
  const root = path.resolve(__dirname, "..");
  const pages = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "docs"], { cwd: root })
    .toString().split("\0")
    .filter((f) => /\.mdx?$/.test(f) && !path.basename(f).startsWith("_") && fs.existsSync(path.join(root, f)));
  assert.ok(pages.length > 100, `${pages.length} pages`);
  const problems = [];
  for (const f of pages) {
    const fm = fs.readFileSync(path.join(root, f), "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const description = fm ? (yaml.load(fm[1]) || {}).description : undefined;
    if (typeof description !== "string" || !description.trim()) problems.push(`${f}: no description`);
    else if (!description.trim().endsWith(".")) problems.push(`${f}: description doesn't end in a full stop`);
    else if (description.length > 200) problems.push(`${f}: description is ${description.length} characters (max 200)`);
  }
  assert.deepStrictEqual(problems, []);
});
