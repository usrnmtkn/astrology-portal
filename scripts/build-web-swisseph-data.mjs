import assert from "node:assert/strict";
import fs from "node:fs";
import {createHash} from "node:crypto";

const packageRoot = new URL("../packages/swisseph-wasm/",import.meta.url);
const webRoot = new URL("../apps/web/public/wasm/",import.meta.url);
const loader = fs.readFileSync(new URL("engine.js",packageRoot),"utf8");
for (const name of ["swisseph.data","swisseph.wasm","sepl_12.se3","sepl_24.se3"]) {
  const bytes=fs.readFileSync(new URL("wasm/"+name,packageRoot));
  const hash=createHash("sha256").update(bytes).digest("hex");
  assert(loader.includes(JSON.stringify(name)+": "+JSON.stringify(hash)), "Unverified asset "+name);
  if (name.endsWith(".se3")) continue;
  const target=new URL(name,webRoot);
  if (process.argv.includes("--check")) assert(fs.readFileSync(target).equals(bytes),"Stale web asset "+name);
  else fs.writeFileSync(target,bytes);
}
console.log("Verified Swiss Ephemeris 3.01.01 web assets.");
