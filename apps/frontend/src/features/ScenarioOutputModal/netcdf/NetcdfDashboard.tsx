import type { NetcdfCaseReader } from "./readerConfiguration";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import GenericScenarionOutputSkeleton from "../components/GenericScenarionOutputSkeleton";
import Button from "../../../components/ui/Button/Button";
import { simulationCaseStudies } from "../../../data/simulationCases";
import { useNetcdfReader } from "../../../serverState/outputs/useNetcdfReader";
import { useExperimentOptions } from "../../../serverState/scenarios/useExperimentOptions";
import { readChartTheme } from "../../../styles/chartTheme";
import type { ScenarioOutputsViewProps } from "../../ScenarioOutputs/ScenarioOutputsView";
import type { DashboardHeaderModel, MapBiomassAndLandingsPanelModel, MapPanelModel, MarketIndicatorsPanelModel, MarketTrendPanelModel, MapPortsModel, PortMarketModel } from "../../ScenarioOutputs/dashboardPanelModels";
import type { HeatPoint, ScenarioOutputMetric } from "../../ScenarioOutputs/types";
import type { AnnualPoint, FileMetadata, MarketSeries, MonthlyPoint, OutputGrid, OutputSource, SpeciesSeries } from "./types";
import { isMarketTotal, marketLabel, marketPorts } from "../../../data/marketPorts";
import styles from "../ScenarioOutputModal.module.css";

