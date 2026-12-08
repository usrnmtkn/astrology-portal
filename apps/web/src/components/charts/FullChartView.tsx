import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";
import { buildChartReport, aspectSymbols, chartDisplayDetails, reportDegree, reportPointGlyph, type ChartReportSource, type ChartReport, type ReportPoint } from "../../services/chartReport";
import { wheelDegree } from "../../services/zodiacWheelFacts";
import { signGlyph } from "./chartAssets";
import { ChartDownload, usePhoneChart } from "./ChartDownload";
import "../../styles/full-chart.css";

const chartMarks = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Chiron"];
const aspectLabelWidth = "calc(var(--space-10) + var(--space-8))";
const aspectLabelCell: CSSProperties = {
  width: aspectLabelWidth,
  paddingInline: "var(--space-2)",
  textAlign: "start",
  whiteSpace: "nowrap",
  font: "var(--weight-medium) var(--type-label-size) / var(--leading-meta) var(--font-ui)",
};
const aspectLabelLine: CSSProperties = { display: "flex", alignItems: "center", gap: "var(--space-1)" };
const aspectLabelMark: CSSProperties = { minWidth: "var(--space-3)", textAlign: "center" };
const aspectLabelPosition: CSSProperties = { ...aspectLabelLine, color: "var(--muted)", fontWeight: "var(--weight-regular)" };
const transitTile: CSSProperties = {
  border: "var(--border-width-thin) solid color-mix(in srgb, var(--chart-ring-line) 56%, transparent)",
  borderRadius: 0,
  background: "var(--surface)",
};
const transitCellSize: CSSProperties = { width: "var(--space-8)", height: "var(--space-8)" };
const transitAspectCell: CSSProperties = { ...transitTile, ...transitCellSize };
const emptyFilteredCell: CSSProperties = {
  background: "transparent",
  borderColor: "color-mix(in srgb, var(--chart-ring-line) 25%, transparent)",
};
const transitLabelWidth = "calc(var(--space-10) * 3)";
const transitRowLabelCell: CSSProperties = {
  ...aspectLabelCell,
  width: transitLabelWidth,
  paddingInline: 0,
  borderRadius: 0,
  background: "var(--surface)",
  position: "sticky",
  insetInlineStart: 0,
  zIndex: 1,
};
const transitAxisTitle: CSSProperties = {
  paddingInline: "var(--space-2)",
  textAlign: "start",
  whiteSpace: "nowrap",
  font: "var(--weight-semibold) var(--type-label-size) / var(--leading-meta) var(--font-ui)",
};
const transitRowLabel: CSSProperties = { display: "grid", gridTemplateColumns: "minmax(0, 1fr) var(--space-8)", gap: "var(--border-width-medium)" };
const transitRowPosition: CSSProperties = {
  ...transitTile,
  ...aspectLabelLine,
  justifyContent: "space-between",
  paddingInline: "var(--space-2)",
  color: "var(--ink)",
};
const transitColumnLabel: CSSProperties = { display: "grid", gap: "var(--border-width-medium)" };
const transitColumnPosition: CSSProperties = {
  ...transitTile,
  display: "grid",
  justifyItems: "center",
  gap: "var(--border-width-medium)",
  paddingBlock: "var(--space-1)",
  font: "var(--weight-regular) var(--type-label-size) / var(--leading-label) var(--font-ui)",
  fontVariantNumeric: "tabular-nums",
  color: "var(--muted)",
};
const transitPointBox: CSSProperties = {
  ...transitTile,
  ...transitCellSize,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "var(--surface-2)",
};
const transitGlyphSize: CSSProperties = { fontSize: "var(--size-3)", lineHeight: "var(--leading-label)" };
const compactTransitGlyph: CSSProperties = {
  fontSize: "clamp(var(--type-label-size), 3.6vw, var(--size-2))",
  lineHeight: "var(--leading-label)",
};
const compactTransitAspectGlyph: CSSProperties = {
  ...compactTransitGlyph, fontSize: "clamp(var(--type-degree-size), 3.9vw, var(--size-2))",
};
const compactTransitCell: CSSProperties = { ...transitTile, width: "auto", height: "var(--space-7)" };
const compactTransitLabelWidth = "calc(var(--space-9) + var(--space-1))";
const compactTransitRow: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr)) var(--space-5)",
  alignItems: "center",
  justifyItems: "center",
  background: "var(--surface)",
};
const compactTransitDegree: CSSProperties = {
  font: "var(--weight-regular) clamp(var(--size-1), 2.3vw, var(--chart-degree-size)) / var(--leading-label) var(--font-ui)",
  fontVariantNumeric: "tabular-nums",
};
const transitLegendItems = [
  ["conjunction", "Conjunction", undefined],
  ["trine", "Trine", "flow"],
  ["sextile", "Sextile", "flow"],
  ["square", "Square", "hard"],
  ["opposition", "Opposition", "hard"],
  ["quincunx", "Quincunx", "adjust"],
] as const;

