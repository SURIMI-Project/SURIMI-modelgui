import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";
import ChartCard from "../../../../components/presentational/ChartCard/ChartCard";
import OutputsTrendChart from "../Charts/OutputsTrendChart";
import type { BiomassPanelModel, BiomassResolutionModel } from "../../dashboardPanelModels";
import styles from "./BiomassTrendPanel.module.css";

type View = "yearly" | "monthly" | "heatmap";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const format = (value: number | null | undefined, suffix: string) =>
  value === null || value === undefined ? "—" : `${value.toLocaleString("en", { maximumFractionDigits: 2 })}${suffix}`;
const mean = (values: (number | null)[]) => {
  const present = values.filter((value): value is number => value !== null);
  return present.length ? present.reduce((sum, value) => sum + value, 0) / present.length : null;
};

type Props = { model: BiomassPanelModel; headerAside?: ReactNode; className?: string };

// Biomass over time at three resolutions: the yearly trend, the twelve months of the
// selected year, and every month of every year as a heatmap. The selected year is the
// dashboard's own (map and year dock), so all three views stay on the same year.
export default function BiomassTrendPanel({ model, headerAside, className }: Props) {
  const [view, setView] = useState<View>("yearly");
  const [month, setMonth] = useState(0);
  const resolution = model.resolution;
  const active = resolution ? view : "yearly";
  const yearIndex = resolution ? Math.max(0, resolution.years.indexOf(resolution.selectedYear)) : 0;
  const monthValues = resolution?.runs.map(run => run.byYear[yearIndex] ?? MONTHS.map(() => null)) ?? [];
  const valueLabel = active === "monthly" && resolution
    ? format(monthValues[0]?.[month], resolution.valueSuffix)
    : model.currentValueLabel;
  const forecast = model.forecastFrom;
  const yearlyForecastIndex = forecast && model.labels ? model.labels.findIndex(label => Number(label) >= forecast.year) : -1;
  const monthlyForecastIndex = forecast && resolution?.selectedYear === forecast.year ? forecast.month - 1 : -1;
  const monthlyNote = !forecast || !resolution ? ""
    : resolution.selectedYear > forecast.year ? " All months are forecasts."
    : resolution.selectedYear === forecast.year ? ` Months from ${MONTHS[forecast.month - 1]} on are forecasts.` : "";
  const footer = !resolution || active === "yearly"
    ? `${model.selectionCopy}${resolution ? " Choose Monthly or Heatmap to see the months." : ""}`
    : active === "monthly"
      ? `Monthly mean of recorded biomass in ${resolution.selectedYear}. ${resolution.runs.map(run => `${run.label}: yearly mean ${format(mean(run.byYear[yearIndex] ?? []), resolution.valueSuffix)}`).join(" · ")}.${monthlyNote}`
      : `Each cell is one month's mean recorded biomass.${forecast ? ` Rows below the dashed line (${forecast.year} on) hold forecasts.` : ""} Select a cell to open that year's months.`;

  const toolbar = resolution ? <div className={styles.toolbar}>
    <div className={styles.segmented} role="radiogroup" aria-label="Time resolution">
      {(["yearly", "monthly", "heatmap"] as const).map(option => <button key={option} type="button" role="radio"
        aria-checked={active === option} className={styles.segment} onClick={() => setView(option)}>
        {option === "yearly" ? "Yearly" : option === "monthly" ? "Monthly" : "Heatmap"}
      </button>)}
    </div>
    {active === "monthly" ? <YearStepper resolution={resolution} /> : null}
  </div> : null;

  return <ChartCard className={className} title="Biomass" description="Stock biomass over time" metricLabel={active === "monthly" ? `Biomass · ${MONTHS[month]} ${resolution?.selectedYear}` : "Biomass"}
    valueLabel={valueLabel} aside={headerAside} footer={footer}>
    <div className={styles.body}>
      {toolbar}
      <div className={styles.view}>
        {active === "yearly" ? <OutputsTrendChart labels={model.labels} series={model.series} metricLabel="Biomass" lineColor={model.lineColor}
          selectedIndex={model.selectedIndex} onSelectIndex={model.onSelectIndex} isRecorded={model.isRecorded} statusMessage={model.statusMessage}
          historicalLabels={model.historicalLabels} historicalValues={model.historicalValues} simulatedHistoricalValues={model.simulatedHistoricalValues}
          futureLabels={model.futureLabels} futureValues={model.futureValues} forecastStartIndex={yearlyForecastIndex} />
          : active === "monthly" && resolution ? <OutputsTrendChart labels={MONTHS} metricLabel="Biomass" lineColor={resolution.runs[0]?.color ?? model.lineColor}
            series={resolution.runs.map((run, index) => ({ label: run.label, color: run.color, values: monthValues[index] }))}
            selectedIndex={month} onSelectIndex={setMonth} isRecorded statusMessage={model.statusMessage} forecastStartIndex={monthlyForecastIndex} />
          : resolution ? <SeasonHeatmap resolution={resolution} forecastYear={forecast?.year} onOpenMonth={(year, index) => { resolution.onSelectYear(year); setMonth(index); setView("monthly"); }} />
          : null}
      </div>
    </div>
  </ChartCard>;
}

function YearStepper({ resolution }: { resolution: BiomassResolutionModel }) {
  const index = resolution.years.indexOf(resolution.selectedYear);
  const step = (delta: number) => { const next = resolution.years[index + delta]; if (next !== undefined) resolution.onSelectYear(next); };
  return <div className={styles.stepper}>
    <button type="button" aria-label="Previous year" disabled={index <= 0} onClick={() => step(-1)}><FiChevronLeft aria-hidden /></button>
    <strong aria-live="polite">{resolution.selectedYear}</strong>
    <button type="button" aria-label="Next year" disabled={index < 0 || index >= resolution.years.length - 1} onClick={() => step(1)}><FiChevronRight aria-hidden /></button>
  </div>;
}

