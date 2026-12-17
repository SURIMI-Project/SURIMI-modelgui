import { getClimateScenarioContent } from "../../../../../mock-data/content/climateScenarios";
import { FiBookmark, FiCheckCircle, FiClock, FiCloud, FiMapPin, FiSliders } from "react-icons/fi";
import { LuFish } from "react-icons/lu";
import { Controller, useFormContext, useWatch } from "react-hook-form";
import Input from "../../../../components/ui/Input/Input";
import type { ExperimentOptions } from "../../../../network/services/scenarios/scenarioSchemas";
import type { HcrConfiguration, HcrRulePayload } from "../../../../network/services/hcrConfigurations/hcrConfigurationSchemas";
import { entryTerms, getRunDurations, groupSummary, type SimulationFormValues, type HcrMode } from "./form";
import { getInitialRule, sameHcrValues } from "./initialRules";
import { formatHcrValue } from "../../components/HarvestControlInputs/format";
import { speciesEntryKey } from "../../../../network/services/hcrConfigurations/hcrConfigurationSchemas";
import styles from "./NorthwesternSimulationFlow.module.css";

const ruleFields = [
  { key: "biomass_limit_kg", label: "Biomass limit", scale: 1000, unit: "tonnes" },
  { key: "biomass_base_kg", label: "Biomass base", scale: 1000, unit: "tonnes" },
  { key: "f_max", label: "Fishing mortality", scale: 1, unit: "per year" },
] as const;
const formatValue = (value: number | undefined, scale: number) => value !== undefined && Number.isFinite(value)
  ? formatHcrValue(value / scale) : "Unavailable";

function RuleReview({ rule, options }: { rule: HcrRulePayload; options: ExperimentOptions }) {
  const key = speciesEntryKey(rule.species_code, rule.life_stage ?? "");
  const species = options.species.find(entry => speciesEntryKey(entry.species_code, entry.life_stage) === key);
  const initial = getInitialRule(options, key);
  const changedFields = ruleFields.filter(({ key: field }) => !initial || !sameHcrValues({ ...initial, [field]: rule[field] }, initial));
  const changed = changedFields.length > 0;
  return <tr className={styles.reviewRule} data-adjusted={changed || undefined}>
    <th scope="row">
      <div className={styles.reviewRuleIdentity}><LuFish aria-hidden="true" /><strong>{species?.species_name ?? rule.species_code}</strong><span>{rule.species_code}{groupSummary(species) ? ` · ${groupSummary(species)}` : rule.life_stage ? ` · ${rule.life_stage}` : ""}</span></div>
      {changed ? <span className={styles.reviewRuleStatus}><FiSliders aria-hidden="true" />Adjusted values</span> : null}
    </th>
    {changed ? ruleFields.map(({ key: field, scale }) => {
      const modified = changedFields.some(item => item.key === field);
      return <td key={field} data-modified={modified || undefined}>
        {modified ? formatValue(rule[field], scale) : <span aria-label="Unchanged">—</span>}
      </td>;
    }) : <td colSpan={3} className={styles.reviewDefaultStatus}>
      <span className={styles.reviewRuleStatus}><FiCheckCircle aria-hidden="true" />Default values</span>
    </td>}
  </tr>;
}

type Props = { caseLabel: string; options: ExperimentOptions; mode: HcrMode; configuration?: HcrConfiguration; willSaveRules?: boolean };
export default function ReviewStep({ caseLabel, options, mode, configuration, willSaveRules = false }: Props) {
  const { control } = useFormContext<SimulationFormValues>();
  const values = useWatch({ control });
  const duration = getRunDurations(options).find(item => item.end && values.end_date_time && new Date(item.end).getTime() === new Date(values.end_date_time).getTime());
  const formRules = useWatch({ control, name: "harvest_control_rules" }) ?? [];
  const rules = mode === "saved" ? configuration?.rules ?? [] : mode === "custom" ? formRules : [];
  const ruleCount = rules.length;
  const terms = entryTerms(options.species.filter(species => species.hcr_eligible));
  const isAdjusted = (rule: HcrRulePayload) => !sameHcrValues(rule,
    getInitialRule(options, speciesEntryKey(rule.species_code, rule.life_stage ?? "")));
  const reviewedRules = [...rules.filter(isAdjusted), ...rules.filter(rule => !isAdjusted(rule))];
  return <div className={styles.finalStep} data-empty={ruleCount === 0 || undefined}>
    <div className={styles.reviewPanel}>
      <section className={styles.reviewSummary} aria-label="Your selections">
        <dl className={`${styles.review} ${styles.reviewSettings}`}>
          <div><dt><FiMapPin aria-hidden="true" /> Case study</dt><dd>{caseLabel}</dd></div>
          <div><dt><FiClock aria-hidden="true" /> Run period</dt><dd>{duration ? `${duration.year - duration.years}–${duration.year} (${duration.years} years)` : "Unavailable"}</dd></div>
          <div><dt><FiCloud aria-hidden="true" /> Climate scenario</dt><dd>{values.climate_scenario ? getClimateScenarioContent(values.climate_scenario).title : options.climate_scenarios.length === 0 ? "No options available" : "Not selected"}</dd></div>
        </dl>
      </section>
      <section className={styles.reviewRules} aria-label="Harvest control details">
        {mode === "saved" && ruleCount > 0 ? <p className={styles.note}>{configuration?.name}</p> : null}
        {willSaveRules ? <p className={styles.savedRulesNote}><FiBookmark aria-hidden="true" />These rules will be saved for your next simulation in this case.</p> : null}
        {reviewedRules.length > 0 ? <>
          <div className={styles.reviewRuleList} role="region" aria-label={`Selected ${terms.many} rule values`} tabIndex={0}>
            <table className={styles.reviewTable} aria-label="Harvest control rules">
              <thead><tr>
                <th scope="col"><span className={styles.reviewSpeciesHeading}><LuFish aria-hidden="true" /> {terms.heading} <span className={styles.reviewSpeciesCount}>{ruleCount}</span></span></th>
                {ruleFields.map(field => <th scope="col" key={field.key}>{field.label}<small>({field.unit})</small></th>)}
              </tr></thead>
              <tbody>{reviewedRules.map(rule => <RuleReview key={speciesEntryKey(rule.species_code, rule.life_stage ?? "")} rule={rule} options={options} />)}</tbody>
            </table>
          </div>
        </> : <div className={styles.reviewEmpty}>
          <h3>No {terms.many} are selected</h3>
          <p>This simulation will run without harvest control rules.</p>
        </div>}
      </section>
    </div>
    <section className={styles.reviewName} aria-label="Name your simulation">
      <Controller control={control} name="name" render={({ field }) =>
        <Input className={styles.nameField} label="Simulation name *" value={field.value} onChange={field.onChange} onBlur={field.onBlur}
          name={field.name} isRequired maxLength={24}
          placeholder="Give your simulation a name" description={`${field.value.length} / 24`} />
      } />
    </section>
  </div>;
}
