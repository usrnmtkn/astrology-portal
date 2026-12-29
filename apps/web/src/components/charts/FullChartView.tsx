import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { isMajorSkyAspect } from "../../services/skyDisplayAspects";
import type { ReportAspect } from "../../services/chartReport";
import { ArrowLeft, CircleHelp, CircleX, Pointer, Settings, X } from "lucide-react";
import { buildChartReport, aspectSymbols, chartDisplayDetails, reportDegree, reportPointGlyph, type ChartReportSource, type ChartReport, type ReportPoint } from "../../services/chartReport";
import { wheelDegree } from "../../services/zodiacWheelFacts";
import { aspectIconFiles, signGlyph, zodiacAssetHref } from "./chartAssets";
import { ChartDownload, usePhoneChart } from "./ChartDownload";
import "../../styles/full-chart.css";

const chartMarks = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Chiron"];
const hideEmptyPreference = "tldr:transit-aspect-grid:v1:hide-empty";
const hideEmptyLabel = "Hide empty rows and columns";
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
const transitTileFrame: CSSProperties = {
  border: "var(--chart-tile-border, var(--border-width-thin) solid color-mix(in srgb, var(--chart-ring-line) 56%, transparent))",
  borderRadius: "var(--chart-tile-radius, 0)",
};
const transitTile: CSSProperties = { ...transitTileFrame, background: "var(--surface)" };
const transitCellSize: CSSProperties = { width: "var(--space-8)", height: "var(--space-8)" };
const transitAspectCell: CSSProperties = { ...transitTile, ...transitCellSize };
const emptyFilteredCell: CSSProperties = {
  background: "transparent",
  borderColor: "color-mix(in srgb, var(--chart-ring-line) 25%, transparent)",
};
const transitLabelWidth = "calc(var(--space-10) * 3)";
const transitGridLabelWidth = "calc(var(--space-8) * 3)";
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
  ...transitTileFrame,
  display: "grid",
  justifyItems: "center",
  gap: "var(--border-width-medium)",
  paddingBlock: "var(--space-1)",
  font: "var(--weight-regular) var(--type-label-size) / var(--leading-label) var(--font-ui)",
  fontVariantNumeric: "tabular-nums",
  color: "var(--muted)",
};
const transitPointBox: CSSProperties = {
  ...transitTileFrame,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};
const transitGlyphSize: CSSProperties = { fontSize: "var(--size-3)", lineHeight: "var(--leading-label)" };
const gridSignSize: CSSProperties = { fontSize: "var(--aspect-row-glyph-size)", lineHeight: "var(--leading-label)" };
const compactTransitGlyph: CSSProperties = {
  fontSize: "clamp(var(--type-label-size), 3.6vw, var(--size-2))",
  lineHeight: "var(--leading-label)",
};
const compactTransitAspectGlyph: CSSProperties = {
  ...compactTransitGlyph, fontSize: "clamp(var(--type-degree-size), 3.9vw, var(--size-2))",
};
const compactTransitCell: CSSProperties = { ...transitTile, width: "auto", height: "var(--space-7)" };
const compactTransitLabelWidth = "calc(var(--space-9) + var(--space-1))";
const compactGridLabelWidth = "var(--full-chart-axis-width)";
const selectionHint = "Select an aspect to see its details.";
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

