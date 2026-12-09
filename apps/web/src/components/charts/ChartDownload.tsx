import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Download, EllipsisVertical, X } from "lucide-react";
import type { ChartReportSource } from "../../services/chartReport";
import type { ChartDownloadFormat, ChartDownloadScope } from "../../services/chartDownload";
import { ModalPortal } from "../ModalPortal";
import { SegmentedControl } from "../SegmentedControl";

const phoneChart = "(max-width: 760px)";

export function usePhoneChart() {
  const [phone, setPhone] = useState(() => window.matchMedia(phoneChart).matches);
  useEffect(() => {
    const query = window.matchMedia(phoneChart);
    const update = () => setPhone(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

type ChartMenu = {
  label: string;
  triggerId?: string;
  initialActionId?: string;
  desktop: ReactNode;
  items: (openAction: (action: () => void) => void) => ReactNode;
};

export function ChartDownload({ source, getWheel, menu, viewToggle, iconOnly = false }: {
  source?: ChartReportSource;
  getWheel: () => SVGSVGElement | null;
  menu?: ChartMenu;
  viewToggle?: { label: string; checked: boolean; onToggle: () => void };
  iconOnly?: boolean;
}) {
  const id = useId();
  const phone = usePhoneChart();
  const returnFocus = useRef(`${id}-download-desktop`);
  const [panel, setPanel] = useState<"menu" | "options" | null>(null);
  const [format, setFormat] = useState<Extract<ChartDownloadFormat, "pdf" | "png">>("pdf");
  const [scope, setScope] = useState<Exclude<ChartDownloadScope, "grid">>("full");
  const [details, setDetails] = useState<"show" | "hide">("show");
  const [name, setName] = useState(true);
  const [includeAspectList, setIncludeAspectList] = useState(false);
  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error">("idle");
  const kind = source?.kind;
  const sky = kind === "sky";
  const composite = kind === "composite";
  const paired = kind === "synastry" || composite;
  const titleId = `${id}-download-title`;
  const close = () => setPanel(null);

  async function open(which: "menu" | "options", trigger: HTMLButtonElement) {
    await import("../../styles/full-chart.css").catch(() => undefined);
    if (!trigger.isConnected) return;
    returnFocus.current = trigger.id;
    setStatus("idle");
    setPanel(which);
  }

  async function download() {
    const dialogTitle = document.getElementById(titleId);
    if (!dialogTitle || !source) return;
    setStatus("busy");
    try {
      const [{ downloadChart, waitForChartDrawing }, { buildChartReport, chartDisplayDetails }] = await Promise.all([
        import("../../services/chartDownload"), import("../../services/chartReport")
      ]);
      const wheel = await waitForChartDrawing(getWheel, dialogTitle);
      if (!dialogTitle.isConnected) return;
      await downloadChart({
        ...chartDisplayDetails(source), report: buildChartReport(source, true), wheel,
        format, scope, includeDetails: details === "show", includeName: !sky && name, showOrbs: false, includeAspectList
      });
      if (dialogTitle.isConnected) setStatus("done");
    } catch {
      if (dialogTitle.isConnected) setStatus("error");
    }
  }

  const downloadItemId = `${id}-download-item`;
  const viewToggleId = `${id}-view-toggle`;
  const downloadLabel = `Download ${format.toUpperCase()}`;
  const menuLabel = menu?.label ?? "Chart options";
  const showDownloadInMenu = source && (!viewToggle || phone);
  const firstMenuAction = showDownloadInMenu ? downloadItemId : viewToggle ? viewToggleId : menu?.initialActionId;
  return <><div className="full-chart__export" hidden={!source && !phone && !viewToggle}
    style={viewToggle ? { display: "flex", gap: "var(--space-2)" } : undefined}>
    {source && <button id={`${id}-download-desktop`} type="button" className="full-chart__button chart-download-trigger"
      aria-expanded={panel === "options"} aria-label={iconOnly ? "Download chart" : undefined} title={iconOnly ? "Download chart" : undefined}
      style={iconOnly ? { width: "var(--control-primary-height)", padding: 0 } : undefined}
      onClick={event => void open("options", event.currentTarget)}>
      <Download size={iconOnly ? 20 : 18} aria-hidden="true"/>
      {!iconOnly && "Download"}
    </button>}
    {(!menu || phone || viewToggle) && <button id={menu?.triggerId ?? `${id}-download-mobile`} type="button" className="full-chart__button chart-download-menu-trigger"
      aria-label={menuLabel} aria-haspopup="dialog" aria-expanded={panel === "menu" || (phone && panel === "options")}
      style={viewToggle && !phone ? { display: "inline-flex", width: "var(--control-primary-height)", padding: 0 } : undefined}
      onClick={event => void open("menu", event.currentTarget)}><EllipsisVertical size={22} aria-hidden="true"/></button>}
    {panel && <ModalPortal key={panel} className="chart-download-modal" panelClassName="chart-download-panel"
      titleId={titleId} onClose={close} closeOnBackdrop initialFocusId={panel === "menu" ? firstMenuAction : `${id}-download-close`} restoreFocusId={returnFocus.current}>
      <header className="chart-download-header"><h3 id={titleId}>{panel === "menu" ? menuLabel : "Download chart"}</h3>
        <button id={`${id}-download-close`} className="full-chart__button" type="button" aria-label="Close" onClick={close}><X size={16} aria-hidden="true"/></button>
      </header>
      {panel === "menu" ? <>
        {(showDownloadInMenu || menu) && <div role={menu ? "menu" : undefined} aria-label={menu?.label}>
          {showDownloadInMenu && <button id={downloadItemId} type="button" role={menu ? "menuitem" : undefined} className="chart-download-menu-item" onClick={() => { setStatus("idle"); setPanel("options"); }}>
            <Download size={20} aria-hidden="true"/> Download chart
          </button>}
          {menu?.items(action => {
            // Restore focus to the menu trigger before the next dialog takes it.
            flushSync(close);
            flushSync(action);
          })}
        </div>}
        {viewToggle && <button id={viewToggleId} type="button" role="switch" aria-checked={viewToggle.checked}
          className="chart-download-menu-item" style={{ justifyContent: "space-between" }} onClick={viewToggle.onToggle}>
          {viewToggle.label}
          <span aria-hidden="true" style={{
            flex: "none", display: "flex", alignItems: "center", justifyContent: viewToggle.checked ? "end" : "start",
            width: "var(--space-7)", height: "var(--size-2)", paddingInline: "var(--border-width-medium)",
            border: "var(--border-width-thin) solid var(--line-strong)", borderRadius: "var(--radius-pill)",
            background: viewToggle.checked ? "var(--accent)" : "var(--surface-2)",
          }}>
            <span style={{
              width: "var(--space-3)", height: "var(--space-3)", borderRadius: "var(--radius-pill)",
              background: viewToggle.checked ? "var(--bg)" : "var(--muted)",
            }} />
          </span>
        </button>}
      </> : <fieldset className="chart-download-fields" disabled={status === "busy"}>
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
          {kind === "transit" && scope === "full" && <label className="full-chart__check">
            <input type="checkbox" checked={includeAspectList} onChange={event => { setIncludeAspectList(event.target.checked); setStatus("idle"); }} /> Include today’s aspects list
          </label>}
        </>}
        {status === "error" && <p role="alert" className="chart-download-error">The download could not be prepared. <button type="button" onClick={() => void download()}>Try again</button></p>}
        <button type="button" className="primary-button chart-download-action" data-downloaded={status === "done" || undefined}
          disabled={status === "busy" || !source?.primary.positions.length} onClick={() => void download()}>
          {status === "busy" ? <><span className="load-error__spinner" aria-hidden="true" /> Preparing your chart…</> : status === "done" ? "Downloaded" : <><Download size={18} aria-hidden="true" /> {downloadLabel}</>}
        </button>
        <span className="sr-only" role="status">{status === "done" ? "Download ready." : status === "busy" ? "Preparing download." : ""}</span>
      </fieldset>}
    </ModalPortal>}
  </div>{!phone && menu?.desktop}</>;
}
