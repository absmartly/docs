// @ts-checkdocus
// Note: type annotations allow type checking and IDEs autocompletion

const { themes } = require("prism-react-renderer");
const lightCodeTheme = themes.github;
const darkCodeTheme = themes.dracula;
const path = require("path");
const { execFileSync } = require("child_process");
const { getVcsPreset } = require("@docusaurus/utils");
const { createApiPageMD } = require("docusaurus-plugin-openapi-docs/lib/markdown");
const { loadRawSpecsSync, listOperations, SPECS } = require("./plugins/llms-markdown/api/spec-index");
const { buildTitleMap, readableApiTitle, titleForMdx } = require("./plugins/llms-markdown/api/api-titles");
const { siteUrl } = require("./plugins/site-url");

// Production URL, or the deploy's own origin on Netlify deploy previews and
// branch deploys, so agent-facing links on a preview stay on the preview.
const SITE_URL = siteUrl();

// Readable API page titles (spec summaries like "Goal [UPDATE]" stay in the sidebar).
const apiOperations = listOperations(loadRawSpecsSync(__dirname));
const apiTitleMap = buildTitleMap(apiOperations);
const apiOutputDirs = SPECS.map((s) => path.join(__dirname, s.docsDir));

function readableCreateApiPageMD(page) {
  const method = String(page.api.method).toUpperCase();
  const entry = apiTitleMap.get(`${method} ${page.api.path}`);
  return createApiPageMD({
    ...page,
    title: entry ? entry.title : readableApiTitle({ ...page.api, summary: page.title }),
  });
}

