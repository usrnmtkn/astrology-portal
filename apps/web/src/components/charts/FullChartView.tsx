import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Download, EllipsisVertical, X } from "lucide-react";
import { buildChartReport, aspectSymbols, chartDisplayDetails, reportPointGlyph, type ChartReportSource, type ChartReport, type ReportPoint } from "../../services/chartReport";
import { wheelDegree } from "../../services/zodiacWheelFacts";
import type { ChartDownloadFormat, ChartDownloadScope } from "../../services/chartDownload";
import { ModalPortal } from "../ModalPortal";
import { SegmentedControl } from "../SegmentedControl";
import "../../styles/full-chart.css";

function ChartDownload({ source, report, wheelRef }: {
  source: ChartReportSource;
  report: ReturnType<typeof buildChartReport>;
  wheelRef: { current: HTMLDivElement | null };
}) {
  const id = useId();
  const returnFocus = useRef(`${id}-download-desktop`);
  const [panel, setPanel] = useState<"menu" | "options" | null>(null);
  const [format, setFormat] = useState<Extract<ChartDownloadFormat, "pdf" | "png">>("pdf");
  const [scope, setScope] = useState<Exclude<ChartDownloadScope, "grid">>("full");
  const [details, setDetails] = useState<"show" | "hide">("show");
  const [name, setName] = useState(true);
  const [includeAspectList, setIncludeAspectList] = useState(false);
  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error">("idle");
  const sky = source.kind === "sky";
  const composite = source.kind === "composite";
  const paired = source.kind === "synastry" || composite;
  const close = () => setPanel(null);

  async function download() {
    setStatus("busy");
    try {
      const { downloadChart } = await import("../../services/chartDownload");
      await downloadChart({
        ...chartDisplayDetails(source), report, wheel: wheelRef.current?.querySelector("svg") ?? null,
        format, scope, includeDetails: details === "show", includeName: !sky && name, showOrbs: false, includeAspectList
      });
      setStatus("done");
    } catch {
      setStatus("error");
    }
  }

  const titleId = `${id}-download-title`;
  const downloadLabel = `Download ${format.toUpperCase()}`;
  return <div className="full-chart__export">
    <button id={`${id}-download-desktop`} type="button" className="full-chart__button chart-download-trigger" aria-expanded={panel === "options"}
      onClick={event => { returnFocus.current = event.currentTarget.id; setStatus("idle"); setPanel("options"); }}><Download size={18} aria-hidden="true"/> Download</button>
    <button id={`${id}-download-mobile`} type="button" className="full-chart__button chart-download-menu-trigger" aria-label="Chart options" aria-expanded={panel !== null}
      onClick={event => { returnFocus.current = event.currentTarget.id; setPanel("menu"); }}><EllipsisVertical size={22} aria-hidden="true"/></button>
    {panel && <ModalPortal key={panel} className="chart-download-modal" panelClassName="chart-download-panel"
      titleId={titleId} onClose={close} closeOnBackdrop initialFocusId={`${id}-download-close`} restoreFocusId={returnFocus.current}>
      <header className="chart-download-header"><h3 id={titleId}>{panel === "menu" ? "Chart options" : "Download chart"}</h3>
        <button id={`${id}-download-close`} className="full-chart__button" type="button" aria-label="Close" onClick={close}><X size={16} aria-hidden="true"/></button>
      </header>
      {panel === "menu" ? <button type="button" className="chart-download-menu-item" onClick={() => { setStatus("idle"); setPanel("options"); }}>
        <Download size={20} aria-hidden="true"/> Download chart
      </button> : <fieldset className="chart-download-fields" disabled={status === "busy"}>
        <div><span>Format</span><SegmentedControl ariaLabel="Format" value={format} onChange={value => { setFormat(value); setStatus("idle"); }}
          options={[{ value: "pdf", label: "PDF" }, { value: "png", label: "PNG" }]} /></div>
        <div><span>Include</span><SegmentedControl ariaLabel="Include" value={scope} onChange={value => { setScope(value); setStatus("idle"); }}
          options={composite ? [{ value: "wheel", label: "Chart only" }, { value: "full", label: "Chart + aspect grid" }]
            : [{ value: "full", label: "Full chart" }, { value: "wheel", label: "Wheel only" }]} /></div>
        {sky ? <label className="full-chart__check"><input type="checkbox" checked={details === "show"}
          onChange={event => { setDetails(event.target.checked ? "show" : "hide"); setStatus("idle"); }} /> Include date and location</label> : <>
          <div><span>Birth details</span><SegmentedControl ariaLabel="Birth details" value={details} onChange={value => { setDetails(value); setStatus("idle"); }}
            options={[{ value: "show", label: "Show" }, { value: "hide", label: "Hide" }]} /></div>
          <label className="full-chart__check"><input type="checkbox" checked={name} onChange={event => { setName(event.target.checked); setStatus("idle"); }} />
            {paired ? "Include names" : "Include name"}</label>
          {source.kind === "transit" && scope === "full" && <label className="full-chart__check">
            <input type="checkbox" checked={includeAspectList} onChange={event => { setIncludeAspectList(event.target.checked); setStatus("idle"); }} /> Include today’s aspects list
          </label>}
        </>}
        {status === "error" && <p role="alert" className="chart-download-error">The download could not be prepared. <button type="button" onClick={() => void download()}>Try again</button></p>}
        <button type="button" className="primary-button chart-download-action" data-downloaded={status === "done" || undefined}
          disabled={status === "busy" || !report.rows.length} onClick={() => void download()}>
          {status === "busy" ? <><span className="load-error__spinner" aria-hidden="true" /> Preparing your chart…</> : status === "done" ? "Downloaded" : <><Download size={18} aria-hidden="true" /> {downloadLabel}</>}
        </button>
        <span className="sr-only" role="status">{status === "done" ? "Download ready." : status === "busy" ? "Preparing download." : ""}</span>
      </fieldset>}
    </ModalPortal>}
  </div>;
}

