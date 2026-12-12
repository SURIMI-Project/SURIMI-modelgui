// HCR values are shown with at most two decimal places, in display units
// (tonnes for biomass, per year for fishing mortality). Form and API values
// stay in kilograms.
export const HCR_DECIMALS = 2;
const factor = 10 ** HCR_DECIMALS;

export const roundHcr = (value: number) => Math.round(value * factor) / factor;

// Tables, tooltips and labels: always two decimals so columns line up.
export const formatHcrValue = (value: number) =>
  value.toLocaleString("en", { minimumFractionDigits: HCR_DECIMALS, maximumFractionDigits: HCR_DECIMALS });

// Axis ticks: no trailing zeros on round numbers.
export const formatHcrTick = (value: number) =>
  value.toLocaleString("en", { maximumFractionDigits: HCR_DECIMALS });

// Typed input: more than two decimal places is not accepted.
export const hasTooManyDecimals = (text: string) => new RegExp(`\\.\\d{${HCR_DECIMALS + 1},}`).test(text);
