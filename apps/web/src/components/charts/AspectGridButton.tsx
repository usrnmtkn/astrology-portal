import { useId, useSyncExternalStore } from "react";
import { Grid2X2 } from "lucide-react";
import { ModalPortal } from "../ModalPortal";
import { FullChartView } from "./LazyFullChartView";
import { articleHistoryChangeEvent, pushArticleUrl, returnToArticleParent } from "../../services/articleNavigation";
import type { ChartReportSource } from "../../services/chartReport";
import type { AspectReader } from "./FullChartView";

const routes = { sky: "sky", transit: "you?tab=transits" } as const;
type Mode = keyof typeof routes;

function subscribe(notify: () => void) {
  const events = ["hashchange", "popstate", articleHistoryChangeEvent];
  events.forEach(event => window.addEventListener(event, notify));
  return () => events.forEach(event => window.removeEventListener(event, notify));
}

function activeGrid(): Mode | null {
  const [path, query] = window.location.hash.slice(1).split("?");
  const params = new URLSearchParams(query);
  if (params.get("view") !== "aspect-grid") return null;
  if (path === "sky") return "sky";
  return path === "you" && params.get("tab") === "transits" ? "transit" : null;
}

function openGrid(mode: Mode) {
  // A grid belongs to the current chart. A full portal transition would
  // animate the page navigation above the open dialog.
  const url = new URL(window.location.href);
  url.hash = routes[mode] + (mode === "sky" ? "?" : "&") + "view=aspect-grid";
  pushArticleUrl(url);
  window.dispatchEvent(new Event(articleHistoryChangeEvent));
}

function closeGrid(mode: Mode) {
  if (returnToArticleParent()) return;
  window.history.replaceState(null, "", "#" + routes[mode]);
  window.dispatchEvent(new Event(articleHistoryChangeEvent));
}

export function AspectGridButton({ source, renderAspect }: {
  source: ChartReportSource;
  renderAspect: AspectReader;
}) {
  const id = useId();
  const open = useSyncExternalStore(subscribe, activeGrid);
  const mode = source.kind === "sky" ? "sky" : "transit";
  const close = () => closeGrid(mode);
  return <>
    <button id={id} type="button" aria-haspopup="dialog" title="Aspect grid"
      className={mode === "sky" ? "sky-chart-expand sky-grid-open" : "natal-chart-expand"}
      aria-label={mode === "sky" ? "Open current sky aspect grid" : "Open natal transit aspect grid"}
      onClick={() => openGrid(mode)}><Grid2X2 size={20} aria-hidden="true" /></button>
    {open === mode && <ModalPortal className="chart-fullscreen-modal-root" panelClassName="full-chart-panel"
      restoreFocusId={id} titleId={id + "-title"} onClose={close} closeOnBackdrop>
      <FullChartView source={source} titleId={id + "-title"} onClose={close} renderAspect={renderAspect} gridOnly />
    </ModalPortal>}
  </>;
}
