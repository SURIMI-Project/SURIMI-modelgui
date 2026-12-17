import type { OutputSource } from "../src/features/ScenarioOutputModal/netcdf/types";

// Same public file used by /netcdf-lab. This is a local sample, not an API experiment.
// VITE_SAMPLE_OUTPUT_URL points the sample at another file, e.g. a local copy served by
// the Vite dev server (ranged GETs) from a git-ignored `outputs.local/` folder.
export const sampleOutput: OutputSource = {
  id: "sample-northwestern-netcdf",
  name: "Northwestern · sample NetCDF",
  scenarioName: "northwestern_med",
  // Anglerfish (MON) is sold at 33 of the 36 ports in the sample outputs, so the map
  // opens on the Ports layer with nearly every port showing.
  defaultSpecies: { code: "MON" },
  defaultMapLayer: "ports",
  sampleUrl: import.meta.env.VITE_SAMPLE_OUTPUT_URL || "https://minio.dive.edito.eu/project-surimi/output_creator/experiments/99c1e2a4-5d3f-4e8a-9c6b-1f2a3d4e5f60/99c1e2a4-5d3f-4e8a-9c6b-1f2a3d4e5f60.nc",
};
