# AGENTS.md

## Project

ABsmartly product documentation site, built with Docusaurus 3 and `docusaurus-plugin-openapi-docs`.

## Setup

```bash
yarn install
```

`yarn build` and `yarn start` generate the API reference pages first if they are missing
(`prebuild`/`prestart` run `scripts/ensure-api-docs.js`), since hand-written pages link to them
and `onBrokenMarkdownLinks: "throw"` fails the build without them. It only checks that they
exist, so run `yarn gen:api` yourself after a spec change.

## Common commands

| Task | Command |
|------|---------|
| Local dev server (generates missing API pages first) | `yarn start` |
| Production build (generates missing API pages first) | `yarn build` |
| Regenerate API docs from OpenAPI specs | `yarn gen:api` |
| Clean generated API docs | `yarn clean:api` |
| Typecheck | `yarn typecheck` |

## API reference docs

Two OpenAPI specs are consumed by `docusaurus-plugin-openapi-docs` (see `docusaurus.config.js`):

- **Collector API** (`collector` config) — sourced from the local `api-spec.yaml` (ABsmartly Collector API). Output: `docs/APIs-and-SDKs/SDK-API/`.
- **Web Console API** (`nodeapi` config) — sourced from the `@absmartly/api-mocks` npm package at `node_modules/@absmartly/api-mocks/openapi/openapi.bundle.yaml`. Output: `docs/APIs-and-SDKs/Web-Console-API/`.

Generated API docs are gitignored (everything under the output dirs except `_category_.json` and the hand-authored `examples/` pages). `yarn clean:api` is `git clean -fdX` on the two output dirs: it deletes only those gitignored generated files and keeps the tracked `_category_.json` files (which set the "SDK API" and "Web Console API" sidebar labels) and `examples/`. It needs a git checkout, and it isn't the plugin's `clean-api-docs`, which deletes every `*.json` in the output dirs, `_category_.json` included. Always run `yarn gen:api` after changing a spec or upgrading `@absmartly/api-mocks`, then `yarn build` to verify.

### Developing against the local `absmartly-api-mocks` repo

To pick up spec changes from the sibling `../absmartly-api-mocks` repo:

```bash
cd ../absmartly-api-mocks && npm link && cd -
npm link @absmartly/api-mocks
yarn gen:api
```

To return to the pinned published package, unlink without saving (so the dependency stays in
`package.json`) and reinstall:

```bash
npm unlink @absmartly/api-mocks --no-save
yarn install
yarn gen:api
```

## Markdown for AI agents

- `@signalwire/docusaurus-plugin-llms-txt` converts every built page to Markdown at `<route>.md`
  (e.g. `/docs/glossary/` -> `/docs/glossary.md`) and writes `/llms.txt` and `/llms-full.txt`.
- It is wrapped by `plugins/llms-markdown/llms-txt-wrapper.js`, whose `postBuild` then runs
  `postprocess-llms.js` (options: `postProcess` in `docusaurus.config.js`): adds the "Start here"
  block, moves Web Console API endpoints to per-resource lists behind
  `/docs/apis-and-sdks/web-console-api/llms.txt`,
  describes API entries from the OpenAPI spec, percent-encodes link URLs, and drops Web Console
  endpoint pages and the per-page pointer lines from `/llms-full.txt`. Other entries keep the
  inner plugin's description (front-matter `description`, else the first source line of the first
  paragraph), so every page needs a one-sentence `description:`. A test in
  `plugins/build-checks.test.js` (it runs without `build/`) fails when a hand-written page under
  `docs/` (partials starting with `_` excepted) has none, or when it doesn't end in a full stop or
  is over 200 characters. It also becomes the page's meta description and `og:description`.
- `plugins/llms-markdown/rehype-docusaurus-cleanup.js` rewrites tabs, code blocks, admonitions and
  `<details>` into plain HTML first so they survive the conversion.
- `netlify/edge-functions/markdown-negotiation.js` serves the `.md` at the normal page URL when the
  request's `Accept` header prefers `text/markdown`, and adds `Vary: Accept` plus a
  `Link: <...md>; rel="alternate"` header to HTML responses. Explicit `.md` URLs are served as
  static files; the function also normalises `/foo/index.md` and `/foo/.md` to `/foo.md`, sends
  `.md` URLs of redirected pages to the Markdown of the redirect target, and sends `/index.md` to
  `/llms.txt`. Tests: `yarn build && deno test --no-check --allow-read netlify/edge-functions-tests/`.
