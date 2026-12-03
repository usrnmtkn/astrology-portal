import { CompositeWheel } from "../../components/charts/CompositeWheel";
import { FullChartView } from "../../components/charts/LazyFullChartView";
import type { ChartReportSource } from "../../services/chartReport";
import type { ReactNode } from "react";
import { ModalPortal } from "../../components/ModalPortal";
import { SynastryWheel } from "../../components/charts/SynastryWheel";
import { type HouseSignLabelStyle, type InterChartAspectLine } from "../../components/charts/Wheels";
import type { SkySnapshot } from "../../types";

export type RelationshipChartFullscreenMode = "synastry" | "composite";

type RelationshipChartFullscreenProps = {
  children: ReactNode;
  report: ChartReportSource;
  mode: RelationshipChartFullscreenMode;
  restoreFocusId?: string;
  onClose: () => void;
};

export function RelationshipChartFullscreen({
  children,
  report,
  mode,
  restoreFocusId,
  onClose,
}: RelationshipChartFullscreenProps) {
  const titleId = `relationship-chart-fullscreen-title-${mode}`;

  return (
    <ModalPortal
      className="chart-fullscreen-modal-root"
      panelClassName="full-chart-panel"
      titleId={titleId}
      restoreFocusId={restoreFocusId}
      onClose={onClose}
    >
      <FullChartView source={report} titleId={titleId} onClose={onClose}>{children}</FullChartView>
    </ModalPortal>
  );
}

type WheelSky = Pick<
  SkySnapshot,
  "positions" | "aspects" | "ascendant" | "ascendantLongitude" | "midheavenLongitude"
> & Partial<Pick<SkySnapshot, "generatedAt" | "birthTimeKnown" | "solarHorizon" | "sharedNatalSect" | "location">>;

type FriendProfileChartFullscreenProps = {
  chartName: string;
  comparisonName: string;
  compositeSky: WheelSky | null;
  downloadTimeZone?: string;
  houseSignLabelStyle: HouseSignLabelStyle;
  mode: RelationshipChartFullscreenMode;
  natalSky: WheelSky | null;
  onClose: () => void;
  relationshipComparisonSky: WheelSky | null;
  synastryAspects: InterChartAspectLine[];
};

export function FriendProfileChartFullscreen({
  chartName,
  comparisonName,
  compositeSky,
  downloadTimeZone,
  houseSignLabelStyle,
  mode,
  natalSky,
  onClose,
  relationshipComparisonSky,
  synastryAspects
}: FriendProfileChartFullscreenProps) {
  if (mode === "synastry" && natalSky && relationshipComparisonSky) {
    return (
      <RelationshipChartFullscreen
        restoreFocusId="friend-profile-chart-expand"
        mode="synastry"
        report={{ kind: "synastry", primary: natalSky, secondary: relationshipComparisonSky, primaryLabel: `${chartName} · outer`, secondaryLabel: `${comparisonName} · inner`, downloadTimeZone }}
        onClose={onClose}
      >
        <SynastryWheel
          outerPositions={natalSky.positions}
          innerPositions={relationshipComparisonSky.positions}
          interAspects={synastryAspects}
          ascendant={natalSky.ascendant}
          ascendantLongitude={natalSky.ascendantLongitude}
          midheavenLongitude={natalSky.midheavenLongitude}
          innerAscendant={relationshipComparisonSky.ascendant}
          innerAscendantLongitude={relationshipComparisonSky.ascendantLongitude}
          innerMidheavenLongitude={relationshipComparisonSky.midheavenLongitude}
          houseSignLabelStyle={houseSignLabelStyle}
          showHouseSystemLabel={false}
          aspectInspector
          outerLabel={chartName}
          innerLabel={comparisonName}
        />
      </RelationshipChartFullscreen>
    );
  }

  if (mode === "composite" && compositeSky) {
    return (
      <RelationshipChartFullscreen
        restoreFocusId="friend-profile-chart-expand"
        mode="composite"
        report={{ kind: "composite", primary: compositeSky, birthCharts: [natalSky, relationshipComparisonSky], subtitle: `${chartName} × ${comparisonName}`, downloadTimeZone }}
        onClose={onClose}
      >
        <CompositeWheel
          positions={compositeSky.positions}
          aspects={compositeSky.aspects}
          ascendant={compositeSky.ascendant}
          ascendantLongitude={compositeSky.ascendantLongitude}
          midheavenLongitude={compositeSky.midheavenLongitude}
          showHouses
          showHouseSystemLabel={false}
          houseSignLabelStyle={houseSignLabelStyle}
          aspectInspector
        />
      </RelationshipChartFullscreen>
    );
  }

  return null;
}
