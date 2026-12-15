import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { build, transform } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiRoot = path.join(repoRoot, "api");
const runtimeTypeScriptImports = [];

function apiTypeScriptFiles(root) {
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(root, entry.name);
    if (entry.isDirectory()) return apiTypeScriptFiles(absolutePath);
    return entry.name.endsWith(".ts") ? [absolutePath] : [];
  });
}

for (const absolutePath of apiTypeScriptFiles(apiRoot).sort()) {
  const fileName = path.relative(apiRoot, absolutePath);
  const source = fs.readFileSync(absolutePath, "utf8");
  const staticImportPattern = /\b(?:import|export)\s+([^;]*?)\s+from\s+["'](\.[^"']+\.ts)["'];/gu;
  const dynamicImportPattern = /\bimport\(\s*["'](\.[^"']+\.ts)["']\s*\)/gu;

  for (const match of source.matchAll(staticImportPattern)) {
    const statement = match[0].trim();
    if (/^(?:import|export)\s+type\b/u.test(statement)) continue;
    runtimeTypeScriptImports.push(`${fileName}: ${match[2]}`);
  }

  for (const match of source.matchAll(dynamicImportPattern)) {
    runtimeTypeScriptImports.push(`${fileName}: ${match[1]}`);
  }
}

assert.deepEqual(
  runtimeTypeScriptImports,
  [],
  `Runtime API imports must use emitted .js specifiers:\n${runtimeTypeScriptImports.join("\n")}`
);

const buildRoot = fs.mkdtempSync(path.join(os.tmpdir(), "tldrastro-production-health-"));
const bundledHealthPath = path.join(buildRoot, "health.mjs");

// Bundling resolves extensionless imports that native production ESM rejects.
fs.writeFileSync(path.join(buildRoot, "package.json"), JSON.stringify({ type: "module" }));
for (const module of ["verifiedSkyCache", "astrologyFacts"]) {
  const source = fs.readFileSync(path.join(repoRoot, "apps/web/src/services", `${module}.ts`), "utf8");
  const emitted = await transform(source, { loader: "ts", format: "esm", target: "node22" });
  fs.writeFileSync(path.join(buildRoot, `${module}.js`), emitted.code);
}
const nativeImport = spawnSync(process.execPath, [
  "--input-type=module", "--eval",
  `await import(${JSON.stringify(pathToFileURL(path.join(buildRoot, "verifiedSkyCache.js")).href)});`
], { encoding: "utf8" });
assert.equal(nativeImport.status, 0, `Production health cache must import in native ESM: ${nativeImport.stderr}`);

const buildResult = await build({
  entryPoints: [path.join(repoRoot, "api", "health.ts")],
  outfile: bundledHealthPath,
  bundle: true,
  format: "esm",
  platform: "node",
  packages: "external",
  metafile: true,
  logLevel: "silent"
});

const bundledInputs = new Set(Object.keys(buildResult.metafile.inputs));
for (const requiredInput of [
  "api/health.ts",
  "api/_lib/content-generation.ts",
  "api/_lib/report-generation.ts",
  "api/_lib/report-owner-voice-corpus-v2.ts"
]) {
  assert.equal(
    bundledInputs.has(requiredInput),
    true,
    `Production health import graph is missing ${requiredInput}.`
  );
}

const healthSource = fs.readFileSync(path.join(repoRoot, "api", "health.ts"), "utf8");
assert.match(healthSource, /import\("\.\/_lib\/content-generation\.js"\)/u);
assert.match(healthSource, /sendJson\(res, ok \? 200 : 503,/u);

// Discover all dependencies, then emit each file independently. A bundle
// would hide extensionless imports in the services shared with the web app.
const privateEntry = "api/admin/user-generated-content.ts";
const privateGraph = await build({
  absWorkingDir: repoRoot, entryPoints: [privateEntry], bundle: true,
  platform: "node", format: "esm", packages: "external", metafile: true, write: false
});
for (const input of Object.keys(privateGraph.metafile.inputs)) {
  const source = fs.readFileSync(path.join(repoRoot, input), "utf8");
  const output = path.join(buildRoot, input.replace(/\.ts$/u, ".js"));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const code = input.endsWith(".ts")
    ? (await transform(source, { loader: "ts", format: "esm", target: "node22" })).code
    : source;
  fs.writeFileSync(output, code);
}
const privateImport = spawnSync(process.execPath, [path.join(buildRoot, privateEntry.replace(/\.ts$/u, ".js"))], { encoding: "utf8" });
assert.equal(privateImport.status, 0, "Private Studio readings must load in native ESM. " + privateImport.stderr);

fs.rmSync(buildRoot, { recursive: true, force: true });

console.log("Production API health import graph checks passed.");
