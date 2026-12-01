const OMITTED = "(nested fields omitted; see the OpenAPI spec)";

function isObj(v) {
  return v && typeof v === "object" && !Array.isArray(v);
}

// Flatten allOf (recursively) into one view of the schema. Cycle-safe.
function merge(schema, seen = new Set()) {
  const m = {
    types: [],
    properties: new Map(),
    required: new Set(),
    oneOf: null,
    anyOf: null,
    nullable: false,
  };
  const visit = (s) => {
    if (!isObj(s) || seen.has(s)) return;
    seen.add(s);
    if (Array.isArray(s.allOf)) s.allOf.forEach(visit);
    const t = Array.isArray(s.type) ? s.type : s.type ? [s.type] : [];
    for (const x of t) {
      if (x === "null") m.nullable = true;
      else if (!m.types.includes(x)) m.types.push(x);
    }
    if (s.nullable === true) m.nullable = true;
    if (isObj(s.properties)) {
      for (const [k, v] of Object.entries(s.properties)) {
        const prev = m.properties.get(k);
        m.properties.set(k, prev && prev !== v ? { allOf: [prev, v] } : v);
      }
    }
    if (Array.isArray(s.required)) s.required.forEach((r) => m.required.add(r));
    for (const key of ["description", "format", "default", "enum"]) {
      if (m[key] === undefined && s[key] !== undefined) m[key] = s[key];
    }
    if (m.title === undefined && s.title) m.title = s.title;
    if (isObj(s.items)) m.items = m.items && m.items !== s.items ? { allOf: [m.items, s.items] } : s.items;
    if (Array.isArray(s.oneOf) && !m.oneOf) m.oneOf = s.oneOf;
    if (Array.isArray(s.anyOf) && !m.anyOf) m.anyOf = s.anyOf;
  };
  visit(schema);
  if (!m.types.length) {
    if (m.properties.size) m.types.push("object");
    else if (m.items) m.types.push("array");
  }
  return m;
}

function cleanDescription(text) {
  return String(text)
    .replace(/:::\w*/g, "")
    .replace(/\s*\n\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function endSentence(text) {
  return /[.!?:]$/.test(text) ? text : `${text}.`;
}

function code(v) {
  return `\`${typeof v === "string" ? v : JSON.stringify(v)}\``;
}

function typeLabel(m) {
  if (m.types.includes("array")) {
    if (!m.items) return "array";
    const im = merge(m.items);
    const inner = im.types.length ? im.types.join(" or ") : im.oneOf || im.anyOf ? "object" : "any";
    return `array of ${inner}`;
  }
  return m.types.join(" or ");
}

function optionLabel(opt) {
  const om = merge(opt);
  return opt && opt.title ? opt.title : om.title || typeLabel(om) || "any";
}

// Lines for the fields of schema `schema` at nesting `depth` (1 = top level).
function renderFields(schema, ctx, depth, indent, path) {
  const m = merge(schema);
  const lines = [];
  const pad = "  ".repeat(indent);
  for (const [name, prop] of m.properties) {
    renderField(name, prop, m.required.has(name), ctx, depth, indent, path, lines);
  }
  for (const [kw, label] of [["oneOf", "One of:"], ["anyOf", "One of:"]]) {
    if (!m[kw]) continue;
    lines.push(`${pad}${label}`);
    m[kw].forEach((opt, i) => {
      lines.push(`${pad}- Option ${i + 1} (${optionLabel(opt)})`);
      lines.push(...renderChildren(opt, ctx, depth, indent + 1, path, null));
    });
  }
  return lines;
}

// Children (properties / array items / alternatives) of a schema, or [] if none.
function renderChildren(schema, ctx, depth, indent, path, fieldName) {
  const m = merge(schema);
  const target = m.types.includes("array") && m.items ? m.items : schema;
  const tm = target === schema ? m : merge(target);
  if (!tm.properties.size && !tm.oneOf && !tm.anyOf) return [];
  const pad = "  ".repeat(indent);
  if (path.some((p) => p.schema === target)) {
    const first = path.find((p) => p.schema === target);
    return [`${pad}- (recursive: same shape as ${code(first.name || fieldName || "parent")})`];
  }
  if (depth >= ctx.maxDepth) return [`${pad}- ${OMITTED}`];
  return renderFields(target, ctx, depth + 1, indent, [...path, { schema: target, name: fieldName }]);
}

function renderField(name, prop, required, ctx, depth, indent, path, lines) {
  const m = merge(prop);
  const meta = [];
  const t = typeLabel(m);
  if (t) meta.push(t);
  if (required) meta.push("required");
  if (m.nullable) meta.push("nullable");
  let head = `${"  ".repeat(indent)}- ${code(name)}`;
  if (meta.length) head += ` (${meta.join(", ")})`;

  const sentences = [];
  if (m.description) {
    const d = cleanDescription(m.description);
    if (d) sentences.push(endSentence(d));
  }
  const enumVals = Array.isArray(m.enum) ? m.enum : m.items ? merge(m.items).enum : null;
  if (Array.isArray(enumVals) && enumVals.length) {
    sentences.push(`One of: ${enumVals.map(code).join(", ")}.`);
  }
  if (m.default !== undefined) sentences.push(`Default: ${code(m.default)}.`);
  if (m.format) sentences.push(`Format: ${code(m.format)}.`);

  const hasDesc = m.description && cleanDescription(m.description);
  if (sentences.length) head += hasDesc ? `: ${sentences.join(" ")}` : `. ${sentences.join(" ")}`;
  lines.push(head);

  // Nested structure: the property's own shape, or its array items' shape.
  const itemTarget = m.types.includes("array") && m.items ? m.items : prop;
  const im = merge(itemTarget);
  if (!im.properties.size && !im.oneOf && !im.anyOf) return;
  const childIndent = indent + 1;
  if (path.some((p) => p.schema === itemTarget) || path.some((p) => p.schema === prop)) {
    const hit = path.find((p) => p.schema === itemTarget || p.schema === prop);
    lines.push(`${"  ".repeat(childIndent)}- (recursive: same shape as ${code(hit.name || name)})`);
    return;
  }
  if (depth >= ctx.maxDepth) {
    lines.push(`${"  ".repeat(childIndent)}- ${OMITTED}`);
    return;
  }
  lines.push(...renderFields(itemTarget, ctx, depth + 1, childIndent, [...path, { schema: itemTarget, name }]));
}

function renderSchemaFields(schema, { maxDepth = 6 } = {}) {
  if (!isObj(schema)) return "";
  const ctx = { maxDepth };
  return renderFields(schema, ctx, 1, 0, [{ schema, name: null }]).join("\n");
}

module.exports = { renderSchemaFields };
