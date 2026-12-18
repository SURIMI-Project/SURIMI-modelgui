import { z } from "zod";
import { entryKindSchema, hcrConfigurationSummarySchema, memberSpeciesSchema } from "../hcrConfigurations/hcrConfigurationSchemas";

export const scenariosSchema = z.object({
  scenarios: z.array(z.object({ name: z.string() })),
});
export const scenarioContractSchema = z.object({
  scenario_name: z.string(),
  // The backend declares dict[str, Any]; do not pretend nested fields are typed.
  simulation: z.record(z.string(), z.unknown()),
});
export type ScenariosResponse = z.output<typeof scenariosSchema>;
export type ScenarioContract = z.output<typeof scenarioContractSchema>;

// Backend experiments/schemas.py: one response supplies all setup screens.
export const scenarioNameSchema = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);
export const experimentOptionsSchema = z.object({
  scenario_name: z.string(),
  start_date_time: z.string().datetime({ offset: true }).nullable(),
  maximum_end_date_time: z.string().datetime({ offset: true }).nullable(),
  climate_scenarios: z.array(z.string()), climate_scenario_required: z.boolean(),
  pods_single_run: z.number().int().positive(), pods_mse_run: z.number().int().positive(),
  species: z.array(z.object({
    species_code: z.string(), life_stage: z.string(), hcr_eligible: z.boolean(),
    species_name: z.string().nullable(), scientific_name: z.string().nullable(),
    functional_group: z.string().nullable(), functional_group_name: z.string().nullable(),
    kind: entryKindSchema, members: z.array(memberSpeciesSchema),
    // Older deployed options omit the new kg/default fields. Treat omission as
    // unavailable data; never infer kilograms from the legacy initial_biomass.
    // Present values still go through numeric validation. The initial biomass
    // and F were removed from the protocol on 2026-12-18 (SURIMI-protocol #121)
    // and are no longer sent; kept optional for older backends.
    initial_biomass_kg: z.number().nonnegative().nullable().default(null),
    initial_fishing_mortality: z.number().nonnegative().nullable().default(null),
    default_biomass_limit_kg: z.number().positive().nullable().default(null),
    default_biomass_base_kg: z.number().positive().nullable().default(null),
    default_f_max: z.number().positive().nullable().default(null),
  })),
  hcr_configurations: z.array(hcrConfigurationSummarySchema),
  initial_values_available: z.boolean(), notes: z.array(z.string()),
});
export type ExperimentOptions = z.output<typeof experimentOptionsSchema>;

// Dedicated GetInitialHCRData response. Length/age-specific entries cannot be
// assigned to rules, which identify only a species and life stage.
export const initialHcrDataSchema = z.object({
  scenario_name: z.string(),
  snapshot_id: z.uuid(),
  first_seen_at: z.string().datetime({ offset: true }),
  entries: z.array(z.object({
    species_code: z.string(), life_stage: z.string(),
    length_class: z.string(), age: z.string(), hcr_eligible: z.boolean(),
    // No longer sent since 2026-12-18 (SURIMI-protocol #121); optional for older backends.
    initial_biomass_kg: z.number().nonnegative().nullable().default(null),
    initial_fishing_mortality: z.number().nonnegative().nullable().default(null),
    default_biomass_limit_kg: z.number().positive().nullable(),
    default_biomass_base_kg: z.number().positive().nullable(),
    default_f_max: z.number().positive().nullable(),
  })),
});
export type InitialHcrData = z.output<typeof initialHcrDataSchema>;