function transitReportWidth(columns: number, labelWidth = transitLabelWidth, inset = "var(--space-5)") {
  return `calc(${labelWidth} + ${columns} * var(--space-8) + ${columns + 2} * var(--border-width-medium) + 2 * ${inset})`;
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

function GridAspectMark({ type }: { type: string }) {
  const href = zodiacAssetHref(aspectIconFiles[type]);
  if (!href) return <span className="full-chart__glyph full-chart__aspect-fallback" aria-hidden="true">{aspectSymbols[type]}</span>;
  const mask = `url("${href}") center / contain no-repeat`;
  return <span className="full-chart__aspect-mark" style={{ mask, WebkitMask: mask }} aria-hidden="true" />;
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

function AxisPointGlyph({ point, selected, reportRow = false, compact = false }: {
  point: ReportPoint; selected: boolean; reportRow?: boolean; compact?: boolean;
}) {
  const angle = point.name === "Ascendant" ? "ASC" : point.name === "Midheaven" ? "MC" : undefined;
  const mark = compact && angle === "ASC" ? "↑" : angle ?? reportPointGlyph(point.name);
  const markStyle = compact ? mark === "MC" ? { fontSize: "var(--size-1)" } : compactTransitGlyph
    : angle ? undefined : transitGlyphSize;
  return <span className="full-chart__axis-point" data-selected={selected || undefined} style={{
    ...transitPointBox,
    ...(compact ? { width: "100%", height: reportRow ? compactTransitCell.height : "var(--glyph-badge-size)", border: 0, display: "grid", alignContent: "center", justifyItems: "center", lineHeight: "var(--leading-label)" } : undefined),
    background: reportRow ? "var(--surface-symbol)" : undefined,
  }} aria-hidden="true">
    <span className="full-chart__glyph" data-angle={angle} style={markStyle}>{mark}</span>
    {point.retrograde && <span style={{ fontSize: compact ? "var(--size-1)" : "var(--type-hint-size)" }}>{compact ? "R" : "Rx"}</span>}
  </span>;
}

function TransitDegrees({ value }: { value: string }) {
  const [degrees, minutes] = value.split("°");
  return <><span>{degrees}°</span><span>{minutes}</span></>;
}

type TransitLabelProps = { point: ReportPoint; compact: boolean; selected: boolean };

function AxisRowLabel({ point, compact, selected, gridOnly }: TransitLabelProps & { gridOnly?: boolean }) {
  // On phones the row is the same two tiles as a column, laid out horizontally.
  if (gridOnly && compact) return <AxisColumnLabel point={point} compact={false} selected={false} inlineDegree row />;
  if (compact) return <span style={compactTransitRow} aria-hidden="true">
    <AxisPointGlyph point={point} selected={selected} reportRow compact />
    <span className="full-chart__glyph" style={{ ...compactTransitGlyph, color: "var(--ink)" }}>{`${signGlyph(point.sign)}\uFE0E`}</span>
    <span style={{ ...compactTransitDegree, display: "grid", color: "var(--muted)" }}><TransitDegrees value={wheelDegree(point.degree)} /></span>
  </span>;
  return <span className="full-chart__transit-row" style={gridOnly ? undefined : transitRowLabel}>
    <span className="full-chart__transit-position" style={gridOnly ? { alignSelf: "stretch", alignItems: "center" } : transitRowPosition}>
      {!gridOnly && <span>{point.name}</span>}
      <span style={aspectLabelPosition} aria-hidden="true">
        <span className="full-chart__glyph" style={gridOnly ? gridSignSize : { fontSize: "var(--size-2)" }}>{`${signGlyph(point.sign)}\uFE0E`}</span>
        <span>{wheelDegree(point.degree)}</span>
      </span>
    </span>
    <AxisPointGlyph point={point} selected={selected} reportRow={!gridOnly} />
  </span>;
}

function AxisColumnLabel({ point, compact, selected, inlineDegree, desktopGrid, row }: TransitLabelProps & {
  inlineDegree?: boolean; desktopGrid?: boolean; row?: boolean;
}) {
  // The centered sign and degree already use 38 of the phone tile's 44px.
  const positionStyle = inlineDegree ? { ...transitColumnPosition, paddingBlock: 0 }
    : compact ? { ...transitColumnPosition, ...compactTransitDegree, border: 0 }
    : transitColumnPosition;
  return <span className={row ? "full-chart__transit-row" : "full-chart__column"}
    style={compact ? { display: "grid" } : transitColumnLabel} aria-hidden="true">
    <span className={row ? "full-chart__column-position full-chart__transit-position" : "full-chart__column-position"} style={positionStyle}>
      <span className="full-chart__glyph" style={{ ...(desktopGrid ? gridSignSize : compact ? compactTransitGlyph : transitGlyphSize), color: "var(--ink)" }}>{`${signGlyph(point.sign)}\uFE0E`}</span>
      {inlineDegree ? <span>{wheelDegree(point.degree)}</span> : <TransitDegrees value={wheelDegree(point.degree)} />}
    </span>
    <AxisPointGlyph point={point} compact={compact} selected={selected} />
  </span>;
}

function transitAspectLabel(row: ReportPoint, type: string, column: ReportPoint) {
  return `Transiting ${row.name} in ${row.sign} ${type} natal ${column.name} in ${column.sign}`;
}

export type AspectReader = (aspect: ReportAspect) => ReactNode;
type FullChartProps = {
  source: ChartReportSource; children?: ReactNode; titleId: string; onClose: () => void;
  gridOnly?: boolean;
  renderAspect?: AspectReader;
};

export function FullChartView(props: FullChartProps) {
  const report = useMemo(() => buildChartReport(props.source, true), [props.source]);
  return <ChartView key={report.identity} report={report} {...props} />;
}

export default FullChartView;

function GridSettings({ id, checked, onToggle }: { id: string; checked: boolean; onToggle: () => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const filter = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);

  return <div className="full-chart__grid-options" ref={root} onKeyDown={event => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (open) filter.current?.focus();
      else setOpen(true);
      return;
    }
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  }}>
    <button ref={trigger} type="button" className="full-chart__button full-chart__settings-trigger"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      aria-label="Grid settings" onClick={() => setOpen(current => !current)}>
      <Settings size={20} aria-hidden="true" />
    </button>
    {open && <div id={id} className="full-chart__grid-settings" role="menu" aria-label="Grid settings">
      <button ref={filter} type="button" role="menuitemcheckbox" autoFocus className="full-chart__grid-setting" aria-checked={checked} onClick={onToggle}>
        {hideEmptyLabel}
        <span className={checked ? "settings-switch is-on" : "settings-switch"} aria-hidden="true"><span /></span>
      </button>
    </div>}
  </div>;
}