type HeatMode = number | "difference";

// Years as rows, months as columns. Sequential: one hue per run, light to dark, on a
// scale shared by both runs so equal colours mean equal biomass. Difference: diverging,
// tinted with the colour of whichever run is higher, neutral at zero.
function SeasonHeatmap({ resolution, forecastYear, onOpenMonth }: { resolution: BiomassResolutionModel; forecastYear?: number; onOpenMonth: (year: number, month: number) => void }) {
  const [mode, setMode] = useState<HeatMode>(0);
  const [hover, setHover] = useState<{ year: number; month: number; value: number | null } | null>(null);
  const [first, second] = resolution.runs;
  const cells = useMemo(() => {
    if (mode === "difference" && first && second) {
      return resolution.years.map((_, y) => MONTHS.map((_, m) => {
        const a = first.byYear[y]?.[m] ?? null;
        const b = second.byYear[y]?.[m] ?? null;
        return a === null || b === null ? null : b - a;
      }));
    }
    return resolution.runs[mode === "difference" ? 0 : mode]?.byYear ?? [];
  }, [mode, first, second, resolution.runs, resolution.years]);
  const domain = useMemo(() => {
    const source = mode === "difference" ? cells : resolution.runs.map(run => run.byYear).flat();
    const values = source.flat().filter((value): value is number => value !== null);
    if (!values.length) return { min: 0, max: 1 };
    if (mode === "difference") { const extent = Math.max(...values.map(Math.abs)) || 1; return { min: -extent, max: extent }; }
    return { min: Math.min(...values), max: Math.max(...values) };
  }, [mode, cells, resolution.runs]);
  const runColor = mode === "difference" ? undefined : resolution.runs[mode]?.color;
  const fill = useCallback((value: number | null) => {
    if (value === null) return undefined;
    if (mode === "difference") {
      const share = Math.abs(value) / domain.max;
      const hue = value >= 0 ? second?.color : first?.color;
      return `color-mix(in srgb, ${hue} ${Math.round(share * 90)}%, var(--color-surface))`;
    }
    const share = domain.max === domain.min ? 1 : (value - domain.min) / (domain.max - domain.min);
    return `color-mix(in srgb, ${runColor} ${Math.round(8 + share * 92)}%, var(--color-surface))`;
  }, [mode, domain, first, second, runColor]);
  const labelEvery = resolution.years.length > 20 ? 5 : resolution.years.length > 10 ? 2 : 1;
  const suffix = resolution.valueSuffix;
  const signed = useCallback((value: number | null) => value === null ? "—" : `${value > 0 ? "+" : ""}${format(value, suffix)}`, [suffix]);
  // Hover only changes the readout: the cells are built once per data, mode or year.
  const rows = useMemo(() => resolution.years.map((year, y) => <div key={year} className={styles.heatRow} data-selected={year === resolution.selectedYear || undefined} data-forecast-start={year === forecastYear || undefined}>
    <span className={styles.yearLabel}>{(y % labelEvery === 0 || year === resolution.selectedYear) ? year : ""}</span>
    {MONTHS.map((name, m) => {
      const value = cells[y]?.[m] ?? null;
      return <span key={name} className={styles.cell} data-empty={value === null || undefined} style={{ background: fill(value) }}
        title={`${name} ${year}: ${mode === "difference" ? signed(value) : format(value, suffix)}`}
        onMouseEnter={() => setHover({ year, month: m, value })} onClick={() => onOpenMonth(year, m)} />;
    })}
  </div>), [resolution.years, resolution.selectedYear, forecastYear, cells, mode, fill, signed, suffix, labelEvery, onOpenMonth]);

  return <div className={styles.heatmap}>
    <div className={styles.heatHeader}>
      {resolution.runs.length > 1 ? <div className={styles.segmented} role="radiogroup" aria-label="Heatmap data">
        {resolution.runs.map((run, index) => <button key={run.label} type="button" role="radio" aria-checked={mode === index}
          className={styles.segment} onClick={() => setMode(index)}><span className={styles.swatch} style={{ background: run.color }} aria-hidden />{run.label}</button>)}
        <button type="button" role="radio" aria-checked={mode === "difference"} className={styles.segment} onClick={() => setMode("difference")}>Difference</button>
      </div> : <span />}
      <p className={styles.readout} aria-live="polite">{hover
        ? `${MONTHS[hover.month]} ${hover.year} · ${mode === "difference" ? signed(hover.value) : format(hover.value, suffix)}`
        : mode === "difference" ? `${second?.label} minus ${first?.label}` : "Hover a cell for its value"}</p>
    </div>
    <div className={styles.heatGrid} style={{ "--heat-rows": resolution.years.length } as CSSProperties}
      role="img" aria-label={`Monthly biomass heatmap, ${resolution.years[0]} to ${resolution.years.at(-1)}`} onMouseLeave={() => setHover(null)}>
      <span />
      {MONTHS.map(name => <span key={name} className={styles.monthLabel}>{name[0]}</span>)}
      {rows}
    </div>
    <div className={styles.scale}>
      <span>{mode === "difference" ? signed(domain.min) : format(domain.min, suffix)}</span>
      <span className={styles.scaleBar} style={{ background: mode === "difference"
        ? `linear-gradient(90deg, ${first?.color}, var(--color-surface), ${second?.color})`
        : `linear-gradient(90deg, color-mix(in srgb, ${runColor} 8%, var(--color-surface)), ${runColor})` }} aria-hidden />
      <span>{mode === "difference" ? signed(domain.max) : format(domain.max, suffix)}</span>
    </div>
  </div>;
}
