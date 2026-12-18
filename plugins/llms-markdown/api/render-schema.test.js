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
    properties: { x: { type: "string", description: "x\n  line two" } },
  });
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
  assert.match(out, /^- `two` \(string or integer, nullable\)$/m);
  assert.ok(!out.includes("One of:"));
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

test("a root array renders Array of: and the item fields", () => {
  const out = renderSchemaFields({
    type: "array",
    items: { type: "object", properties: { id: { type: "integer" }, message: { type: "string" } } },
  });
  assert.match(out, /^Array of:\n\n- `id` \(integer\)\n- `message` \(string\)$/);
  assert.strictEqual(renderSchemaFields({ type: "array", items: { type: "string" } }), "Array of string.");
});

test("a free-form root renders its description and JSON object (free-form)", () => {
  assert.strictEqual(
    renderSchemaFields({ type: "object", additionalProperties: true, description: "Usage totals" }),
    "Usage totals.\n\nJSON object (free-form).",
  );
  assert.strictEqual(renderSchemaFields({ type: "object" }), "JSON object (free-form).");
});

test("a root description precedes the fields", () => {
  const out = renderSchemaFields({ type: "object", description: "The thing.", properties: { a: { type: "string" } } });
  assert.strictEqual(out, "The thing.\n\n- `a` (string)");
});

test("additionalProperties renders as a map from the key pattern to the value shape", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: {
      values: {
        type: "object",
        propertyNames: { pattern: "^[0-9]+$" },
        additionalProperties: { type: "object", properties: { v: { type: "string" } } },
      },
      scores: { type: "object", additionalProperties: { type: "number" } },
    },
  });
  assert.match(out, /^- `values` \(map of object\)$/m);
  assert.match(out, /^ {2}- `<key>` \(object\)\. Key pattern: `\^\[0-9\]\+\$`\.$/m);
  assert.match(out, /^ {4}- `v` \(string\)$/m);
  assert.match(out, /^- `scores` \(map of number\)$/m);
  assert.match(out, /^ {2}- `<key>` \(number\)$/m);
});

test("back-references name fields, not options", () => {
  const user = { type: "object", properties: { id: { type: "integer" } } };
  const out = renderSchemaFields({
    oneOf: [
      { type: "object", properties: { experiment: { type: "object", properties: { owner: user } } } },
      { type: "object", properties: { other: user } },
    ],
  });
  assert.ok(out.includes("(same shape as `experiment.owner` above)"), out);
  assert.ok(!out.includes("(option"), out);
});

test("scalar unions render inline", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: { seed: { description: "Seed.", oneOf: [{ type: "integer" }, { type: "string" }] } },
  });
  assert.strictEqual(out, "- `seed` (integer or string): Seed.");
});

test("admonitions in field descriptions keep their label", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: { x: { type: "string", description: "Values.\n:::caution\nOrder may vary.\n:::" } },
  });
  assert.match(out, /`x` \(string\): Values\. \*\*Caution:\*\* Order may vary\.$/m);
});

test("object options are labelled by their distinguishing fields", () => {
  const out = renderSchemaFields({
    oneOf: [
      { type: "object", properties: { id: { type: "integer" }, unit_type_id: { type: "integer" } } },
      { type: "object", properties: { id: { type: "integer" }, name: { type: "string" }, display_name: { type: "string" }, extra: { type: "string" } } },
      { type: "object", properties: { id: { type: "integer" } } },
    ],
  });
  assert.match(out, /^- Option 1 \(object with `unit_type_id`\)$/m);
  assert.match(out, /^- Option 2 \(object with `name`, `display_name`, `extra`\)$/m);
  assert.match(out, /^- Option 3 \(object with `id`\)$/m);
});

test("back-references name the option when options share a field name", () => {
  const e1 = { type: "object", properties: { p: { type: "string" } } };
  const e2 = { type: "object", properties: { q: { type: "string" } } };
  const out = renderSchemaFields({
    type: "object",
    properties: {
      r: {
        oneOf: [
          { type: "object", properties: { experiment: e1, id: { type: "integer" } } },
          { type: "object", properties: { experiment: e2, name: { type: "string" } } },
        ],
      },
      again: e2,
    },
  });
  assert.ok(out.includes("(same shape as `r.experiment` under option `object with name` above)"), out);
});

test("scalar options with an enum or a description stay as options", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: { v: { oneOf: [{ type: "string", enum: ["a", "b"] }, { type: "integer", description: "Count" }] } },
  });
  assert.match(out, /^ {2}One of:$/m);
  assert.match(out, /^ {2}- Option 1 \(string\)\. One of: `a`, `b`\.$/m);
  assert.match(out, /^ {2}- Option 2 \(integer\): Count\.$/m);
});

test("empty-object and scalar roots", () => {
  assert.strictEqual(renderSchemaFields({ type: "object", additionalProperties: false }), "Empty JSON object.");
  assert.strictEqual(renderSchemaFields({ type: "string", format: "binary" }), "Type: string.");
});

test("a union next to fields is its own list item with nested options", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: { a: { type: "string" } },
    oneOf: [
      { type: "object", properties: { b: { type: "string" } } },
      { type: "object", properties: { c: { type: "integer" } } },
    ],
  });
  assert.strictEqual(
    out,
    [
      "- `a` (string)",
      "- One of these shapes:",
      "  - Option 1 (object with `b`)",
      "    - `b` (string)",
      "  - Option 2 (object with `c`)",
      "    - `c` (integer)",
    ].join("\n"),
  );
});

test("options that only list required fields say which fields they require", () => {
  const out = renderSchemaFields({
    type: "object",
    properties: { items: { type: "array", items: { type: "string" } }, page: { type: "integer" }, id: { type: "integer" } },
    anyOf: [{ required: ["items", "page"] }, { required: ["id"] }],
  });
  assert.match(out, /^ {2}- Option 1 \(requires `items`, `page`\)$/m);
  assert.match(out, /^ {2}- Option 2 \(requires `id`\)$/m);
  assert.ok(!out.includes("(any)"), out);
});