// "Last updated" dates and sitemap lastmod come from git history. A shallow
// checkout (CI default, possibly Netlify) would stamp every page with the
// checkout date, so they are only enabled when full history is available.
function hasFullGitHistory() {
  try {
    const out = execFileSync("git", ["rev-parse", "--is-shallow-repository"], {
      cwd: __dirname,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.toString().trim() === "false";
  } catch {
    return false; // no git, or unknown: be safe
  }
}
const gitDates = hasFullGitHistory();
if (!gitDates) {
  console.warn(
    "[docs] Git history is shallow or unavailable: 'Last updated' dates and sitemap lastmod are disabled " +
      "(they would all show the checkout date). Use a full clone (git fetch --unshallow) to enable them."
  );
}

// Generated API pages (*.api.mdx, *.info.mdx) are gitignored. Some were tracked
// before and still have history, so git would report a misleading date for
// them; others are untracked and make Docusaurus warn. Report "no date" for
// all of them: no "Last updated" line, no sitemap lastmod, no warning.
const defaultVcs = getVcsPreset("default-v1");
const isGeneratedApiPage = (filePath) =>
  /\.(api|info)\.mdx$/.test(filePath) && apiOutputDirs.some((d) => filePath.startsWith(d + path.sep));
const vcs = {
  initialize: (params) => defaultVcs.initialize(params),
  getFileCreationInfo: (filePath) => defaultVcs.getFileCreationInfo(filePath),
  getFileLastUpdateInfo: (filePath) =>
    isGeneratedApiPage(filePath) ? Promise.resolve(null) : defaultVcs.getFileLastUpdateInfo(filePath),
};

/** @type {import('@docusaurus/types').Config} */
const config = {
  title: "The ABsmartly Docs",
  tagline:
    "Booking.com experimentation culture without the big investment.",
  url: SITE_URL,
  baseUrl: "/",
  // Matches Netlify, which redirects /docs/foo to /docs/foo/, so canonical
  // tags and sitemap URLs point at the served page rather than a redirect.
  trailingSlash: true,
  future: { experimental_vcs: vcs },
  onBrokenLinks: "throw",
  favicon: "img/favicon.ico",

  markdown: {
    mermaid: true,
    hooks: { onBrokenMarkdownLinks: "throw" },
    parseFrontMatter: async ({ filePath, fileContent, defaultParseFrontMatter }) => {
      const result = await defaultParseFrontMatter({ filePath, fileContent });
      if (filePath.endsWith(".api.mdx") && apiOutputDirs.some((d) => filePath.startsWith(d + path.sep))) {
        const titles = titleForMdx(fileContent, apiTitleMap);
        if (titles) {
          result.frontMatter.title = titles.title;
          result.frontMatter.sidebar_label = titles.sidebarLabel;
        }
      }
      return result;
    },
  },

  // Speeding up the build with swc - was 2m34s on M1 Macbook, now 1m29s
  webpack: {
    jsLoader: (isServer) => ({
      loader: require.resolve("swc-loader"),
      options: {
        jsc: {
          parser: {
            syntax: "typescript",
            tsx: true,
          },
          target: "es2017",
          transform: {
            // Must match Docusaurus's own Babel preset (runtime: 'automatic').
            // Theme packages ship .js files containing JSX without a default
            // React import, so SWC's classic runtime emits unbound
            // React.createElement calls that throw during SSG.
            react: {
              runtime: "automatic",
            },
          },
        },
        module: {
          type: isServer ? "commonjs" : "es6",
        },
      },
    }),
  },

  // Even if you don't use internalization, you can use this field to set useful
  // metadata like html lang. For example, if your site is Chinese, you may want
  // to replace "en" with "zh-Hans".
  i18n: {
    defaultLocale: "en",
    locales: ["en"],
  },

  // Client modules for anchor redirects
  clientModules: [require.resolve("./src/anchorRedirects.ts")],

  presets: [
    [
      "classic",
      /** @type {import('@docusaurus/preset-classic').Options} */
      ({
        docs: {
          sidebarPath: require.resolve("./sidebars.js"),
          editUrl: "https://github.com/absmartly/docs/edit/master",
          docItemComponent: "@theme/ApiItem",
          showLastUpdateTime: gitDates,
        },
        theme: {
          customCss: require.resolve("./src/scss/custom.scss"),
        },
        sitemap: {
          changefreq: "weekly",
          priority: 0.5,
          filename: "sitemap.xml",
          // /search is the Algolia search page; /blog redirects off-site.
          ignorePatterns: ["/search/**", "/search", "/blog/**", "/blog"],
          lastmod: gitDates ? "date" : null,
        },
      }),
    ],
  ],

  plugins: [
    "docusaurus-plugin-sass",
    [
      // .md per page + /llms.txt; see netlify/edge-functions/markdown-negotiation.js.
      // Wraps @signalwire/docusaurus-plugin-llms-txt to load the OpenAPI index first.
      require.resolve("./plugins/llms-markdown/llms-txt-wrapper"),
      {
        siteDescription:
          "ABsmartly product documentation: experimentation platform, SDKs and APIs.\n\n" +
          "Every page is available as Markdown: append `.md` to the page URL " +
          `(e.g. ${SITE_URL}/docs/glossary.md), or request the normal URL ` +
          "with `Accept: text/markdown`. /llms-full.txt has the guides and the Collector API " +
          "pages in one file; the Web Console API endpoints have their own index at " +
          "/docs/APIs-and-SDKs/Web-Console-API/llms.txt.",
        depth: 2,
        // Rewrites llms.txt and llms-full.txt after the inner plugin has written
        // them; see plugins/llms-markdown/postprocess-llms.js.
        postProcess: {
          startHere: [
            {
              title: "SDK getting started",
              url: `${SITE_URL}/docs/APIs-and-SDKs/SDK-Documentation/getting-started.md`,
              description: "Install an ABsmartly SDK, create a context and run your first experiment.",
            },
            {
              title: "SDK guide",
              url: `${SITE_URL}/docs/APIs-and-SDKs/SDK-Documentation.md`,
              description: "How the SDKs assign variants, track exposures and goals, and handle feature flags.",
            },
            {
              title: "Web Console API endpoint index",
              url: `${SITE_URL}/docs/APIs-and-SDKs/Web-Console-API/llms.txt`,
              description: "Every REST endpoint for managing experiments, metrics, goals, teams and settings.",
            },
            {
              title: "Web Console API OpenAPI spec",
              url: `${SITE_URL}/openapi/web-console-api.yaml`,
              description: "Full request/response schemas for the Web Console API.",
            },
            {
              title: "Collector API",
              url: `${SITE_URL}/docs/APIs-and-SDKs/SDK-API/absmartly-collector-api.md`,
              description: "The API the SDKs use to fetch assignments and publish events, for languages without an SDK.",
            },
            {
              title: "Collector API OpenAPI spec",
              url: `${SITE_URL}/openapi/collector-api.yaml`,
              description: "Full request/response schemas for the Collector API.",
            },
            {
              title: "MCP server",
              url: `${SITE_URL}/docs/APIs-and-SDKs/MCP-Server/overview.md`,
              description: "Connect AI assistants to ABsmartly through the Model Context Protocol.",
            },
            {
              title: "CLI",
              url: `${SITE_URL}/docs/APIs-and-SDKs/CLI-Documentation.md`,
              description: "Manage experiments and feature flags from a terminal or script.",
            },
            {
              title: "Glossary",
              url: `${SITE_URL}/docs/glossary.md`,
              description: "Key experimentation and ABsmartly concepts.",
            },
          ],
          apiIndexHeader:
            "# ABsmartly Web Console API\n\n" +
            "> REST API for managing experiments, feature flags, metrics, goals, teams and settings in ABsmartly. " +
            "Authenticate with `Authorization: Api-Key <key>` (API key from Settings → API Keys) or a federated OIDC access token. " +
            `Full request/response schemas: ${SITE_URL}/openapi/web-console-api.yaml\n\n` +
            "Some endpoints return HTTP 200 with `ok: false` on failure; always check `ok`.\n\n" +
            `Each endpoint page below is Markdown. The main documentation index is at ${SITE_URL}/llms.txt.\n`,
          fullNote:
            "This file has the guides and the Collector API pages. Web Console API endpoint pages are not " +
            `included: see the endpoint index at ${SITE_URL}/docs/APIs-and-SDKs/Web-Console-API/llms.txt ` +
            `and the OpenAPI specs at ${SITE_URL}/openapi/web-console-api.yaml and ` +
            `${SITE_URL}/openapi/collector-api.yaml.`,
        },
        // A page that fails to convert would still advertise a .md that 404s.
        onRouteError: "throw",
        optionalLinks: [
          {
            title: "Web Console API OpenAPI spec",
            url: `${SITE_URL}/openapi/web-console-api.yaml`,
            description:
              "Full request/response schemas for the Web Console API reference pages.",
          },
          {
            title: "Collector API OpenAPI spec",
            url: `${SITE_URL}/openapi/collector-api.yaml`,
            description:
              "Full request/response schemas for the SDK Collector API reference pages.",
          },
        ],
        content: {
          enableMarkdownFiles: true,
          enableLlmsFullTxt: true,
          relativePaths: false,
          includeBlog: false,
          includePages: false,
          // Routes carry a trailing slash (trailingSlash: true); match both forms.
          excludeRoutes: ["/search", "/search/", "/search/**"],
          remarkPlugins: [
            require("./plugins/llms-markdown/remark-fix-md-links"),
            require("./plugins/llms-markdown/remark-tight-lists"),
          ],
          beforeDefaultRehypePlugins: [
            [require("./plugins/llms-markdown/rehype-api-markdown"), { siteUrl: SITE_URL }],
            require("./plugins/llms-markdown/rehype-docusaurus-cleanup"),
          ],
        },
      },
    ],
    [
      require.resolve("./plugins/llms-markdown/publish-openapi-specs"),
      {
        specs: {
          "collector-api.yaml": "api-spec.yaml",
          "web-console-api.yaml":
            "node_modules/@absmartly/api-mocks/openapi/openapi.bundle.yaml",
        },
      },
    ],
    [
      "@docusaurus/plugin-ideal-image",
      {
        quality: 70,
        max: 1030, // max resized image's size.
        min: 640, // min resized image's size. if original is lower, use that size.
        steps: 2, // the max number of images generated between min and max (inclusive)
        disableInDev: false,
      },
    ],
    [
      "docusaurus-plugin-openapi-docs",
      {
        id: "apiDocs",
        docsPluginId: "classic",
        config: {
          collector: {
            markdownGenerators: { createApiPageMD: readableCreateApiPageMD },
            specPath: "api-spec.yaml", // Path to designated spec file
            outputDir: "docs/APIs-and-SDKs/SDK-API", // Output directory for generated .mdx docs
            sidebarOptions: {
              sidebarCollapsible: false,
              sidebarCollapsed: false,
            },
          },
          nodeapi: {
            markdownGenerators: { createApiPageMD: readableCreateApiPageMD },
            specPath: "node_modules/@absmartly/api-mocks/openapi/openapi.bundle.yaml",
            outputDir: "docs/APIs-and-SDKs/Web-Console-API", // Output directory for generated .mdx docs
            sidebarOptions: {
              sidebarCollapsible: false,
              sidebarCollapsed: false,
            },
          },
        },
      },
    ],
  ],

  themes: ["docusaurus-theme-openapi-docs", "@docusaurus/theme-mermaid"],

  themeConfig:
    /** @type {import('@docusaurus/preset-classic').ThemeConfig} */
    ({
      image: "img/og-default.png",
      algolia: {
        appId: "A47TZVJSFX",
        apiKey: "3b31040c2db84765897ab2b3d77208b2",
        indexName: "docs_absmartly",
      },
      colorMode: {
        respectPrefersColorScheme: true,
      },
      docs: {
        sidebar: {
          autoCollapseCategories: true,
          hideable: true,
        },
      },
      navbar: {
        title: "ABsmartly Docs",
        logo: {
          alt: "The ABsmartly logo",
          src: "img/absmartly-icon.png",
          style: {
            height: "2rem",
            width: "auto",
          },
        },
        items: [
          {
            to: "docs/web-console-docs/overview",
            position: "left",
            label: "Product Documentation",
          },
          {
            to: "docs/APIs-and-SDKs/overview",
            position: "left",
            label: "Developer Tools",
          },
          {
            to: "https://absmartly.com/blog",
            position: "left",
            label: "Blog",
          },
          {
            to: "https://github.com/absmartly",
            label: "GitHub",
            position: "right",
          },
        ],
      },
      footer: {
        style: "dark",
        links: [
          {
            title: "Documentation",
            items: [
              {
                label: "Product Docs",
                to: "/docs/get-started",
              },
              {
                label: "SDK Docs",
                to: "/docs/APIs-and-SDKs/SDK-Documentation",
              },
              {
                label: "API Docs",
                to: "/docs/APIs-and-SDKs/SDK-API/absmartly-collector-api",
              },
              {
                label: "MCP Server",
                to: "/docs/APIs-and-SDKs/MCP-Server/overview",
              },
            ],
          },
          {
            title: "More",
            items: [
              {
                label: "Homepage",
                href: "https://absmartly.com",
              },
              {
                label: "Blog",
                href: "https://www.absmartly.com/blog",
              },
              {
                label: "GitHub",
                href: "https://github.com/absmartly",
              },
            ],
          },
          {
            title: "Social Media",
            items: [
              {
                label: "LinkedIn",
                href: "https://www.linkedin.com/company/absmartly",
              },
            ],
          },
        ],
        copyright: `&copy; Copyright ${new Date().getFullYear()} ABsmartly B.V.`,
        logo: {
          src: "img/absmartly-icon.png",
          alt: "The ABsmartly Logo",
          style: { width: "3rem" },
        },
      },
      prism: {
        theme: lightCodeTheme,
        darkTheme: darkCodeTheme,
        additionalLanguages: [
          "dart",
          "php",
          "go",
          "go-module",
          "java",
          "scala",
          "gradle",
          "ruby",
          "swift",
          "csharp",
        ],
      },
    }),
};

module.exports = config;
