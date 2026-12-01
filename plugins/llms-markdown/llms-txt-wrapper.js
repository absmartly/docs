// Wraps @signalwire/docusaurus-plugin-llms-txt so the OpenAPI operation index
// is loaded before its postBuild converts pages (rehype-api-markdown reads it),
// and so the generated llms.txt / llms-full.txt are post-processed after it.
// Docusaurus runs every plugin's postBuild concurrently, so the index must be
// built inside this postBuild, before awaiting the inner one.
//
// Options are the inner plugin's, plus `postProcess` (see postprocess-llms.js).

const { createRequire } = require("module");
const {
  loadRawSpecsSync,
  listOperations,
  loadDereferencedSpecs,
  buildOperationIndex,
  attachPageUrls,
  setLoadedIndex,
  assertAllEndpointsReplaced,
} = require("./api/spec-index");
const { buildTitleMap } = require("./api/api-titles");
const { postProcessLlms } = require("./postprocess-llms");

const INNER = "@signalwire/docusaurus-plugin-llms-txt";

// The package's ESM build uses extensionless imports that Node rejects, so it
// is loaded with jiti, as Docusaurus loads plugins (@docusaurus/utils'
// loadFreshModule). That helper is async and Docusaurus calls validateOptions
// synchronously, so this uses the same jiti, resolved from @docusaurus/utils,
// synchronously.
let innerModule;
function loadInnerModule() {
  if (!innerModule) {
    const jiti = createRequire(require.resolve("@docusaurus/utils"))("jiti");
    innerModule = jiti(__filename, { interopDefault: true })(require.resolve(INNER));
  }
  return innerModule;
}

async function buildApiIndex(siteDir, siteUrl) {
  const index = buildOperationIndex(await loadDereferencedSpecs(siteDir), siteUrl);
  attachPageUrls(index, siteDir, siteUrl);
  const titles = buildTitleMap(listOperations(loadRawSpecsSync(siteDir)));
  for (const [key, entry] of index) {
    const title = titles.get(key);
    if (!title) throw new Error(`No title for ${key}`);
    entry.title = title.title;
  }
  return index;
}

// verifyApiPages runs after the inner postBuild and throws unless every API
// endpoint page was replaced by rehype-api-markdown.
function createLlmsTxtWrapper({ loadInner, buildIndex, verifyApiPages, postProcess }) {
  return async function llmsTxtWrapper(context, options) {
    const { postProcess: postProcessOptions, ...innerOptions } = options;
    const innerFactory = await loadInner();
    const inner = await innerFactory(context, innerOptions);
    // Undefined (no siteConfig) falls back to plugins/site-url.js downstream.
    const siteUrl = context.siteConfig?.url;
    return {
      ...inner,
      async postBuild(props) {
        await buildIndex(props.siteDir || context.siteDir, siteUrl);
        await inner.postBuild(props);
        verifyApiPages();
        await postProcess(props.outDir, postProcessOptions, siteUrl);
      },
    };
  };
}

// Validates the inner plugin's options at config load; `postProcess` is ours.
function createValidateOptions(getInnerValidate) {
  return function validateOptions({ options, validate }) {
    const { postProcess, ...innerOptions } = options;
    const validated = getInnerValidate()({ options: innerOptions, validate });
    return { ...validated, postProcess };
  };
}

const defaultDeps = {
  loadInner: async () => {
    const inner = loadInnerModule();
    return inner.default ?? inner;
  },
  buildIndex: async (siteDir, siteUrl) => setLoadedIndex(await buildApiIndex(siteDir, siteUrl)),
  verifyApiPages: assertAllEndpointsReplaced,
  postProcess: postProcessLlms,
};
const llmsTxtWrapper = createLlmsTxtWrapper(defaultDeps);

module.exports = llmsTxtWrapper;
module.exports.validateOptions = createValidateOptions(() => loadInnerModule().validateOptions);
module.exports._internal = { buildApiIndex, createLlmsTxtWrapper, createValidateOptions, defaultDeps };
