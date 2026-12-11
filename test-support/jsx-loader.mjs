import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import swc from "@swc/core";

const stubs = {
  "@docusaurus/useDocusaurusContext": new URL("./docusaurus-context-stub.mjs", import.meta.url).href,
  "@docusaurus/plugin-content-docs/client": new URL("./docusaurus-docs-stub.mjs", import.meta.url).href,
};
const srcDir = new URL("../src/", import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (stubs[specifier]) return { url: stubs[specifier], shortCircuit: true };
  const isExtensionless = specifier.startsWith(".") && !/\.\w+$/.test(specifier);
  if (isExtensionless && context.parentURL?.startsWith(srcDir)) {
    return nextResolve(`${specifier}.js`, context);
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".css")) {
    return {
      format: "module",
      source: "export default new Proxy({}, { get: (_, name) => String(name) });",
      shortCircuit: true,
    };
  }
  if (url.startsWith(srcDir) && url.endsWith(".js")) {
    const filename = fileURLToPath(url);
    const { code } = await swc.transform(await readFile(filename, "utf8"), {
      filename,
      jsc: {
        parser: { syntax: "ecmascript", jsx: true },
        transform: { react: { runtime: "automatic" } },
        target: "es2022",
      },
      module: { type: "es6" },
    });
    return { format: "module", source: code, shortCircuit: true };
  }
  return nextLoad(url, context);
}
