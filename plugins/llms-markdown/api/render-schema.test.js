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
