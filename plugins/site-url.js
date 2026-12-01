// The one place the site's absolute URL comes from. Netlify deploy previews and
// branch deploys build with their own origin (DEPLOY_PRIME_URL), so the
// agent-facing output of a preview (llms.txt, pointer lines, API Markdown, copy
// menu) links to the preview, not to production. Every other build, including
// local ones, uses the production URL.
// Server-side only: client code takes the URL from siteConfig.url.

const PRODUCTION_URL = "https://docs.absmartly.com";
const PREVIEW_CONTEXTS = ["deploy-preview", "branch-deploy"];

function siteUrl(env = process.env) {
  if (PREVIEW_CONTEXTS.includes(env.CONTEXT) && env.DEPLOY_PRIME_URL) {
    return env.DEPLOY_PRIME_URL.replace(/\/+$/, "");
  }
  return PRODUCTION_URL;
}

module.exports = { siteUrl, PRODUCTION_URL };
