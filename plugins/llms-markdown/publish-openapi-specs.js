// Publishes the raw OpenAPI specs at /openapi/*.yaml, the machine-readable
// source of the API reference pages and their generated Markdown
// (see rehype-api-markdown.js).

const fs = require("fs/promises");
const path = require("path");

module.exports = function publishOpenApiSpecs(context, options) {
  return {
    name: "publish-openapi-specs",
    async postBuild({ outDir }) {
      const target = path.join(outDir, "openapi");
      await fs.mkdir(target, { recursive: true });
      for (const [name, source] of Object.entries(options.specs)) {
        await fs.copyFile(path.resolve(context.siteDir, source), path.join(target, name));
      }
    },
  };
};
