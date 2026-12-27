// Transform Vite's JavaScript output, never its governed JSON input.
const sourceFiles = [
  "/apps/web/src/content/fallbackArchitectureV3/bundled-lunation-book-cards-v3.json",
  "/apps/web/src/content/fallbackArchitectureV3/bundled-sky-core-rows-v3.json",
  "/apps/web/src/content/fallbackArchitectureV3/initial-sky-core-transport-v1.json",
  "/apps/web/src/content/fallbackArchitectureV3/deferred-reader-support-transport-v1.json",
  "/apps/web/src/content/fallbackArchitectureV3/bundled-sky-placement-rows-v3.json",
  "/apps/web/src/content/fallbackArchitectureV3/bundled-deferred-core-rows-v3.json",
  "/apps/web/src/content/fallbackArchitectureV3/bundled-transit-core-authored-cards-v3.json",
  "/apps/web/src/content/fallbackArchitectureV3/bundled-relationship-hook-rows-v3.json",
  "/apps/web/src/content/fallbackArchitectureV3/bundled-relationship-authored-cards-v3.json"
];

// Repeated paragraphs can be shared even when each pair has a unique closing.
// Restrict this to body values in the relationship JSON module. The normal
// literal pass below can then intern the identical paragraphs across readings.
function exposeRelationshipParagraphs(code, parse) {
  const pieces = [];
  let cursor = 0;
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (node.type === "Property" && (node.key.name ?? node.key.value) === "body"
      && node.value.type === "Literal" && typeof node.value.value === "string" && node.value.value.includes("\n\n")) {
      const { start, end, value } = node.value;
      pieces.push(code.slice(cursor, start), JSON.stringify(value.split("\n\n")), '.join("\\n\\n")');
      cursor = end;
      return;
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child === "object") visit(child);
    }
  }
  visit(parse(code));
  return pieces.join("") + code.slice(cursor);
}

export function internJsonStringLiterals(code, parse, minimumLength = 80) {
  const ast = parse(code);
  const names = new Set();
  const strings = new Map();
  function visit(node, parent, key) {
    if (!node || typeof node !== "object") return;
    if (node.type === "Identifier") names.add(node.name);
    if (node.type === "Literal" && typeof node.value === "string" && node.value.length >= minimumLength
      && key !== "key"
      && !(key === "source" && ["ImportDeclaration", "ImportExpression", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(parent?.type))
      && !(parent?.type === "ExpressionStatement" && parent.directive)) {
      const occurrences = strings.get(node.value) ?? [];
      occurrences.push(node);
      strings.set(node.value, occurrences);
    }
    for (const [childKey, child] of Object.entries(node)) {
      if (Array.isArray(child)) for (const item of child) visit(item, node, childKey);
      else if (child && typeof child === "object") visit(child, node, childKey);
    }
  }
  visit(ast);
  const declarations = [];
  const replacements = [];
  let index = 0;
  for (const occurrences of strings.values()) {
    if (occurrences.length < 2) continue;
    let name;
    do { name = `$tldrJsonString${index++}`; } while (names.has(name));
    names.add(name);
    const first = occurrences[0];
    declarations.push(`${name}=${code.slice(first.start, first.end)}`);
    for (const node of occurrences) replacements.push({ start: node.start, end: node.end, name });
  }
  if (!replacements.length) return null;
  const parts = [`const ${declarations.join(",")};\n`];
  let cursor = 0;
  for (const replacement of replacements.sort((a, b) => a.start - b.start)) {
    parts.push(code.slice(cursor, replacement.start), replacement.name);
    cursor = replacement.end;
  }
  parts.push(code.slice(cursor));
  return { code: parts.join(""), map: null };
}

export function internPublicJsonStringsPlugin() {
  return {
    name: "tldr-intern-public-json-strings",
    apply: "build",
    enforce: "post",
    transform(code, id) {
      const path = id.replaceAll("\\", "/");
      if (!sourceFiles.some(file => path.endsWith(file))) return;
      const parse = value => this.parse(value);
      if (path.endsWith("/bundled-relationship-authored-cards-v3.json")) {
        code = exposeRelationshipParagraphs(code, parse);
      }
      return internJsonStringLiterals(code, parse, 32);
    }
  };
}

export function internApplicationStringsPlugin() {
  return {
    name: "tldr-intern-application-strings",
    apply: "build",
    enforce: "pre",
    renderChunk(code, chunk, options) {
      const modules = Object.keys(chunk.modules);
      if (options.format !== "es" || /memory/i.test(chunk.name)
        || !modules.some(id => /\/(?:apps|src)\//u.test(id) && !id.includes("node_modules"))
        || modules.some(id => /node_modules\/(?:@supermemory|ogl)\//u.test(id))) return null;
      return internJsonStringLiterals(code, value => this.parse(value));
    }
  };
}
