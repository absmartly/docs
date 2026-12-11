// Wraps @docusaurus/plugin-content-docs so every docs permalink is lowercase.
// Netlify 301-redirects any HTML URL with an uppercase letter to its lowercase
// form, and this can't be turned off, so mixed-case routes (from dir and file
// names like `APIs-and-SDKs`) would cost every visitor and crawler a redirect
// and make canonical URLs point at redirects. Source files keep their names;
// only the URLs change, so file links, sidebar labels and edit URLs are untouched.
const docsPluginModule = require("@docusaurus/plugin-content-docs");

const docsPlugin = docsPluginModule.default;

function lowercasePermalinks(value) {
  if (Array.isArray(value)) {
    value.forEach(lowercasePermalinks);
  } else if (value && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if ((key === "permalink" || key === "slug") && typeof v === "string") {
        value[key] = v.toLowerCase();
      } else {
        lowercasePermalinks(v);
      }
    }
  }
  return value;
}

async function lowercaseDocsPlugin(context, options) {
  const plugin = await docsPlugin(context, options);
  const loadContent = plugin.loadContent.bind(plugin);
  return {
    ...plugin,
    async loadContent() {
      const content = await loadContent();
      content.loadedVersions.forEach((version) => {
        lowercasePermalinks(version.docs);
        lowercasePermalinks(version.categoryGeneratedIndices);
        lowercasePermalinks(version.sidebars);
      });
      return content;
    },
  };
}

module.exports = lowercaseDocsPlugin;
module.exports.default = lowercaseDocsPlugin;
module.exports.validateOptions = docsPluginModule.validateOptions;
module.exports.lowercasePermalinks = lowercasePermalinks;
