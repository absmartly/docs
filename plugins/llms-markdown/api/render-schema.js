const OMITTED = "(nested fields omitted; see the OpenAPI spec)";

function isObj(v) {
  return v && typeof v === "object" && !Array.isArray(v);
}

function constType(value) {
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

function isNullSchema(s) {
  return isObj(s) && (s.type === "null" || (Array.isArray(s.enum) && s.enum.length === 1 && s.enum[0] === null));
}

// Flatten allOf (recursively) into one view of the schema. Cycle-safe.
// A schema's own keys take precedence over those of its allOf members.
// `null` alternatives in oneOf/anyOf fold into `nullable`; a single remaining
// alternative is merged in directly.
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
    for (const key of ["description", "format", "default", "enum", "const", "title", "items"]) {
      if (m[key] === undefined && s[key] !== undefined) m[key] = s[key];
    }
    const t = Array.isArray(s.type) ? s.type : s.type ? [s.type] : [];
    for (const x of t) {
      if (x === "null") m.nullable = true;
      else if (!m.types.includes(x)) m.types.push(x);
    }
    if (s.nullable === true) m.nullable = true;
    if (Array.isArray(s.allOf)) s.allOf.forEach(visit);
    if (isObj(s.properties)) {
      for (const [k, v] of Object.entries(s.properties)) {
        const prev = m.properties.get(k);
        m.properties.set(k, prev && prev !== v ? { allOf: [v, prev] } : v);
      }
    }
    if (Array.isArray(s.required)) s.required.forEach((r) => m.required.add(r));
    for (const kw of ["oneOf", "anyOf"]) {
      if (!Array.isArray(s[kw]) || m[kw]) continue;
      const nonNull = s[kw].filter((o) => {
        if (!isNullSchema(o)) return true;
        m.nullable = true;
        return false;
      });
      if (nonNull.length === 1) visit(nonNull[0]);
      else if (nonNull.length > 1) m[kw] = nonNull;
    }
  };
  visit(schema);
  if (!m.types.length) {
    if (m.properties.size) m.types.push("object");
    else if (m.items) m.types.push("array");
    else if (m.const !== undefined && m.const !== null) m.types.push(constType(m.const));
  }
  return m;
}

// Identity key used for dedupe/recursion: unwrap inline wrappers around a
// single referenced schema (allOf of one, or one non-null alternative).
function canon(schema) {
  let s = schema;
  for (let i = 0; i < 10 && isObj(s); i++) {
    if (s.properties || s.items) break;
    const present = ["allOf", "oneOf", "anyOf"]
      .map((k) => (Array.isArray(s[k]) ? s[k].filter((o) => !isNullSchema(o)) : null))
      .filter(Boolean);
    if (present.length === 1 && present[0].length === 1) s = present[0][0];
    else break;
  }
  return s;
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

function constFields(m) {
  return [...m.properties]
    .map(([name, prop]) => [name, merge(prop).const])
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}: ${JSON.stringify(value)}`);
}

function optionLabel(opt) {
  const om = merge(opt);
  if (om.const !== undefined) return code(om.const);
  const consts = constFields(om);
  if (consts.length) return consts.map(code).join(", ");
  return (opt && opt.title) || om.title || typeLabel(om) || "any";
}

// Lines for the fields of `schema` at nesting `depth` (1 = top level).
// `path` is the chain of schemas currently being rendered (innermost last).
function renderFields(schema, ctx, depth, indent, path) {
  const m = merge(schema);
  const here = path[path.length - 1];
  const lines = [];
  const pad = "  ".repeat(indent);
  for (const [name, prop] of m.properties) {
    renderField(name, prop, m.required.has(name), ctx, depth, indent, path, lines);
  }
  for (const kw of ["oneOf", "anyOf"]) {
    if (!m[kw]) continue;
    lines.push(`${pad}One of:`);
    m[kw].forEach((opt, i) => {
      lines.push(`${pad}- Option ${i + 1} (${optionLabel(opt)})`);
      lines.push(...renderNested(opt, here.name, `${here.label} (option ${i + 1})`, ctx, depth, indent + 1, path));
    });
  }
  return lines;
}

// Nested lines for `target` (already unwrapped from arrays), or [] if it has no structure.
function renderNested(target, name, label, ctx, depth, indent, path) {
  const tm = merge(target);
  if (!tm.properties.size && !tm.oneOf && !tm.anyOf) return [];
  const key = canon(target);
  const pad = "  ".repeat(indent);
  const onPath = path.find((p) => p.key === key);
  if (onPath) return [`${pad}- (recursive: same shape as ${code(onPath.name || name || "parent")})`];
  if (ctx.seen.has(key)) return [`${pad}- (same shape as ${code(ctx.seen.get(key))} above)`];
  if (depth >= ctx.maxDepth) return [`${pad}- ${OMITTED}`];
  ctx.seen.set(key, label);
  return renderFields(target, ctx, depth + 1, indent, [...path, { key, name, label }]);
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
  const desc = m.description ? cleanDescription(m.description) : "";
  if (desc) sentences.push(endSentence(desc));
  const enumVals = Array.isArray(m.enum) ? m.enum : m.items ? merge(m.items).enum : null;
  if (Array.isArray(enumVals) && enumVals.length) {
    sentences.push(`One of: ${enumVals.map(code).join(", ")}.`);
  }
  if (m.const !== undefined) sentences.push(`Always ${code(m.const)}.`);
  if (m.default !== undefined) sentences.push(`Default: ${code(m.default)}.`);
  if (m.format) sentences.push(`Format: ${code(m.format)}.`);

  if (sentences.length) head += desc ? `: ${sentences.join(" ")}` : `. ${sentences.join(" ")}`;
  lines.push(head);

  const target = m.types.includes("array") && m.items ? m.items : prop;
  const parent = path[path.length - 1].label;
  const label = parent ? `${parent}.${name}` : name;
  lines.push(...renderNested(target, name, label, ctx, depth, indent + 1, path));
}

// Renders each distinct object schema (by identity) in full only once per call;
// later occurrences become a one-line back-reference.
function renderSchemaFields(schema, { maxDepth = 6 } = {}) {
  if (!isObj(schema)) return "";
  const ctx = { maxDepth, seen: new Map() };
  return renderFields(schema, ctx, 1, 0, [{ key: canon(schema), name: null, label: "" }]).join("\n");
}

function canReturnNotOk(schema) {
  const m = merge(schema);
  return [schema, ...(m.oneOf || []), ...(m.anyOf || [])].some((option) => {
    const ok = merge(option).properties.get("ok");
    return ok !== undefined && merge(ok).const === false;
  });
}

module.exports = { renderSchemaFields, canReturnNotOk };
