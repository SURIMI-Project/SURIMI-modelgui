import type { PortMarketModel } from "../../dashboardPanelModels";

// What the Market Indicators tab measures: tonnes sold, euros earned, or euros per tonne.
export type SalesMetric = "quantity" | "value" | "unit";
export const SALES_METRICS: Record<SalesMetric, { label: string; title: string; unit: string }> = {
  quantity: { label: "Volume", title: "Sales volume", unit: "t" },
  value: { label: "Value", title: "Sales value", unit: "EUR" },
  unit: { label: "Price", title: "Average price", unit: "EUR/t" },
};

// Code of the "All markets" entry: every port and national market added together.
export const ALL_MARKETS = "ALL";

// Sum of recorded values; null when nothing was recorded (not zero).
export const sum = (values: (number | null)[] | undefined) =>
  values?.some(value => value !== null) ? values.reduce<number>((total, value) => total + (value ?? 0), 0) : null;
export const ratio = (value: number | null, quantity: number | null) => value !== null && quantity ? value / quantity : null;

// One year of one market and run: recorded months summed; price is value / volume.
export const annual = (market: PortMarketModel, metric: SalesMetric, run: number, yearIndex: number) => {
  if (yearIndex < 0) return null;
  const quantity = sum(market.quantity[run]?.[yearIndex]);
  const value = sum(market.value[run]?.[yearIndex]);
  return metric === "quantity" ? quantity : metric === "value" ? value : ratio(value, quantity);
};

export const formatSales = (value: number | null, unit: string) =>
  value === null ? "—" : `${value.toLocaleString("en", { maximumFractionDigits: value < 10 ? 2 : 0 })} ${unit}`;

// Every market added up, month by month, per run: the species' total sales.
export function totalMarket(markets: PortMarketModel[]): PortMarketModel {
  const add = (metric: "quantity" | "value") => {
    const runs = Math.max(0, ...markets.map(market => market[metric].length));
    return Array.from({ length: runs }, (_, run) => {
      const years = Math.max(0, ...markets.map(market => market[metric][run]?.length ?? 0));
      return Array.from({ length: years }, (_, year) => Array.from({ length: 12 }, (_, month) =>
        sum(markets.map(market => market[metric][run]?.[year]?.[month] ?? null))));
    });
  };
  return { code: ALL_MARKETS, label: "All markets", national: true, quantity: add("quantity"), value: add("value") };
}
