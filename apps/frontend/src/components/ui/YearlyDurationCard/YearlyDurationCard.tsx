import { FiCheck } from "react-icons/fi";
import { Radio } from "../RadioGroup/RadioGroup";
import Tooltip, { TooltipTrigger, DisabledTooltipTarget } from "../Tooltip/Tooltip";
import styles from "./YearlyDurationCard.module.css";

// One run end year as a radio card: the year, then e.g. "12 years from 2013".
type Props = { year: number; isDisabled?: boolean; description?: string; unavailableReason?: string };

export default function YearlyDurationCard({ year, isDisabled = false, description, unavailableReason }: Props) {
  const card = <Radio value={String(year)} isDisabled={isDisabled} className={styles.card}>
    <span className={styles.indicator} aria-hidden="true"><FiCheck /></span>
    <span className={styles.title}><span className={styles.unit}>Until</span><span className={styles.number}>{year}</span></span>
    {description ? <span className={styles.description}>{description}</span> : null}
    {unavailableReason ? <span className={styles.unavailable}>Not supported by contract</span> : null}
  </Radio>;
  return isDisabled && unavailableReason ? <TooltipTrigger delay={250}>
    <DisabledTooltipTarget label={`Until ${year} — not supported by contract`}>
      {card}
    </DisabledTooltipTarget>
    <Tooltip>{unavailableReason}</Tooltip>
  </TooltipTrigger> : card;
}
