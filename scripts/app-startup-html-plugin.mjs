import { readFileSync } from "node:fs";

/** Keep recovery independent of the JS chunk whose download can fail. */
export function appStartupHtmlPlugin() {
  const script = readFileSync(new URL("../apps/web/src/startup.js", import.meta.url), "utf8");
  const poster = readFileSync(new URL("../apps/web/src/assets/startup-celestial.svg", import.meta.url), "utf8");
  const moon = readFileSync(new URL("../apps/web/src/assets/startup-moon.svg", import.meta.url), "utf8");
  return {
    name: "tldr-app-startup-shell",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        // The default Orbit and the compact Moon are inline SVG/CSS. Only an
        // authored celestial document needs the optional animation runtime.
        const startup = html.match(/<main\b[^>]*\bid=["']app-startup["'][^>]*>/u)?.[0];
        const usesCelestial = startup && !/\bdata-loader=["'](?:moon|orbit)["']/u.test(startup);
        return html
          .replace("<!-- app-startup-poster -->", poster)
          .replace("<!-- app-startup-moon -->", moon)
          .replace("<!-- app-startup-script -->", `<script>(() => {\n${script}\n})();</script>`)
          .replace("<!-- app-startup-decoration -->", usesCelestial
            ? '<script type="module" src="/src/startupAnimation.ts"></script>'
            : "");
      }
    }
  };
}
