import type { CSSProperties } from "react";
import { useMemo, useState } from "react";
import RadioGroup, { Radio } from "../../../../components/ui/RadioGroup/RadioGroup";
import Tabs, { Tab, TabList, TabPanel } from "../../../../components/ui/Tabs/Tabs";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import InformationLegendsPopover from "../InformationLegends/InformationLegendsPopover";
import LandingsStackedBarChart from "../LandingsStackedBarChart/LandingsStackedBarChart";
import OutputsMapPanel from "../OutputsMapPanel/OutputsMapPanel";
import PortsLayer from "../PortsLayer/PortsLayer";
import PortSalesChart from "../PortsLayer/PortSalesChart";
import { ALL_MARKETS, SALES_METRICS, totalMarket, type SalesMetric } from "../PortsLayer/portTotals";
import BiomassTrendPanel from "../BiomassTrendPanel/BiomassTrendPanel";
import { type MapBiomassAndLandingsPanelModel } from "../../dashboardPanelModels";
import {
  SCENARIO_COMPARE_COLORS,
} from "../../scenarioCompare";
import mapStyles from "../OutputsMapPanel/OutputsMapPanel.module.css";
import styles from "../ScenarioOutputsShared/ScenarioOutputsShared.module.css";

type MapBiomassAndLandingsPanelProps = MapBiomassAndLandingsPanelModel;

