import { isInitialSkyReaderHash } from "../apps/web/src/services/initialSkyRoute.mjs";
import { canOpenPreparedSky } from "../apps/web/src/services/preparedSkyRoute.mjs";
import {buildSync} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {deploymentAssetUrl} from './deployment-assets-plugin.mjs';

/** Discover App before the entry waits for React. Direct articles also preload
 * placement rows; the list starts those large downloads after App mounts so
 * its selected publication reads can begin sooner. */
export function skyEntryPreloadPlugin(env = process.env) {
  const primer=buildSync({entryPoints:[fileURLToPath(new URL('../apps/web/src/initialSkyRequestPrimer.ts',import.meta.url))],
    bundle:true,write:false,format:'iife',platform:'browser',minify:true,target:'es2022',metafile:true});
  if(gzipSync(primer.outputFiles[0].contents).length>4_000
    ||Object.keys(primer.metafile.inputs).some(id=>/react|supabase|App\.tsx|generatedContent|contentPublications/u.test(id))) {
    throw new Error('The inline Sky request entry must stay small and independent of UI, sources and login.');
  }
  return {
    name: "tldr-sky-entry-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle }) {
        const app = Object.values(bundle ?? {}).find(chunk => chunk.type === "chunk"
          && (chunk.facadeModuleId?.endsWith("/apps/web/src/App.tsx")
            || Object.keys(chunk.modules ?? {}).some(id => id.endsWith("/apps/web/src/App.tsx"))));
        if (!app) throw new Error("Sky preload could not locate the built App entry.");
        const prepared = Object.values(bundle).find(chunk => chunk.type === "chunk"
          && chunk.facadeModuleId?.endsWith("/PreparedSkyEntry.tsx"));
        if (!prepared) throw new Error("Sky preload could not locate the prepared Sky entry.");
        const bootstrap = Object.values(bundle).find(chunk => chunk.type === "chunk"
          && chunk.facadeModuleId?.endsWith("/initialSkyBootstrap.ts"));
        if (!bootstrap) throw new Error("Sky preload could not locate the independent data entry.");
        const files = new Set();
        const visit = file => {
          if (files.has(file)) return;
          const chunk = bundle[file];
          if (!chunk || chunk.type !== "chunk") throw new Error(`Missing App dependency: ${file}`);
          files.add(file);
          for (const dependency of chunk.imports) visit(dependency);
        };
        // Discover the small request bootstraps before the component graph.
        // Their existing shared promises let the mounted reader join the same
        // calculation and complete publication-ledger reads.
        visit(bootstrap.fileName);
        const bootstrapFiles = [...files].map(file => deploymentAssetUrl(file, env));
        if ([...files].some(file => Object.keys(bundle[file].modules ?? {}).some(id => /\/(?:main\.tsx|react(?:-dom)?\/)/u.test(id)))) {
          throw new Error("Sky data entry must start independently of the component entry.");
        }
        const writing = Object.values(bundle).find(chunk => chunk.type === "chunk"
          && Object.keys(chunk.modules ?? {}).some(id => id.endsWith("/shared/components/FormattedWritingContent.tsx")));
        if (!writing) throw new Error("Sky preload could not locate the complete writing renderer.");
        visit(prepared.fileName);
        visit(writing.fileName);
        const preparedFiles = [...files].map(file => deploymentAssetUrl(file, env));
        files.clear();
        visit(bootstrap.fileName);
        visit(app.fileName);
        visit(writing.fileName);
        const appFiles = [...files].map(file => deploymentAssetUrl(file, env));
        const readerStyles = Object.values(bundle).find(asset => asset.type === "asset"
          && /^assets\/styles-[^/]+\.css$/u.test(asset.fileName));
        if (!readerStyles) throw new Error("Sky preload could not locate the reader stylesheet.");
        const placements = Object.values(bundle).find(chunk => chunk.type === "chunk"
          && Object.keys(chunk.modules ?? {}).some(id => id.endsWith("/fallbackArchitectureV3/bundled-sky-placement-rows-v3.json")));
        if (!placements) throw new Error("Sky preload could not locate the built placement rows.");
        visit(placements.fileName);
        // Direct Calendar visits otherwise wait for App before discovering
        // both route modules. Only hint JS here. Vite still owns CSS order,
        // module execution, and error handling when the route actually opens.
        const calendarFiles = [app.fileName, ...["/routes/CalendarRoute.tsx", "/features/calendar/LunarCalendar.tsx"].map(id => {
          const entry = Object.values(bundle).find(chunk => chunk.type === "chunk" && chunk.facadeModuleId?.endsWith(id));
          if (!entry) throw new Error(`Calendar preload could not locate ${id}.`);
          return entry.fileName;
        })].map(file => deploymentAssetUrl(file, env));
        return [{ tag: "script", injectTo: "head-prepend", children:
          `(()=>{
            if(location.pathname!=="/")return;
            const preload=(items,priority)=>{
              const seen=new Set(Array.from(document.querySelectorAll('link[rel="modulepreload"]'),link=>link.getAttribute("href")));
              for(const file of items){
                const href="/"+file;
                if(seen.has(href))continue;
                seen.add(href);
                const link=document.createElement("link");
                link.rel="modulepreload";link.crossOrigin="";link.fetchPriority=priority;link.href=href;
                document.head.appendChild(link);
              }
            };
            if(/^#\\/?calendar(?:[/?]|$)/.test(location.hash)){
              const params=new URL(location.href).searchParams;
              if(!params.has("code")&&params.get("auth")!=="login")preload(${JSON.stringify(calendarFiles)},"auto");
              return;
            }
            if(!(${isInitialSkyReaderHash.toString()})(location.hash))return;
            const boot=${JSON.stringify(bootstrapFiles)};const files=(${canOpenPreparedSky.toString()})()?${JSON.stringify(preparedFiles)}:!location.hash||/^#\\/?sky\\/?$/.test(location.hash)?${JSON.stringify(appFiles)}:${JSON.stringify([...files].map(file => deploymentAssetUrl(file, env)))};
            preload(boot,"high");window.addEventListener("tldr:sky-bootstrap-started",()=>{const style=document.createElement("link");style.rel="preload";style.as="style";style.crossOrigin="";style.fetchPriority="high";style.href="/${deploymentAssetUrl(readerStyles.fileName, env)}";document.head.appendChild(style);preload(files,"low");},{once:true});
          })();`
        }, {tag:"script",injectTo:"head-prepend",children:primer.outputFiles[0].text}, { tag: "script", injectTo: "head-prepend", children:
          `if(location.pathname==="/"&&(${isInitialSkyReaderHash.toString()})(location.hash)&&!new URL(location.href).searchParams.has("code"))void import("/${deploymentAssetUrl(bootstrap.fileName, env)}").catch(()=>{});`
        }];
      }
    }
  };
}
