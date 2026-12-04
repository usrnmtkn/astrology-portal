import type { ChartReport } from "./chartReport";
import { chartArtwork, type ChartDownloadScope } from "./chartDownloadArtwork";
import { chartCsv } from "./chartCsv";

export type { ChartDownloadScope } from "./chartDownloadArtwork";
export { chartCsv } from "./chartCsv";

export type ChartDownloadFormat = "pdf" | "png" | "svg" | "csv";
type Options = {
  report: ChartReport;
  wheel: SVGSVGElement | null;
  format: ChartDownloadFormat;
  scope: ChartDownloadScope;
  includeDetails: boolean;
  includeName: boolean;
  name: string;
  metadata: string;
  dateKey?: string;
  location?: string;
  rising?: string;
  showOrbs: boolean;
  includeAspectList: boolean;
};

export function waitForChartDrawing(getWheel: () => SVGSVGElement | null, dialogTitle: HTMLElement) {
  const readyWheel = getWheel();
  if (readyWheel || !dialogTitle.isConnected) return readyWheel;

  // The launcher can be ready while its lazily rendered SVG is still loading.
  return new Promise<SVGSVGElement | null>(resolve => {
    function finish(wheel: SVGSVGElement | null) {
      observer.disconnect();
      window.clearTimeout(timeout);
      resolve(wheel);
    }

    const observer = new MutationObserver(() => {
      if (!dialogTitle.isConnected) {
        finish(null);
        return;
      }
      const wheel = getWheel();
      if (wheel) finish(wheel);
    });
    const timeout = window.setTimeout(() => finish(null), 8000);
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

async function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error("File conversion failed")); reader.readAsDataURL(blob); });
}
async function localAsset(url: string) {
  const resolved = new URL(url, location.href);
  if (resolved.origin !== location.origin) throw new Error("Chart assets must be local");
  const response = await fetch(resolved.href);
  if (!response.ok) throw new Error("Chart asset unavailable");
  return dataUrl(await response.blob());
}

// Capture the existing drawing, including resolved theme styles and local icon
// assets. No screenshots, uploads, profile storage, or remote rendering service.
async function standaloneWheel(wheel: SVGSVGElement) {
  await document.fonts.ready;
  const clone = wheel.cloneNode(true) as SVGSVGElement;
  const originals = [wheel, ...wheel.querySelectorAll<SVGElement>("*")];
  const copies = [clone, ...clone.querySelectorAll<SVGElement>("*")];
  const properties = ["color", "flood-color", "flood-opacity", "fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "opacity", "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "text-anchor", "dominant-baseline", "paint-order", "visibility", "display", "filter", "text-transform"];
  for (let index = 0; index < originals.length; index++) {
    const style = getComputedStyle(originals[index]);
    properties.forEach(property => {
      const value = style.getPropertyValue(property);
      // Keep SVG filter references local to the exported drawing.
      copies[index].style.setProperty(property, property === "filter"
        ? value.replace(/url\(["']?[^#]*#([^"')]+)["']?\)/g, "url(#$1)") : value);
    });
    for (const attribute of [...copies[index].attributes]) {
      if (attribute.name.startsWith("aria-") || attribute.name.startsWith("data-") || attribute.name.startsWith("on") || ["tabindex", "role", "class"].includes(attribute.name)) copies[index].removeAttribute(attribute.name);
    }
  }
  clone.querySelectorAll("title, desc").forEach(node => node.remove());
  await Promise.all([...clone.querySelectorAll("image")].map(async element => {
    const href = element.getAttribute("href") ?? element.getAttribute("xlink:href");
    if (href && !href.startsWith("data:")) { element.removeAttribute("xlink:href"); element.setAttribute("href", await localAsset(href)); }
  }));
  clone.removeAttribute("width"); clone.removeAttribute("height"); clone.style.removeProperty("width"); clone.style.removeProperty("height");
  return new XMLSerializer().serializeToString(clone);
}

