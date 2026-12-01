const test = require("node:test");
const assert = require("node:assert");
const { createLlmsTxtWrapper, createValidateOptions } = require("./llms-txt-wrapper")._internal;

test("postBuild sets the API index, then awaits the inner postBuild, then post-processes", async () => {
  const calls = [];
  const tick = () => new Promise((r) => setTimeout(r, 5));
  let innerOptions;
  const wrapper = createLlmsTxtWrapper({
    loadInner: async () => (context, options) => {
      innerOptions = options;
      return {
        name: "inner",
        loadContent: () => "inner-content",
        async postBuild() {
          calls.push("inner:start");
          await tick();
          calls.push("inner:end");
        },
      };
    },
    buildIndex: async (siteDir) => {
      await tick();
      calls.push(`index:${siteDir}`);
    },
    verifyApiPages: () => calls.push("verify"),
    postProcess: async (outDir, options) => {
      calls.push(`post:${outDir}:${options.marker}`);
    },
  });
  const plugin = await wrapper({ siteDir: "/site" }, { depth: 2, postProcess: { marker: "m" } });
  assert.deepStrictEqual(innerOptions, { depth: 2 }, "postProcess must not reach the inner plugin");
  assert.strictEqual(plugin.name, "inner");
  assert.strictEqual(plugin.loadContent(), "inner-content");
  await plugin.postBuild({ outDir: "/out" });
  assert.deepStrictEqual(calls, ["index:/site", "inner:start", "inner:end", "verify", "post:/out:m"]);
});

test("postBuild fails when API pages were not all replaced", async () => {
  let postProcessed = false;
  const wrapper = createLlmsTxtWrapper({
    loadInner: async () => () => ({ async postBuild() {} }),
    buildIndex: async () => {},
    verifyApiPages: () => {
      throw new Error("Only 0 of 2 API endpoint pages");
    },
    postProcess: async () => {
      postProcessed = true;
    },
  });
  const plugin = await wrapper({ siteDir: "/site" }, {});
  await assert.rejects(plugin.postBuild({ outDir: "/out" }), /Only 0 of 2/);
  assert.strictEqual(postProcessed, false);
});

test("the default wrapper verifies with the spec index's completeness check", () => {
  const { defaultDeps } = require("./llms-txt-wrapper")._internal;
  const si = require("./api/spec-index");
  assert.strictEqual(defaultDeps.verifyApiPages, si.assertAllEndpointsReplaced);
});

test("validateOptions validates without postProcess and keeps it on the result", () => {
  let seen;
  const validateOptions = createValidateOptions(() => ({ options, validate }) => {
    seen = options;
    return { ...validate(options), id: "default" };
  });
  const result = validateOptions({
    options: { depth: 2, postProcess: { a: 1 } },
    validate: (o) => ({ ...o, validated: true }),
  });
  assert.deepStrictEqual(seen, { depth: 2 });
  assert.deepStrictEqual(result, { depth: 2, validated: true, id: "default", postProcess: { a: 1 } });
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