const MapBiomassAndLandingsPanel = ({
  metric,
  map,
  comparisonMap,
  biomass,
  landings,
  ports,
  onMetricChange,
}: MapBiomassAndLandingsPanelProps) => {
  // Ports are a second layer of this map (user, 2026-12-17), offered only when the
  // outputs carry sales per port. Tabs then switch map and chart together:
  // Biomass, Landings & discards, or Market Indicators.
  const [layer, setLayer] = useState<"grid" | "ports">(ports?.initialLayer ?? "grid");
  const showPorts = Boolean(ports) && layer === "ports";
  // Market chosen on the map or in the ranking ("All markets" until one is chosen) and
  // the sales measure; the map, ranking and sales chart all follow both.
  const [port, setPort] = useState(ALL_MARKETS);
  const [salesMetric, setSalesMetric] = useState<SalesMetric>("quantity");
  const total = useMemo(() => totalMarket(ports?.markets ?? []), [ports?.markets]);
  const [selectedMapView, setSelectedMapView] = useState<"primary" | "comparison">(
    "primary",
  );

  const reducedMotion = useReducedMotion();

  const activeMap =
    comparisonMap && selectedMapView === "comparison" ? comparisonMap : map;
  const portRun = comparisonMap && selectedMapView === "comparison" ? 1 : 0;
  const portMarket = ports?.markets.find(market => market.code === port) ?? total;

  const tab = showPorts ? "ports" : metric;
  const selectTab = (key: string) => {
    if (key === "ports") { setLayer("ports"); return; }
    if (key !== "biomass" && key !== "landings") return;
    setLayer("grid");
    onMetricChange?.(key);
  };

  const section = (
    <section className={styles.topGrid}>
      <OutputsMapPanel
        title=""
        subtitle={showPorts ? "Click a port, or open water for all markets" : activeMap.subtitle}
        kicker={showPorts ? `Ports · ${activeMap.speciesCode} · ${activeMap.year}` : activeMap.kicker}
        speciesCode={activeMap.speciesCode}
        year={activeMap.year}
        points={activeMap.points}
        metricLabel={activeMap.metricLabel}
        bounds={activeMap.bounds}
        valueDomain={activeMap.valueDomain}
        isLoading={activeMap.isLoading}
        error={activeMap.error}
        onRetry={activeMap.onRetry}
        content={showPorts && ports ? (
          <PortsLayer years={ports.years} markets={ports.markets} total={total} statusMessage={ports.statusMessage}
            run={portRun} year={activeMap.year} metric={salesMetric} selected={portMarket.code} onSelect={setPort} />
        ) : undefined}
        legend={showPorts ? <p className={mapStyles.layerLegend}>Circle size: {SALES_METRICS[salesMetric].title.toLowerCase()} in {activeMap.year}</p> : undefined}
        headerCenter={
          comparisonMap ? (<div className={mapStyles.headerToggles}>
          {comparisonMap ? (
            <RadioGroup label="Scenario map" className={mapStyles.compareToggle} value={selectedMapView} onChange={value => { if (value === "primary" || value === "comparison") setSelectedMapView(value); }}>
              {[
                {
                  value: "primary" as const,
                  label: map.runLabel,
                  color: SCENARIO_COMPARE_COLORS.scenarioOne.stroke,
                },
                {
                  value: "comparison" as const,
                  label: comparisonMap.runLabel,
                  color: SCENARIO_COMPARE_COLORS.scenarioTwo.stroke,
                },
              ].map((option) => {
                return (
                  <Radio
                    key={option.value}
                    value={option.value}
                    className={mapStyles.compareToggleButton}
                    style={
                      { "--toggle-color": option.color } as CSSProperties
                    }
                  >
                    <span className={mapStyles.compareToggleSwatch} aria-hidden="true" />
                    <span>{option.label}</span>
                  </Radio>
                );
              })}
            </RadioGroup>
          ) : null}
          </div>) : undefined
        }
        className={styles.pageMapPanel}
        mapClassName={styles.pageMapSurface}
      />

      <AnimatePresence mode="wait" initial={false}>
        {showPorts && ports ? (
          <motion.div
            key="ports-panel"
            className={styles.dynamicChartPanel}
            initial={{ opacity: 0, x: 18, filter: "blur(6px)" }}
            animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, x: -18, filter: "blur(6px)" }}
            transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <PortSalesChart className={styles.primaryChartPanel} market={portMarket} speciesLabel={ports.speciesLabel} statusMessage={ports.statusMessage}
              years={ports.years} year={activeMap.year} onSelectYear={ports.onSelectYear} metric={salesMetric} onMetricChange={setSalesMetric}
              forecastFrom={ports.forecastFrom} runs={ports.runs} />
          </motion.div>
        ) : metric === "biomass" ? (
          <motion.div
            key="biomass-panel"
            className={styles.dynamicChartPanel}
            initial={{ opacity: 0, x: 18, filter: "blur(6px)" }}
            animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, x: -18, filter: "blur(6px)" }}
            transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <BiomassTrendPanel
              className={styles.primaryChartPanel}
              model={biomass}
              headerAside={
                <InformationLegendsPopover
                  items={biomass.legendItems}
                  buttonLabel="Legends"
                  legendsTitle="Information Legends"
                />
              }
            />
          </motion.div>
        ) : (
          <motion.div
            key="landings-panel"
            className={styles.dynamicChartPanel}
            initial={{ opacity: 0, x: 18, filter: "blur(6px)" }}
            animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, x: -18, filter: "blur(6px)" }}
            transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <LandingsStackedBarChart
              className={styles.primaryChartPanel}
              title="Landings & Discards"
              subtitle="Landings and discards over time"
              labels={landings.labels}
              landingsValues={landings.landingsValues}
              discardsValues={landings.discardsValues}
              comparison={landings.comparison}
              runLabel={landings.runLabel}
              selectedIndex={landings.selectedIndex}
              onSelectIndex={landings.onSelectIndex}
              currentLabel={landings.currentLabel}
              valueSuffix={landings.valueSuffix}
              yAxisLabel={landings.yAxisLabel}
              statusMessage={landings.statusMessage}
              forecastStartIndex={landings.forecastStartIndex}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );

  if (!ports) return section;
  return (
    <Tabs selectedKey={tab} onSelectionChange={key => selectTab(String(key))} className={styles.viewTabs}>
      <TabList aria-label="Dashboard view">
        <Tab id="biomass">Biomass</Tab>
        <Tab id="landings">Landings &amp; discards</Tab>
        <Tab id="ports">Market Indicators</Tab>
      </TabList>
      <TabPanel id={tab} className={styles.viewTabPanel}>{section}</TabPanel>
    </Tabs>
  );
};

export default MapBiomassAndLandingsPanel;
