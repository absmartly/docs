const { createRequire } = require("module");
const {
  loadDereferencedSpecs,
  readApiPages,
  buildOperationIndex,
  assertAllEndpointsReplaced,
} = require("./api/spec-index");
const rehypeApiMarkdown = require("./rehype-api-markdown");
const { postProcessLlms } = require("./postprocess-llms");

const INNER = "@signalwire/docusaurus-plugin-llms-txt";

// Loaded with jiti, as Docusaurus does: the package's ESM build has extensionless imports Node rejects.
let innerModule;
function loadInnerModule() {
  if (!innerModule) {
    const jiti = createRequire(require.resolve("@docusaurus/utils"))("jiti");
    innerModule = jiti(__filename, { interopDefault: true })(require.resolve(INNER));
  }
  return innerModule;
}

async function loadApiIndex(siteDir, siteUrl) {
  return buildOperationIndex(await loadDereferencedSpecs(siteDir), readApiPages(siteDir), siteUrl);
}

function withApiMarkdown(innerOptions, apiMarkdownOptions) {
  const content = innerOptions.content ?? {};
  return {
    ...innerOptions,
    content: {
      ...content,
      beforeDefaultRehypePlugins: [
        [rehypeApiMarkdown, apiMarkdownOptions],
        ...(content.beforeDefaultRehypePlugins ?? []),
      ],
    },
  };
}

function createLlmsTxtWrapper({ loadInner, loadApiIndex, postProcess }) {
  return async function llmsTxtWrapper(context, options) {
    const { postProcess: postProcessOptions, ...innerOptions } = options;
    const innerFactory = await loadInner();
    // The inner `docusaurus llms-txt` CLI command can't load the API index, so it would write sparse API pages.
    const { extendCli, ...inner } = await innerFactory(context, innerOptions);
    const siteUrl = context.siteConfig?.url;
    return {
      ...inner,
      async postBuild(props) {
        const index = await loadApiIndex(props.siteDir || context.siteDir, siteUrl);
        const replaced = new Set();
        const converter = await innerFactory(
          context,
          withApiMarkdown(innerOptions, { index, siteUrl, onReplaced: (key) => replaced.add(key) }),
        );
        await converter.postBuild(props);
        assertAllEndpointsReplaced(index, replaced);
        await postProcess(props.outDir, postProcessOptions, index, siteUrl);
      },
    };
  };
}

function createValidateOptions(getInnerValidate) {
  return function validateOptions({ options, validate }) {
    const { postProcess, ...innerOptions } = options;
    const validated = getInnerValidate()({ options: innerOptions, validate });
    return { ...validated, postProcess };
  };
}

const llmsTxtWrapper = createLlmsTxtWrapper({
  loadInner: async () => {
    const inner = loadInnerModule();
    return inner.default ?? inner;
  },
  loadApiIndex,
  postProcess: postProcessLlms,
});

module.exports = llmsTxtWrapper;
module.exports.validateOptions = createValidateOptions(() => loadInnerModule().validateOptions);
module.exports._internal = { createLlmsTxtWrapper, createValidateOptions };
