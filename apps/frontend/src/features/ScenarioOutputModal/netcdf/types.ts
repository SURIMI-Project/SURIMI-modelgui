export type OutputSource = {
  id: string;
  name: string;
  scenarioName: string;
  sampleUrl?: string;
  // Opening selection for an example file: a species (code, life stage) with sales at
  // ports, shown on the map's Ports layer. Falls back to the first species if absent.
  defaultSpecies?: { code: string; stage?: string };
  defaultMapLayer?: "grid" | "ports";
};
export type Variable = {
  name: string;
  dimensions: string[];
  shape: number[];
  attributes: Record<string, unknown>;
};
export type FileMetadata = {
  variables: Variable[];
  species: { key: string; code: string; stage: string; index: number }[];
  dates: string[];
  years: number[];
  lat: number[];
  lon: number[];
};
export type AnnualPoint = { year: number; samples: number; value: number | null };
// Mean of the records in one calendar month (month 1-12). Files with one record
// per year (CMSY++, MICE) give one point per year, so the dashboard hides monthly views.
export type MonthlyPoint = { year: number; month: number; samples: number; value: number | null };
export type SpeciesSeries = {
  biomass: AnnualPoint[];
  biomassMonthly: MonthlyPoint[];
  catches: AnnualPoint[];
  discards: AnnualPoint[];
  landings: AnnualPoint[];
  sales: AnnualPoint[];
  unitValue: AnnualPoint[];
};
export type OutputGrid = {
  year: number;
  metric: string;
  values: (number | null)[];
  samples: number;
};
// Sales of one species per market (port or national total) and calendar month,
// summed over fleets. quantity in tonnes, value in EUR; null where nothing was recorded.
export type MarketSeries = {
  codes: string[];
  months: { year: number; month: number }[];
  quantity: (number | null)[][];
  value: (number | null)[][];
};
export type ReaderResult = FileMetadata | SpeciesSeries | OutputGrid | MarketSeries;
