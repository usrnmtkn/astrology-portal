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
  const wheelRef = useRef<HTMLDivElement>(null);

  const sky = report.kind === "sky";
  const natal = report.kind === "natal";
  const transit = report.kind === "transit";
  const details = chartDisplayDetails(source);
  const title = sky ? "Sky now" : details.name || report.title;
  const type = transit ? "Transits" : report.title;
  const wholeSign = natal && report.rows.some(point => point.house !== null) ? "Whole sign" : "";
  const metadata = compact ? details.mobileMetadata : [type, details.metadata, wholeSign].filter(Boolean).join(" · ");
  const rows = screenPoints(report.rows, compact || transit || sky ? "North Node" : "Ascendant");
  const columns = report.rectangular ? screenPoints(report.columns, compact ? "North Node" : "Ascendant") : rows;
  const available = new Map(report.aspects.map(aspect => [aspect.id, aspect]));
  const hasAspects = rows.some(row => columns.some(column => available.has(`${row.name}|${column.name}`)));
  const active = selected ? available.get(selected) : undefined;
  const signatures = transit ? report.columns : report.rows;
  const sun = signatures.find(point => point.name === "Sun");
  const moon = signatures.find(point => point.name === "Moon");
  const bigThree = [["☉︎", sun?.sign], ["☽︎", moon?.sign], ["↑", details.rising]] as const;
  const caption = { natal: null, sky: null, transit: "Transiting (teal) to natal", synastry: "Outer to inner", composite: "Composite" }[report.kind];
  const steppedGrid = !compact && (natal || sky) && rows.length > 0;

  return <div className="full-chart" data-chart-kind={report.kind}>
    <header className="full-chart__heading">
      <div className="full-chart__identity">
        <h2 id={titleId} aria-label={sky ? "Full sky chart" : report.title}>{title}</h2>
        {metadata && <p>{metadata}</p>}
      </div>
      <ChartDownload source={source} getWheel={() => wheelRef.current?.querySelector("svg") ?? null} />
      <button type="button" className="full-chart__button full-chart__close" aria-label={sky ? "Back" : "Close full-screen chart"} onClick={onClose}>
        {compact ? <ArrowLeft size={20} aria-hidden="true" /> : <X size={20} aria-hidden="true" />}
      </button>
    </header>
    {compact && <div className="full-chart__signatures">
      {bigThree.map(([glyph, sign]) => sign && <span key={glyph}><span className="full-chart__glyph" aria-hidden="true">{glyph}</span> {sign}</span>)}
    </div>}
    <div className="full-chart__body">
      <div className="full-chart__wheel" ref={wheelRef}>{children}</div>
      <div className="full-chart__matrix" data-rectangular={report.rectangular || undefined}>
        {compact && <ul className="full-chart__positions" aria-label="Planet positions">
          {rows.map(point => <li key={point.name} data-selected={active?.row === point.name || !report.rectangular && active?.column === point.name || undefined}>
            <span className="full-chart__glyph" title={point.name}>{reportPointGlyph(point.name)}</span>
            <span>{Math.floor(point.degree)}° {point.sign}{point.retrograde ? " ℞" : ""}</span>
          </li>)}
        </ul>}
        <section className="full-chart__aspects" aria-labelledby={`${titleId}-aspects`}
          style={steppedGrid ? { backgroundColor: "transparent", paddingInline: 0 } : undefined}>
          <header className={compact ? "sr-only" : "full-chart__aspect-header"}>
            <h3 id={`${titleId}-aspects`}>Aspects</h3>{caption && <span>{caption}</span>}
          </header>
          <div className="full-chart__grid-scroll" role="region" aria-label="Scrollable aspect grid" tabIndex={0}>
            <table className="full-chart__grid" aria-label={`${report.title} aspect grid`}
              style={steppedGrid ? { backgroundColor: "var(--surface)", borderRadius: "var(--space-2)", clipPath: aspectGridOutline(rows.length) } : undefined}>
              {report.rectangular && <thead><tr>
                <th scope="col"><span className={compact ? "sr-only" : undefined}>{transit ? "Natal" : "Inner"}</span></th>
                {columns.map(point => <th scope="col" key={point.name} title={point.name}>
                  <span aria-hidden="true">{reportPointGlyph(point.name)}</span><span className="sr-only">{point.name}</span>
                </th>)}
              </tr></thead>}
              <tbody>{rows.map((row, i) => <tr key={row.name}>
                <th scope="row" className={compact && !report.rectangular ? "sr-only" : undefined} title={row.name}
                  style={steppedGrid ? aspectLabelCell : undefined}>
                  {steppedGrid ? <AspectRowLabel point={row} /> : <>
                    <span aria-hidden="true">{reportPointGlyph(row.name)}</span><span className="sr-only">{row.name}</span>
                  </>}
                </th>
                {columns.map((column, j) => {
                  if (!report.rectangular && j > i) return null;
                  if (!report.rectangular && j === i) return <td key={column.name} className="full-chart__grid-point" aria-hidden="true">{reportPointGlyph(row.name)}</td>;
                  const aspect = available.get(`${row.name}|${column.name}`);
                  return <td key={column.name} data-aspect={aspect?.type}>
                    {aspect ? <button type="button" aria-label={`${row.name} ${aspect.type} ${column.name}, orb ${wheelDegree(aspect.orb)}`}
                      aria-pressed={selected === aspect.id} onClick={() => setSelected(selected === aspect.id ? null : aspect.id)}>
                      <span className="full-chart__glyph" aria-hidden="true">{aspectSymbols[aspect.type]}</span>
                      {!compact && <span aria-hidden="true">{Math.round(aspect.orb)}°</span>}
                    </button> : <span className="sr-only">No aspect</span>}
                  </td>;
                })}
              </tr>)}</tbody>
            </table>
          </div>
          {!compact && <div className="full-chart__legend">
            <span><span className="full-chart__glyph">☌</span> Conjunction</span>
            <span><span className="full-chart__glyph" data-tone="flow">△ ⚹</span> Trine · Sextile</span>
            <span><span className="full-chart__glyph" data-tone="hard">□ ☍</span> Square · Opposition</span>
            <span><span className="full-chart__glyph" data-tone="adjust">⚻</span> Quincunx</span>
          </div>}
          <div className="full-chart__selection" role="status">{active
            ? `${active.row} ${active.type} ${active.column} · Orb ${wheelDegree(active.orb)}${active.applying === undefined ? "" : active.applying ? " · Applying" : " · Separating"}`
            : !hasAspects && "No aspects within the chart’s orb limits."}</div>
        </section>
      </div>
    </div>
    <footer className="full-chart__brand">
      <span><svg width="32" height="32" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="currentColor"/>
        <path d="M50 67V33M33 50H67M62 62L38 38M62 38L38 62" stroke="var(--bg)" strokeWidth="5" strokeLinecap="round"/></svg> TLDR Astro</span>
      <span>tldrastro.com</span>
    </footer>
  </div>;
}
