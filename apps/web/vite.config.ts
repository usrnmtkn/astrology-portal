import { internApplicationStringsPlugin, internPublicJsonStringsPlugin } from "../../scripts/public-json-string-interning-plugin.mjs";
import { sharedReaderAuthoredRowsPlugin } from "../../scripts/reader-authored-sharing-plugin.mjs";
import { studioCoreEditorBoundaryPlugin } from "../../scripts/studio-core-editor-boundary-plugin.mjs";
import { lunationReaderContractPlugin } from '../../scripts/lunation-reader-contract-plugin.mjs';
import { memoryGraphReferencePlugin } from "../../scripts/memory-graph-reference-plugin.mjs";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { appStartupHtmlPlugin } from "../../scripts/app-startup-html-plugin.mjs";
import { deploymentAssetsPlugin } from "../../scripts/deployment-assets-plugin.mjs";
import { skyEntryPreloadPlugin } from "../../scripts/sky-entry-preload-plugin.mjs";
import { previewCompressionPlugin } from "../../scripts/preview-compression-plugin.mjs";
import { staticBrotliAssetsPlugin } from "../../scripts/static-brotli-assets-plugin.mjs";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const apiRoot = resolve(repoRoot, "api");
const adminAppRoot = resolve(repoRoot, "apps/admin");
const swissAssets = ["swisseph.data", "swisseph.wasm", "sepl_12.se3", "sepl_24.se3"].map(name => ({ name,
  source: readFileSync(resolve(repoRoot, "packages/swisseph-wasm/wasm", name)) }));
const swissAssetVersion = createHash("sha256").update(Buffer.concat(swissAssets.map(asset => asset.source))).digest("hex").slice(0,16);

export function versionedSwissAssetsPlugin() {
  return {
    name: "tldr-versioned-swiss-assets",
    generateBundle() {
      for (const asset of swissAssets) this.emitFile({ type: "asset", fileName: "wasm/" + swissAssetVersion + "/" + asset.name, source: asset.source });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const asset = swissAssets.find(a => "/wasm/" + a.name === req.url?.split("?")[0]);
        if (!asset || !["GET", "HEAD"].includes(req.method ?? "GET")) return next();
        res.setHeader("content-type", asset.name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
        res.setHeader("content-length", String(asset.source.byteLength));
        res.setHeader("cache-control", "no-cache");
        res.end(req.method === "HEAD" ? undefined : asset.source);
      });
    }
  } satisfies import("vite").Plugin;
}

export function browserOnlySwissEphemerisPlugin() {
  return {
    name: "tldr-browser-only-swiss-ephemeris",
    apply: "build" as const,
    enforce: "pre" as const,
    transform(code, id) {
      if (id.endsWith("/swisseph-wasm/browser.js")) {
        if (!code.includes('"/wasm/"')) throw new Error("Swiss browser asset root missing");
        return code.replace('"/wasm/"', JSON.stringify("/wasm/" + swissAssetVersion + "/"));
      }
      if (id.endsWith("/swisseph-wasm/wasm/swisseph.js")) {
        // Binary bytes are verified before instantiation. Avoid emitting a
        // redundant unversioned copy through Emscripten's fallback URL.
        return code.replace('new URL("swisseph.wasm",import.meta.url).href', '""');
      }
    }
  };
}

function suppressUnrelatedMonorepoHotUpdatesPlugin() {
  return {
    name: "tldr-suppress-unrelated-monorepo-hot-updates",
    handleHotUpdate(context) {
      if (context.file.startsWith(`${apiRoot}/`) || context.file.startsWith(`${adminAppRoot}/`)) {
        return [];
      }

      return undefined;
    }
  };
}