// Scan the rendered axes in table order. Report data can also contain points omitted from this grid.
function closestGridAspect(rows: ReportPoint[], columns: ReportPoint[], rectangular: boolean,
  aspectAt: (row: ReportPoint, column: ReportPoint) => ReportAspect | undefined) {
  let closest: ReportAspect | undefined;
  for (const row of rows) {
    for (const column of columns) {
      if (!rectangular && row.name === column.name) break;
      const aspect = aspectAt(row, column);
      if (aspect && (!closest || aspect.orb < closest.orb)) closest = aspect;
    }
  }
  return closest;
}

function gridPageStops(view: HTMLDivElement, table: HTMLTableElement) {
  const cells = table.rows[table.rows.length - 1]?.cells;
  const end = view.scrollWidth - view.clientWidth;
  if (end <= 1 || !cells || cells.length < 3) return [0];

  // Advance by whole columns, leaving the sticky row labels in place.
  const stride = cells[2].offsetLeft - cells[1].offsetLeft;
  if (stride <= 0) return [0];
  const columns = Math.max(1, Math.floor((view.clientWidth - cells[1].offsetLeft) / stride));
  const stops = [0];
  for (let x = columns * stride; x < end - 1; x += columns * stride) stops.push(x);
  stops.push(end);
  return stops;
}

