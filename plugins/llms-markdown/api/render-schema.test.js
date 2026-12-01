const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { renderSchemaFields } = require("./render-schema");
const si = require("./spec-index");

const siteDir = path.resolve(__dirname, "../../..");

test("allOf merges properties and required markers", () => {
  const out = renderSchemaFields({
    allOf: [
      { type: "object", required: ["a"], properties: { a: { type: "string" } } },
      { type: "object", required: ["b"], properties: { b: { type: "integer" } } },
    ],
  });
  assert.match(out, /^- `a` \(string, required\)/m);
  assert.match(out, /^- `b` \(integer, required\)/m);
});

test("enum, default, format, description, nullable", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: {
      kind: { type: "string", enum: ["a", "b"], default: "a", description: "Kind." },
      at: { type: "string", format: "date-time", nullable: true },
      n: { type: ["integer", "null"] },
    },
  });
  assert.match(out, /`kind` \(string\): Kind\. One of: `a`, `b`\. Default: `a`\./);
  assert.match(out, /`at` \(string, nullable\)\. Format: `date-time`\./);
  assert.match(out, /`n` \(integer, nullable\)/);
});

test("array of objects nests item fields", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: {
      owners: { type: "array", items: { type: "object", properties: { id: { type: "integer" } } } },
      tags: { type: "array", items: { type: "string" } },
    },
  });
  assert.match(out, /^- `owners` \(array of object\)/m);
  assert.match(out, /^ {2}- `id` \(integer\)/m);
  assert.match(out, /`tags` \(array of string\)/);
});

test("oneOf renders labelled options", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: {
      v: {
        oneOf: [
          { title: "Num", type: "object", properties: { x: { type: "number" } } },
          { type: "string" },
        ],
      },
    },
  });
  assert.match(out, /^ {2}One of:/m);
  assert.match(out, /^ {2}- Option 1 \(Num\)/m);
  assert.match(out, /^ {4}- `x` \(number\)/m);
  assert.match(out, /^ {2}- Option 2 \(string\)/m);
});

test("self-referencing schema terminates", () => {
  const node = { type: "object", properties: {} };
  node.properties.children = { type: "array", items: node };
  const out = renderSchemaFields(node);
  assert.match(out, /recursive: same shape as `children`/);
});

test("depth cap emits omission note", () => {
  const out = renderSchemaFields(
    {
      type: "object",
      properties: {
        a: { type: "object", properties: { b: { type: "object", properties: { c: { type: "string" } } } } },
      },
    },
    { maxDepth: 2 }
  );
  assert.match(out, /nested fields omitted; see the OpenAPI spec/);
  assert.ok(!out.includes("`c`"));
});

test("descriptions are cleaned", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: { x: { type: "string", description: "x :::\nline two" } },
  });
  assert.ok(!out.includes(":::"));
  assert.ok(!out.includes("\nline"));
  assert.match(out, /x line two/);
});

test("real ExperimentInput includes unit_type_id and owners", async () => {
  const specs = await si.loadDereferencedSpecs(siteDir);
  const out = renderSchemaFields(specs.get("webConsole").components.schemas.ExperimentInput);
  assert.match(out, /`unit_type_id`/);
  assert.match(out, /`owners`/);
});

test("schema's own description/default/format/enum beat allOf members", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: {
      f: {
        description: "Specific",
        default: "own",
        format: "own-fmt",
        enum: ["own"],
        allOf: [{ type: "string", description: "Generic", default: "gen", format: "gen-fmt", enum: ["gen"] }],
      },
    },
  });
  assert.match(out, /`f` \(string\): Specific\. One of: `own`\. Default: `own`\. Format: `own-fmt`\./);
  assert.ok(!out.includes("Generic") && !out.includes("gen"));
});

