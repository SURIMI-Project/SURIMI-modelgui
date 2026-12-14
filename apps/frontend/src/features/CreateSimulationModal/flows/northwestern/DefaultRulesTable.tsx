import { useId } from "react";
import { LuFish } from "react-icons/lu";
import type { ExperimentOptions } from "../../../../network/services/scenarios/scenarioSchemas";
import { formatHcrValue } from "../../components/HarvestControlInputs/format";
import styles from "./NorthwesternSimulationFlow.module.css";

const columns = [
  { key: "default_biomass_limit_kg", label: "Biomass limit", unit: "tonnes", scale: 1000 },
  { key: "default_biomass_base_kg", label: "Biomass base", unit: "tonnes", scale: 1000 },
  { key: "default_f_max", label: "Fishing mortality", unit: "per year", scale: 1 },
] as const;

// The controller's default rule for every HCR-eligible entry: what
// "Continue with default HCR for all species" submits.
export default function DefaultRulesTable({ options }: { options: ExperimentOptions }) {
  const captionId = useId();
  const eligible = options.species.filter(species => species.hcr_eligible);
  return <div className={styles.defaultRules} role="region" aria-labelledby={captionId} tabIndex={0}>
    <table className={styles.reviewTable}>
      <caption id={captionId} className={styles.defaultRulesCaption}>Default harvest control rules</caption>
      <thead><tr>
        <th scope="col"><span className={styles.reviewSpeciesHeading}><LuFish aria-hidden="true" /> Species <span className={styles.reviewSpeciesCount}>{eligible.length}</span></span></th>
        {columns.map(column => <th scope="col" key={column.key}>{column.label}<small>({column.unit})</small></th>)}
      </tr></thead>
      <tbody>{eligible.map(species => <tr key={`${species.species_code}:${species.life_stage}`} className={styles.reviewRule}>
        <th scope="row"><div className={styles.reviewRuleIdentity}><LuFish aria-hidden="true" /><strong>{species.species_name ?? species.species_code}</strong>
          <span>{species.species_code}{species.life_stage ? ` · ${species.life_stage}` : ""}</span></div></th>
        {columns.map(column => {
          const value = species[column.key];
          return <td key={column.key} className={styles.defaultRulesValue}>{value === null ? "Unavailable" : formatHcrValue(value / column.scale)}</td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}
