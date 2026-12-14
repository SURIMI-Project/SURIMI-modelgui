import { hcrRulePayloadSchema, speciesEntryKey } from "../../../../network/services/hcrConfigurations/hcrConfigurationSchemas";
import type { HcrConfiguration, HcrRulePayload } from "../../../../network/services/hcrConfigurations/hcrConfigurationSchemas";
import type { ExperimentOptions, InitialHcrData } from "../../../../network/services/scenarios/scenarioSchemas";

export function withInitialHcrData(options: ExperimentOptions, data: InitialHcrData): ExperimentOptions {
  const entries = new Map<string, InitialHcrData["entries"][number]>();
  for (const entry of data.entries) {
    if (entry.length_class || entry.age) continue;
    const key = speciesEntryKey(entry.species_code, entry.life_stage);
    if (!entries.has(key)) entries.set(key, entry);
  }
  return {
    ...options,
    initial_values_available: true,
    species: options.species.map(species => {
      const entry = entries.get(speciesEntryKey(species.species_code, species.life_stage));
      if (!entry) return species;
      return {
        ...species,
        initial_biomass_kg: entry.initial_biomass_kg,
        initial_fishing_mortality: entry.initial_fishing_mortality,
        default_biomass_limit_kg: entry.default_biomass_limit_kg,
        default_biomass_base_kg: entry.default_biomass_base_kg,
        default_f_max: entry.default_f_max,
      };
    }),
  };
}

// Opening and reset values use the same per-species controller defaults.
export function getInitialRule(options: ExperimentOptions, key: string): HcrRulePayload | undefined {
  const species = options.species.find(entry => entry.hcr_eligible && speciesEntryKey(entry.species_code, entry.life_stage) === key);
  if (!species) return undefined;
  return {
    species_code: species.species_code,
    life_stage: species.life_stage,
    biomass_limit_kg: species.default_biomass_limit_kg ?? NaN,
    biomass_base_kg: species.default_biomass_base_kg ?? NaN,
    f_max: species.default_f_max ?? NaN,
  };
}

export function sameHcrValues(rule: HcrRulePayload, initial: HcrRulePayload | undefined) {
  return Boolean(initial && (["biomass_limit_kg", "biomass_base_kg", "f_max"] as const).every(field => {
    const value = rule[field];
    const baseline = initial[field];
    // Ignore floating-point noise from converting kg to displayed tonnes and back.
    return Number.isFinite(value) && Number.isFinite(baseline) && (Object.is(value, baseline)
      || Math.abs(value - baseline) <= Number.EPSILON * 8 * Math.max(1, Math.abs(value), Math.abs(baseline)));
  }));
}

// "Continue with default HCR for all species": every HCR-eligible entry with
// the controller's default rule, sent explicitly. Null when any eligible entry
// lacks a valid default, so the caller can offer no rules instead.
export function getDefaultRules(options: ExperimentOptions): HcrRulePayload[] | null {
  const rules = options.species.filter(species => species.hcr_eligible)
    .map(species => getInitialRule(options, speciesEntryKey(species.species_code, species.life_stage)));
  return rules.length > 0 && rules.every(rule => rule && hcrRulePayloadSchema.safeParse(rule).success) ? rules as HcrRulePayload[] : null;
}

// Rules a user changed are saved automatically, one configuration per user and
// scenario under this name, and loaded the next time setup opens. It is kept
// out of the named saved-configuration list so it appears in one place only.
export const SAVED_RULES_NAME = "My saved rules";
export const isSavedRulesConfiguration = (name: string) => name.trim().toLowerCase() === SAVED_RULES_NAME.toLowerCase();

// True when at least one rule differs from its controller default: the
// condition for saving the rules for next time.
export function hasModifiedRules(options: ExperimentOptions, rules: readonly HcrRulePayload[]) {
  return rules.some(rule => !sameHcrValues(rule, getInitialRule(options, speciesEntryKey(rule.species_code, rule.life_stage ?? ""))));
}

// Only rules that differ from their controller default: what is saved, and
// what a saved configuration preselects next time.
export function modifiedRules<T extends HcrRulePayload>(options: ExperimentOptions, rules: readonly T[]): T[] {
  return rules.filter(rule => hasModifiedRules(options, [rule]));
}

// Saved rules that still apply and still differ from the defaults: entries
// eligible in today's options, as payloads.
export function savedRulesForOptions(options: ExperimentOptions, configuration: HcrConfiguration): HcrRulePayload[] {
  const eligible = new Set(options.species.filter(species => species.hcr_eligible)
    .map(species => speciesEntryKey(species.species_code, species.life_stage)));
  return modifiedRules(options, configuration.rules.filter(rule => eligible.has(speciesEntryKey(rule.species_code, rule.life_stage)))
    .map(rule => ({ species_code: rule.species_code, life_stage: rule.life_stage,
      biomass_limit_kg: rule.biomass_limit_kg, biomass_base_kg: rule.biomass_base_kg, f_max: rule.f_max })));
}