function transitReportWidth(columns: number) {
  return `calc(${transitLabelWidth} + ${columns} * var(--space-8) + ${columns + 2} * var(--border-width-medium) + 2 * var(--space-5))`;
}

function screenPoints(points: ReportPoint[], finalPoint: string) {
  return [...chartMarks, finalPoint].flatMap(name => points.filter(point => point.name === name));
}

function aspectGridOutline(rowCount: number) {
  const rowEdge = (row: number) => row === 0 ? "0" : `calc(${row} * var(--space-8) + ${row + 1} * var(--border-width-medium))`;
  const steps = Array.from({ length: rowCount }, (_, row) => {
    // The label column is wider than the square aspect cells.
    const right = `calc(${aspectLabelWidth} + ${row + 1} * var(--space-8) + ${row + 3} * var(--border-width-medium))`;
    return `${right} ${rowEdge(row)}, ${right} ${rowEdge(row + 1)}`;
  });
  return `polygon(0 0, ${steps.join(", ")}, 0 100%)`;
}

function AspectRowLabel({ point }: { point: ReportPoint }) {
  const position = reportDegree(point);
  return <>
    <span style={aspectLabelLine}>
      <span className="full-chart__glyph" style={aspectLabelMark} aria-hidden="true">{reportPointGlyph(point.name)}</span>
      <span>{point.name}</span>
    </span>
    <span style={aspectLabelPosition} title={position} aria-hidden="true">
      <span className="full-chart__glyph" style={aspectLabelMark}>{signGlyph(point.sign)}</span>
      <span>{wheelDegree(point.degree)}{point.retrograde ? " Rx" : ""}</span>
    </span>
    <span className="sr-only">{position}</span>
  </>;
}

function TransitPointGlyph({ point, selected, transiting = false, compact = false }: {
  point: ReportPoint; selected: boolean; transiting?: boolean; compact?: boolean;
}) {
  const angle = point.name === "Ascendant" ? "ASC" : point.name === "Midheaven" ? "MC" : undefined;
  const mark = compact && angle === "ASC" ? "↑" : angle ?? reportPointGlyph(point.name);
  const markStyle = compact ? mark === "MC" ? { fontSize: "var(--size-1)" } : compactTransitGlyph
    : angle ? undefined : transitGlyphSize;
  return <span className="full-chart__axis-point" style={{
    ...transitPointBox,
    ...(compact ? { width: "100%", height: transiting ? compactTransitCell.height : "var(--glyph-badge-size)", border: 0, display: "grid", alignContent: "center", justifyItems: "center", lineHeight: "var(--leading-label)" } : undefined),
    background: transiting ? "var(--surface-symbol)" : transitPointBox.background,
    outline: selected ? "var(--border-width-thin) solid var(--accent)" : undefined,
    outlineOffset: selected ? "calc(-1 * var(--border-width-thin))" : undefined,
  }} aria-hidden="true">
    <span className="full-chart__glyph" style={markStyle}>{mark}</span>
    {point.retrograde && <span style={{ fontSize: compact ? "var(--size-1)" : "var(--type-hint-size)" }}>{compact ? "R" : "Rx"}</span>}
  </span>;
}

function TransitDegrees({ value }: { value: string }) {
  const [degrees, minutes] = value.split("°");
  return <><span>{degrees}°</span><span>{minutes}</span></>;
}

