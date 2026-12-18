import { useRef, useState, type RefObject } from "react";
import { Controller, useFormContext, useWatch } from "react-hook-form";
import { FiBookmark, FiInfo, FiX } from "react-icons/fi";
import { LuFish } from "react-icons/lu";
import HcrIntroduction from "./HcrIntroduction";
import { getDefaultRules, getInitialRule, sameHcrValues } from "./initialRules";
import DefaultRulesTable from "./DefaultRulesTable";
import HcrValueInput from "./HcrValueInput";
import Button from "../../../../components/ui/Button/Button";
import ComboBox from "../../../../components/ui/ComboBox/ComboBox";
import Select from "../../../../components/ui/Select/Select";
import Text from "../../../../components/ui/Text/Text";
import HcrRuleStatus from "./HcrRuleStatus";
import type { ExperimentOptions } from "../../../../network/services/scenarios/scenarioSchemas";
import type { HcrConfiguration, HcrRulePayload } from "../../../../network/services/hcrConfigurations/hcrConfigurationSchemas";
import { hcrRulePayloadSchema, speciesEntryKey } from "../../../../network/services/hcrConfigurations/hcrConfigurationSchemas";
import { entrySearchText, entryTerms, isFunctionalGroup, memberNames, speciesLabel, type SimulationFormValues, type HcrMode } from "./form";
import HcrCurveEditor from "../../components/HarvestControlInputs/HcrCurveEditor";
import styles from "./NorthwesternSimulationFlow.module.css";

type Props = {
  headingRef: RefObject<HTMLHeadingElement | null>;
  onContinueWithoutRules: () => void;
  autoSaved?: SavedRulesInfo;
  ruleSource: "saved" | "defaults";
  onUseSavedRules: () => void;
  onStartFromDefaults: () => void;
  options: ExperimentOptions; mode: HcrMode; onModeChange: (mode: HcrMode) => void;
  configuration?: HcrConfiguration; configurationLoading: boolean; configurationError: boolean; retryConfiguration: () => void;
};
const entryKey = (rule: Pick<HcrRulePayload, "species_code" | "life_stage">) => speciesEntryKey(rule.species_code, rule.life_stage ?? "");
const copyRule = (rule: HcrConfiguration["rules"][number]): HcrRulePayload => ({
  species_code: rule.species_code, life_stage: rule.life_stage,
  biomass_limit_kg: rule.biomass_limit_kg, biomass_base_kg: rule.biomass_base_kg, f_max: rule.f_max,
});
const fields = [
  { name: "biomass_limit_kg", label: "Biomass limit (tonnes)", scale: 1000 },
  { name: "biomass_base_kg", label: "Biomass base (tonnes)", scale: 1000 },
  { name: "f_max", label: "Fishing mortality (per year)", scale: 1 },
] as const;

export type SavedRulesInfo = { updatedAt: string; species: { code: string; stage: string; name: string }[] };

const savedDate = (value: string) => new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// One compact row: which rules the editor holds (saved or defaults), the
// saved species as code chips (full names on hover) and the switch.
function SavedRulesBanner({ saved, source, isDisabled, onUseSaved, onStartFromDefaults }: {
  saved: SavedRulesInfo; source: "saved" | "defaults"; isDisabled: boolean; onUseSaved: () => void; onStartFromDefaults: () => void;
}) {
  const names = saved.species.map(item => `${item.name}${item.stage ? ` (${item.stage})` : ""}`).join(", ");
  return <div className={styles.savedRules} data-source={source} role="status"
    title={`Saved ${savedDate(saved.updatedAt)}: ${names}`}>
    <span className={styles.savedRulesHead}>
      <FiBookmark aria-hidden="true" />
      <strong>{source === "saved" ? "Your saved rules" : "Saved rules available"}</strong>
      {source === "saved"
        ? <Button size="sm" variant="ghost" className={styles.savedRulesAction} isDisabled={isDisabled} onPress={onStartFromDefaults}>Use defaults</Button>
        : <Button size="sm" variant="ghost" className={styles.savedRulesAction} isDisabled={isDisabled} onPress={onUseSaved}>Use saved</Button>}
    </span>
    <ul className={styles.savedRulesSpecies} aria-label={`Saved species: ${names}`}>
      {saved.species.map(item => <li key={`${item.code}-${item.stage}`} title={`${item.name}${item.stage ? ` (${item.stage})` : ""}`}>
        {item.code}{item.stage ? <small>{item.stage}</small> : null}</li>)}
    </ul>
  </div>;
}

