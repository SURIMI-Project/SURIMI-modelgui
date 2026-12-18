import { MAX_HCR_BIOMASS_KG, MAX_HCR_BIOMASS_TONNES, MAX_HCR_FISHING_MORTALITY } from "../../components/HarvestControlInputs/limits";
import { z } from "zod";
import { createExperimentPayloadSchema, createExperimentSchemaForOptions, type ExperimentOptions } from "../../../../network/services/experiments/experimentSchemas";
import type { EntryKind, MemberSpecies } from "../../../../network/services/hcrConfigurations/hcrConfigurationSchemas";

export const SCENARIO_NAME = "northwestern_med";
export type SimulationFormValues = z.input<typeof createExperimentPayloadSchema>;
export type SimulationSubmission = z.output<typeof createExperimentPayloadSchema>;
export type HcrMode = "none" | "custom" | "saved";
export const simulationFormSchema = (options: ExperimentOptions) => createExperimentSchemaForOptions(options)
  .refine(body => body.name.trim().length > 0, { path: ["name"], message: "Enter a simulation name." })
  .refine(body => body.name.length <= 24, { path: ["name"], message: "Use no more than 24 characters." })
  .superRefine((body, context) => {
    body.harvest_control_rules?.forEach((rule, index) => {
      if (rule.f_max > MAX_HCR_FISHING_MORTALITY) context.addIssue({ code: "custom", path: ["harvest_control_rules", index, "f_max"], message: `Maximum ${MAX_HCR_FISHING_MORTALITY} per year.` });
      for (const field of ["biomass_limit_kg", "biomass_base_kg"] as const) {
        if (rule[field] > MAX_HCR_BIOMASS_KG) context.addIssue({ code: "custom", path: ["harvest_control_rules", index, field], message: `Maximum ${MAX_HCR_BIOMASS_TONNES.toLocaleString("en")} tonnes.` });
      }
    });
  });

export const speciesLabel = (species: { species_code: string; life_stage?: string; species_name?: string | null }) =>
  `${species.species_name ?? species.species_code} (${species.species_code})${species.life_stage ? ` · ${species.life_stage}` : ""}`;

// Functional groups (ADR 0029, aegean_sea): the code is the group's, the species are its members.
type GroupLike = { kind?: EntryKind; members?: MemberSpecies[] };
export const isFunctionalGroup = (entry?: GroupLike) => entry?.kind === "functional_group";
export const memberNames = (entry?: GroupLike) =>
  (entry?.members ?? []).map(member => member.species_name ?? member.name_in_source ?? member.species_code);
export const groupSummary = (entry?: GroupLike) => isFunctionalGroup(entry)
  ? `Functional group · ${entry?.members?.length ?? 0} species` : null;
export const entrySearchText = (entry: Parameters<typeof speciesLabel>[0] & GroupLike) =>
  [speciesLabel(entry), ...(entry.members ?? []).flatMap(member => [member.species_code, member.species_name, member.scientific_name, member.name_in_source])]
    .filter(Boolean).join(" ");
export const entryTerms = (entries: GroupLike[]) => entries.length > 0 && entries.every(isFunctionalGroup)
  ? { one: "functional group", many: "functional groups", heading: "Functional groups" }
  : { one: "species", many: "species", heading: "Species" };
export const displayDate = (value: string | null) => value ? new Date(value).toLocaleString("en", { timeZone: "UTC" }) + " UTC" : "Unavailable";

// Runs start at the contract's start (`start_date_time`, from the controller:
// 2013 for northwestern_med and aegean_sea, 2000 for anchovy_bay on develop,
// 2026-12-12) and end on the same day of one of these years.
export const RUN_END_YEARS = [2025, 2030, 2040, 2050] as const;

export function getStartYear(options: Pick<ExperimentOptions, "start_date_time">) {
  const start = options.start_date_time ? new Date(options.start_date_time) : null;
  return start && Number.isFinite(start.getTime()) ? start.getUTCFullYear() : null;
}

export function getRunDurations(options: Pick<ExperimentOptions, "start_date_time" | "maximum_end_date_time">) {
  const start = options.start_date_time ? new Date(options.start_date_time) : null;
  const maximum = options.maximum_end_date_time ? new Date(options.maximum_end_date_time) : null;
  if (!start || !maximum || !Number.isFinite(start.getTime()) || !Number.isFinite(maximum.getTime())) return [];
  const candidate = (year: number) => {
    const end = new Date(start);
    end.setUTCFullYear(year);
    if (end.getUTCMonth() !== start.getUTCMonth()) end.setUTCDate(0);
    return { year, years: year - start.getUTCFullYear(), end: end.toISOString(), allowed: end > start && end <= maximum };
  };
  return RUN_END_YEARS.map(candidate);
}