type TransitLabelProps = { point: ReportPoint; compact: boolean; selected: boolean };

function TransitRowLabel({ point, compact, selected }: TransitLabelProps) {
  if (compact) return <span style={compactTransitRow} aria-hidden="true">
    <TransitPointGlyph point={point} selected={selected} transiting compact />
    <span className="full-chart__glyph" style={{ ...compactTransitGlyph, color: "var(--ink)" }}>{`${signGlyph(point.sign)}\uFE0E`}</span>
    <span style={{ ...compactTransitDegree, display: "grid", color: "var(--muted)" }}><TransitDegrees value={wheelDegree(point.degree)} /></span>
  </span>;
  return <span style={transitRowLabel}>
    <span style={transitRowPosition}>
      <span>{point.name}</span>
      <span style={aspectLabelPosition} aria-hidden="true">
        <span className="full-chart__glyph" style={{ fontSize: "var(--size-2)" }}>{`${signGlyph(point.sign)}\uFE0E`}</span>
        <span>{wheelDegree(point.degree)}</span>
      </span>
    </span>
    <TransitPointGlyph point={point} selected={selected} transiting />
  </span>;
}

function TransitColumnLabel({ point, compact, selected }: TransitLabelProps) {
  return <span style={compact ? { display: "grid" } : transitColumnLabel} aria-hidden="true">
    <span style={compact ? { ...transitColumnPosition, ...compactTransitDegree, border: 0, paddingBlock: "var(--space-1)" } : transitColumnPosition}>
      <span className="full-chart__glyph" style={{ ...(compact ? compactTransitGlyph : transitGlyphSize), color: "var(--ink)" }}>{`${signGlyph(point.sign)}\uFE0E`}</span>
      <TransitDegrees value={wheelDegree(point.degree)} />
    </span>
    <TransitPointGlyph point={point} compact={compact} selected={selected} />
  </span>;
}

function transitAspectLabel(row: ReportPoint, type: string, column: ReportPoint) {
  return `Transiting ${row.name} in ${row.sign} ${type} natal ${column.name} in ${column.sign}`;
}

export function FullChartView({ source, children, titleId, onClose }: {
  source: ChartReportSource; children: ReactNode; titleId: string; onClose: () => void;
}) {
  const report = useMemo(() => buildChartReport(source, true), [source]);
  return <ChartView key={report.identity} source={source} report={report} titleId={titleId} onClose={onClose}>{children}</ChartView>;
}

export default FullChartView;