// memberCount is set for a functional group: its species count replaces the life stage.
function SpeciesText({ name, code, stage, memberCount, option = false }: { name: string; code: string; stage?: string; memberCount?: number; option?: boolean }) {
  return <span className={styles.speciesItemText}>
    <Text slot={option ? "label" : undefined} truncate className={styles.speciesName}>{name}</Text>
    <Text slot={option ? "description" : undefined} truncate className={styles.speciesMeta}>{code}{memberCount !== undefined ? ` · ${memberCount} species` : stage ? ` - ${stage}` : ""}</Text>
  </span>;
}

export default function HcrRulesStep({ headingRef, options, mode, onModeChange, configuration, configurationLoading, configurationError, retryConfiguration, onContinueWithoutRules, autoSaved, ruleSource, onUseSavedRules, onStartFromDefaults }: Props) {
  const { control, setValue, trigger, formState: { errors, isSubmitting } } = useFormContext<SimulationFormValues>();
  const rules = useWatch({ control, name: "harvest_control_rules" }) ?? [];
  const [selected, setSelected] = useState<string | null>(null);
  const [speciesSearch, setSpeciesSearch] = useState("");
  const [resetVersion, setResetVersion] = useState(0);
  const editorTitle = useRef<HTMLHeadingElement>(null);
  const selectedSpeciesList = useRef<HTMLUListElement>(null);
  const eligible = options.species.filter(species => species.hcr_eligible);
  const terms = entryTerms(eligible);
  const defaultsUnavailable = eligible.some(species => !hcrRulePayloadSchema.safeParse(getInitialRule(options, entryKey(species))).success);
  const defaultRules = getDefaultRules(options);
  const datesMissing = !options.start_date_time || !options.maximum_end_date_time;
  const savedRules = configuration?.rules.map(copyRule) ?? [];
  const source = mode === "saved" ? savedRules : rules;
  const entries: { key: string; label: string; textValue?: string }[] = mode === "saved" ? savedRules.map(rule => ({ key: entryKey(rule), label: speciesLabel(options.species.find(species => entryKey(species) === entryKey(rule)) ?? rule) }))
    : [
      // Search also matches a group's member species; the input is controlled here, so textValue never fills it.
      ...eligible.map(species => ({ key: entryKey(species), label: speciesLabel(species), textValue: entrySearchText(species) })),
      ...rules.filter(rule => !eligible.some(species => entryKey(species) === entryKey(rule)))
        .map(rule => ({ key: entryKey(rule), label: speciesLabel(rule) })),
    ];
  const activeKey = selected && source.some(rule => entryKey(rule) === selected) ? selected
    : source[0] ? entryKey(source[0]) : null;
  const selectedRules = rules;
  const availableEntries = mode === "custom"
    ? entries.filter(entry => !rules.some(rule => entryKey(rule) === entry.key))
    : entries;
  const activeEntry = entries.find(entry => entry.key === activeKey);
  const baseline = activeKey ? getInitialRule(options, activeKey) : undefined;
  const activeRule = source.find(rule => entryKey(rule) === activeKey) ?? (mode === "custom" ? baseline : undefined);
  const reference = eligible.find(species => entryKey(species) === activeKey);
  const activeIndex = rules.findIndex(rule => entryKey(rule) === activeKey);
  const changed = rules.filter(rule => !sameHcrValues(rule, getInitialRule(options, entryKey(rule))));
  const activeChanged = changed.some(rule => entryKey(rule) === activeKey);
  const canEdit = mode === "custom" && !isSubmitting && Boolean(reference && activeRule);
  const writeRule = (rule: HcrRulePayload) => {
    const key = entryKey(rule);
    const existing = rules.findIndex(item => entryKey(item) === key);
    setValue("harvest_control_rules", existing < 0 ? [...rules, rule] : rules.map((item, index) => index === existing ? rule : item), { shouldDirty: true, shouldValidate: true });
  };
  const selectSpecies = (key: string) => {
    if (mode === "custom" && !rules.some(rule => entryKey(rule) === key)) {
      const initial = getInitialRule(options, key);
      if (initial) writeRule(initial);
    }
    setSelected(key);
    setSpeciesSearch("");
    // Wait for the selected row to mount before moving focus out of the chooser.
    requestAnimationFrame(() => {
      const target = mode === "custom"
        ? selectedSpeciesList.current?.querySelector<HTMLButtonElement>('li[data-selected] button')
        : editorTitle.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  };
  const removeSpecies = (key: string) => {
    setValue("harvest_control_rules", rules.filter(rule => entryKey(rule) !== key), { shouldDirty: true, shouldValidate: true });
    if (selected === key) setSelected(null);
  };
  const resetRule = (key: string) => {
    const initial = getInitialRule(options, key);
    // Keep the species selected; missing defaults still require user input.
    const next = initial
      ? rules.map(rule => entryKey(rule) === key ? initial : rule)
      : rules.filter(rule => entryKey(rule) !== key);
    setValue("harvest_control_rules", next, { shouldDirty: true, shouldValidate: true });
    if (key === activeKey) {
      setSelected(key);
      setResetVersion(version => version + 1);
    }
    editorTitle.current?.focus({ preventScroll: true });
  };
  const editCopy = () => {
    if (!configuration || configurationLoading || configurationError) return;
    onModeChange("custom");
    setValue("harvest_control_rules", savedRules, { shouldDirty: true, shouldValidate: true });
    setSelected(activeKey);
  };

  if (eligible.length === 0) return <div className={styles.hcrContent}>
    <HcrIntroduction headingRef={headingRef}>
      <p className={styles.note} role="status">No {terms.many} are currently eligible for harvest control rules. Continue without harvest control rules to proceed.</p>
      <Button variant="primary-outlined" isDisabled={isSubmitting || datesMissing} onPress={onContinueWithoutRules}>Continue Without Harvest Control Rules</Button>
    </HcrIntroduction>
  </div>;

  return <div className={styles.hcrContent}>
    <div className={styles.harvestLayout}>
    <aside className={styles.speciesPanel} data-mode={mode} aria-label="Species selection">
      <HcrIntroduction headingRef={headingRef} />
      {autoSaved && mode === "custom" ? <SavedRulesBanner saved={autoSaved} source={ruleSource} isDisabled={isSubmitting}
        onUseSaved={() => { setSelected(null); onUseSavedRules(); }} onStartFromDefaults={() => { setSelected(null); setSpeciesSearch(""); onStartFromDefaults(); }} /> : null}
      <div className={styles.speciesTools}>
      {options.hcr_configurations.length > 0 ? <Select className={styles.configurationSelect} label="Rule source" selectedKey={mode}
        options={[{ value: "custom", label: "New configuration" }, { value: "saved", label: "Saved configuration" }]}
        onSelectionChange={key => { if (key === "custom" || key === "saved") { setSelected(null); onModeChange(key); } }} /> : null}
      {mode === "saved" ? <Controller control={control} name="hcr_configuration_id" render={({ field, fieldState }) => <Select
        className={styles.configurationSelect} label="Saved configuration" placeholder="Select a configuration" selectedKey={field.value ?? null}
        options={options.hcr_configurations.map(item => ({ value: item.id, label: item.name }))}
        onSelectionChange={key => { setSelected(null); field.onChange(key === null ? null : String(key)); }}
        isInvalid={fieldState.invalid} errorMessage={fieldState.error?.message} /> } /> : null}
      {mode !== "none" ? <div className={styles.speciesSelector}><ComboBox openOnClick label={`Select a ${terms.one}`} description={isFunctionalGroup(eligible[0]) ? "Search by group or species name, or code" : "Search by name or code"} placeholder={availableEntries.length === 0 ? `All available ${terms.many} selected` : `Select a ${terms.one}`} selectedKey={activeKey}
        inputValue={mode === "custom" ? speciesSearch : undefined} onInputChange={mode === "custom" ? setSpeciesSearch : undefined}
        isDisabled={availableEntries.length === 0 || isSubmitting} options={availableEntries.map(entry => ({ value: entry.key, label: entry.label, textValue: entry.textValue }))}
        onSelectionChange={key => { if (key !== null) selectSpecies(String(key)); }}
        renderOption={entry => {
          const species = options.species.find(species => entryKey(species) === entry.value);
          const rule = source.find(rule => entryKey(rule) === entry.value);
          return <span className={styles.speciesOption}><SpeciesText option name={species?.species_name ?? species?.species_code ?? rule?.species_code ?? entry.label}
            code={species?.species_code ?? rule?.species_code ?? ""} stage={species?.life_stage ?? rule?.life_stage}
            memberCount={isFunctionalGroup(species) ? species?.members.length : undefined} /></span>;
        }} /></div> : null}
      {mode === "saved" && configuration ? <Button size="sm" variant="primary-outlined" isDisabled={configurationLoading || configurationError} onPress={editCopy}>EDIT A COPY</Button> : null}
      </div>
    {mode === "custom" ? <section className={styles.changedSection} aria-label={`Selected ${terms.many}`}>
      <div className={styles.changedHeading} data-empty={selectedRules.length === 0 || undefined}><h3>Selected {terms.many} <span className={styles.modifiedCount}>— {selectedRules.length}</span></h3>
        <Button className={styles.clearSelection} size="sm" variant="ghost" isDisabled={isSubmitting || selectedRules.length === 0} onPress={() => { setValue("harvest_control_rules", [], { shouldDirty: true, shouldValidate: true }); setSelected(null); setSpeciesSearch(""); }}>Clear all</Button></div>
      <div className={styles.changesBody}>
      {selectedRules.length === 0 ? <div className={styles.changesEmpty} role="status">
        <span className={styles.emptyGlyph} aria-hidden="true"><LuFish /></span>
        <strong>No fish selected</strong>
        <p className={styles.changesHint}>{defaultRules
          ? `Select a ${terms.one} to configure its harvest control rules, or continue with the default rule for every ${terms.one} shown on the right.`
          : `Select a ${terms.one} to configure its harvest control rules. Default rules are not available for every ${terms.one}, so they cannot all be applied at once.`}</p>
      </div>
        : <ul ref={selectedSpeciesList} className={styles.changedList}>{selectedRules.map(rule => {
          const key = entryKey(rule);
          const species = options.species.find(species => entryKey(species) === key);
          const label = entries.find(entry => entry.key === key)?.label ?? speciesLabel(rule);
          const valid = hcrRulePayloadSchema.safeParse(rule).success;
          const supported = eligible.some(species => entryKey(species) === key);
          return <li key={key} data-selected={key === activeKey || undefined}>
            <Button className={styles.speciesItem} variant="ghost" aria-label={label} aria-pressed={key === activeKey} onPress={() => setSelected(key)}>
              <LuFish className={styles.fishIcon} aria-hidden="true" />
              <SpeciesText name={species?.species_name ?? rule.species_code} code={rule.species_code} stage={rule.life_stage}
                memberCount={isFunctionalGroup(species) ? species?.members.length : undefined} />
              {!supported || !valid ? <span className={styles.ruleStatus} role="img" aria-label={supported ? "Needs values" : "Unavailable species"} title={supported ? "Needs values" : "Unavailable species"}>!</span> : null}
            </Button>
            <Button className={styles.removeSpecies} size="md" variant="ghost" iconOnly aria-label={`Remove ${label} from selection`} isDisabled={isSubmitting} onPress={() => removeSpecies(key)}><FiX aria-hidden="true" /></Button>
          </li>;
        })}</ul>}
      </div>
    </section> : <p className={styles.sidebarNote}>Choose a {terms.one} to review its saved values. Edit a copy to make changes.</p>}
    {mode === "custom" ? <p className={styles.sidebarNote}><FiInfo aria-hidden="true" /><span>Rules you change are saved for your next simulation in this case.</span></p> : null}
    </aside>
    <div className={styles.editorColumn}>
      <div className={styles.hcrOverview}>
        <p>Harvest control rules (HCR) provide the foundation for modern fisheries management. The rules say, “with this biomass (X-axis), you are allowed to catch this proportion of the biomass (Y-axis)”. From this one can set the actual fishing regulation, be it as a quota or duration of the fishing season. SURIMI uses management strategy evaluation and a large number of simulations to find HCR that are robust to uncertainty in both the ecosystem and management.</p>
        <div className={styles.tacAside}>
          <div className={styles.tacCard}>
            <p className={styles.tacTerm}><abbr title="Total Allowable Catch">TAC</abbr><span>Total Allowable Catch</span></p>
            <p className={styles.tacDefinition}>The most that may be caught in a year, in tonnes, at a given biomass.</p>
            <p className={styles.tacFormula}><strong>TAC = Biomass × Fishing mortality</strong></p>
          </div>
        </div>
      </div>
      {mode === "custom" && defaultsUnavailable ? <p className={styles.note} role="status">Some default harvest control values are unavailable. Enter values for your selected species, or continue without harvest control rules.</p> : null}

    {mode === "saved" && !configuration ? <div className={styles.statePanel} role={configurationError ? "alert" : "status"}>
      <p>{configurationError ? "Could not load the saved configuration." : configurationLoading ? "Loading saved rules…" : "Choose a saved configuration to view its curves."}</p>
      {configurationError ? <Button size="sm" variant="primary-outlined" onPress={retryConfiguration}>TRY AGAIN</Button> : null}
    </div> : null}
    {(mode === "custom" && selectedRules.length === 0) || (mode === "saved" && configuration && savedRules.length === 0) ? <div className={styles.statePanel} data-defaults>
      <DefaultRulesTable options={options} />
    </div> : null}
    {(mode === "custom" && selectedRules.length > 0) || (mode === "saved" && configuration && savedRules.length > 0) ? <section className={styles.workspace} aria-label="Harvest control rule editor">
      <header className={styles.editorHeading}>
        <div className={styles.editorIdentity}><LuFish aria-hidden="true" /><div className={styles.editorSpecies}><h3 ref={editorTitle} tabIndex={-1}>{reference?.species_name ?? activeEntry?.label ?? `Select a ${terms.one}`}</h3><span className={styles.speciesMeta}>{reference?.species_code}{isFunctionalGroup(reference) ? ` · Functional group of ${reference?.members.length} species` : reference?.life_stage ? ` - ${reference.life_stage}` : ""}</span>
          {isFunctionalGroup(reference) ? <span className={styles.groupMembers} title={memberNames(reference).join(", ")}>{memberNames(reference).join(", ")}</span> : null}</div></div>
        <div className={styles.editorActions}>
          <HcrRuleStatus status={mode === "saved" ? "saved" : activeChanged ? "modified" : "default"}
            speciesLabel={activeEntry?.label ?? "selected species"}
            onReset={() => { if (activeKey) resetRule(activeKey); }} />
        </div>
      </header>
      <div className={styles.graphPanel}>
        <HcrCurveEditor key={`${activeKey ?? "empty"}:${resetVersion}`} rule={activeRule} label={activeEntry?.label ?? "Harvest control rule"}
          onChange={canEdit ? values => { if (activeRule) writeRule({ ...activeRule, ...values }); } : undefined} />
      </div>
      {activeRule ? <div key={`${activeKey}:${resetVersion}`} className={styles.ruleInputs} role="group" aria-label={`Harvest control values for ${activeEntry?.label ?? "selected species"}`}>
        {fields.map(field => <HcrValueInput key={field.name} label={field.label} name={`harvest_control_rules.${Math.max(0, activeIndex)}.${field.name}`}
          value={activeRule[field.name]} scale={field.scale} isReadOnly={!canEdit}
          error={activeIndex >= 0 ? errors.harvest_control_rules?.[activeIndex]?.[field.name]?.message : undefined}
          onBlur={() => { void trigger("harvest_control_rules"); }} onChange={value => writeRule({ ...activeRule, [field.name]: value })} />)}
      </div> : null}
      {mode === "custom" && errors.harvest_control_rules ? <p className={styles.error} role="alert">Complete the highlighted values before continuing. Enter valid values, restore defaults, or remove the species from your selection.</p> : null}
      {mode === "saved" && configuration?.rules.some(rule => !rule.eligible || !eligible.some(species => entryKey(species) === entryKey(rule)) || !hcrRulePayloadSchema.safeParse(copyRule(rule)).success) ? <p className={styles.error} role="alert">Some saved rules are unavailable or outside the supported limits. Edit a copy to adjust them.</p> : null}
    </section> : null}
    </div>
    </div>
  </div>;
}
