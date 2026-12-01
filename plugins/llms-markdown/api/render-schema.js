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
    for (const key of ["description", "format", "default", "enum", "const", "title", "items", "additionalProperties", "propertyNames"]) {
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
  for (const kw of ["oneOf", "anyOf"]) {
    const labels = m[kw] && m[kw].map(scalarLabel);
    if (!labels || labels.includes(null)) continue;
    for (const label of labels) if (!m.types.includes(label)) m.types.push(label);
    m[kw] = null;
  }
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

function admonitionLabel(type) {
  return `**${type[0].toUpperCase()}${type.slice(1).toLowerCase()}:**`;
}

function cleanDescription(text) {
  return String(text)
    .replace(/:::(\w+)/g, (_, type) => admonitionLabel(type))
    .replace(/:::/g, "")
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

function mapValue(m) {
  const value = m.additionalProperties;
  return isObj(value) && Object.keys(value).length ? value : null;
}

function hasStructure(m) {
  return Boolean(m.properties.size || m.oneOf || m.anyOf || mapValue(m));
}

function scalarLabel(option) {
  const om = merge(option);
  if (hasStructure(om) || om.types.includes("object") || om.enum || om.description) return null;
  if (om.items && hasStructure(merge(om.items))) return null;
  if (om.const !== undefined) return code(om.const);
  return typeLabel(om) || null;
}

function typeLabel(m) {
  const value = mapValue(m);
  if (value && !m.properties.size) return `map of ${typeLabel(merge(value)) || "any"}`;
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

const MAX_LABEL_FIELDS = 3;

function optionLabels(options) {
  const merged = options.map((opt) => merge(opt));
  return options.map((opt, i) => {
    const om = merged[i];
    if (om.const !== undefined) return code(om.const);
    const consts = constFields(om);
    if (consts.length) return consts.map(code).join(", ");
    if (opt.title || om.title) return opt.title || om.title;
    const names = [...om.properties.keys()];
    if (!names.length) return typeLabel(om) || "any";
    const own = names.filter((n) => !merged.some((other, j) => j !== i && other.properties.has(n)));
    return `object with ${(own.length ? own : names).slice(0, MAX_LABEL_FIELDS).map(code).join(", ")}`;
  });
}

function sharesFieldNames(options) {
  const seen = new Set();
  for (const opt of options) {
    for (const name of merge(opt).properties.keys()) {
      if (seen.has(name)) return true;
      seen.add(name);
    }
  }
  return false;
}

function describe(sentences, hasDescription) {
  if (!sentences.length) return "";
  return hasDescription ? `: ${sentences.join(" ")}` : `. ${sentences.join(" ")}`;
}

function descriptionSentences(m) {
  const sentences = [];
  if (m.description) sentences.push(endSentence(cleanDescription(m.description)));
  const enumVals = Array.isArray(m.enum) ? m.enum : m.items ? merge(m.items).enum : null;
  if (Array.isArray(enumVals) && enumVals.length) sentences.push(`One of: ${enumVals.map(code).join(", ")}.`);
  return sentences;
}

// Lines for the fields of `schema` at nesting `depth` (1 = top level).
// `path` is the chain of schemas currently being rendered (innermost last).
function renderFields(schema, ctx, depth, indent, path) {
  const m = merge(schema);
  const here = path[path.length - 1];
  const lines = [];
  const pad = "  ".repeat(indent);
  for (const [name, prop] of m.properties) {
    lines.push(...renderField(name, prop, { required: m.required.has(name) }, ctx, depth, indent, path));
  }
  const value = mapValue(m);
  if (value) {
    const keyPattern = isObj(m.propertyNames) ? m.propertyNames.pattern : undefined;
    lines.push(...renderField("<key>", value, { keyPattern }, ctx, depth, indent, path));
  }
  for (const kw of ["oneOf", "anyOf"]) {
    if (!m[kw]) continue;
    lines.push(`${pad}One of:`);
    const labels = optionLabels(m[kw]);
    const disambiguate = sharesFieldNames(m[kw]);
    m[kw].forEach((opt, i) => {
      const om = merge(opt);
      lines.push(`${pad}- Option ${i + 1} (${labels[i]})${describe(descriptionSentences(om), Boolean(om.description))}`);
      const option = disambiguate ? labels[i].replace(/`/g, "") : here.option;
      lines.push(...renderNested(opt, here.name, here.label, ctx, depth, indent + 1, path, option));
    });
  }
  return lines;
}

// Nested lines for `target` (already unwrapped from arrays), or [] if it has no structure.
function renderNested(target, name, label, ctx, depth, indent, path, option) {
  if (!hasStructure(merge(target))) return [];
  const key = canon(target);
  const pad = "  ".repeat(indent);
  const onPath = path.find((p) => p.key === key);
  if (onPath) return [`${pad}- (recursive: same shape as ${code(onPath.name || name || "parent")})`];
  if (ctx.seen.has(key)) {
    const first = ctx.seen.get(key);
    const under = first.option ? ` under option ${code(first.option)}` : "";
    return [`${pad}- (same shape as ${code(first.label)}${under} above)`];
  }
  if (depth >= ctx.maxDepth) return [`${pad}- ${OMITTED}`];
  if (label) ctx.seen.set(key, { label, option });
  return renderFields(target, ctx, depth + 1, indent, [...path, { key, name, label, option }]);
}

function renderField(name, prop, { required = false, keyPattern }, ctx, depth, indent, path) {
  const lines = [];
  const m = merge(prop);
  const meta = [];
  const t = typeLabel(m);
  if (t) meta.push(t);
  if (required) meta.push("required");
  if (m.nullable) meta.push("nullable");
  let head = `${"  ".repeat(indent)}- ${code(name)}`;
  if (meta.length) head += ` (${meta.join(", ")})`;

  const sentences = descriptionSentences(m);
  if (m.const !== undefined) sentences.push(`Always ${code(m.const)}.`);
  if (m.default !== undefined) sentences.push(`Default: ${code(m.default)}.`);
  if (m.format) sentences.push(`Format: ${code(m.format)}.`);
  if (keyPattern) sentences.push(`Key pattern: ${code(keyPattern)}.`);

  lines.push(head + describe(sentences, Boolean(m.description)));

  const target = m.types.includes("array") && m.items ? m.items : prop;
  const { label: parent, option } = path[path.length - 1];
  const label = parent ? `${parent}.${name}` : name;
  lines.push(...renderNested(target, name, label, ctx, depth, indent + 1, path, option));
  return lines;
}

function rootBody(schema, m, ctx) {
  if (m.types.includes("array") && !hasStructure(m)) {
    const items = m.items ? renderFields(m.items, ctx, 1, 0, [{ key: canon(m.items), name: null, label: "" }]) : [];
    return items.length ? `Array of:\n\n${items.join("\n")}` : `${typeLabel(m).replace(/^a/, "A")}.`;
  }
  const fields = renderFields(schema, ctx, 1, 0, [{ key: canon(schema), name: null, label: "" }]);
  if (fields.length) return fields.join("\n");
  if (m.types.includes("object")) return m.additionalProperties === false ? "Empty JSON object." : "JSON object (free-form).";
  return m.types.length ? `Type: ${typeLabel(m)}.` : "";
}

// Renders each distinct object schema (by identity) in full only once per call;
// later occurrences become a one-line back-reference.
function renderSchemaFields(schema, { maxDepth = 6 } = {}) {
  if (!isObj(schema)) return "";
  const m = merge(schema);
  const description = m.description ? endSentence(cleanDescription(m.description)) : "";
  const body = rootBody(schema, m, { maxDepth, seen: new Map() });
  return [description, body].filter(Boolean).join("\n\n");
}

function canReturnNotOk(schema) {
  const m = merge(schema);
  return [schema, ...(m.oneOf || []), ...(m.anyOf || [])].some((option) => {
    const ok = merge(option).properties.get("ok");
    return ok !== undefined && merge(ok).const === false;
  });
}

module.exports = { renderSchemaFields, canReturnNotOk, admonitionLabel };