function ChartView({ source, report, children, titleId, onClose }: {
  source: ChartReportSource; report: ChartReport; children: ReactNode; titleId: string; onClose: () => void;
}) {
  const compact = usePhoneChart();
  const [selected, setSelected] = useState<string | null>(null);
  const [hideEmptyAxes, setHideEmptyAxes] = useState(false);
  const wheelRef = useRef<HTMLDivElement>(null);

  const sky = report.kind === "sky";
  const natal = report.kind === "natal";
  const transit = report.kind === "transit";
  const compactTransit = compact && transit;
  const details = chartDisplayDetails(source);
  const title = sky ? "Sky now" : details.name || report.title;
  const type = transit ? "Transits" : report.title;
  const wholeSign = natal && report.rows.some(point => point.house !== null) ? "Whole sign" : "";
  const metadata = compact ? details.mobileMetadata : [type, details.metadata, wholeSign].filter(Boolean).join(" · ");
  const allRows = transit ? report.rows : screenPoints(report.rows, compact || sky ? "North Node" : "Ascendant");
  const allColumns = transit ? report.columns : report.rectangular ? screenPoints(report.columns, compact ? "North Node" : "Ascendant") : allRows;
  const available = new Map(report.aspects.map(aspect => [aspect.id, aspect]));
  const aspectAt = (row: ReportPoint, column: ReportPoint) => available.get(`${row.name}|${column.name}`);
  const rows = hideEmptyAxes ? allRows.filter(row => allColumns.some(column => aspectAt(row, column))) : allRows;
  const columns = hideEmptyAxes ? allColumns.filter(column => allRows.some(row => aspectAt(row, column))) : allColumns;
  const inlineMobileOrbs = compactTransit && hideEmptyAxes && columns.length <= 10;
  const hasAspects = rows.some(row => columns.some(column => aspectAt(row, column)));
  const active = selected ? available.get(selected) : undefined;
  const activeRow = transit && active ? rows.find(point => point.name === active.row) : undefined;
  const activeColumn = transit && active ? columns.find(point => point.name === active.column) : undefined;
  const activeLabel = active && (activeRow && activeColumn ? transitAspectLabel(activeRow, active.type, activeColumn)
    : `${active.row} ${active.type} ${active.column}`);
  const signatures = transit ? report.columns : report.rows;
  const sun = signatures.find(point => point.name === "Sun");
  const moon = signatures.find(point => point.name === "Moon");
  const bigThree = [["☉︎", sun?.sign], ["☽︎", moon?.sign], ["↑", details.rising]] as const;
  const caption = { natal: null, sky: null, transit: null, synastry: "Outer to inner", composite: "Composite" }[report.kind];
  const steppedGrid = !compact && (natal || sky) && rows.length > 0;
  const transitLegend = <div className="full-chart__legend" style={{
    display: compactTransit ? "grid" : "flex",
    gridTemplateColumns: compactTransit ? "repeat(3, max-content)" : undefined,
    gap: "var(--space-1) var(--space-3)",
    fontSize: "var(--type-label-size)",
  }}>
    {transitLegendItems.map(([type, label, tone]) => <span key={type}>
      <span className="full-chart__glyph" data-tone={tone} aria-hidden="true">{aspectSymbols[type]}</span> {label}
    </span>)}
  </div>;

  return <div className="full-chart" data-chart-kind={report.kind} style={transit && !compact ? { rowGap: "var(--space-6)" } : undefined}>
    <header className="full-chart__heading" style={transit && !compact ? {
      paddingBlockEnd: "var(--space-2)",
      borderBlockEnd: "var(--border-width-thin) solid var(--chart-ring-line)",
    } : undefined}>
      <div className="full-chart__identity">
        <h2 id={titleId} aria-label={sky ? "Full sky chart" : report.title}>{title}</h2>
        {metadata && <p>{metadata}</p>}
      </div>
      <ChartDownload source={source} getWheel={() => wheelRef.current?.querySelector("svg") ?? null} iconOnly
        viewToggle={transit ? {
          label: "Hide empty rows and columns",
          checked: hideEmptyAxes,
          onToggle: () => setHideEmptyAxes(current => !current),
        } : undefined} />
      <button type="button" className="full-chart__button full-chart__close" aria-label={sky ? "Back" : "Close full-screen chart"} onClick={onClose}>
        {compact ? <ArrowLeft size={20} aria-hidden="true" /> : <X size={20} aria-hidden="true" />}
      </button>
    </header>
    {compact && <div className="full-chart__signatures">
      {bigThree.map(([glyph, sign]) => sign && <span key={glyph}><span className="full-chart__glyph" aria-hidden="true">{glyph}</span> {sign}</span>)}
    </div>}
    <div className="full-chart__body" style={transit ? { gridTemplateColumns: "minmax(0, 1fr)", gap: compact ? "var(--space-6)" : "var(--space-7)" } : undefined}>
      <div className="full-chart__wheel" ref={wheelRef}>{children}</div>
      <div className="full-chart__matrix" data-rectangular={report.rectangular || undefined}
        style={transit ? { display: "block", width: "100%", maxWidth: transitReportWidth(allColumns.length), justifySelf: "center" } : undefined}>
        {compact && !transit && <ul className="full-chart__positions" aria-label="Planet positions">
          {rows.map(point => <li key={point.name} data-selected={active?.row === point.name || !report.rectangular && active?.column === point.name || undefined}>
            <span className="full-chart__glyph" title={point.name}>{reportPointGlyph(point.name)}</span>
            <span>{Math.floor(point.degree)}° {point.sign}{point.retrograde ? " ℞" : ""}</span>
          </li>)}
        </ul>}
        <section className="full-chart__aspects" aria-labelledby={`${titleId}-aspects`}
          style={steppedGrid ? { backgroundColor: "transparent", paddingInline: 0 }
            : transit ? {
              padding: compact ? 0 : "var(--space-5)",
              gap: "var(--space-2)",
              maxWidth: hideEmptyAxes && hasAspects && !compact ? transitReportWidth(columns.length) : undefined,
            } : undefined}>
          <header className={compact && !transit ? "sr-only" : "full-chart__aspect-header"}>
            <h3 id={`${titleId}-aspects`}>Aspects</h3>{caption && <span>{caption}</span>}
            {transit && <span style={{ fontSize: "var(--type-label-size)" }}>Orbs in degrees and minutes</span>}
          </header>
          {transit && transitLegend}
          {(!hideEmptyAxes || hasAspects) && <div className="full-chart__grid-scroll" role="region" aria-label={compactTransit ? "Aspect grid" : "Scrollable aspect grid"} tabIndex={0}
            style={transit ? { position: "relative" } : undefined}>
            <table className="full-chart__grid" aria-label={`${report.title} aspect grid`}
              style={steppedGrid ? { backgroundColor: "var(--surface)", borderRadius: "var(--space-2)", clipPath: aspectGridOutline(rows.length) }
                : compactTransit ? { marginInline: 0, width: "100%", tableLayout: "fixed", borderCollapse: "collapse" }
                : transit ? { marginInline: 0 } : undefined}>
              {transit && <>
                <colgroup><col style={compactTransit ? { width: compactTransitLabelWidth } : undefined} /></colgroup>
                <colgroup span={columns.length} />
              </>}
              {report.rectangular && <thead>
                {transit && <tr>
                  <th scope="col" rowSpan={2} aria-label={compactTransit ? "Transiting positions" : undefined} style={{
                    ...(!compactTransit ? transitRowLabelCell : undefined),
                    ...transitAxisTitle,
                    background: compact ? "var(--bg)" : "var(--surface)",
                    color: "var(--accent)",
                    verticalAlign: "bottom",
                    ...(compactTransit ? { width: "auto", textAlign: "center", paddingInline: 0, paddingBlockEnd: "var(--space-1)", fontSize: "var(--chart-degree-size)" }
                      : { paddingBlockEnd: "var(--space-3)" }),
                  }}>{compactTransit ? "Transit" : "Transiting positions"}</th>
                  <th scope="colgroup" colSpan={columns.length}
                    style={{ ...transitAxisTitle, width: compactTransit ? "auto" : undefined, height: "auto", paddingBlockEnd: "var(--space-1)", background: "transparent" }}>
                    <span style={compactTransit ? undefined : {
                      position: "sticky",
                      insetInlineStart: `calc(${transitLabelWidth} + var(--space-2) + var(--border-width-medium))`,
                    }}>Natal positions</span>
                  </th>
                </tr>}
                <tr>
                  {!transit && <th scope="col"><span className={compact ? "sr-only" : undefined}>Inner</span></th>}
                  {columns.map(point => <th scope="col" key={point.name} title={transit ? reportDegree(point) : point.name}
                    style={compactTransit ? compactTransitCell : transit ? { width: transitCellSize.width, borderRadius: 0, background: "transparent" } : undefined}
                    aria-label={transit ? `${point.name} ${reportDegree(point)}` : undefined}>
                    {transit ? <TransitColumnLabel point={point} compact={compactTransit} selected={activeColumn?.name === point.name} /> : <>
                      <span aria-hidden="true">{reportPointGlyph(point.name)}</span><span className="sr-only">{point.name}</span>
                    </>}
                  </th>)}
                </tr>
              </thead>}
              <tbody>{rows.map((row, i) => <tr key={row.name}>
                <th scope="row" className={compact && !report.rectangular ? "sr-only" : undefined} title={transit ? `${row.name} ${reportDegree(row)}` : row.name}
                  aria-label={transit ? `${row.name} ${reportDegree(row)}` : undefined}
                  style={compactTransit ? compactTransitCell : transit ? transitRowLabelCell : steppedGrid ? aspectLabelCell : undefined}>
                  {transit ? <TransitRowLabel point={row} compact={compactTransit} selected={activeRow?.name === row.name} /> : steppedGrid ? <AspectRowLabel point={row} /> : <>
                    <span aria-hidden="true">{reportPointGlyph(row.name)}</span><span className="sr-only">{row.name}</span>
                  </>}
                </th>
                {columns.map((column, j) => {
                  if (!report.rectangular && j > i) return null;
                  if (!report.rectangular && j === i) return <td key={column.name} className="full-chart__grid-point" aria-hidden="true">{reportPointGlyph(row.name)}</td>;
                  const aspect = aspectAt(row, column);
                  const aspectLabel = aspect && (transit ? transitAspectLabel(row, aspect.type, column) : `${row.name} ${aspect.type} ${column.name}`);
                  const orb = aspect ? wheelDegree(aspect.orb) : "";
                  const pressed = selected === aspect?.id;
                  const cellStyle = compactTransit ? compactTransitCell : transit ? transitAspectCell : undefined;
                  return <td key={column.name} data-aspect={aspect?.type}
                    style={hideEmptyAxes && !aspect ? { ...cellStyle, ...emptyFilteredCell } : cellStyle}>
                    {aspect ? <button type="button" aria-label={`${aspectLabel}, orb ${orb}`}
                      aria-pressed={pressed} onClick={() => setSelected(pressed ? null : aspect.id)}
                      style={transit ? {
                        backgroundColor: pressed ? undefined : "color-mix(in srgb, currentColor 12%, var(--surface))",
                        rowGap: inlineMobileOrbs ? "var(--border-width-medium)" : undefined,
                      } : undefined}>
                      <span className="full-chart__glyph" style={compactTransit ? compactTransitAspectGlyph : transit ? transitGlyphSize : undefined} aria-hidden="true">{aspectSymbols[aspect.type]}</span>
                      {transit ? <span aria-hidden="true" style={compactTransit ? {
                        ...compactTransitDegree, display: inlineMobileOrbs ? "block" : "grid", whiteSpace: "nowrap",
                      } : { fontSize: "var(--chart-degree-size)" }}>
                        {compactTransit && !inlineMobileOrbs ? <TransitDegrees value={orb} /> : orb}
                      </span> : !compact && <span aria-hidden="true">{Math.round(aspect.orb)}°</span>}
                    </button> : <span className="sr-only">No aspect</span>}
                  </td>;
                })}
              </tr>)}</tbody>
            </table>
          </div>}
          {!compact && !transit && <div className="full-chart__legend">
            <span><span className="full-chart__glyph">☌</span> Conjunction</span>
            <span><span className="full-chart__glyph" data-tone="flow">△ ⚹</span> Trine · Sextile</span>
            <span><span className="full-chart__glyph" data-tone="hard">□ ☍</span> Square · Opposition</span>
            <span><span className="full-chart__glyph" data-tone="adjust">⚻</span> Quincunx</span>
          </div>}
          <div className="full-chart__selection" role="status" style={compactTransit ? {
            position: "sticky",
            bottom: "var(--space-2)",
            padding: "var(--space-2)",
            borderRadius: "var(--space-1)",
            background: "var(--surface-2)",
            color: "var(--ink)",
            borderInlineStart: "var(--border-width-medium) solid var(--accent)",
          } : undefined}>{active
            ? `${activeLabel} · Orb ${wheelDegree(active.orb)}${active.applying === undefined ? "" : active.applying ? " · Applying" : " · Separating"}`
            : !hasAspects && "No aspects within the chart’s orb limits."}</div>
        </section>
      </div>
    </div>
    <footer className="full-chart__brand" style={transit && !compact ? {
      justifyContent: "space-between",
      paddingBlockStart: "var(--space-3)",
      borderBlockStart: "var(--border-width-thin) solid var(--chart-ring-line)",
    } : undefined}>
      <span><svg width="32" height="32" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="currentColor"/>
        <path d="M50 67V33M33 50H67M62 62L38 38M62 38L38 62" stroke="var(--bg)" strokeWidth="5" strokeLinecap="round"/></svg> TLDR Astro</span>
      <span>tldrastro.com</span>
    </footer>
  </div>;
}
