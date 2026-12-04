import { aspectSymbols, reportPointGlyph, type ChartReport } from "./chartReport";
import { wheelDegree } from "./zodiacWheelFacts";

export type ChartDownloadScope = "full" | "wheel" | "grid";

type Artwork = {
  report: ChartReport;
  scope: ChartDownloadScope;
  wheel: string;
  name: string;
  details: string;
  rising?: string;
  showOrbs: boolean;
  includeAspectList: boolean;
  fontUrls: [string, string];
  theme: CSSStyleDeclaration;
};

const width = 1080;
const margin = 56;
const right = width - margin;
const escapeXml = (value: unknown) => String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]!);
const text = (x: number, y: number, value: string, attributes = "") => `<text x="${x}" y="${y}" ${attributes}>${escapeXml(value)}</text>`;
const rect = (x: number, y: number, w: number, h: number, radius: number, fill: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${fill}"/>`;
const fit = (value: string, size: number, available: number) => Math.min(size, available / Math.max(1, [...value].length) * 1.55);

function signatures(report: ChartReport, rising: string | undefined, surface: string) {
  if (report.kind !== "natal") return "";
  const sun = report.rows.find(point => point.name === "Sun")?.sign;
  const moon = report.rows.find(point => point.name === "Moon")?.sign;
  let position = margin;
  const bigThree = [["☉︎", sun], ["☽︎", moon], ["↑", rising]] as const;
  return bigThree.map(([glyph, sign]) => {
    if (!sign) return "";
    const pillWidth = Math.max(150, sign.length * 14 + 76);
    const x = position;
    position += pillWidth + 12;
    return rect(x, 174, pillWidth, 56, 28, surface)
      + text(x + 20, 210, glyph, 'class="glyph" font-size="26"')
      + text(x + 52, 210, sign, 'font-size="26"');
  }).join("");
}

function placements(report: ChartReport, showNames: boolean, muted: string) {
  const labels = showNames ? [report.rowLabel, report.columnLabel]
    : report.kind === "transit" ? ["Sky · outer", "Natal · inner"] : ["Person A · outer", "Person B · inner"];
  const rows = report.rectangular ? [labels[0], ...report.rows, labels[1], ...report.columns] : report.rows;
  const pitch = Math.min(42, 502 / Math.max(1, rows.length));
  const size = Math.min(26, pitch * 0.68);
  return rows.map((point, index) => {
    const y = 1114 + pitch * index;
    if (typeof point === "string") return text(margin, y, point, `font-weight="600" font-size="${fit(point, size, 436)}"`);
    const position = `${Math.floor(point.degree)}° ${point.sign}${point.retrograde ? " ℞" : ""}`;
    const name = point.name === "North Node" ? "Node" : point.name;
    return text(margin + 16, y, reportPointGlyph(point.name), `class="glyph" font-size="${size}" text-anchor="middle"`)
      + text(margin + 44, y, name, `font-weight="600" font-size="${fit(name, size, 127)}"`)
      + text(margin + 180, y, position, `font-size="${fit(position, size, 270)}" fill="${muted}"`);
  }).join("");
}

function aspectGrid({ report, scope, showOrbs }: Artwork, token: (property: string) => string) {
  const full = scope === "full";
  const gridX = full ? 524 : margin;
  const gridY = full ? 1086 : 202;
  const labelOffset = report.rectangular || !full ? 1 : 0;
  const height = full ? 502 : 760;
  const cell = Math.min(full ? 42 : 64, (right - gridX) / Math.max(1, report.columns.length + labelOffset), height / Math.max(1, report.rows.length + labelOffset));
  const size = Math.min(26, cell * 0.63);
  const orbs = !full && showOrbs;
  const center = (column: number, row: number) => [gridX + (column + 0.5) * cell, gridY + (row + 0.53) * cell] as const;
  const glyph = (column: number, row: number, symbol: string, fill: string) => {
    const [x, y] = center(column, row);
    return text(x, orbs ? y - cell * 0.15 : y, symbol, `class="glyph" fill="${fill}" text-anchor="middle" dominant-baseline="middle" font-size="${size}"`);
  };
  const tile = (column: number, row: number, fill: string) => rect(gridX + column * cell, gridY + row * cell, cell - 4, cell - 4, Math.min(8, cell * 0.2), fill);
  const ink = token("--ink"), surface = token("--surface"), control = token("--surface-2");
  const axis = (column: number, row: number, name: string) => tile(column, row, control) + glyph(column, row, reportPointGlyph(name), ink);
  const aspects = new Map(report.aspects.map(aspect => [aspect.id, aspect]));
  const hard = token("--color-aspect-story-hard"), soft = token("--aspect-flow"), adjustment = token("--aspect-adjust");
  let result = full ? "" : text(margin, 164, "Aspect grid", 'class="display" font-size="30"');
  if (labelOffset) result += report.columns.map((point, index) => axis(index + 1, 0, point.name)).join("");
  for (const [rowIndex, row] of report.rows.entries()) {
    if (labelOffset) result += axis(0, rowIndex + 1, row.name);
    for (const [columnIndex, column] of report.columns.entries()) {
      if (!report.rectangular && columnIndex >= rowIndex) continue;
      const r = rowIndex + labelOffset, c = columnIndex + labelOffset;
      result += tile(c, r, surface);
      const aspect = aspects.get(`${row.name}|${column.name}`);
      if (!aspect) continue;
      const color = ["square", "opposition"].includes(aspect.type) ? hard
        : ["trine", "sextile"].includes(aspect.type) ? soft : aspect.type === "quincunx" ? adjustment : ink;
      result += glyph(c, r, aspectSymbols[aspect.type] ?? aspect.type, color);
      if (orbs) {
        const [x, y] = center(c, r);
        result += text(x, y + cell * 0.24, wheelDegree(aspect.orb), 'font-size="11" text-anchor="middle"');
      }
    }
    if (!labelOffset) result += axis(rowIndex, rowIndex, row.name);
  }
  return result;
}

export function chartArtwork(options: Artwork) {
  const { scope, wheel, name, details, rising, fontUrls: [serif, mono], theme } = options;
  let { report } = options;
  if (scope === "full" && report.kind === "natal") {
    const shown = [...report.rows.filter(point => !point.extra), ...["Chiron", "North Node"]
      .flatMap(name => report.rows.filter(point => point.name === name))];
    report = { ...report, rows: shown, columns: shown };
  }
  const token = (property: string) => escapeXml(theme.getPropertyValue(property).trim());
  const ink = token("--ink"), muted = token("--muted"), surface = token("--surface");
  const background = token("--bg"), bottom = token("--bg-grad") === "none" ? background : token("--color-page-bottom");
  const includeAspectList = scope === "full" && options.includeAspectList && report.kind === "transit" && report.aspects.length > 0;
  const height = scope === "full" ? 1700 + (includeAspectList ? Math.ceil(report.aspects.length / 2) * 36 + 62 : 0) : 1080;
  const title = name || report.title;
  let body = text(margin, 96, title, `class="display" font-size="${fit(title, 48, right - margin)}"`);
  if (details && scope !== "wheel") body += text(margin, 138, details, `font-size="${fit(details, 26, right - margin)}" fill="${muted}"`);
  if (scope !== "grid") {
    const full = scope === "full";
    const size = full ? 800 : 828;
    if (full) body += signatures(report, rising, surface);
    body += wheel.replace(/<svg\b/, `<svg x="${(width - size) / 2}" y="${full ? 256 : 142}" width="${size}" height="${size}"`);
  }
  if (scope === "full") body += placements(report, Boolean(name), muted);
  if (scope !== "wheel") body += aspectGrid({ ...options, report }, token);
  if (includeAspectList) {
    body += text(margin, 1640, "Today’s aspects", 'class="display" font-size="32"');
    body += report.aspects.map((aspect, index) => {
      const description = `${aspect.row} ${aspect.type} ${aspect.column} · ${wheelDegree(aspect.orb)}`;
      const x = margin + index % 2 * 492, y = 1684 + Math.floor(index / 2) * 36;
      return text(x, y, description, `font-size="${fit(description, 22, 468)}"`);
    }).join("");
  }
  const footer = height - 48;
  const brand = `<g aria-label="Created with TLDR Astro"><circle cx="${margin + 24}" cy="${footer}" r="24" fill="${ink}"/><path d="M50 87V13M82.04 68.5L17.96 31.5M82.04 31.5L17.96 68.5" transform="translate(${margin + 13} ${footer - 11}) scale(.22)" stroke="${background}" stroke-width="8" stroke-linecap="round"/>${text(margin + 64, footer + 8, "TLDR Astro", 'font-weight="600" font-size="26"')}${text(right, footer + 8, "tldrastro.com", `class="mono" font-size="26" fill="${muted}" text-anchor="end"`)}</g>`;
  return {
    width,
    height,
    text: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="${ink}"><style>@font-face{font-family:Newsreader;src:url('${serif}') format('woff2');font-weight:100 900}@font-face{font-family:Geist Mono;src:url('${mono}') format('woff2')}text{font-family:system-ui,sans-serif}.display{font-family:Newsreader,serif}.mono{font-family:Geist Mono,monospace}.glyph{font-family:'Apple Symbols','Noto Sans Symbols 2','Segoe UI Symbol',serif}</style><defs><linearGradient id="chart-paper" x2="0" y2="1"><stop stop-color="${background}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>${rect(0, 0, width, height, 32, "url(#chart-paper)")}${body}${brand}</svg>`
  };
}