test("allOf nested inside a property and inside array items", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: {
      p: { allOf: [{ properties: { a: { type: "string" } } }, { properties: { b: { type: "string" } } }] },
      list: {
        type: "array",
        items: { allOf: [{ properties: { c: { type: "string" } } }, { properties: { d: { type: "string" } } }] },
      },
    },
  });
  assert.match(out, /^ {2}- `a` \(string\)/m);
  assert.match(out, /^ {2}- `b` \(string\)/m);
  assert.match(out, /^- `list` \(array of object\)/m);
  assert.match(out, /^ {2}- `c` \(string\)/m);
  assert.match(out, /^ {2}- `d` \(string\)/m);
});

test("array whose item is an allOf of scalar + constraints", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: { ids: { type: "array", items: { allOf: [{ type: "integer" }, { format: "int64" }] } } },
  });
  assert.match(out, /`ids` \(array of integer\)/);
});

test("null alternative in anyOf/oneOf folds into nullable", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: {
      one: { anyOf: [{ type: "string" }, { type: "null" }] },
      two: { oneOf: [{ type: "string" }, { type: "integer" }, { type: "null" }] },
    },
  });
  assert.match(out, /^- `one` \(string, nullable\)$/m);
  assert.ok(!out.includes("Option 3") && !out.includes("(any)"));
  assert.match(out, /^- `two` \(nullable\)/m);
  assert.match(out, /Option 1 \(string\)/);
  assert.match(out, /Option 2 \(integer\)/);
  assert.strictEqual(out.split("One of:").length - 1, 1);
});

test("required inside an option is honoured", () => {
  const out = renderSchemaFields({
    oneOf: [
      { title: "A", type: "object", required: ["x"], properties: { x: { type: "string" }, y: { type: "string" } } },
      { title: "B", type: "object", properties: { z: { type: "string" } } },
    ],
  });
  assert.match(out, /^ {2}- `x` \(string, required\)/m);
  assert.match(out, /^ {2}- `y` \(string\)$/m);
  assert.match(out, /^- Option 2 \(B\)/m);
});

test("same schema object is rendered in full only once", () => {
  const user = { type: "object", properties: { id: { type: "integer" }, email: { type: "string" } } };
  const out = renderSchemaFields({
    type: "object",
    properties: {
      owner: user,
      editors: { type: "array", items: user },
      reviewer: { anyOf: [user, { type: "null" }] },
      wrapped: { description: "w", allOf: [user] },
    },
  });
  assert.strictEqual(out.split("`email`").length - 1, 1);
  assert.strictEqual(out.split("(same shape as `owner` above)").length - 1, 3);
});

test("every schema in both real specs renders without throwing", async () => {
  const specs = await si.loadDereferencedSpecs(siteDir);
  const sizes = [];
  for (const [key, spec] of specs) {
    for (const [name, schema] of Object.entries((spec.components && spec.components.schemas) || {})) {
      const out = renderSchemaFields(schema);
      assert.strictEqual(typeof out, "string");
      sizes.push([`${key}:${name}`, out.length]);
    }
  }
  sizes.sort((a, b) => b[1] - a[1]);
  console.log("largest rendered schemas:", JSON.stringify(sizes.slice(0, 5)));
  assert.ok(sizes.length > 100);
  const input = sizes.find(([n]) => n === "webConsole:ExperimentInput");
  assert.ok(input[1] < 40000, `ExperimentInput is ${input[1]} chars`);
});

test("const renders as Always and labels the options it discriminates", () => {
  const out = renderSchemaFields({
    oneOf: [
      { type: "object", required: ["ok"], properties: { ok: { const: true }, id: { type: "integer" } } },
      { type: "object", required: ["ok"], properties: { ok: { const: false } } },
    ],
  });
  assert.match(out, /^- Option 1 \(`ok: true`\)$/m);
  assert.match(out, /^- Option 2 \(`ok: false`\)$/m);
  assert.match(out, /^ {2}- `ok` \(boolean, required\)\. Always `true`\.$/m);
  assert.match(out, /^ {2}- `ok` \(boolean, required\)\. Always `false`\.$/m);
});
