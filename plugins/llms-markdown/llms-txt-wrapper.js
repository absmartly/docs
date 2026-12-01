// Wraps @signalwire/docusaurus-plugin-llms-txt so the OpenAPI operation index
// is loaded before its postBuild converts pages (rehype-api-markdown reads it).
// Docusaurus runs every plugin's postBuild concurrently, so the index must be
// built inside this postBuild, before awaiting the inner one.

const { loadFreshModule } = require("@docusaurus/utils");
const {
  loadRawSpecsSync,
  listOperations,
  loadDereferencedSpecs,
  buildOperationIndex,
  attachPageUrls,
  setLoadedIndex,
} = require("./api/spec-index");
const { buildTitleMap } = require("./api/api-titles");

async function buildApiIndex(siteDir) {
  const index = buildOperationIndex(await loadDereferencedSpecs(siteDir));
  attachPageUrls(index, siteDir);
  const titles = buildTitleMap(listOperations(loadRawSpecsSync(siteDir)));
  for (const [key, entry] of index) entry.title = titles.get(key).title;
  return index;
}

// Post-processing of the generated llms files (Task 6). No-op for now.
async function postProcessLlms(_outDir, _options) {}

module.exports = async function llmsTxtWrapper(context, options) {
  const { postProcess, ...innerOptions } = options;
  // The package's ESM build uses extensionless imports that Node's native
  // import() rejects; load it the way Docusaurus loads plugins (jiti).
  const innerModule = await loadFreshModule(
    require.resolve("@signalwire/docusaurus-plugin-llms-txt"),
  );
  const innerFactory = innerModule.default ?? innerModule;
  const inner = await innerFactory(context, innerOptions);
  return {
    ...inner,
    async postBuild(props) {
      setLoadedIndex(await buildApiIndex(props.siteDir || context.siteDir));
      await inner.postBuild(props);
      await postProcessLlms(props.outDir, postProcess);
    },
  };
};

module.exports._internal = { buildApiIndex, postProcessLlms };
