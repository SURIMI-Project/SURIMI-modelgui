import { useId } from "react";
import { FiCalendar } from "react-icons/fi";
import RadioGroup from "../../../../components/ui/RadioGroup/RadioGroup";
import { Controller, useFormContext } from "react-hook-form";
import YearlyDurationCard from "../../../../components/ui/YearlyDurationCard/YearlyDurationCard";
import type { ExperimentOptions } from "../../../../network/services/scenarios/scenarioSchemas";
import { getRunDurations, getStartYear, type SimulationFormValues } from "./form";
import styles from "./NorthwesternSimulationFlow.module.css";

type Props = { options: ExperimentOptions };
export default function RunSettingsStep({ options }: Props) {
  const durationErrorId = useId();
  const durations = getRunDurations(options);
  const startYear = getStartYear(options);
  const { control } = useFormContext<SimulationFormValues>();
  const maximumEnd = options.maximum_end_date_time
    ? new Date(options.maximum_end_date_time).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null;
  return <div className={styles.runSettings}>
    <div className={styles.startYear}>
      <FiCalendar aria-hidden="true" />
      <div>
        <p className={styles.startYearLabel}>Start year <strong>{startYear ?? "Unavailable"}</strong></p>
        <p className={styles.note}>Every simulation starts in {startYear ?? "the scenario’s start year"}, the first year the modellers have data for. It is set by the scenario’s contract.</p>
      </div>
    </div>
    <Controller control={control} name="end_date_time" render={({ field, fieldState }) =>
      <>
        <RadioGroup className={styles.durationGroup} label="Run until" name={field.name}
          value={String(durations.find(item => field.value && new Date(item.end).getTime() === new Date(field.value).getTime())?.year ?? "")}
          onChange={value => { const selected = durations.find(item => String(item.year) === value); if (selected?.allowed) field.onChange(selected.end); }}
          onBlur={field.onBlur} isRequired isInvalid={fieldState.invalid} aria-describedby={`${durationErrorId}-help${fieldState.invalid ? ` ${durationErrorId}` : ""}`}>
          <p id={`${durationErrorId}-help`} className={styles.note}>Select the year the simulation ends.</p>
          <div className={styles.durationGrid}>
            {durations.map(item => <YearlyDurationCard key={item.year} year={item.year} isDisabled={!item.allowed}
              description={`${item.years} years from ${item.year - item.years}`}
              unavailableReason={!item.allowed ? `Not supported by this scenario’s contract. Runs can end no later than ${maximumEnd}.` : undefined} />)}
          </div>
        </RadioGroup>
        {fieldState.invalid ? <p id={durationErrorId} className={styles.error} role="alert">Select an available end year.</p> : null}
      </>
    } />
  </div>;
}