type Reader = ReturnType<typeof useNetcdfReader>;
export default function NetcdfDashboard({ readerProfile, sources, onClose, renderDashboard }: { readerProfile: NetcdfCaseReader; sources: OutputSource[]; onClose: () => void; renderDashboard: (props: ScenarioOutputsViewProps) => ReactNode }) {
  const primary = useNetcdfReader(readerProfile, sources[0]);
  const comparison = useNetcdfReader(readerProfile, sources[1]);
  if (sources.length > 2 || !sources[0] || sources.some(source => source.scenarioName !== sources[0].scenarioName)) return <p role="alert">Select one or two runs from the same case study.</p>;
  const failed = primary.error ? primary : sources[1] && comparison.error ? comparison : undefined;
  if (failed) return <div className={styles.state} role="alert"><p>{failed.error}</p><Button variant="primary-outlined" onPress={failed.retry}>TRY AGAIN</Button></div>;
  if (!primary.metadata || (sources[1] && !comparison.metadata)) return <GenericScenarionOutputSkeleton
    status={!primary.metadata ? primary.progress.message : comparison.progress.message} />;
  return <LoadedDashboard sources={sources} primary={primary} comparison={sources[1] ? comparison : undefined} metadata={primary.metadata} onClose={onClose} renderDashboard={renderDashboard} />;
}
function useSeries(reader: Reader | undefined, species: number | undefined, dates?: string[]) {
  const [result, setResult] = useState<{ key: string; data?: SpeciesSeries; error?: string } | null>(null);
  const request = reader?.request;
  const key = JSON.stringify([species, dates]);
  useEffect(() => {
    if (!request || species === undefined) return;
    let active = true;
    void request<SpeciesSeries>("series", { species, dates }).then(data => { if (active) setResult({ key, data }); })
      .catch(error => { if (active) setResult({ key, error: String(error.message ?? error) }); });
    return () => { active = false; };
  }, [request, species, dates, key]);
  return result?.key === key ? result : null;
}
function useMarkets(reader: Reader | undefined, species: number | undefined, dates?: string[]) {
  const [result, setResult] = useState<{ key: string; data?: MarketSeries; error?: string } | null>(null);
  const request = reader?.request;
  const key = JSON.stringify([species, dates]);
  useEffect(() => {
    if (!request || species === undefined) return;
    let active = true;
    void request<MarketSeries>("markets", { species, dates }).then(data => { if (active) setResult({ key, data }); })
      .catch(error => { if (active) setResult({ key, error: String(error.message ?? error) }); });
    return () => { active = false; };
  }, [request, species, dates, key]);
  return result?.key === key ? result : null;
}
// Monthly market sums as rows of twelve months per year, per market code.
function marketGrid(data: MarketSeries | undefined, years: number[], metric: "quantity" | "value") {
  const row = new Map(years.map((year, index) => [year, index]));
  const grids = new Map<string, (number | null)[][]>();
  data?.codes.forEach((code, market) => {
    const grid = years.map(() => Array.from({ length: 12 }, (): number | null => null));
    data.months.forEach((month, column) => { const index = row.get(month.year); if (index !== undefined) grid[index][month.month - 1] = data[metric][market][column]; });
    grids.set(code, grid);
  });
  return grids;
}
function useGrid(reader: Reader | undefined, species: number | undefined, year: number | undefined, metric: string, dates?: string[]) {
  const [result, setResult] = useState<{ key: string; data?: OutputGrid; error?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const request = reader?.request;
  const key = JSON.stringify([species, year, metric, dates, attempt]);
  useEffect(() => {
    if (!request || species === undefined || year === undefined) return;
    let active = true;
    void request<OutputGrid>("grid", { species, year, metric, dates }).then(data => { if (active) setResult({ key, data }); })
      .catch(error => { if (active) setResult({ key, error: String(error.message ?? error) }); });
    return () => { active = false; };
  }, [request, species, year, metric, dates, key]);
  return { result: result?.key === key ? result : null, retry: () => setAttempt(value => value + 1) };
}
function gridPoints(grid: OutputGrid | undefined, metadata: FileMetadata | null | undefined, code: string): HeatPoint[] {
  if (!grid || !metadata) return [];
  return grid.values.flatMap((value, index) => value === null ? [] : [{
    latitude: metadata.lat[Math.floor(index / metadata.lon.length)],
    longitude: metadata.lon[index % metadata.lon.length], value, speciesCode: code,
  }]);
}
const currentValue = (points: AnnualPoint[] | undefined, year: number) => points?.find(point => point.year === year)?.value ?? null;
const formatValue = (value: number | null) => value === null ? "—" : value.toLocaleString("en", { maximumFractionDigits: 2 });
const annualValues = (points: AnnualPoint[] | undefined, years: number[]) => years.map(year => currentValue(points, year));
// Rows of twelve monthly means per year, gaps as null. Built once per series result.
function monthGrid(points: MonthlyPoint[] | undefined, years: number[]) {
  const rows = years.map(() => Array.from({ length: 12 }, (): number | null => null));
  const row = new Map(years.map((year, index) => [year, index]));
  points?.forEach(point => { const index = row.get(point.year); if (index !== undefined) rows[index][point.month - 1] = point.value; });
  return rows;
}
// More than one record in some year means the file is sub-annual (the Ecopath output
// is monthly); CMSY++ and MICE outputs are yearly and keep the yearly view only.
const isSubAnnual = (dates: string[]) => {
  const perYear = new Map<string, number>();
  return dates.some(date => { const year = date.slice(0, 4); const count = (perYear.get(year) ?? 0) + 1; perYear.set(year, count); return count > 1; });
};

// Adapter only: file selections and decoded data feed the existing dashboard models.
function LoadedDashboard({ sources, primary, comparison, metadata, onClose, renderDashboard }: {
  sources: OutputSource[]; primary: Reader; comparison?: Reader; metadata: FileMetadata; onClose: () => void; renderDashboard: (props: ScenarioOutputsViewProps) => ReactNode;
}) {
  const names = useExperimentOptions(sources[0].scenarioName);
  const [speciesKey, setSpeciesKey] = useState(() => {
    const wanted = sources[0].defaultSpecies;
    const match = wanted && metadata.species.find(entry => entry.code === wanted.code && entry.stage === (wanted.stage ?? ""));
    return (match ?? metadata.species[0])?.key ?? "";
  });
  const [group, setGroup] = useState("all");
  const [metric, setMetric] = useState<ScenarioOutputMetric>("biomass");
  const [year, setYear] = useState(metadata.years[0]);
  const [playing, setPlaying] = useState(false);
  const [wheel, setWheel] = useState(false);
  const [presented, setPresented] = useState(false);
  const theme = readChartTheme();
  // Records after today are forecasts: when a run reaches past today, the biomass and
  // port charts draw a Past / Forecast line there (asked 2026-12-14 and 2026-12-16).
  const [today] = useState(() => new Date());
  const displaySpecies = metadata.species.map(entry => {
    const match = names.data?.species.find(species => species.species_code === entry.code && species.life_stage === entry.stage);
    return { ...entry, label: `${match?.species_name ?? entry.code}${entry.stage ? ` · ${entry.stage}` : ""}${match?.species_name ? ` (${entry.code})` : ""}`, group: match?.functional_group ?? "unmapped", groupName: match?.functional_group_name ?? match?.functional_group ?? "Unmapped entries" };
  });
  const available = displaySpecies.filter(entry => !comparison || (metadata.species.filter(other => other.code === entry.code && other.stage === entry.stage).length === 1 && comparison.metadata?.species.filter(other => other.code === entry.code && other.stage === entry.stage).length === 1));
  const filtered = available.filter(entry => group === "all" || entry.group === group);
  const selected = filtered.find(entry => entry.key === speciesKey) ?? filtered[0];
  const otherSpecies = comparison?.metadata?.species.find(entry => entry.code === selected?.code && entry.stage === selected?.stage);
  const otherMetadata = comparison?.metadata;
  const commonDates = useMemo(() => {
    if (!otherMetadata) return undefined;
    const otherDates = new Set(otherMetadata.dates);
    return metadata.dates.filter(date => otherDates.has(date));
  }, [metadata, otherMetadata]);
  const first = useSeries(primary, selected?.index, commonDates);
  const second = useSeries(comparison, otherSpecies?.index, commonDates);
  const years = useMemo(() => commonDates ? [...new Set(commonDates.map(date => Number(date.slice(0, 4))))] : metadata.years, [metadata, commonDates]);
  const selectedYear = years.includes(year) ? year : years[0];
  const gridMetric = metric === "biomass" ? "biomass" : "gross_catch";
  // Only Northwestern Med's MARKET outputs name ports (user, 2026-12-16); other cases
  // neither show the ports section nor read sales per market.
  const showPorts = sources[0].scenarioName === "northwestern_med";
  const firstMarkets = useMarkets(primary, showPorts ? selected?.index : undefined, commonDates);
  const secondMarkets = useMarkets(comparison, showPorts ? otherSpecies?.index : undefined, commonDates);
  const firstGrid = useGrid(primary, selected?.index, selectedYear, gridMetric, commonDates);
  const secondGrid = useGrid(comparison, otherSpecies?.index, selectedYear, gridMetric, commonDates);
  useEffect(() => {
    if (!playing || years.length < 2) return;
    const timer = window.setInterval(() => setYear(current => years[(Math.max(0, years.indexOf(current)) + 1) % years.length]), 1600);
    return () => window.clearInterval(timer);
  }, [playing, years]);
  const selectYear = (next: number) => { setPlaying(false); setYear(next); };
  const selectIndex = (index: number) => { if (years[index] !== undefined) selectYear(years[index]); };
  const selectedIndex = Math.max(0, years.indexOf(selectedYear));
  const points = gridPoints(firstGrid.result?.data, metadata, selected?.code ?? "");
  const comparisonPoints = gridPoints(secondGrid.result?.data, otherMetadata, selected?.code ?? "");
  const values = [...points, ...comparisonPoints].map(point => point.value);
  const domain = values.length ? { min: Math.min(...values), max: Math.max(...values) } : { min: 0, max: 1 };
  const chartSeries = (key: Exclude<keyof SpeciesSeries, "biomassMonthly">) => [{ label: sources[0].name, values: annualValues(first?.data?.[key], years), color: theme.series ?? "" }, ...(sources[1] ? [{ label: sources[1].name, values: annualValues(second?.data?.[key], years), color: theme.comparison ?? "" }] : [])];
  const seriesStatus = first?.error ?? second?.error ?? (!first || (comparison && !second) ? "Reading selected species…" : undefined);
  const mapModel = (index: number, file: FileMetadata, grid: ReturnType<typeof useGrid>, cells: HeatPoint[]): MapPanelModel => ({
    runLabel: sources[index].name,
    subtitle: metric === "biomass" ? "Mean recorded biomass per grid cell for the selected year and species." : "Recorded gross catch, summed across fleets and time steps for the selected year and species.",
    kicker: `Year · ${selectedYear}`, speciesCode: selected?.code ?? "", year: selectedYear, points: cells,
    metricLabel: `${metric === "biomass" ? "Biomass" : "Gross catch"} (tonnes/cell)`,
    bounds: [Math.min(...file.lon), Math.min(...file.lat), Math.max(...file.lon), Math.max(...file.lat)],
    valueDomain: domain, isLoading: !grid.result, error: grid.result?.error, onRetry: grid.retry,
  });
  const labels = years.map(String);
  // Forecast only if the run has records after today (user, 2026-12-17); otherwise
  // no chart draws a Past / Forecast line.
  const forecastFrom = useMemo(() => (commonDates ?? metadata.dates).some(date => Date.parse(date) > today.getTime())
    ? { year: today.getFullYear(), month: today.getMonth() + 1 } : undefined, [commonDates, metadata, today]);
  const subAnnual = useMemo(() => isSubAnnual(commonDates ?? metadata.dates), [commonDates, metadata]);
  const firstMonths = useMemo(() => monthGrid(first?.data?.biomassMonthly, years), [first, years]);
  const secondMonths = useMemo(() => monthGrid(second?.data?.biomassMonthly, years), [second, years]);
  const marketModel = (key: "sales" | "unitValue"): MarketTrendPanelModel => ({
    currentValue: currentValue(first?.data?.[key], selectedYear),
    currentValueLabel: `${formatValue(currentValue(first?.data?.[key], selectedYear))} ${key === "sales" ? "t" : "EUR/t"}`,
    labels, series: chartSeries(key), selectedIndex, onSelectIndex: selectIndex, lineColor: theme.series ?? "", isRecorded: true, statusMessage: seriesStatus,
    ...(key === "unitValue" ? { title: "Realised unit value", subtitle: "Sales value per tonne over time", metricLabel: "EUR / tonne", selectionCopy: "Recorded sales value divided by sales quantity; not the raw market-price variable." }
      : { selectionCopy: "Recorded sales quantity summed across time steps, fleets and markets." }),
  });
  const caseStudy = simulationCaseStudies.find(study => study.scenarioName === sources[0].scenarioName);
  const header: DashboardHeaderModel = {
    title: `${caseStudy?.seaName ?? "Scenario"} · Scenario outputs`,
    subtitle: `${sources.some(source => source.sampleUrl) ? "Sample NetCDF · separate from local simulations. " : ""}Biomass, landings, discards and market outputs for the selected period.`,
    metric, onMetricChange: setMetric,
    functionalGroupOptions: [{ value: "all", label: "All functional groups" }, ...new Map(available.map(entry => [entry.group, { value: entry.group, label: entry.groupName }])).values()],
    selectedFunctionalGroup: group, onFunctionalGroupChange: setGroup,
    speciesOptions: filtered.map(entry => ({ value: entry.key, label: entry.label })),
    selectedSpeciesCode: selected?.key ?? "", onSpeciesChange: setSpeciesKey, selectedSpeciesLabels: selected ? [selected.label] : [],
    showTitle: false, showSelectedSpecies: false, showMetricSelector: !showPorts,
    compareLegendItems: sources.map((source, index) => ({ label: source.name, color: (index ? theme.comparison : theme.series) ?? "" })),
  };
  const primaryPanel: MapBiomassAndLandingsPanelModel = {
    metric, map: mapModel(0, metadata, firstGrid, points),
    comparisonMap: otherMetadata ? mapModel(1, otherMetadata, secondGrid, comparisonPoints) : undefined,
    biomass: {
      currentValue: currentValue(first?.data?.biomass, selectedYear), currentValueLabel: `${formatValue(currentValue(first?.data?.biomass, selectedYear))} t`,
      // No band: the outputs carry no min, max or spread (user, 2026-12-16).
      labels, series: chartSeries("biomass"), isRecorded: true, statusMessage: seriesStatus,
      selectionCopy: `Selected year biomass: ${formatValue(currentValue(first?.data?.biomass, selectedYear))} tonnes. Mean of recorded snapshots; partial years use available records.`,
      lineColor: theme.series ?? "", selectedIndex, onSelectIndex: selectIndex,
      legendItems: sources.map((source, index) => ({ label: source.name, description: "Line: annual mean of recorded stock biomass, in tonnes. Comparisons use common time records. Missing values remain gaps.", marker: "line", color: (index ? theme.comparison : theme.series) ?? "" })),
      forecastFrom,
      resolution: subAnnual && first?.data ? {
        years, selectedYear, onSelectYear: selectYear, valueSuffix: " t",
        runs: [{ label: sources[0].name, color: theme.series ?? "", byYear: firstMonths },
          ...(sources[1] && second?.data ? [{ label: sources[1].name, color: theme.comparison ?? "", byYear: secondMonths }] : [])],
      } : undefined,
    },
    landings: {
      runLabel: sources[0].name, labels,
      landingsValues: annualValues(first?.data?.landings, years), discardsValues: annualValues(first?.data?.discards, years),
      comparison: sources[1] ? { label: sources[1].name, landingsValues: annualValues(second?.data?.landings, years), discardsValues: annualValues(second?.data?.discards, years) } : undefined,
      selectedIndex, onSelectIndex: selectIndex, currentLabel: String(selectedYear), valueSuffix: " t", yAxisLabel: "Recorded landings and discards (tonnes)", statusMessage: seriesStatus,
      forecastStartIndex: forecastFrom ? labels.findIndex(label => Number(label) >= forecastFrom.year) : -1,
    },
  };
  const portMarkets = useMemo((): PortMarketModel[] => {
    const runs = [firstMarkets?.data, ...(sources[1] ? [secondMarkets?.data] : [])];
    const quantities = runs.map(data => marketGrid(data, years, "quantity"));
    const values = runs.map(data => marketGrid(data, years, "value"));
    const codes = [...new Set(runs.flatMap(data => data?.codes ?? []))];
    return codes.map(code => ({
      code, label: marketLabel(code), national: isMarketTotal(code), latitude: marketPorts[code]?.latitude, longitude: marketPorts[code]?.longitude,
      quantity: quantities.map(grid => grid.get(code) ?? []), value: values.map(grid => grid.get(code) ?? []),
    }));
  }, [firstMarkets, secondMarkets, sources, years]);
  // Ports are a layer of the dashboard map (user, 2026-12-17), not a separate panel.
  const ports: MapPortsModel = {
    speciesLabel: selected?.label ?? "", years, markets: portMarkets, initialLayer: sources[0].defaultMapLayer,
    runs: sources.map((source, index) => ({ label: source.name, color: (index ? theme.comparison : theme.series) ?? "" })),
    onSelectYear: selectYear, forecastFrom,
    statusMessage: firstMarkets?.error ?? secondMarkets?.error ?? (!firstMarkets || (comparison && !secondMarkets) ? "Reading sales per port…" : undefined),
  };
  const marketPanel: MarketIndicatorsPanelModel = { title: "Sales volume and realised unit value trends", sales: marketModel("sales"), prices: marketModel("unitValue") };
  if (!selected || !years.length) return <p className={styles.state} role="status">These runs have no matching species/life stage or time records.</p>;
  const initialReady = Boolean(first && firstGrid.result && (!comparison || (second && secondGrid.result)));
  if (!presented && initialReady) setPresented(true);
  if (!presented && !initialReady) return <GenericScenarionOutputSkeleton status="Reading initial charts and map…" />;
  return renderDashboard({
    embedded: true, header, primaryPanel: showPorts ? { ...primaryPanel, ports, onMetricChange: setMetric } : primaryPanel, marketPanel,
    backHref: `/scenario-runs${caseStudy ? `?case=${caseStudy.id}` : ""}`, onBack: onClose,
    yearDock: { years, currentYear: selectedYear, isPlaying: playing, isOpen: wheel, onTogglePlay: () => setPlaying(value => !value), onSelectYear: selectYear, onToggleOpen: () => setWheel(value => !value) },
  });
}
