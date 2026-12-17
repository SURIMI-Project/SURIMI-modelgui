import { useState } from "react";
import ChartCard from "../../../../components/presentational/ChartCard/ChartCard";
import OutputsTrendChart from "../Charts/OutputsTrendChart";
import type { PortMarketModel } from "../../dashboardPanelModels";
import { ALL_MARKETS, SALES_METRICS, formatSales, ratio, sum, type SalesMetric } from "./portTotals";
import styles from "./PortSalesChart.module.css";

type View = "yearly" | "monthly";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FOOTERS: Record<SalesMetric, string> = {
  quantity: "Tonnes sold.",
  value: "Euros earned from sales.",
  unit: "Euros per tonne: sales value divided by sales volume.",
};

type Props = {
  market: PortMarketModel;
  speciesLabel: string;
  years: number[];
  year: number;
  onSelectYear: (year: number) => void;
  // Shared with the map and ranking, which size and order markets by it.
  metric: SalesMetric;
  onMetricChange: (metric: SalesMetric) => void;
  forecastFrom?: { year: number; month: number };
  runs: Array<{ label: string; color: string }>;
  statusMessage?: string;
  className?: string;
};

// Yearly totals, or the twelve months of one year, of one metric for one run.
function valuesFor(market: PortMarketModel, run: number, metric: SalesMetric, view: View, yearIndex: number) {
  const quantity = market.quantity[run] ?? [];
  const value = market.value[run] ?? [];
  if (view === "monthly") {
    const q = quantity[yearIndex] ?? [];
    const v = value[yearIndex] ?? [];
    return MONTHS.map((_, month) => metric === "quantity" ? q[month] ?? null : metric === "value" ? v[month] ?? null : ratio(v[month] ?? null, q[month] ?? null));
  }
  return quantity.map((months, index) => {
    const q = sum(months);
    const v = sum(value[index] ?? []);
    return metric === "quantity" ? q : metric === "value" ? v : ratio(v, q);
  });
}

// Sales of the market selected on the map or in the ranking ("All markets" by
// default): volume, value or price, as yearly totals or the months of one year.
export default function PortSalesChart({ market, speciesLabel, years, year, onSelectYear, metric, onMetricChange, forecastFrom, runs, statusMessage, className }: Props) {
  const [view, setView] = useState<View>("yearly");
  const [month, setMonth] = useState(0);
  const yearIndex = Math.max(0, years.indexOf(year));
  const meta = SALES_METRICS[metric];
  const forecastIndex = !forecastFrom ? -1 : view === "yearly" ? years.findIndex(item => item >= forecastFrom.year)
    : year === forecastFrom.year ? forecastFrom.month - 1 : -1;
  const series = runs.map((run, index) => ({ label: run.label, color: run.color, values: valuesFor(market, index, metric, view, yearIndex) }));
  const selectedValue = view === "yearly" ? series[0]?.values[yearIndex] : series[0]?.values[month];
  const kicker = market.code === ALL_MARKETS ? `Sales · ${speciesLabel}` : market.national ? "National market" : `Port · ${market.code}`;

  return <ChartCard className={[styles.detail, className].filter(Boolean).join(" ")} title={kicker} description={market.label}
    metricLabel={view === "yearly" ? `${meta.title} · ${year}` : `${meta.title} · ${MONTHS[month]} ${year}`} valueLabel={statusMessage ? "…" : formatSales(selectedValue ?? null, meta.unit)}
    footer={`${FOOTERS[metric]} ${view === "yearly" ? "Each point is one year." : `Each point is one month of ${year}; pick a month on the chart.`}`}>
    <div className={styles.detailBody}>
      <div className={styles.toolbar}>
        <div className={styles.segmented} role="radiogroup" aria-label="Sales measure">
          {(Object.keys(SALES_METRICS) as SalesMetric[]).map(key => <button key={key} type="button" role="radio" aria-checked={metric === key} className={styles.segment} onClick={() => onMetricChange(key)}>{SALES_METRICS[key].label}</button>)}
        </div>
        <div className={styles.segmented} role="radiogroup" aria-label="Time resolution">
          {(["yearly", "monthly"] as const).map(key => <button key={key} type="button" role="radio" aria-checked={view === key} className={styles.segment} onClick={() => setView(key)}>{key === "yearly" ? "Yearly" : "Monthly"}</button>)}
        </div>
      </div>
      <div className={styles.chart}>
        <OutputsTrendChart labels={view === "yearly" ? years.map(String) : MONTHS} series={series} metricLabel={meta.title} lineColor={runs[0]?.color ?? ""}
          selectedIndex={view === "yearly" ? yearIndex : month} onSelectIndex={index => view === "yearly" ? onSelectYear(years[index]) : setMonth(index)}
          isRecorded forecastStartIndex={forecastIndex} statusMessage={statusMessage} />
      </div>
    </div>
  </ChartCard>;
}
