const test = require("node:test");
const assert = require("node:assert");
const { createLlmsTxtWrapper, createValidateOptions } = require("./llms-txt-wrapper")._internal;

const rehypeApiMarkdown = require("./rehype-api-markdown");
const tick = () => new Promise((r) => setTimeout(r, 5));
const cleanup = () => {};

function fakeInner(calls, created, replaceKeys = []) {
  return async () => (context, options) => {
    created.push(options);
    return {
      name: "inner",
      loadContent: () => "inner-content",
      async postBuild() {
        calls.push("inner:start");
        const [plugin, apiOptions] = options.content.beforeDefaultRehypePlugins[0];
        assert.strictEqual(plugin, rehypeApiMarkdown);
        for (const key of replaceKeys) apiOptions.onReplaced(key);
        await tick();
        calls.push("inner:end");
      },
    };
  };
}

const INDEX = new Map([["GET /a", { pageUrl: "https://x/a" }]]);

test("postBuild loads the API index, converts pages with it, then post-processes with it", async () => {
  const calls = [];
  const created = [];
  const wrapper = createLlmsTxtWrapper({
    loadInner: fakeInner(calls, created, ["GET /a"]),
    loadApiIndex: async (siteDir, titles, siteUrl) => {
      await tick();
      calls.push(`index:${siteDir}:${titles.get("GET /a")}:${siteUrl}`);
      return INDEX;
    },
    postProcess: async (outDir, options, index, siteUrl) => {
      assert.strictEqual(index, INDEX);
      calls.push(`post:${outDir}:${options.marker}:${siteUrl}`);
    },
  });
  const options = {
    depth: 2,
    postProcess: { marker: "m" },
    apiTitles: new Map([["GET /a", "A"]]),
    content: { beforeDefaultRehypePlugins: [cleanup] },
  };
  const plugin = await wrapper({ siteDir: "/site", siteConfig: { url: "https://site" } }, options);
  assert.deepStrictEqual(created[0], { depth: 2, content: { beforeDefaultRehypePlugins: [cleanup] } });
  assert.strictEqual(plugin.name, "inner");
  assert.strictEqual(plugin.loadContent(), "inner-content");
  await plugin.postBuild({ outDir: "/out" });
  assert.deepStrictEqual(calls, ["index:/site:A:https://site", "inner:start", "inner:end", "post:/out:m:https://site"]);
  const [[plugin0, apiOptions], next] = created[1].content.beforeDefaultRehypePlugins;
  assert.strictEqual(plugin0, rehypeApiMarkdown);
  assert.strictEqual(apiOptions.index, INDEX);
  assert.strictEqual(apiOptions.siteUrl, "https://site");
  assert.strictEqual(next, cleanup);
});

test("postBuild fails when API pages were not all replaced", async () => {
  let postProcessed = false;
  const wrapper = createLlmsTxtWrapper({
    loadInner: fakeInner([], []),
    loadApiIndex: async () => INDEX,
    postProcess: async () => {
      postProcessed = true;
    },
  });
  const plugin = await wrapper({ siteDir: "/site" }, {});
  await assert.rejects(plugin.postBuild({ outDir: "/out" }), /Only 0 of 1[\s\S]*GET \/a/);
  assert.strictEqual(postProcessed, false);
});

test("validateOptions validates without postProcess and apiTitles and keeps them on the result", () => {
  let seen;
  const titles = new Map();
  const validateOptions = createValidateOptions(() => ({ options, validate }) => {
    seen = options;
    return { ...validate(options), id: "default" };
  });
  const result = validateOptions({
    options: { depth: 2, postProcess: { a: 1 }, apiTitles: titles },
    validate: (o) => ({ ...o, validated: true }),
  });
  assert.deepStrictEqual(seen, { depth: 2 });
  assert.deepStrictEqual(result, { depth: 2, validated: true, id: "default", postProcess: { a: 1 }, apiTitles: titles });
});

test("the exported validateOptions runs the real inner validation", () => {
  const { validateOptions } = require("./llms-txt-wrapper");
  const { normalizePluginOptions } = require("@docusaurus/utils-validation");
  const result = validateOptions({
    options: { depth: 2, postProcess: { marker: 1 } },
    validate: normalizePluginOptions,
  });
  assert.strictEqual(result.depth, 2);
  assert.deepStrictEqual(result.postProcess, { marker: 1 });
  assert.throws(
    () => validateOptions({ options: { depth: "deep" }, validate: normalizePluginOptions }),
    /"depth" must be a number/,
  );
});

test("validateOptions passes inner validation errors through", () => {
  const validateOptions = createValidateOptions(() => () => {
    throw new Error("bad option");
  });
  assert.throws(() => validateOptions({ options: {}, validate: (o) => o }), /bad option/);
});
