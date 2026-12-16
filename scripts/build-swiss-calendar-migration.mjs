// Run once when migrating persisted subscription identities. The previous npm
// package is a test input only. It is never part of the deployed application.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const baseline = "039c5f2c602d8fb74ecab3deb3524075a842973b";
const previous = path.resolve(process.argv[2]);
const target = process.argv[3] ?? "api/_lib/swiss-calendar-legacy.json";
const fromGit = name => execFileSync("git", ["show", baseline + ":" + name], { maxBuffer: 16000000 });
assert.equal(JSON.parse(await readFile(path.join(previous,"package.json"))).version, "0.0.5");
assert((await readFile(path.join(previous,"wasm/swisseph.wasm"))).equals(fromGit("apps/web/public/wasm/swisseph.wasm")));
const cache = path.resolve("node_modules/.cache/tldrastro");
await mkdir(cache, {recursive:true});
const folder = await mkdtemp(path.join(cache,"swiss-cutover-"));
async function service(old) {
  const outfile=path.join(folder,old?"v2.mjs":"v3.mjs");
  await build({entryPoints:["apps/web/src/services/ephemeris.ts"],outfile,platform:"node",format:"esm",
    bundle:true,define:{"import.meta.env":"{}"},logLevel:"silent",
    plugins:[{name:"swiss-cutover",setup(builder){
      builder.onResolve({filter:/^swisseph-wasm$/},()=>({external:true,path:old?path.join(previous,"src/swisseph.js"):"swisseph-wasm"}));
      if (old) builder.onLoad({filter:/\/(?:ephemeris|astrologyFacts)\.ts$/},({path:file})=>({
        loader:"ts",contents:fromGit(path.relative(process.cwd(),file))
      }));
    }}]});
  return import(pathToFileURL(outfile).href);
}
const key=e=>JSON.stringify([e.type,e.planet,e.planets,e.phase,e.direction,e.aspect,e.sign,e.fromSign,e.toSign,e.title]);
const hash=id=>createHash("sha256").update(id).digest("hex").slice(0,24);
const aliases = {};
const observed = new Map();
let checked=0;
try {
  const old=await service(true),next=await service(false);
  // Two local calendar years, plus both adjacent UTC years at cutover.
  for(const year of [2025,2026,2027,2028]) for(const includeVoidOfCourse of [false,true]){
    const [before,after]=await Promise.all([old,next].map(s=>s.getCalendarSubscriptionEvents(year,{includeVoidOfCourse})));
    const byKey=new Map();
    for(const e of before){
      const group=byKey.get(key(e))??[]; group.push(e); byKey.set(key(e),group);
    }
    const used=new Set();
    for(const event of after){
      const matches=(byKey.get(key(event))??[]).filter(e=>Math.abs(Date.parse(e.startsAt)-Date.parse(event.startsAt))<=10*60*1000);
      assert.equal(matches.length,1,year+" "+event.id);
      const legacy=matches[0];
      assert(!used.has(legacy.id)); used.add(legacy.id);
      const lookup=hash(event.id);
      if(observed.has(lookup))assert.equal(observed.get(lookup),legacy.id);
      observed.set(lookup,legacy.id);
      if(event.id!==legacy.id){
        const original=event.type==="void"?event.endsAt:event.startsAt;
        const prior=event.type==="void"?legacy.endsAt:legacy.startsAt;
        const offset=Date.parse(prior)-Date.parse(original);
        assert.equal(event.id.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z$/i,t=>t.endsWith("z")?prior.toLowerCase():prior),legacy.id);
        aliases[lookup]=offset;
      }
      checked++;
    }
    assert.equal(used.size,before.length);
    console.log(year,includeVoidOfCourse,before.length,"unique matches");
  }
  await writeFile(target,JSON.stringify(Object.fromEntries(Object.entries(aliases).sort(([a],[b])=>a.localeCompare(b))),null,2)+"\n");
  console.log({checked,aliases:Object.keys(aliases).length});
}finally{await rm(folder,{recursive:true,force:true})}