const narrowChart = "(max-width: 760px)";
const chartMarks = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Chiron"];

function screenPoints(points: ReportPoint[], finalPoint: string) {
  return [...chartMarks, finalPoint].flatMap(name => points.filter(point => point.name === name));
}

function aspectGridOutline(rowCount: number) {
  const steps = Array.from({ length: rowCount }, (_, row) => {
    // Each row grows by one cell. The first column holds the row labels.
    const right = `${(row + 2) / (rowCount + 1) * 100}%`;
    return `${right} ${row / rowCount * 100}%, ${right} ${(row + 1) / rowCount * 100}%`;
  });
  return `polygon(0 0, ${steps.join(", ")}, 0 100%)`;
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
  const [compact, setCompact] = useState(() => window.matchMedia(narrowChart).matches);
  const [selected, setSelected] = useState<string | null>(null);
  const wheelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const query = window.matchMedia(narrowChart);
    const update = () => setCompact(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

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
      <ChartDownload source={source} report={report} wheelRef={wheelRef} />
      <button type="button" className="full-chart__button full-chart__close" aria-label={sky ? "Back" : "Close full-screen chart"} onClick={onClose}>
        <X size={20} aria-hidden="true" /><ArrowLeft size={20} aria-hidden="true" />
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
          style={steppedGrid ? { backgroundColor: "transparent" } : undefined}>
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
                <th scope="row" className={compact && !report.rectangular ? "sr-only" : undefined} title={row.name}>
                  <span aria-hidden="true">{reportPointGlyph(row.name)}</span><span className="sr-only">{row.name}</span>
                </th>
                {columns.map((column, j) => {
                  if (!report.rectangular && j > i) return <td key={column.name} className="full-chart__grid-unused" aria-hidden="true" />;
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