- Discovery: every docs page has `<link rel="alternate" type="text/markdown" href="<route>.md">` in
  its `<head>` (`src/theme/DocItem/Metadata/index.js`, a swizzle wrapper), and the `/llms.txt`
  header explains the `.md` suffix and `Accept: text/markdown` options.
- API reference Markdown is generated from the OpenAPI specs, not from the client-rendered pages.
  In its `postBuild` (Docusaurus runs postBuilds concurrently), `llms-txt-wrapper.js` builds the
  operation index with `buildOperationIndex` (`api/spec-index.js`: dereferenced specs, generated
  page URLs, titles from the spec summaries), then runs the inner plugin with `rehype-api-markdown.js` added
  first to `beforeDefaultRehypePlugins` and given that index, and passes the same index to
  `postprocess-llms.js`. `rehype-api-markdown.js` replaces an endpoint page's content with
  Markdown from `api/render-operation.js` and `api/render-schema.js`. Auth lines are hand-written
  there (from `APIs-and-SDKs/overview.mdx`), never derived from `securitySchemes`. The raw specs
  are also published at `/openapi/*.yaml` (`publish-openapi-specs.js`) and linked from `/llms.txt`.
- API page titles, sidebar labels, breadcrumbs and llms.txt entry titles are the operation
  `summary` values from the specs (api-mocks uses readable, unique "{Resource} {action}" summaries,
  e.g. "Goal archive"); the docs don't rewrite them. When an operationId changes, the generated page
  slug changes too: add a 301 for the old page URL and its `.md` to `static/_redirects` (lowercase
  sources and targets; see "Lowercase URLs" under SEO).
- `pointer.js` holds the pointer line at the top of every `.md` (and of every rendered page): "For AI
  agents: this page is available as Markdown at `<route>.md`. The full documentation index is at
  https://docs.absmartly.com/llms.txt." Its `encodeUrlPath` percent-encodes page URLs (a safeguard:
  no page URL should contain a space). `remark-tight-lists.js` keeps list items tight in the converted
  Markdown.
- `llms-txt-wrapper.js` fails the build when fewer endpoint pages were replaced by
  `rehype-api-markdown.js` than there are operations (e.g. after a theme markup change), so API
  pages never ship as sparse Markdown. `/search` is excluded via `excludeRoutes` (both `/search`
  and `/search/`, as routes carry trailing slashes).
- llms.txt structure: a "Start here" block, with the Web Console endpoints split out in two levels.
  `/docs/apis-and-sdks/web-console-api/llms.txt` is the API index: the auth and `ok: false` notes,
  the overview and examples pages, and one entry per resource. Each resource (the endpoint path's
  first segment, e.g. `/goals/...` -> `goals`) has its own list of endpoints at
  `/docs/apis-and-sdks/web-console-api/llms/<segment>.txt`, sorted by title, with descriptions
  written by `postprocess-llms.js`. `netlify.toml` serves those lists as UTF-8 plain text with open
  CORS. `/llms-full.txt` excludes Web Console endpoint pages and pointer lines. Every `.md` must
  stay under 50,000 characters. `/llms.txt`, the API index and each resource list must also stay
  under 50,000 characters when every URL uses the longest deploy-preview origin. The resource lists
  together must contain every Web Console endpoint page exactly once. All of these limits are
  enforced by `plugins/build-checks.test.js`.
- Pointer line and copy menu on rendered pages: `src/theme/DocItem/Content/index.js` is an ejected
  copy of the upstream component, so re-diff it against `@docusaurus/theme-classic` when upgrading
  Docusaurus. It uses `src/components/AgentPointer`, `src/components/PageAiActions` (copy-page
  menu, copying via `src/utils/copyMarkdown.js`) and `src/utils/markdownUrl.js`.
- The edge function also sets a canonical `Link` header on `.md` responses (for negotiated
  Markdown, from the final URL when the `.md` fetch was redirected), and `netlify.toml` sets
  `X-Robots-Tag: noindex` on `/llms-full.txt`.
- Known limits: the inner plugin's `docusaurus llms-txt` CLI command is not registered (the wrapper
  drops its `extendCli`, as the API index is not loaded there; use `yarn build`).

## SEO

