import Button from "../../../../components/ui/Button/Button";
import type { ReactNode } from "react";
import type { HeatPoint } from "../../types";
import HeatMap from "../HeatMap/HeatMap";
import MapLegend from "../MapLegend/MapLegend";
import styles from "./OutputsMapPanel.module.css";

type OutputsMapPanelProps = {
  title: string;
  subtitle: string;
  kicker?: string;
  speciesCode: string;
  year: number;
  points: HeatPoint[];
  metricLabel: string;
  bounds: [number, number, number, number];
  valueDomain: {
    min: number;
    max: number;
  };
  headerCenter?: ReactNode;
  // Another map layer (e.g. ports) shown instead of the heat map, with its own legend.
  content?: ReactNode;
  legend?: ReactNode;
  className?: string;
  mapClassName?: string;
  compact?: boolean;
  isLoading?: boolean;
  error?: string;
  onRetry?: () => void;
};

const OutputsMapPanel = ({
  title,
  subtitle,
  kicker,
  speciesCode,
  year,
  points,
  metricLabel,
  bounds,
  valueDomain,
  headerCenter,
  content,
  legend,
  className,
  mapClassName,
  compact = false,
  isLoading = false,
  error,
  onRetry,
}: OutputsMapPanelProps) => {
  return (
    <section
      className={[
        styles.panel,
        compact ? styles.panelCompact : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {!compact ? (
        <div
          className={[
            styles.header,
            headerCenter ? styles.headerWithCenter : styles.headerWithoutCenter,
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <div className={styles.headerCopy}>
            <p className={styles.kicker}>{kicker ?? `${speciesCode} · ${year}`}</p>
            {title ? <h2 className={styles.title}>{title}</h2> : null}
            {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
          </div>

          {headerCenter ? (
            <div className={styles.headerCenter}>{headerCenter}</div>
          ) : null}

          <div className={styles.headerLegend}>
            {legend ?? <MapLegend
              metricLabel={metricLabel}
              min={valueDomain.min}
              max={valueDomain.max}
              formatValue={value => value.toLocaleString("en", { maximumSignificantDigits: 4 })}
            />}
          </div>
        </div>
      ) : null}

      {content ?? (isLoading || error ? <div className={mapClassName} role={error ? "alert" : "status"}><p className={styles.subtitle}>{error ?? "Reading spatial output…"}</p>{error && onRetry ? <Button variant="primary-outlined" size="sm" onPress={onRetry}>TRY AGAIN</Button> : null}</div> : <HeatMap
        className={mapClassName}
        points={points}
        metricLabel={metricLabel}
        bounds={bounds}
        valueDomain={valueDomain}
      />)}
    </section>
  );
};

export default OutputsMapPanel;
