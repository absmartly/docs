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
