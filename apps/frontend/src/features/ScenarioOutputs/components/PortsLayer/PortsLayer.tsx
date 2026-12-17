import { useEffect, useMemo, useRef, useState } from "react";
import type { MapPortsModel, PortMarketModel } from "../../dashboardPanelModels";
import PortsMap from "./PortsMap";
import { ALL_MARKETS, SALES_METRICS, annual, formatSales, type SalesMetric } from "./portTotals";
import styles from "./PortsLayer.module.css";

type Props = Pick<MapPortsModel, "years" | "markets" | "statusMessage"> & {
  total: PortMarketModel;
  // Run shown on the map (0 = first run, 1 = comparison), the dashboard's year and
  // the metric chosen on the sales chart; all three views share them.
  run: number;
  year: number;
  metric: SalesMetric;
  // Selected market (ALL_MARKETS for the total), shared with the sales chart.
  selected: string;
  onSelect: (code: string) => void;
  className?: string;
};

// Ports layer of the dashboard map: bubbles sized by the selected year's sales, and
// the same markets ranked beside the map, under an "All markets" total. National
// markets (ES, FR) and ports without a known position are listed only.
export default function PortsLayer({ years, markets, total, statusMessage, run, year, metric, selected, onSelect, className }: Props) {
  // Port hovered in the ranking or on the map; each side highlights it in the other.
  const [hovered, setHovered] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const yearIndex = years.indexOf(year);
  const unit = SALES_METRICS[metric].unit;
  const rows = useMemo(() => markets
    .map(market => ({ market, total: annual(market, metric, run, yearIndex) }))
    .sort((a, b) => (b.total ?? -1) - (a.total ?? -1)), [markets, metric, run, yearIndex]);
  const ports = rows.filter(row => !row.market.national);
  const national = rows.filter(row => row.market.national);
  const markers = ports.filter(row => row.market.latitude !== undefined && row.market.longitude !== undefined)
    .map(row => ({ code: row.market.code, label: row.market.label, latitude: row.market.latitude!, longitude: row.market.longitude!, value: row.total }));
  const largest = Math.max(...ports.map(row => row.total ?? 0), 0);
  const withSales = ports.filter(row => row.total);
  // Clicking the selected market again goes back to the total.
  const toggle = (code: string) => onSelect(selected === code ? ALL_MARKETS : code);
  const rowProps = (code: string) => ({
    type: "button" as const, "data-code": code, "data-hovered": hovered === code || undefined, "aria-pressed": selected === code,
    onClick: () => toggle(code), onPointerEnter: () => setHovered(code), onPointerLeave: () => setHovered(undefined),
    onFocus: () => setHovered(code), onBlur: () => setHovered(undefined),
  });

  // A port picked on the map is scrolled into view in the ranking.
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>(`[data-code="${CSS.escape(selected)}"]`);
    row?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [selected]);

  return <div className={[styles.layer, className].filter(Boolean).join(" ")}>
    <div className={styles.mapHolder}>
      <PortsMap ports={markers} selected={selected} highlighted={hovered} onSelect={code => onSelect(code ?? ALL_MARKETS)} onHover={setHovered}
        valueLabel={value => `${formatSales(value, unit)} in ${year}`} />
      {statusMessage ? <p className={styles.status} role="status">{statusMessage}</p> : null}
    </div>
    <aside ref={list} className={styles.ranking} aria-label={`Markets ranked by ${SALES_METRICS[metric].title.toLowerCase()} in ${year}`}>
      <button {...rowProps(ALL_MARKETS)} className={`${styles.row} ${styles.totalRow}`}>
        <span className={styles.rowLabel}>All markets<small>Ports and national markets · {year}</small></span>
        <span className={styles.rowValue}>{formatSales(annual(total, metric, run, yearIndex), unit)}</span>
      </button>
      <p className={styles.rankingKicker}>Ports</p>
      {!statusMessage && !withSales.length ? <p className={styles.empty}>No port sales recorded in {year}.</p> : null}
      <ol className={styles.list}>
        {withSales.map(row => <li key={row.market.code}>
          <button {...rowProps(row.market.code)} className={styles.row}>
            <span className={styles.rowLabel}>{row.market.label}<small>{row.market.code}</small></span>
            <span className={styles.rowValue}>{formatSales(row.total, unit)}</span>
            <span className={styles.bar} aria-hidden="true" style={{ inlineSize: `${largest ? ((row.total ?? 0) / largest) * 100 : 0}%` }} />
          </button>
        </li>)}
      </ol>
      {national.length ? <div className={styles.national}>
        <p className={styles.rankingKicker}>National markets</p>
        {national.map(row => <button key={row.market.code} {...rowProps(row.market.code)} className={`${styles.row} ${styles.nationalRow}`}>
          <span>{row.market.label}</span><span className={styles.rowValue}>{formatSales(row.total, unit)}</span>
        </button>)}
      </div> : null}
    </aside>
  </div>;
}
