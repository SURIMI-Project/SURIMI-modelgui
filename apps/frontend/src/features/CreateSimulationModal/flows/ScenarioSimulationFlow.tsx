import { motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { climateSources, climateHeading } from "../../../../mock-data/content/climateScenarios";
import { useEffect, useRef, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Tooltip, { TooltipTrigger, DisabledTooltipTarget } from "../../../components/ui/Tooltip/Tooltip";
import Button from "../../../components/ui/Button/Button";
import type { ExperimentOptions } from "../../../network/services/scenarios/scenarioSchemas";
import type { Experiment } from "../../../network/services/experiments/experimentSchemas";
import { AppError } from "../../../network/errors/appError";
import { useHcrConfiguration } from "../../../serverState/hcrConfigurations/useHcrConfiguration";
import { MAX_HCR_BIOMASS_KG, MAX_HCR_FISHING_MORTALITY } from "../components/HarvestControlInputs/limits";
import ClimateScenarioStep from "./northwestern/ClimateScenarioStep";
import RunSettingsStep from "./northwestern/RunSettingsStep";
import { speciesEntryKey, type HcrConfiguration, type HcrRulePayload } from "../../../network/services/hcrConfigurations/hcrConfigurationSchemas";
import HcrRulesStep from "./northwestern/HcrRulesStep";
import ReviewStep from "./northwestern/ReviewStep";
import { getDefaultRules, hasModifiedRules, modifiedRules, isSavedRulesConfiguration, savedRulesForOptions } from "./northwestern/initialRules";
import { simulationFormSchema, type HcrMode, type SimulationFormValues, type SimulationSubmission } from "./northwestern/form";
import styles from "../CreateSimulationModal.module.css";
import local from "./northwestern/NorthwesternSimulationFlow.module.css";

type Props = {
  caseLabel: string;
  options: ExperimentOptions;
  onCreate: (payload: SimulationSubmission) => Promise<Experiment>;
  onClose: () => void;
  onComplete: (experiment: Experiment) => void;
  // The user's automatically saved rules for this scenario, and how to save them.
  savedRules?: HcrConfiguration;
  onSaveRules?: (rules: HcrRulePayload[]) => Promise<void>;
  // Reports unsaved changes, so closing can ask before discarding them.
  onDirtyChange?: (dirty: boolean) => void;
};
type Screen = "hcr" | "settings" | "climate" | "review";
const headings: Record<Screen, string> = { hcr: "Harvest control input", settings: "Until which year would you like to run your simulation?", climate: climateHeading, review: "Review your simulation" };
export default function ScenarioSimulationFlow({ caseLabel, options: latestOptions, onCreate, onClose, onComplete, savedRules, onSaveRules, onDirtyChange }: Props) {
  // Keep the opened form stable when the query refetches; submission validates
  // against the service's current options again without resetting the draft.
  // The automatically saved rules are offered by the banner, not the named list.
  const [options] = useState(() => ({ ...latestOptions,
    hcr_configurations: latestOptions.hcr_configurations.filter(item => !isSavedRulesConfiguration(item.name)) }));
  const [savedInitial] = useState(() => savedRules ? savedRulesForOptions(options, savedRules) : []);
  const savedInfo = savedRules && savedInitial.length > 0 ? { updatedAt: savedRules.updated_at,
    species: savedInitial.map(rule => ({ code: rule.species_code, stage: rule.life_stage ?? "",
      name: options.species.find(item => item.species_code === rule.species_code && item.life_stage === (rule.life_stage ?? ""))?.species_name ?? rule.species_code })) } : undefined;
  const [ruleSource, setRuleSource] = useState<"saved" | "defaults">(savedInfo ? "saved" : "defaults");
  // The API sends exactly the supplied rules; an empty list means no HCRs.
  // Only explicitly selected species belong in the submitted rules.
  const hasHcr = options.species.some(species => species.hcr_eligible);
  const [defaultRules] = useState(() => getDefaultRules(options));
  const defaultsAvailable = defaultRules !== null;
  const firstStep: Screen = "hcr";
  const [screen, setScreen] = useState<Screen>(firstStep);
  const controls = useAnimationControls();
  const reducedMotion = useReducedMotion();
  const [transitioning, setTransitioning] = useState(false);
  const transitionLock = useRef(false);
  const direction = useRef(1);
  const firstScreen = useRef(true);
  const hasNavigated = useRef(false);
  const [mode, setMode] = useState<HcrMode>(hasHcr ? "custom" : "none");
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const form = useForm<SimulationFormValues, unknown, SimulationSubmission>({
    resolver: zodResolver(simulationFormSchema(options)),
    defaultValues: { name: "", scenario_name: options.scenario_name, end_date_time: "", is_mse_run: false, climate_scenario: null, harvest_control_rules: savedInfo ? savedInitial : [], hcr_configuration_id: null },
    mode: "onBlur",
  });
  const draftValues = useWatch({ control: form.control });
  const parsedDraft = simulationFormSchema(options).safeParse(draftValues);
  const draftIssues = parsedDraft.success ? [] : parsedDraft.error.issues;
  const hasIssue = (fields: string[]) => draftIssues.some(issue => fields.includes(String(issue.path[0])));
  const configurationId = useWatch({ control: form.control, name: "hcr_configuration_id" });
  const configuration = useHcrConfiguration(options.scenario_name, configurationId ?? "", mode === "saved");
  const savedReady = mode !== "saved" || Boolean(configurationId && configuration.data && !configuration.isError && !configuration.isFetching && configuration.data.rules.every(rule => rule.eligible && options.species.some(entry => entry.hcr_eligible && speciesEntryKey(entry.species_code, entry.life_stage) === speciesEntryKey(rule.species_code, rule.life_stage)) && rule.biomass_limit_kg > 0 && rule.biomass_limit_kg <= MAX_HCR_BIOMASS_KG && rule.biomass_base_kg > 0 && rule.biomass_base_kg <= MAX_HCR_BIOMASS_KG && rule.f_max > 0 && rule.f_max <= MAX_HCR_FISHING_MORTALITY));
  const submitting = form.formState.isSubmitting;
  const draftRules = draftValues.harvest_control_rules ?? [];
  // Changed rules are saved for this user and scenario when the simulation is created.
  const willSaveRules = Boolean(onSaveRules) && mode === "custom" && draftRules.length > 0 && hasModifiedRules(options, draftRules as HcrRulePayload[]);
  const datesAvailable = Boolean(options.start_date_time && options.maximum_end_date_time);
  const canSubmit = datesAvailable && savedReady;
  // Unsaved changes: any edited value, or a step past the first.
  const dirty = form.formState.isDirty || screen !== firstStep;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  // Reloading or leaving the page with unsaved changes asks the browser to confirm.
  useEffect(() => {
    if (!dirty || submitting) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, submitting]);
  const selectedRuleCount = mode === "saved" ? configuration.data?.rules.length ?? 0 : draftValues.harvest_control_rules?.length ?? 0;
  const blockedReason = transitioning ? "Moving between steps…" : submitting ? "Your simulation is being submitted."
    : !datesAvailable ? "Simulation date limits are unavailable. Try reopening the setup."
    : !savedReady ? "Choose a supported saved configuration and wait for it to finish loading."
    : screen === "hcr" && selectedRuleCount === 0 ? `Select at least one species to continue with harvest control rules, or choose ${defaultsAvailable ? "‘Continue with default HCR for all species’" : "‘Continue Without Harvest Control Rules’"}.`
    : screen === "hcr" && hasIssue(["harvest_control_rules", "hcr_configuration_id"]) ? "Complete each rule: positive biomass limit and biomass base, within 3,300,000,000 tonnes, and fishing mortality greater than 0 and up to 100 per year."
    : screen === "settings" && hasIssue(["end_date_time"]) ? "Select an end year to continue."
    : screen === "climate" && hasIssue(["climate_scenario"]) ? "Select a climate scenario to continue."
    : screen === "review" && hasIssue(["name"]) ? "Enter a simulation name using 1–24 characters. Spaces alone are not a name."
    : screen === "review" && !parsedDraft.success ? "Complete your simulation settings. Use Previous to check the rules, end year and climate scenario."
    : null;
  const actionLabel = screen === "review" ? "CREATE SIMULATION" : "NEXT";
  const actionDisabled = submitting || (!transitioning && Boolean(blockedReason));
  const actionButton = <Button type="submit" isDisabled={actionDisabled} aria-disabled={transitioning || actionDisabled || undefined} isPending={submitting}>
    <span className={styles.actionLabel} data-pending={submitting || undefined}>
      <span aria-hidden={submitting}>{actionLabel}</span>
      {screen === "review" ? <span aria-hidden={!submitting}>CREATING…</span> : null}
    </span>
  </Button>;
  useEffect(() => {
    let cancelled = false;
    body.current?.scrollTo({ top: 0 });
    if (firstScreen.current) {
      firstScreen.current = false;
      return;
    }
    const enter = async () => {
      controls.set({ opacity: reducedMotion ? 1 : 0, x: reducedMotion ? 0 : direction.current * 4 });
      await controls.start({ opacity: 1, x: 0, transition: { duration: reducedMotion ? 0 : 0.28, ease: [0.25, 0.1, 0.25, 1] } });
      if (cancelled) return;
      transitionLock.current = false;
      setTransitioning(false);
    };
    void enter();
    return () => { cancelled = true; };
  }, [screen, controls, reducedMotion]);
  useEffect(() => {
    if (transitioning) return;
    const speciesSearch = screen === "hcr" && !hasNavigated.current ? body.current?.querySelector<HTMLInputElement>('input[role="combobox"]:not(:disabled)') : null;
    (speciesSearch ?? heading.current)?.focus({ preventScroll: true });
  }, [screen, transitioning]);
  const goToScreen = async (destination: Screen) => {
    if (transitionLock.current || submitting || destination === screen) return;
    hasNavigated.current = true;
    transitionLock.current = true;
    setTransitioning(true);
    const order: Screen[] = ["hcr", "settings", "climate", "review"];
    direction.current = order.indexOf(destination) > order.indexOf(screen) ? 1 : -1;
    if (!reducedMotion) await controls.start({ opacity: 0, x: -direction.current * 4, transition: { duration: 0.18, ease: [0.25, 0.1, 0.25, 1] } });
    setScreen(destination);
  };
  const changeMode = (next: HcrMode) => {
    setMode(next);
    setRuleSource("defaults");
    form.setValue("harvest_control_rules", next === "saved" ? undefined : [], { shouldDirty: true });
    form.setValue("hcr_configuration_id", null, { shouldDirty: true });
    form.clearErrors(["harvest_control_rules", "hcr_configuration_id"]);
  };
  const applySavedRules = () => {
    setRuleSource("saved");
    form.setValue("harvest_control_rules", savedInitial, { shouldDirty: true, shouldValidate: true });
  };
  const startFromDefaults = () => {
    setRuleSource("defaults");
    form.setValue("harvest_control_rules", [], { shouldDirty: true });
    form.clearErrors("harvest_control_rules");
  };
  const next = async () => {
    if (blockedReason) return;
    if (screen === "hcr") {
      if (mode === "saved" && !configurationId) {
        form.setError("hcr_configuration_id", { message: "Select a saved configuration." });
        return;
      }
      if (savedReady && await form.trigger(["harvest_control_rules", "hcr_configuration_id"])) void goToScreen("settings");
    } else if (screen === "settings") {
      if (savedReady && await form.trigger(["end_date_time", "harvest_control_rules", "hcr_configuration_id"])) void goToScreen("climate");
    } else if (screen === "climate") {
      if (await form.trigger("climate_scenario")) void goToScreen("review");
    }
  };
  const create = form.handleSubmit(async payload => {
    if (!canSubmit || screen !== "review") return;
    form.clearErrors("root");
    let experiment: Experiment;
    try {
      experiment = await onCreate({ ...payload, name: payload.name.trim(), is_mse_run: false });
    } catch (error) {
      const message = error instanceof AppError ? error.message : "Could not create the simulation. Please try again.";
      form.setError("root.server", { message });
      if (error instanceof AppError) {
        const fields = new Set(["name", "scenario_name", "end_date_time", "is_mse_run", "climate_scenario", "harvest_control_rules", "hcr_configuration_id"]);
        error.issues?.forEach(issue => {
          const path = issue.path.replace(/^(body|payload)\./, "");
          if (fields.has(path.split(".")[0])) form.setError(path as keyof SimulationFormValues, { message: issue.message });
        });
      }
      return;
    }
    // Saving is a convenience: a failure must not undo or hide the created simulation.
    if (willSaveRules && onSaveRules && payload.harvest_control_rules) {
      try { await onSaveRules(modifiedRules(options, payload.harvest_control_rules)); }
      catch (error) { console.warn("Could not save the harvest control rules for next time.", error); }
    }
    onComplete(experiment);
  });
  return <FormProvider {...form}>
    <form className={styles.root} data-screen={screen} noValidate onSubmit={event => {
      if (blockedReason) { event.preventDefault(); return; }
      if (screen === "review") { void create(event); }
      else { event.preventDefault(); void next(); }
    }}>
      <div ref={body} className={styles.formBody} data-screen={screen}>
        <motion.div className={styles.stepContent} animate={controls} initial={false} inert={transitioning}>
        {screen !== "hcr" ? <div className={styles.headingRow}><div className={styles.heading}><h2 ref={heading} tabIndex={-1}>{headings[screen]}</h2></div></div> : null}
        <fieldset className={local.fieldset} data-screen={screen} disabled={submitting || transitioning}>
          <div hidden={screen !== "settings"}><RunSettingsStep options={options} /></div>
          <div className={local.hcrStep} hidden={screen !== "hcr"}><HcrRulesStep headingRef={heading} options={options} mode={mode} onModeChange={changeMode}
            onContinueWithoutRules={() => { changeMode("none"); void goToScreen("settings"); }}
            configuration={configuration.data} configurationLoading={mode === "saved" && Boolean(configurationId) && configuration.isFetching}
            configurationError={configuration.isError} retryConfiguration={() => { void configuration.refetch(); }}
            autoSaved={savedInfo} ruleSource={ruleSource} onUseSavedRules={applySavedRules} onStartFromDefaults={startFromDefaults} /></div>
          {screen === "climate" ? <ClimateScenarioStep options={options} /> : null}
          {screen === "review" ? <ReviewStep caseLabel={caseLabel} options={options} mode={mode} configuration={configuration.data} willSaveRules={willSaveRules} /> : null}
        </fieldset>
        {!options.start_date_time || !options.maximum_end_date_time ? <p className={local.error} role="alert">Date limits are unavailable. This case cannot be submitted yet.</p> : null}
        {form.formState.errors.root?.server?.message ? <p className={local.error} role="alert">{form.formState.errors.root.server.message} Your inputs have been kept. Use Previous to review them.</p> : null}
        </motion.div>
      </div>
      {screen === "climate" ? <aside className={styles.scenarioBackground} aria-label="Scenario background">
        Scenario background: <a href={climateSources.rcp} target="_blank" rel="noreferrer">RCP pathways</a> · <a href={climateSources.ssp} target="_blank" rel="noreferrer">IPCC SSP pathways</a>
      </aside> : null}
      <footer className={styles.footer}>
        <Button variant="primary-outlined" type="button" isDisabled={submitting} aria-disabled={transitioning || submitting || undefined} onPress={() => {
          if (transitionLock.current) return;
          if (screen === firstStep) onClose();
          else if (screen === "review") void goToScreen("climate");
          else if (screen === "climate") void goToScreen("settings");
          else { if (hasHcr && mode === "none") changeMode("custom"); void goToScreen("hcr"); }
        }}>{screen === firstStep ? "CANCEL" : "PREVIOUS"}</Button>
        <div className={styles.footerActions}>
          {screen === "hcr" && selectedRuleCount === 0 && hasHcr && (mode === "custom" || (mode === "saved" && Boolean(configuration.data) && !configuration.isFetching)) ? <Button variant="primary-outlined" type="button"
            isDisabled={submitting || transitioning || !options.start_date_time || !options.maximum_end_date_time} onPress={() => {
              if (defaultRules) {
                changeMode("custom");
                form.setValue("harvest_control_rules", defaultRules, { shouldDirty: true, shouldValidate: true });
              } else changeMode("none");
              void goToScreen("settings");
            }}>{defaultRules ? "CONTINUE WITH DEFAULT HCR FOR ALL SPECIES" : "CONTINUE WITHOUT HARVEST CONTROL RULES"}</Button> : null}
          <TooltipTrigger delay={250} isDisabled={!blockedReason || transitioning || submitting}>
            <DisabledTooltipTarget label={actionLabel} isDisabled={actionDisabled}>{actionButton}</DisabledTooltipTarget>
            <Tooltip className={screen === "hcr" ? undefined : styles.laterStepTooltip}>{blockedReason}</Tooltip>
          </TooltipTrigger>
        </div>
      </footer>
    </form>
  </FormProvider>;
}