function GridViewport({ gridId, touchGrid, transit, compactTransit, children }: {
  gridId: string; touchGrid: boolean; transit: boolean; compactTransit: boolean; children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [stops, setStops] = useState([0]);
  const [page, setPage] = useState(0);

  // Reveal the opening cell once, without moving focus or overriding later swipes.
  useLayoutEffect(() => {
    const view = scroller.current;
    const table = view?.querySelector("table");
    const cell = table?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.closest("td");
    if (!view || !table || !cell) return;
    const right = cell.offsetLeft + cell.offsetWidth;
    if (right > view.clientWidth) {
      view.scrollLeft = gridPageStops(view, table).find(left => right <= left + view.clientWidth) ?? view.scrollWidth;
    }
    const panel = view.closest(".full-chart-panel");
    if (panel) {
      const overflow = cell.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom;
      if (overflow > 0) panel.scrollTop += overflow;
    }
  }, []);

  useEffect(() => {
    const view = scroller.current;
    const table = view?.querySelector("table");
    if (!touchGrid || !view || !table) return;
    let positions = [0];
    const update = () => {
      const left = view.scrollLeft;
      setPage(positions.reduce((closest, x, i) =>
        Math.abs(x - left) < Math.abs(positions[closest] - left) ? i : closest, 0));
    };
    const measure = () => {
      positions = gridPageStops(view, table);
      setStops(positions);
      update();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    observer.observe(table);
    view.addEventListener("scroll", update, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", update);
    };
  }, [touchGrid]);

  function goToPage(left: number) {
    scroller.current?.scrollTo({
      left,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  const paged = touchGrid && stops.length > 1;
  return <>
    <div ref={scroller} id={gridId} className="full-chart__grid-scroll" role="region" aria-label={compactTransit ? "Aspect grid" : "Scrollable aspect grid"} tabIndex={0}
      style={{ position: transit || touchGrid ? "relative" : undefined, scrollPaddingInlineStart: touchGrid ? compactGridLabelWidth : undefined }}>
      {children}
    </div>
    {paged && <div className="full-chart__page-dots" role="group" aria-labelledby={gridId}>
      {stops.map((left, i) => <button key={left} type="button" aria-controls={gridId}
        aria-label={`Page ${i + 1} of ${stops.length}`} aria-current={i === page ? "page" : undefined}
        onClick={() => goToPage(left)}>
        <span aria-hidden="true" />
      </button>)}
    </div>}
  </>;
}

function ChartView({ source, report, children, titleId, onClose, gridOnly, renderAspect }: FullChartProps & { report: ChartReport }) {
  const compact = usePhoneChart();
  const touchGrid = gridOnly && compact;
  // Undefined uses the opening aspect. Null records an explicit deselection.
  const [selected, setSelected] = useState<string | null>();
  const reading = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected && reading.current) {
      const panel = reading.current.closest(".full-chart-panel");
      const target = touchGrid ? reading.current.querySelector("h3") : reading.current;
      if (panel && target && target.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom) {
        target.scrollIntoView({ block: "nearest" });
      }
    }
  }, [selected, touchGrid]);
  const [hideEmptyAxes, setHideEmptyAxes] = useState(() => {
    if (!gridOnly || report.kind !== "transit") return false;
    try { return window.localStorage.getItem(hideEmptyPreference) !== "off"; }
    catch { return true; }
  });
  function toggleEmptyAxes() {
    const next = !hideEmptyAxes;
    setHideEmptyAxes(next);
    if (gridOnly) {
      try { window.localStorage.setItem(hideEmptyPreference, next ? "on" : "off"); }
      catch { /* The setting still works for this open grid. */ }
    }
  }
  const wheelRef = useRef<HTMLDivElement>(null);

  const sky = report.kind === "sky";
  const natal = report.kind === "natal";
  const transit = report.kind === "transit";
  const compactTransit = compact && transit;
  const compactSkyGrid = gridOnly && compact && sky;
  const details = chartDisplayDetails(source);
  const title = sky ? "Sky now" : details.name || report.title;
  const type = transit ? "Transits" : report.title;
  const wholeSign = natal && report.rows.some(point => point.house !== null) ? "Whole sign" : "";
  const metadata = gridOnly ? [transit && details.name, source.subtitle].filter(Boolean).join(" · ")
    : compact ? details.mobileMetadata : [type, details.metadata, wholeSign].filter(Boolean).join(" · ");
  const allRows = transit ? report.rows : screenPoints(report.rows, compact || sky ? "North Node" : "Ascendant");
  const allColumns = transit ? report.columns : report.rectangular ? screenPoints(report.columns, compact ? "North Node" : "Ascendant") : allRows;
  const available = new Map(report.aspects.map(aspect => [aspect.id, aspect]));
  const aspectAt = (row: ReportPoint, column: ReportPoint) => available.get(`${row.name}|${column.name}`);
  const rows = hideEmptyAxes ? allRows.filter(row => allColumns.some(column => aspectAt(row, column))) : allRows;
  const columns = hideEmptyAxes ? allColumns.filter(column => allRows.some(row => aspectAt(row, column))) : allColumns;
  const inlineMobileOrbs = compactTransit && hideEmptyAxes && columns.length <= 10;
  const hasAspects = rows.some(row => columns.some(column => aspectAt(row, column)));
  const touchGridWidth = `calc(${compactGridLabelWidth} + ${columns.length} * var(--control-navigation-size) + ${columns.length + 2} * var(--border-width-medium))`;
  const desktopTransitGrid = !!gridOnly && transit && !compact;
  const rowLabelWidth = gridOnly ? transitGridLabelWidth : transitLabelWidth;
  const transitRowStyle: CSSProperties = gridOnly
    ? { ...aspectLabelCell, width: rowLabelWidth, paddingInline: 0, position: "sticky", insetInlineStart: 0, zIndex: 1 }
    : transitRowLabelCell;
  const matrixWidth = transitReportWidth(gridOnly && hideEmptyAxes && hasAspects ? columns.length : allColumns.length,
    rowLabelWidth, desktopTransitGrid ? "var(--space-3)" : undefined);
  const active = gridOnly && selected === undefined
    ? closestGridAspect(rows, columns, report.rectangular, aspectAt)
    : selected ? available.get(selected) : undefined;
  const hintId = touchGrid && hasAspects && !active ? titleId + "-selection-hint" : undefined;
  const activeRow = active ? rows.find(point => point.name === active.row) : undefined;
  const activeColumn = active ? columns.find(point => point.name === active.column) : undefined;
  const [first, second] = sky ? [activeColumn, activeRow] : [activeRow, activeColumn];
  const activeLabel = active && (transit && activeRow && activeColumn ? transitAspectLabel(activeRow, active.type, activeColumn)
    : `${active.row} ${active.type} ${active.column}`);
  const signatures = transit ? report.columns : report.rows;
  const sun = signatures.find(point => point.name === "Sun");
  const moon = signatures.find(point => point.name === "Moon");
  const bigThree = [["☉︎", sun?.sign], ["☽︎", moon?.sign], ["↑", details.rising]] as const;
  const caption = { natal: null, sky: null, transit: null, synastry: "Outer to inner", composite: "Composite" }[report.kind];
  const steppedGrid = !compact && (natal || sky) && rows.length > 0;
  const transitLegend = <div className="full-chart__legend" style={gridOnly ? undefined : {
    display: compact ? "grid" : "flex",
    gridTemplateColumns: compact ? "repeat(3, max-content)" : undefined,
    gap: "var(--space-1) var(--space-3)",
    fontSize: "var(--type-label-size)",
  }}>
    {transitLegendItems.filter(([type]) => !sky || isMajorSkyAspect(type)).map(([type, label, tone]) => gridOnly ? <span key={type} data-aspect={type}>
      <span className="full-chart__swatch"><GridAspectMark type={type} /></span>{label}
    </span> : <span key={type}>
      <span className="full-chart__glyph" data-tone={tone} aria-hidden="true">{aspectSymbols[type]}</span> {label}
    </span>)}
  </div>;

  return <div className="full-chart" data-chart-kind={report.kind} data-grid-only={gridOnly || undefined}
    style={transit && !compact && !gridOnly ? { rowGap: "var(--space-6)" } : undefined}>
    <header className="full-chart__heading" style={transit && !compact && !gridOnly ? {
      paddingBlockEnd: "var(--space-2)",
      borderBlockEnd: "var(--border-width-thin) solid var(--chart-ring-line)",
    } : undefined}>
      <div className="full-chart__identity">
        <h2 id={titleId} aria-label={gridOnly ? "Aspect grid" : sky ? "Full sky chart" : report.title}>{gridOnly ? "Aspect grid" : title}</h2>
        {metadata && <p>{metadata}</p>}
      </div>
      {gridOnly && transit && <GridSettings id={titleId + "-settings"} checked={hideEmptyAxes} onToggle={toggleEmptyAxes} />}
      {!gridOnly && <ChartDownload source={source} getWheel={() => wheelRef.current?.querySelector("svg") ?? null} iconOnly
        viewToggle={transit ? { label: hideEmptyLabel, checked: hideEmptyAxes, onToggle: toggleEmptyAxes } : undefined} />}
      <button type="button" className="full-chart__button full-chart__close" aria-label={sky ? "Back" : "Close full-screen chart"} onClick={onClose}>
        {compact ? <ArrowLeft size={20} aria-hidden="true" /> : <X size={20} aria-hidden="true" />}
      </button>
    </header>
    {compact && !gridOnly && <div className="full-chart__signatures">
      {bigThree.map(([glyph, sign]) => sign && <span key={glyph}><span className="full-chart__glyph" aria-hidden="true">{glyph}</span> {sign}</span>)}
    </div>}
    <div className="full-chart__body" style={transit && !gridOnly ? { gridTemplateColumns: "minmax(0, 1fr)", gap: compact ? "var(--space-6)" : "var(--space-7)" } : undefined}>
      {!gridOnly && <div className="full-chart__wheel" ref={wheelRef}>{children}</div>}
      <div className="full-chart__matrix" data-rectangular={report.rectangular || undefined}
        style={transit ? { display: "block", width: "100%", maxWidth: matrixWidth, justifySelf: "center" } : undefined}>
        {compact && !transit && !compactSkyGrid && <ul className="full-chart__positions" aria-label="Planet positions">
          {rows.map(point => <li key={point.name} data-selected={active?.row === point.name || !report.rectangular && active?.column === point.name || undefined}>
            <span className="full-chart__glyph" title={point.name}>{reportPointGlyph(point.name)}</span>
            <span>{Math.floor(point.degree)}° {point.sign}{point.retrograde ? " ℞" : ""}</span>
          </li>)}
        </ul>}
        <section className="full-chart__aspects" aria-labelledby={`${titleId}-aspects`}
          style={gridOnly ? undefined : steppedGrid ? { backgroundColor: "transparent", paddingInline: 0 }
            : transit ? {
              padding: compact ? 0 : "var(--space-5)",
              gap: "var(--space-2)",
              maxWidth: hideEmptyAxes && hasAspects && !compact ? transitReportWidth(columns.length) : undefined,
            } : undefined}>
          <header className={compact && !transit || gridOnly ? "sr-only" : "full-chart__aspect-header"}>
            <h3 id={`${titleId}-aspects`}>Aspects</h3>{caption && <span>{caption}</span>}
            {transit && <span style={{ fontSize: "var(--type-label-size)" }}>Orbs in degrees and minutes</span>}
          </header>
          {(!hideEmptyAxes || hasAspects) && <GridViewport gridId={titleId + "-grid"} touchGrid={!!touchGrid && hasAspects}
            transit={transit} compactTransit={compactTransit}>
            <table className="full-chart__grid" aria-label={`${report.title} aspect grid`} aria-describedby={hintId}
              style={steppedGrid && !gridOnly ? { backgroundColor: "var(--surface)", borderRadius: "var(--space-2)", clipPath: aspectGridOutline(rows.length) }
                : touchGrid ? { width: touchGridWidth, tableLayout: "fixed" }
                : compactTransit ? { marginInline: 0, width: "100%", tableLayout: "fixed", borderCollapse: "collapse" }
                : transit ? { marginInline: 0 } : undefined}>
              {(transit || compactSkyGrid) && <>
                <colgroup><col style={compact ? { width: gridOnly ? compactGridLabelWidth : compactTransitLabelWidth } : undefined} /></colgroup>
                <colgroup span={columns.length} />
              </>}
              {report.rectangular && <thead>
                {transit && <tr>
                  <th scope="col" rowSpan={2} aria-label="Transiting positions" style={{
                    ...(!compactTransit ? transitRowStyle : undefined),
                    ...transitAxisTitle,
                    ...(desktopTransitGrid ? { paddingInline: 0 } : undefined),
                    background: compact ? "var(--bg)" : gridOnly ? "var(--surface-2)" : "var(--surface)",
                    color: gridOnly ? undefined : "var(--accent)",
                    verticalAlign: "bottom",
                    ...(compactTransit ? { width: "auto", textAlign: "center", paddingInline: 0, paddingBlockEnd: gridOnly ? 0 : "var(--space-1)",
                      ...(gridOnly ? {} : { fontSize: "var(--chart-degree-size)" }) }
                      : { paddingBlockEnd: "var(--space-3)" }),
                  }}><span>{compactTransit || gridOnly ? "Transit" : "Transiting positions"}</span></th>
                  <th scope="colgroup" colSpan={columns.length} aria-label="Natal positions"
                    style={{ ...transitAxisTitle, width: compactTransit ? "auto" : undefined, height: "auto", paddingBlockEnd: "var(--space-1)", background: "transparent" }}>
                    <span style={compactTransit && !gridOnly ? undefined : {
                      position: "sticky",
                      insetInlineStart: `calc(${touchGrid ? compactGridLabelWidth : rowLabelWidth} + var(--space-2) + var(--border-width-medium))`,
                    }}>{gridOnly ? "Natal" : "Natal positions"}</span>
                  </th>
                </tr>}
                <tr>
                  {!transit && <th scope="col"><span className={compact ? "sr-only" : undefined}>Inner</span></th>}
                  {columns.map(point => <th scope="col" key={point.name} title={transit ? reportDegree(point) : point.name}
                    style={compactTransit && !gridOnly ? compactTransitCell : transit ? { width: touchGrid ? "auto" : transitCellSize.width, borderRadius: 0, background: "transparent" } : undefined}
                    aria-label={transit ? `${point.name} ${reportDegree(point)}` : undefined}>
                    {transit ? <AxisColumnLabel point={point} compact={compactTransit && !gridOnly} inlineDegree={touchGrid} desktopGrid={desktopTransitGrid} selected={!gridOnly && activeColumn?.name === point.name} /> : <>
                      <span aria-hidden="true">{reportPointGlyph(point.name)}</span><span className="sr-only">{point.name}</span>
                    </>}
                  </th>)}
                </tr>
              </thead>}
              <tbody>{rows.map((row, i) => <tr key={row.name}>
                <th scope="row" className={compact && !report.rectangular && !compactSkyGrid ? "sr-only" : undefined} title={transit || gridOnly ? `${row.name} ${reportDegree(row)}` : row.name}
                  aria-label={transit || gridOnly ? `${row.name} ${reportDegree(row)}` : undefined}
                  style={gridOnly && compact ? undefined : compactTransit ? compactTransitCell : transit || gridOnly ? transitRowStyle : steppedGrid ? aspectLabelCell : undefined}>
                  {transit || gridOnly ? <AxisRowLabel point={row} compact={compact} gridOnly={gridOnly}
                    selected={!gridOnly && activeRow?.name === row.name} /> : steppedGrid ? <AspectRowLabel point={row} /> : <>
                    <span aria-hidden="true">{reportPointGlyph(row.name)}</span><span className="sr-only">{row.name}</span>
                  </>}
                </th>
                {columns.map((column, j) => {
                  if (!report.rectangular && j > i) return null;
                  if (!report.rectangular && j === i) return <td key={column.name} className="full-chart__grid-point" aria-hidden="true">
                    {gridOnly ? <AxisPointGlyph point={row} selected={false} /> : reportPointGlyph(row.name)}
                  </td>;
                  const aspect = aspectAt(row, column);
                  const aspectLabel = aspect && (transit ? transitAspectLabel(row, aspect.type, column) : `${row.name} ${aspect.type} ${column.name}`);
                  const orb = aspect ? wheelDegree(aspect.orb) : "";
                  const pressed = active?.id === aspect?.id;
                  const cellStyle = compactTransit ? compactTransitCell : transit ? transitAspectCell : undefined;
                  return <td key={column.name} data-aspect={aspect?.type}
                    style={gridOnly ? undefined : hideEmptyAxes && !aspect ? { ...cellStyle, ...emptyFilteredCell } : cellStyle}>
                    {aspect ? <button type="button" aria-label={`${aspectLabel}, orb ${orb}`}
                      aria-pressed={pressed} onClick={() => setSelected(pressed ? null : aspect.id)}
                      style={transit ? {
                        backgroundColor: pressed || gridOnly ? undefined : "color-mix(in srgb, currentColor 12%, var(--surface))",
                        rowGap: inlineMobileOrbs ? "var(--border-width-medium)" : undefined,
                      } : undefined}>
                      {gridOnly ? <GridAspectMark type={aspect.type} /> :
                        <span className="full-chart__glyph" style={compactTransit ? compactTransitAspectGlyph : transit ? transitGlyphSize : undefined} aria-hidden="true">{aspectSymbols[aspect.type]}</span>}
                      {transit && !(gridOnly && compact) ? <span aria-hidden="true" style={compactTransit ? {
                        ...compactTransitDegree, display: inlineMobileOrbs ? "block" : "grid", whiteSpace: "nowrap",
                      } : { fontSize: "var(--chart-degree-size)" }}>
                        {compactTransit && !inlineMobileOrbs ? <TransitDegrees value={orb} /> : orb}
                      </span> : !compact && <span aria-hidden="true">{sky ? orb : `${Math.round(aspect.orb)}°`}</span>}
                    </button> : <span className="sr-only">No aspect</span>}
                  </td>;
                })}
              </tr>)}</tbody>
            </table>
          </GridViewport>}
          {hintId && <div id={hintId} className="full-chart__grid-hint">
            <Pointer size={14} aria-hidden="true" />{selectionHint}
          </div>}
          {gridOnly ? <details className="full-chart__legend-hint">
            <summary>
              <CircleHelp className="full-chart__legend-help" size={16} aria-hidden="true" />
              <CircleX className="full-chart__legend-close" size={16} aria-hidden="true" />
              Aspect legend
            </summary>
            {transitLegend}
          </details> : transit && transitLegend}
          {!gridOnly && !compact && !transit && <div className="full-chart__legend">
            <span><span className="full-chart__glyph">☌</span> Conjunction</span>
            <span><span className="full-chart__glyph" data-tone="flow">△ ⚹</span> Trine · Sextile</span>
            <span><span className="full-chart__glyph" data-tone="hard">□ ☍</span> Square · Opposition</span>
            {!sky && <span><span className="full-chart__glyph" data-tone="adjust">⚻</span> Quincunx</span>}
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
      {renderAspect && active && first && second ? (
        <article ref={reading} className="aspect-reading" key={active.id} aria-live="polite" aria-labelledby={titleId + "-contact"}>
          <h3 id={titleId + "-contact"}>{first.name} {active.type === "opposition" ? "opposite" : active.type === "conjunction" ? "conjunct" : active.type} {transit && "natal "}{second.name}</h3>
          {renderAspect(active)}
          <div className="aspect-reading__meta">
            <span>{first.name} · {reportDegree(first)}</span>
            <span>{transit && "Natal "}{second.name} · {reportDegree(second)}</span>
            <span>Orb {wheelDegree(active.orb)}{active.applying === undefined ? "" : active.applying ? " · Applying" : " · Separating"}</span>
          </div>
        </article>
      ) : gridOnly && !compact && hasAspects ? <div className="aspect-reading aspect-reading--empty">
        <span>{selectionHint}</span>
      </div> : null}
    </div>
    {!gridOnly && <footer className="full-chart__brand" style={transit && !compact ? {
      justifyContent: "space-between",
      paddingBlockStart: "var(--space-3)",
      borderBlockStart: "var(--border-width-thin) solid var(--chart-ring-line)",
    } : undefined}>
      <span><svg width="32" height="32" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="currentColor"/>
        <path d="M50 67V33M33 50H67M62 62L38 38M62 38L38 62" stroke="var(--bg)" strokeWidth="5" strokeLinecap="round"/></svg> TLDR Astro</span>
      <span>tldrastro.com</span>
    </footer>}
  </div>;
}
