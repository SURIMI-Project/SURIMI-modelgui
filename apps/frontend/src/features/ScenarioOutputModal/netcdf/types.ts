export type OutputSource = {
  id: string;
  name: string;
  scenarioName: string;
  sampleUrl?: string;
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
// min and max: the lowest and highest single record in the year (null when none).
export type AnnualPoint = { year: number; samples: number; value: number | null; min: number | null; max: number | null };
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
export type ReaderResult = FileMetadata | SpeciesSeries | OutputGrid;
