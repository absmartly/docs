// Runs before `yarn build` and `yarn start` (prebuild/prestart). Hand-written pages link to the
// generated API reference pages, which are gitignored, so a fresh clone can't build until they
// exist. Generates them when they are missing; skips when they are there (CI and Netlify already
// run `yarn gen:api`). After a spec change, run `yarn gen:api` yourself: this only checks presence.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const OUTPUT_DIRS = ["docs/APIs-and-SDKs/SDK-API", "docs/APIs-and-SDKs/Web-Console-API"];

/**
 * Output dirs that have no generated overview page (`*.info.mdx`).
 * @param {Record<string, string[] | null>} listings file names per output dir; null when the dir is missing
 */
function dirsMissingApiDocs(listings) {
  return Object.entries(listings)
    .filter(([, files]) => !files || !files.some((f) => f.endsWith(".info.mdx")))
    .map(([dir]) => dir);
}

function listOutputDirs() {
  return Object.fromEntries(OUTPUT_DIRS.map((dir) => {
    const abs = path.join(root, dir);
    return [dir, fs.existsSync(abs) ? fs.readdirSync(abs) : null];
  }));
}

function main() {
  const missing = dirsMissingApiDocs(listOutputDirs());
  if (missing.length === 0) return;
  console.log(`API reference pages missing in ${missing.join(", ")}: generating them (docusaurus gen-api-docs all).`);
  const pkg = require.resolve("@docusaurus/core/package.json", { paths: [root] });
  const bin = path.join(path.dirname(pkg), require(pkg).bin.docusaurus);
  const result = spawnSync(process.execPath, [bin, "gen-api-docs", "all"], { cwd: root, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (require.main === module) main();

module.exports = { dirsMissingApiDocs, OUTPUT_DIRS };
