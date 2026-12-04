import { FiAlertCircle } from "react-icons/fi";
import CreateSimulationModal from "./CreateSimulationModal";
import type { CreateSimulationModalProps } from "./types";
import { AppError } from "../../network/errors/appError";
import { useExperimentOptions } from "../../serverState/scenarios/useExperimentOptions";
import { useInitialHcrData } from "../../serverState/scenarios/useInitialHcrData";
import { withInitialHcrData } from "./flows/northwestern/initialRules";
import { useCreateExperiment } from "../../serverState/experiments/useCreateExperiment";
import Button from "../../components/ui/Button/Button";
import ScenarioSimulationFlow from "./flows/ScenarioSimulationFlow";
import styles from "./CreateSimulationModal.module.css";

type Props = CreateSimulationModalProps & { scenarioName: string; caseLabel: string };

export default function ScenarioCreateSimulationModal({ scenarioName, caseLabel, isOpen, onClose, onComplete }: Props) {
  const options = useExperimentOptions(scenarioName, isOpen);
  const hasOptionDefaults = options.data?.species.some(species => species.hcr_eligible
    && species.default_biomass_limit_kg !== null && species.default_biomass_base_kg !== null && species.default_f_max !== null) ?? false;
  const needsInitialHcr = scenarioName === "northwestern_med" && !hasOptionDefaults;
  const initialHcr = useInitialHcrData(scenarioName, isOpen && !options.isError && Boolean(options.data) && needsInitialHcr);
  const setupError = options.error ?? (needsInitialHcr ? initialHcr.error : null);
  const setupFetching = options.isFetching || (needsInitialHcr && initialHcr.isFetching);
  // A failed required request blocks setup, even if the query retains older data.
  const setupOptions = !setupError && options.data && (needsInitialHcr
    ? initialHcr.data && withInitialHcrData(options.data, initialHcr.data)
    : options.data);
  const status = setupError instanceof AppError ? setupError.status : undefined;
  const serverError = status !== undefined && status >= 500;
  const connectionError = setupError instanceof AppError && setupError.kind === "network";
  const errorTitle = serverError ? `Server error (HTTP ${status})`
    : connectionError ? "Connection error" : "Could not load simulation setup";
  const errorMessage = serverError
    ? "The simulation service is temporarily unavailable. Required setup data could not be loaded. Please try again later."
    : connectionError ? "Could not connect to the simulation service. Check your connection and try again."
    : "Required setup data could not be loaded. Please try again.";
  const create = useCreateExperiment(scenarioName);
  return <CreateSimulationModal isOpen={isOpen} onClose={onClose} isSubmitting={create.isPending} title={`${caseLabel} · Set up scenario`}>
    {setupOptions ? <ScenarioSimulationFlow caseLabel={caseLabel} options={setupOptions} onClose={onClose}
      onCreate={payload => create.mutateAsync(payload)} onComplete={experiment => { onComplete?.(experiment); onClose(); }} />
      : <div className={styles.root}>
        <div className={styles.setupState} aria-busy={setupFetching}>
          <div className={styles.setupStateContent} role={setupError ? "alert" : "status"}>
            {setupError ? <>
              <FiAlertCircle className={styles.setupErrorIcon} aria-hidden="true" />
              <h2>{errorTitle}</h2>
              <p>{errorMessage}</p>
            </> : <>
              <h2>Loading simulation setup…</h2>
              <p>{options.data && needsInitialHcr ? "Loading default harvest control values…" : "Loading simulation options…"}</p>
            </>}
          </div>
        </div>
        <footer className={styles.footer}>
          <Button variant="primary-outlined" onPress={onClose}>CLOSE</Button>
          {setupError ? <Button isDisabled={setupFetching} isPending={setupFetching} onPress={() => {
            if (options.isError) void options.refetch();
            if (needsInitialHcr && initialHcr.isError) void initialHcr.refetch();
          }}>{setupFetching ? "RETRYING…" : "TRY AGAIN"}</Button> : null}
        </footer>
      </div>}
  </CreateSimulationModal>;
}