export async function chartSvg(options: Omit<Options, "format">) {
  const { report, scope, wheel, name, metadata, includeDetails, includeName, rising, showOrbs, includeAspectList } = options;
  if (scope !== "grid" && !wheel) throw new Error("Chart drawing is still loading");
  const root = wheel ?? document.querySelector(".full-chart") ?? document.documentElement;
  const [serif, mono, drawing] = await Promise.all([
    localAsset(new URL("../assets/fonts/newsreader.woff2", import.meta.url).href),
    localAsset(new URL("../assets/fonts/geist-mono-latin.woff2", import.meta.url).href),
    scope !== "grid" && wheel ? standaloneWheel(wheel) : ""
  ]);
  return chartArtwork({
    report, scope, wheel: drawing, rising, showOrbs, includeAspectList, fontUrls: [serif, mono], theme: getComputedStyle(root),
    name: includeName ? name : "", details: includeDetails ? metadata : ""
  });
}

async function rasterize(svg: Awaited<ReturnType<typeof chartSvg>>, scale: number) {
  const url = URL.createObjectURL(new Blob([svg.text], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image(); image.src = url; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = svg.width * scale; canvas.height = svg.height * scale;
    const context = canvas.getContext("2d"); if (!context) throw new Error("Image rendering unavailable");
    if (scale > 1) { context.fillStyle = "white"; context.fillRect(0, 0, canvas.width, canvas.height); }
    context.drawImage(image, 0, 0, canvas.width, canvas.height); return canvas;
  } finally { URL.revokeObjectURL(url); }
}

export function chartPdf(canvas: HTMLCanvasElement, title: string) {
  const image = Uint8Array.from(atob(canvas.toDataURL("image/jpeg", 0.95).split(",")[1]), character => character.charCodeAt(0));
  const pageWidth = 595.28, pageHeight = pageWidth * canvas.height / canvas.width;
  const parts: BlobPart[] = [], offsets = [0], encoder = new TextEncoder(); let length = 0;
  const add = (value: string | Uint8Array) => { const bytes = typeof value === "string" ? encoder.encode(value) : value; parts.push(bytes as BlobPart); length += bytes.length; };
  const object = (index: number, value: string) => { offsets[index] = length; add(`${index} 0 obj\n${value}\nendobj\n`); };
  add("%PDF-1.4\n"); object(1, "<< /Type /Catalog /Pages 2 0 R >>"); object(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4] = length; add(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`); add(image); add("\nendstream\nendobj\n");
  const stream = `q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Im0 Do\nQ`;
  object(5, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  object(6, `<< /Title (TLDR Astro - ${title.replace(/[()\\]/g, "")}) /Creator (TLDR Astro) /Producer (TLDR Astro chart export) >>`);
  const xref = length; add("xref\n0 7\n0000000000 65535 f \n"); for (let index = 1; index <= 6; index++) add(`${String(offsets[index]).padStart(10, "0")} 00000 n \n`);
  add(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF`); return new Blob(parts, { type: "application/pdf" });
}

function downloadFilename({ report, format, scope, includeDetails, includeName, name, dateKey, location }: Options) {
  if (format === "csv") return `tldr-astro-${report.kind}-${scope}.csv`;
  const parts = [includeName ? name : ""];
  const date = includeDetails ? dateKey : "";
  switch (report.kind) {
    case "natal":
      parts.push(date ?? "", "natal chart");
      if (report.rows.some(point => point.house !== null)) parts.push("whole sign");
      break;
    case "transit": parts.push("transits", date ?? ""); break;
    case "sky": parts.push("sky", date ?? "", includeDetails ? location ?? "" : ""); break;
    default: parts.push(report.kind);
  }
  if (scope === "wheel") parts.push("wheel");
  if (scope === "grid" || report.kind === "composite" && scope === "full") parts.push("aspects");
  const filename = parts.join("-").normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/(^-|-$)/gu, "");
  return `${filename}.${format}`;
}

export async function downloadChart(options: Options) {
  let blob: Blob;
  if (options.format === "csv") blob = new Blob([chartCsv(options)], { type: "text/csv;charset=utf-8" });
  else {
    const svg = await chartSvg(options);
    if (options.format === "svg") blob = new Blob([svg.text], { type: "image/svg+xml;charset=utf-8" });
    else {
      const canvas = await rasterize(svg, options.format === "pdf" ? 2 : 1);
      blob = options.format === "pdf" ? chartPdf(canvas, options.report.title) : await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error("Image export failed")), "image/png"));
    }
  }
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = downloadFilename(options);
  document.body.append(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
