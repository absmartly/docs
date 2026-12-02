// Runs after `docusaurus gen-api-docs` (in `yarn gen:api` and scripts/ensure-api-docs.js).
// The openapi plugin writes `info_path` (the API overview page's route) from its `outputDir`, so
// it is mixed-case (`docs/APIs-and-SDKs/Web-Console-API/...`). The API explorer renders it as the
// "Authentication" link client-side, out of reach of the build's link checks, and Netlify would
// 301 the mixed-case URL. Page routes are lowercase (plugins/lowercase-docs), so lowercase it.
const fs = require("fs");
const path = require("path");

const { OUTPUT_DIRS } = require("./ensure-api-docs");

const root = path.resolve(__dirname, "..");

function lowercaseInfoPath(text) {
  return text.replace(/^(info_path:[ \t]*)(\S.*)$/m, (_, key, value) => key + value.toLowerCase());
}

function lowercaseApiInfoPaths(dirs = OUTPUT_DIRS.map((d) => path.join(root, d))) {
  let changed = 0;
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".mdx")) continue;
      const abs = path.join(dir, file);
      const text = fs.readFileSync(abs, "utf8");
      const next = lowercaseInfoPath(text);
      if (next !== text) {
        fs.writeFileSync(abs, next);
        changed += 1;
      }
    }
  }
  return changed;
}

if (require.main === module) {
  console.log(`Lowercased info_path in ${lowercaseApiInfoPaths()} generated API pages.`);
}

module.exports = { lowercaseInfoPath, lowercaseApiInfoPaths };
