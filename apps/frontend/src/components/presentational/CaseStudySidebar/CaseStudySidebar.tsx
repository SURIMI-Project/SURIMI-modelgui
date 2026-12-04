import Button from "../../ui/Button/Button";
import type { SimulationCaseId } from "../../../data/simulationCases";
import styles from "./CaseStudySidebar.module.css";

const cases = [
  { id: "northwestern-mediterranean", name: "Northwestern Mediterranean", detail: "GSA 06 · 07", image: "northwest-icon.png" },
  { id: "aegean-sea", name: "Aegean Sea", detail: "GSA 22 · 23", image: "agean-icon.png" },
  { id: "anchovy-bay", name: "Anchovy Bay", detail: "Educational case study", image: "anchoby-bay-icon.png" },
] as const;

type Props = {
  selectedCase: SimulationCaseId | null;
  onSelect: (caseId: SimulationCaseId) => void;
};

export default function CaseStudySidebar({ selectedCase, onSelect }: Props) {
  return <aside className={styles.sidebar} aria-label="Case studies">
    <header className={styles.header}>
      <h2>Case studies</h2>
    </header>

    <ul className={styles.list}>
      {cases.map(({ id, name, detail, image }) => <li key={id}>
        <Button className={styles.case} variant="ghost" data-featured={selectedCase === id || undefined}
          aria-label={name} aria-pressed={selectedCase === id}
          aria-description={selectedCase === id ? "Select again to show all case studies." : `Filter runs by ${name}.`}
          onPress={() => onSelect(id)}>
          <img className={styles.image} src={`/images/case-icons/${image}`} alt="" width={64} height={64} />
          <span className={styles.identity}><span className={styles.name}>{name}</span><span className={styles.detail}>{detail}</span></span>
        </Button>
      </li>)}
    </ul>

  </aside>;
}