function localApiRoutePlugin() {
  return {
    name: "tldr-local-api-routes",
    enforce: "pre" as const,
    configureServer(server) {
      const localApiMiddleware = async (req, res, next) => {
        const requestPath = new URL(req.url ?? "/", "http://localhost").pathname;

        if (!requestPath.startsWith("/api/")) {
          next();
          return;
        }

        const routePath = requestPath
          .replace(/^\/api\//, "")
          .split("/")
          .map((segment) => segment.replace(/[^A-Za-z0-9_-]/g, ""))
          .filter(Boolean)
          .join("/");
        const routeFile = resolve(apiRoot, `${routePath}.ts`);

        if (!routeFile.startsWith(`${apiRoot}/`) || !existsSync(routeFile)) {
          next();
          return;
        }

        try {
          const routeModule = await server.ssrLoadModule(pathToFileURL(routeFile).href);
          const handler = routeModule.default;

          if (typeof handler !== "function") {
            throw new Error(`API route ${requestPath} does not export a default handler.`);
          }

          await handler(req, res);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[api] ${requestPath} failed: ${message}`);

          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("content-type", "application/json");
          }

          if (!res.writableEnded) {
            res.end(JSON.stringify({ error: message }));
          }
        }
      };

      server.middlewares.use(localApiMiddleware);

      const middlewareStack = (server.middlewares as { stack?: unknown[] }).stack;
      if (Array.isArray(middlewareStack)) {
        const layer = middlewareStack.pop();
        if (layer) {
          middlewareStack.unshift(layer);
        }
      }
    }
  };
}

// The document's startup sheet already contains loading.css. Keep shared
// components self-styled for standalone Studio, without a duplicate reader sheet.
function readerStartupLoadingStylesPlugin() {
  return {
    name: "reader-startup-loading-styles",
    apply: "build" as const,
    enforce: "pre" as const,
    transform(source: string, id: string) {
      if (!/\/src\/shared\/components\/(?:PageLoading|LoadingIndicator)\.tsx(?:\?|$)/u.test(id)) return null;
      const code = source.replace(/^import\s+["'][^"']*\/styles\/loading\.css["'];?\r?\n/mu, "");
      return code === source ? null : { code, map: null };
    }
  };
}

export default defineConfig(({ mode, command }) => {
  const localEnv = loadEnv(mode, dirname(fileURLToPath(import.meta.url)), "");

  for (const [key, value] of Object.entries(localEnv)) {
    process.env[key] ??= value;
  }

  return {
    plugins: [
      lunationReaderContractPlugin(),
      studioCoreEditorBoundaryPlugin(),
      sharedReaderAuthoredRowsPlugin(),
      memoryGraphReferencePlugin(),
      appStartupHtmlPlugin(),
      deploymentAssetsPlugin(),
      staticBrotliAssetsPlugin(),
      readerStartupLoadingStylesPlugin(),
      skyEntryPreloadPlugin(),
      previewCompressionPlugin(),
      suppressUnrelatedMonorepoHotUpdatesPlugin(),
      localApiRoutePlugin(),
      versionedSwissAssetsPlugin(),
      browserOnlySwissEphemerisPlugin(),
      react(),
      internPublicJsonStringsPlugin(),
      internApplicationStringsPlugin()
    ],
    assetsInclude: ["**/*.wasm"],
    // The Web entry loads theme.css via startup.css before Studio can open.
    // Only omit that identical import in the Web build's lazy Studio sheet.
    css: command === "build" ? {
      postcss: {
        plugins: [{
          postcssPlugin: "reader-shared-startup-theme",
          Once(sheet, { result }) {
            if (result.opts.from !== resolve(adminAppRoot, "src/studio-system.css")) return;
            const theme = resolve(repoRoot, "apps/web/src/styles/theme.css");
            sheet.each(rule => {
              if (rule.source?.input.file === theme) rule.remove();
            });
          }
        }]
      }
    } : undefined,
    // Emit imported JSON as literals so the minifier can compact property keys
    // without retaining an escaped JSON string inside each JavaScript chunk.
    json: { stringify: false },
    worker: {
      format: "es",
      // Use the same content-addressed loader as the page. Separate worker
      // builds otherwise emit a byte-identical copy under the name "browser".
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("/swisseph-wasm/")) return "swisseph";
          }
        }
      },
      plugins: () => [
        deploymentAssetsPlugin(),
        browserOnlySwissEphemerisPlugin()
      ]
    },
    resolve: {
      dedupe: ["react", "react-dom"]
    },
    build: {
      // Match the standalone Studio's compression without changing lazy boundaries.
      minify: "terser",
      terserOptions: { ecma: 2020, compress: { passes: 5, inline: false }, format: { comments: false, ascii_only: true, wrap_func_args: false } },
      manifest: true,
      // Large data registries are route-split and governed by gzip budgets.
      // Use a raw-size advisory that reflects the largest intentional registry.
      chunkSizeWarningLimit: 2200,
      modulePreload: {
        resolveDependencies(_url, deps) {
          return deps.filter((dep) => !dep.includes("swisseph-"));
        }
      },
      rollupOptions: {
        input: {
          reader: resolve(__dirname, "index.html"),
          initialSkyBootstrap: resolve(__dirname, "src/initialSkyBootstrap.ts")
        },
        output: {
          chunkFileNames(chunk) {
            return /^(?:PlanetaryHoroscope|PlanetaryHoroscopeCards|usePlanetaryHoroscopeSources)$/u.test(chunk.name)
              ? "assets/planet-[hash].js"
              : /^(?:HoroscopeContext|HoroscopeSigns)$/u.test(chunk.name)
                ? "assets/horoscope-[hash].js" : "assets/[name]-[hash].js";
          },
          manualChunks(id) {
            // Shared natal identities and traditional rulers must never inherit
            // Studio's lazy editor workspace through its combination selectors.
            if (id.endsWith("/content/natalInsightDefinitions.ts")) return "natal-insight-navigation";
            if (/\/content\/natalInsight(?:Combination|Catalog)\.ts$/u.test(id)) return "natal-insight-facts";
            if (id.endsWith("/content/skySunSeason.ts") || id.endsWith("/services/skyAspectReaderFacts.ts")) return "reader-eligibility";
            // Natal source identities are shared with Studio but load on article intent.
            if (id.endsWith('/content/natalPlacementSourceKeys.ts')) return 'natal-placement-keys';
            // Memory and Studio share this small authentication transport. Keep
            // it with auth instead of borrowing a deferred article editor chunk.
            if (id.endsWith('/apps/admin/src/ownerSessionRequest.ts')) return "auth";
            // The reader shares this pure field contract with Studio. Keep it
            // separate so a Sky visit does not download the editor workspace.
            if (id.endsWith("/fallbackArchitectureV3/resolver/skyEvergreenSections.mjs")) return "sky";
            // Eligibility helpers are already read at startup. Share their small
            // transport instead of adding a preload and gzip header per identity.
            if (/\/content\/(?:bondEffectIdentity|transitWritingIdentity|skyPlacementAspectBridge|generatedContentEligibility|lunationStudioRevision)\.ts$/u.test(id)
              || id.endsWith("/src/shared/lunationHoroscopeIdentity.ts")
              || id.endsWith("/src/shared/planetaryHoroscopeIdentity.ts")
              || id.endsWith("/src/shared/lunationTimingVariables.ts")
              || id.endsWith("/content/natalRetrogradeModifier.js")
              || id.endsWith("/services/templateInterpolation.ts")
              || id.endsWith("/services/generatedContentRendering.ts")
              || id.endsWith("/services/generatedContentProjection.ts")
              || id.endsWith("/shared/components/formattedWritingLoader.ts")
              || id.endsWith("/content/fallbackArchitectureV3/resolver/readerEligibility.browser.ts")) return "reader-eligibility";
            // These shared readers already belong to boot. Keep them outside
            // Studio's deferred editor group so an editor import cannot pull it into boot.
            // UI-only shared primitives travel with their existing React
            // dependency; pure eligibility/bootstrap code must not await it.
            if (/\/shared\/components\/(?:LoadingIndicator|PageLoading|FormattedProse)\.tsx$/u.test(id)
              || id.endsWith("/hooks/useMinimumLoading.ts")
              || id.endsWith('/components/portalVisibility.ts')) return "react";
            // Calendar and Studio share these keys and timing templates. Keep
            // their reader dependency outside Studio's deferred editor workspace.
            if (/\/shared\/features\/calendar\/(?:calendarTransitionPhraseIdentity|calendarTimingTemplates)\.ts$/u.test(id)
              || /\/shared\/(?:seasonArticle|articleLibrary)\.ts$/u.test(id)) return "sky";
            if (/\/content\/fallbackArchitectureV3\/resolver\/(?:readerContentBoundary|readerEligibility|zodiacSeasonVariables|transitReturns|transitAspectSourcePriority|mercuryReturnReader|lunationStudioRevision)\.mjs$/u.test(id)
              || /\/(?:content\/transitNatalIdentity|services\/transitReturns)\.ts$/u.test(id)) return "reader-eligibility";
            // Studio's reader-copy editors share one lazy workspace.
            if (id.endsWith("/content/skyArticleHoroscopes.mjs")
              || id.endsWith("/src/shared/lunationHoroscopeIdentities.ts")) return "sky-article-horoscopes";
            // Lunar writing modes share their optional workspace and controls.
            if (/apps\/admin\/src\/(?:LunationWritingStudio|ReusableLunationWritingStudio|DatedLunationWritingStudio)\.tsx$/u.test(id)) return "lunation-writing";
            if (/apps\/admin\/src\/(?:FallbackCompositionCheck|FriendsTransitSectionFinder|LunationHoroscopeRelations|NatalPlacementSourceFinder|NatalPlacementReaderPreview|TemplateReaderDrilldown|TemplateVariableReviewPanels|TemplateVariablesRail|AspectPatternDiagnostics|AspectPatternWriteups|ReportFulfillmentAdminPanel|UnresolvedContentReview|HoroscopePublicationReview|StudioEditorReviewPanels|ReviewWorkflowPanel|DailyFallbackWorkspaceGuide|DailyGlanceStudio|PackagedHookCatalogResults|SkyV4StudioReviewPanel|PlanetaryHoroscopesStudio)\.tsx$/u.test(id)) return "studio-editor-tools";
            // These reader helpers already load at startup. Share their chunk;
            // astronomy and protected passage data retain their separate lazy chunks.
            if (id.endsWith("/src/astrologyConfig.ts") || id.endsWith("/content/skyMotionLabels.ts")
              || id.endsWith("/content/lunationAspectCandidates.ts")
              || id.endsWith("/utils/articleAspects.ts")
              || id.endsWith("/src/shared/solarHorizon.ts")
              || id.endsWith("/services/planetSignDignity.mjs")
              || id.endsWith("/content/protectedOwnerSkyPlacementPassages.ts")
              || /\/services\/(?:astrologyDisplay|astrologyFacts|natalAspectFacts|verifiedSkyCache|skyPlacementSourceScope|generatedContentKeys)\.ts$/u.test(id)) return "astrology-display";
            // Shared civil-date/location helpers are used together by Sky and
            // its articles; one chunk avoids repeated tiny preload dependencies.
            if (/\/services\/(?:timezones|skySelection|skyClock)\.ts$/u.test(id)
              || id.endsWith("/services/initialSkyRoute.mjs")) return "reader-eligibility";
            // Reader publication state, transport and update notices share one
            // startup boundary; avoid three separate imports and gzip headers.
            if (id.endsWith("/content/contentPublicationState.ts")
              || /\/services\/(?:contentPublications|contentUpdateSignal|readerContentClient|anonymousReaderTransport|publicationLedgerTransport)\.ts$/u.test(id)) return "reader-eligibility";
            // Keep the shared reader/Studio return paths with their authentication callers.
            // A separate shared chunk adds a preload import to every auth consumer.
            if (/\/services\/(?:auth|studioAuthReturn|readerAuthReturn)\.ts$/u.test(id)
              || id.endsWith("/features/auth/signupModel.ts")) {
              return "auth";
            }
            // Both pure relationship helpers are already part of reader startup.
            // Share their transport without pulling in the deferred Friends UI.
            if (id.endsWith("/services/relationshipContext.ts")
              || id.endsWith("/content/compositeRelationshipCopy.ts")) return "relationship-context";
            if (id.includes("vite/preload-helper")) {
              return "vendor";
            }
            if (
              id.includes("fallbackArchitectureV3/bundled-manifest-v3.json")
              || id.includes("fallbackArchitectureV3/bundled-core-manifest-v3.json")
            ) {
              return "fallback-content-manifest";
            }
            if (id.includes("fallbackArchitectureV3/bundled-deferred-core-rows-v3.json")) {
              return "fallback-content-deferred-core";
            }
            if (id.includes("fallbackArchitectureV3/bundled-calendar-rows-v3.json")) {
              return "fallback-content-calendar";
            }
            if (id.includes("fallbackArchitectureV3/bundled-shared-placement-rows-v3.json")) {
              return "fallback-content-shared-placement";
            }
            if (id.includes("fallbackArchitectureV3/bundled-empty-house-rows-v3.json")) {
              return "fallback-content-empty-house";
            }
            if (id.includes("fallbackArchitectureV3/bundled-transit-core-authored-cards-v3.json")) {
              return "fallback-content-transit";
            }
            if (id.includes("fallbackArchitectureV3/bundled-relationship-authored-cards-v3.json")) {
              return "fallback-content-relationships-authored";
            }
            if (
              id.includes("fallbackArchitectureV3/bundled-relationship-hook-rows-v3.json")
              || id.includes("fallbackArchitectureV3/source-rows/bond-language")
            ) {
              return "fallback-content-relationships-hooks";
            }
            // Current row IDs only need this small key index. Sharing the
            // placement archive delayed the published-row request until all
            // fallback prose had downloaded.
            if (id.includes("fallbackArchitectureV3/bundled-sky-placement-manifest-v3.json")) {
              return "fallback-content-sky-placement-manifest";
            }
            if (
              id.includes("fallbackArchitectureV3/bundled-sky-placement-rows-v3.json")
              || id.includes("fallbackArchitectureV3/authored-inputs/owner-authored-sky-placement-house-passages-v1.json")
            ) {
              return "fallback-content-sky-placement";
            }
            if (id.includes("fallbackArchitectureV3/bundled-sky-placement-house-rows-v3.json")) {
              return "fallback-content-sky-horoscopes";
            }
            if (
              id.includes("fallbackArchitectureV3/source-rows/lunation-book-cards-v1.json")
              || id.includes("fallbackArchitectureV3/bundled-lunation-book-cards-v3.json")
            ) {
              return "fallback-content-lunation-book";
            }
            if (
              id.includes("fallbackArchitectureV3/deferred-reader-support-transport-v1.json")
            ) return "fallback-content-reader-support";
            if(id.includes("fallbackArchitectureV3/deferred-base-reader-support-v1.json")) return "fallback-content-base-support";
            if (
              id.includes("fallbackArchitectureV3/bundled-sky-core-rows-v3.json")
              || id.includes("fallbackArchitectureV3/initial-sky-core-transport-v1.json")
              || id.includes("fallbackArchitectureV3/bundled-sky-authored-cards-v3.json")
              || id.includes("fallbackArchitectureV3/bundled-initial-reader-rows-v3.json")
            ) {
              return "fallback-content-sky-core";
            }
            if (
              id.includes("fallbackArchitectureV3/source-rows/sky-")
              || id.includes("fallbackArchitectureV3/source-rows/lunation-")
              || id.includes("fallbackArchitectureV3/source-rows/station-cards-")
              || id.includes("fallbackArchitectureV3/bundled-lunation-eclipse-")
            ) {
              return "fallback-content-sky";
            }
            if (id.includes("fallbackArchitectureV3/source-rows/") || id.includes("fallbackArchitectureV3/templates/")) {
              return "fallback-content-core";
            }
            if (id.includes("@tldr/astro-knowledge") || id.includes("packages/astro-knowledge")) {
              if (id.includes("shared-web.json")) {
                return "astro-knowledge-shared";
              }
              if (id.includes("sky-runtime-web.json")) {
                return "astro-knowledge-sky";
              }
              if (id.includes("natal-insights-web.json")) {
                return "astro-knowledge-natal-insights";
              }
              if (id.includes("natal-transits-web.json")) {
                return "astro-knowledge-natal-transits";
              }
              if (id.includes("natal-placements-web.json")) {
                return "astro-knowledge-natal-placements";
              }
              if (id.includes("relationships-synastry-web.json")) {
                return "astro-knowledge-relationships-synastry";
              }
              if (id.includes("relationships-composite-web.json")) {
                return "astro-knowledge-relationships-composite";
              }
              if (id.includes("sky-web.json")) {
                return "astro-knowledge-sky";
              }
              if (id.includes("natal-web.json")) {
                return "astro-knowledge-natal";
              }
              if (id.includes("relationships-web.json")) {
                return "astro-knowledge-relationships";
              }
              if (id.includes("sky.json")) {
                return "astro-knowledge-sky";
              }
              if (id.includes("natal.json")) {
                return "astro-knowledge-natal";
              }
              if (id.includes("relationships.json") || id.includes("synastry.json") || id.includes("composite.json")) {
                return "astro-knowledge-relationships";
              }
              if (id.includes("web.json")) {
                return "astro-knowledge-web";
              }
              return "astro-knowledge";
            }
            if (id.includes("node_modules/@supermemory/memory-graph") || id.includes("node_modules/ogl/")) return "memory-graph-renderer";
            // This React consumer must not share the vendor chunk with the
            // scheduler React imports, which would create an initialization cycle.
            // The visual writing editor is optional. Keep its React consumers out of
            // the startup vendor/scheduler chunk to prevent a React initialization cycle.
            if (/node_modules\/(?:@tiptap\/|prosemirror-|@floating-ui\/|orderedmap\/|rope-sequence\/|w3c-keyname\/|use-sync-external-store\/|linkifyjs\/|fast-equals\/)/u.test(id)) return "studio-rich-text";
            if (id.includes("node_modules/marked/")) return "writing-markdown";
            if (id.includes("node_modules/react") || id.includes("node_modules/react-dom")) {
              return "react";
            }

            // This React consumer must not join vendor: React's scheduler is
            // already there, so vendor importing React would create a cycle.
            if (id.includes("node_modules/border-beam/")) {
              return "report-generation-beam";
            }
            if (id.includes("node_modules/@supabase")) {
              return "supabase";
            }
            if (id.includes("node_modules/lucide-react")) {
              return "icons";
            }
            if (id.includes("node_modules/libphonenumber-js")) {
              return "phone-auth";
            }
            if (id.includes("/swisseph-wasm/")) {
              return "swisseph";
            }
            if (id.includes("node_modules")) {
              return "vendor";
            }
          }
        }
      }
    },
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      fs: {
        allow: [repoRoot]
      }
    },
    optimizeDeps: {
      exclude: ["swisseph-wasm", "@supermemory/memory-graph"]
    }
  };
});