- Lowercase URLs: Netlify 301s mixed-case HTML URLs to lowercase (a platform behaviour with no
  opt-out; `.md`, `.txt` and other static files are served case-insensitively), so every page route
  is lowercase while source dirs and files keep their names (`docs/APIs-and-SDKs/...` is served
  at `/docs/apis-and-sdks/...`). `plugins/lowercase-docs/` wraps
  `@docusaurus/plugin-content-docs` (the preset has `docs: false`; the openapi plugin's
  `docsPlugin` points at the wrapper) and lowercases every `permalink` and `slug` in
  `loadContent()`, so sidebars, file links, sitemap, canonical tags and `.md` copies follow. It
  depends on the shape of the docs plugin's loaded content: re-check it when upgrading Docusaurus.
  Hard-coded URLs (config, plugins, tests, `netlify.toml`) must be lowercase; filesystem paths keep
  their case (`outputDir`, `SPECS[].docsDir` vs `routeDir`). The edge function lowercases the
  canonical `Link` it sets on `.md` responses. The openapi plugin writes the generated pages'
  `info_path` (the API explorer's client-side "Authentication" link, which the build's link checks
  never see) from its mixed-case `outputDir`; `scripts/lowercase-api-info-paths.js` lowercases it
  after `yarn gen:api` and in `prebuild`/`prestart`.
- `static/_redirects`: sources are matched case-sensitively, so every rule whose source has uppercase
  letters needs a lowercase twin, and targets under `/docs/` must be lowercase (a mixed-case target
  costs a second 301). `plugins/build-checks.test.js` enforces both, and that sitemap URLs,
  canonical tags and internal `/docs/` links have no uppercase letters.

- `trailingSlash: true`. Write internal links as file links: the target's source file, with its
  extension, relative to the file the link is in (`./get-started.mdx`, `../create.mdx#anchor`,
  `./index.mdx` for a category's index page). Name new files and dirs in lowercase kebab-case:
  a space in a file name gives the page a `%20` URL, and a build check fails on one. Docusaurus turns them into the page
  URL, and `markdown.hooks.onBrokenMarkdownLinks: "throw"` fails the build when one doesn't
  resolve. A file link without `./` (`get-started.mdx`) also resolves from the same folder. Don't write URL links (`./foo`, `/docs/...`): the build doesn't resolve them against
  files, and `./foo` silently changes target under trailing slashes.
- `static/robots.txt` allows all crawlers (AI training crawlers included) everywhere except
  `/search`, and points to the sitemap and `/llms.txt`.
  The sitemap ignores `/search` and `/blog`.
- Last-updated dates come from git history, so they need a full clone: a shallow checkout disables
  them with a warning (CI uses `fetch-depth: 0`). The custom `experimental_vcs` in
  `docusaurus.config.js` gives generated API pages no date.

## Tests

- `yarn test` runs `node --test --test-concurrency=4` over `plugins/**/*.test.js`, `scripts/**/*.test.js` and the React component tests in
  `src/**/*.test.js` (JSX loaded through `test-support/register.mjs`, which compiles it with swc
  and stubs the Docusaurus modules). Run `yarn gen:api` first (tests
  that need the generated `.api.mdx` pages skip without them) and `yarn build` for
  `plugins/build-checks.test.js`, which inspects `build/` and is skipped when it is absent.
- Edge function: `yarn build && deno test --no-check --allow-read netlify/edge-functions-tests/`.
- CI (`.github/workflows/build.yml`) runs both suites after `yarn clean:api && yarn gen:api && yarn build`
  (the `prebuild` check then finds the pages and skips generation).

## Social previews

- The site-wide link-preview image (`og:image` / `twitter:image`) is `static/img/og-default.png`,
  set by `themeConfig.image` (1200×630 PNG).
- A doc can use its own preview image with `image: /img/<file>.png` front matter (1200×630 works best).

## Notes

- The site URL comes from `plugins/site-url.js` (client code: `siteConfig.url`): Netlify deploy previews and branch deploys use their own `DEPLOY_PRIME_URL`, so their llms.txt, `.md` pages, pointer lines, copy menu and canonical headers link to the preview; every other build uses `https://docs.absmartly.com`. Don't hard-code the production URL elsewhere (a test checks `plugins/` and `src/`); `static/robots.txt` is the exception.
- The Web Console API spec's server (`https://{subdomain}.absmartly.com/v1`) and auth header (`Authorization: Api-Key <key>`) are real; only `info.contact` (`api@example.com`) and `license.url` are still placeholders from the api-mocks package.
- `yarn build` may emit a pre-existing broken-anchor warning on `SDK-Documentation/getting-started` (`#using-a-custom-event-logger`) — unrelated to the API docs work.
