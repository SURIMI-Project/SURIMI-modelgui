import usePrefersReducedMotion from "../../../../hooks/usePrefersReducedMotion";
import { readChartTheme, withAlpha } from "../../../../styles/chartTheme";
import {
  type ActiveElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  type LegendItem,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  type TooltipItem,
  type ScriptableContext,
} from "chart.js";
import { Line } from "react-chartjs-2";
import styles from "./OutputsTrendChart.module.css";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
);

type OutputsTrendChartProps = {
  labels?: string[];
  values?: (number | null)[];
  historicalLabels?: string[];
  historicalValues?: number[];
  simulatedHistoricalValues?: number[];
  futureLabels?: string[];
  futureValues?: number[];
  metricLabel: string;
  lineColor: string;
  series?: OutputsTrendChartSeries[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
  compact?: boolean;
  isRecorded?: boolean;
  statusMessage?: string;
  // First label index that lies in the future (after today). Draws the forecast
  // divider on recorded series, which have no historical/future split of their own.
  forecastStartIndex?: number;
};

export type OutputsTrendChartSeries = {
  label: string;
  color: string;
  boundColor?: string;
  boundOpacity?: number;
  values?: (number | null)[];
  historicalValues?: number[];
  simulatedHistoricalValues?: number[];
  futureValues?: number[];
  // Recorded band, one value per label (for example the lowest and highest record
  // in each year). When given it replaces the band estimated from the line.
  lower?: (number | null)[];
  upper?: (number | null)[];
  // Band computed the way the demo dashboard does (from how far the values sit from
  // a smoothed curve, plus the local slope), drawn around the unsmoothed values.
  estimatedBand?: boolean;
};


const smoothSeries = (values: number[]) => {
  if (values.length < 3) {
    return values;
  }

  const smoothPass = (input: number[], centerWeight: number) => {
    return input.map((value, index) => {
      const previousValue = input[index - 1] ?? value;
      const nextValue = input[index + 1] ?? value;

      return (
        previousValue * ((1 - centerWeight) / 2) +
        value * centerWeight +
        nextValue * ((1 - centerWeight) / 2)
      );
    });
  };

  return smoothPass(smoothPass(values, 0.68), 0.74);
};

const smoothBand = (values: number[]) => {
  if (values.length < 3) {
    return values;
  }

  const smoothPass = (input: number[], centerWeight: number) => {
    return input.map((value, index) => {
      const previousValue = input[index - 1] ?? value;
      const nextValue = input[index + 1] ?? value;

      return (
        previousValue * ((1 - centerWeight) / 2) +
        value * centerWeight +
        nextValue * ((1 - centerWeight) / 2)
      );
    });
  };

  return smoothPass(smoothPass(smoothPass(values, 0.56), 0.62), 0.68);
};

const mixWithWhite = (hexColor: string, ratio: number) => {
  const normalized = hexColor.replace("#", "");
  const expanded =
    normalized.length === 3
      ? normalized
          .split("")
          .map((part) => `${part}${part}`)
          .join("")
      : normalized;

  if (expanded.length !== 6) {
    return hexColor;
  }

  const red = Number.parseInt(expanded.slice(0, 2), 16);
  const green = Number.parseInt(expanded.slice(2, 4), 16);
  const blue = Number.parseInt(expanded.slice(4, 6), 16);

  const mixedRed = Math.round(red + (255 - red) * ratio);
  const mixedGreen = Math.round(green + (255 - green) * ratio);
  const mixedBlue = Math.round(blue + (255 - blue) * ratio);

  return `rgb(${mixedRed}, ${mixedGreen}, ${mixedBlue})`;
};


const computeBandValues = (
  rawValues: number[],
  displayValues: number[],
  valueRange: number,
) => {
  const rawBands = displayValues.map((_, index) => {
    const windowStart = Math.max(0, index - 2);
    const windowEnd = Math.min(displayValues.length - 1, index + 2);
    const windowValues = displayValues.slice(windowStart, windowEnd + 1);
    const windowResiduals = rawValues
      .slice(windowStart, windowEnd + 1)
      .map((rawValue, windowIndex) => {
        return Math.abs(rawValue - windowValues[windowIndex]);
      });
    const localSlope = windowValues.slice(1).map((windowValue, windowIndex) => {
      return Math.abs(windowValue - windowValues[windowIndex]);
    });
    const averageResidual =
      windowResiduals.reduce((sum, residual) => sum + residual, 0) /
      Math.max(windowResiduals.length, 1);
    const averageSlope =
      localSlope.reduce((sum, slope) => sum + slope, 0) /
      Math.max(localSlope.length, 1);

    return Math.max(
      valueRange * 0.06,
      averageResidual * 1.9 + averageSlope * 0.9,
    );
  });

  return smoothBand(rawBands);
};

const OutputsTrendChart = ({
  labels,
  values,
  historicalLabels,
  historicalValues,
  simulatedHistoricalValues,
  futureLabels,
  futureValues,
  metricLabel,
  lineColor,
  series,
  selectedIndex,
  onSelectIndex,
  compact = false,
  isRecorded = false,
  statusMessage,
  forecastStartIndex,
}: OutputsTrendChartProps) => {
  const chartTheme = readChartTheme();
  const reducedMotion = usePrefersReducedMotion();
  const hasSplitSeries =
    historicalLabels !== undefined &&
    historicalValues !== undefined &&
    futureLabels !== undefined &&
    futureValues !== undefined;

  const resolvedLabels = hasSplitSeries
    ? [...historicalLabels, ...futureLabels]
    : (labels ?? []);

  const resolvedSeries = (
    series?.length
      ? series
      : [
          {
            label: hasSplitSeries
              ? `Modelled ${metricLabel.toLowerCase()} line`
              : metricLabel,
            color: lineColor,
            values,
            historicalValues,
            simulatedHistoricalValues,
            futureValues,
          },
        ]
  )
    .map((entry) => ({
      label: entry.label,
      color: entry.color,
      boundColor: entry.boundColor ?? entry.color,
      boundOpacity: entry.boundOpacity,
      lower: entry.lower,
      upper: entry.upper,
      estimatedBand: entry.estimatedBand ?? false,
      rawValues: hasSplitSeries
        ? [...(entry.historicalValues ?? []), ...(entry.futureValues ?? [])]
        : (entry.values ?? []),
      historicalValues: entry.historicalValues ?? [],
      simulatedHistoricalValues:
        entry.simulatedHistoricalValues ?? entry.historicalValues ?? [],
    }))
    .map((entry) => ({
      ...entry,
      displayValues: isRecorded ? entry.rawValues : smoothSeries(entry.rawValues.map(value => value ?? NaN)),
    }));

  const resolvedValues = resolvedSeries.flatMap((entry) => entry.rawValues).filter((value): value is number => value !== null && Number.isFinite(value));

  const hasMultipleSeries = resolvedSeries.length > 1;

  const overallValueRange =
    resolvedValues.length > 1
      ? Math.max(...resolvedValues) - Math.min(...resolvedValues)
      : 1;

  const enrichedSeries = resolvedSeries.map((entry) => {
    const raw = entry.rawValues.map(value => value ?? NaN);
    const bandValues = entry.estimatedBand ? computeBandValues(raw, smoothSeries(raw), overallValueRange) : isRecorded ? [] : computeBandValues(
      entry.rawValues.map(value => value ?? NaN),
      entry.displayValues.map(value => value ?? NaN),
      overallValueRange,
    );
    return {
      ...entry,
      bandValues,
    };
  });

  const futureStartIndex = hasSplitSeries ? historicalLabels.length : (forecastStartIndex ?? -1);
  const simulationPointSeries = hasSplitSeries
    ? enrichedSeries.map((entry) => ({
        label: `__points__${entry.label}`,
        accentColor: entry.color,
        values: [
          ...entry.simulatedHistoricalValues,
          ...futureLabels.map(() => null),
        ],
      }))
    : [];
  const hasLegend = hasMultipleSeries;

  const eraSplitPlugin = {
    id: "eraSplit",
    beforeDatasetsDraw: (chart: ChartJS<"line">) => {
      if (futureStartIndex <= 0 || futureStartIndex >= resolvedLabels.length) {
        return;
      }

      const { ctx, chartArea, scales } = chart;
      const xScale = scales.x;
      const yScale = scales.y;

      if (!chartArea || !xScale || !yScale) {
        return;
      }

      const previousX = xScale.getPixelForValue(futureStartIndex - 1);
      const nextX = xScale.getPixelForValue(futureStartIndex);
      const dividerX = (previousX + nextX) / 2;

      ctx.save();
      const historicalGradient = ctx.createLinearGradient(
        chartArea.left,
        chartArea.top,
        dividerX,
        chartArea.top,
      );
      historicalGradient.addColorStop(0, withAlpha(chartTheme.muted ?? "", 0.16));
      historicalGradient.addColorStop(0.45, withAlpha(chartTheme.muted ?? "", 0.1));
      historicalGradient.addColorStop(1, withAlpha(chartTheme.muted ?? "", 0.04));
      ctx.fillStyle = historicalGradient;
      ctx.fillRect(
        chartArea.left,
        chartArea.top,
        dividerX - chartArea.left,
        chartArea.bottom - chartArea.top,
      );

      ctx.fillStyle = withAlpha(chartTheme.surface ?? "", 0.1);
      ctx.fillRect(
        chartArea.left,
        chartArea.top,
        dividerX - chartArea.left,
        chartArea.bottom - chartArea.top,
      );

      ctx.strokeStyle = withAlpha(chartTheme.muted ?? "", 0.48);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(dividerX, chartArea.top);
      ctx.lineTo(dividerX, chartArea.bottom);
      ctx.stroke();

      ctx.strokeStyle = withAlpha(chartTheme.muted ?? "", 0.22);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(chartArea.left, chartArea.top + 0.5);
      ctx.lineTo(dividerX, chartArea.top + 0.5);
      ctx.lineTo(dividerX, chartArea.bottom - 0.5);
      ctx.lineTo(chartArea.left, chartArea.bottom - 0.5);
      ctx.stroke();

      if (!hasSplitSeries) {
        ctx.fillStyle = chartTheme.muted ?? "";
        ctx.font = `${chartTheme.compactFontSize ?? 11}px ${chartTheme.fontFamily ?? "sans-serif"}`;
        ctx.textBaseline = "top";
        if (dividerX - chartArea.left > 48) { ctx.textAlign = "right"; ctx.fillText("Past", dividerX - 6, chartArea.top + 6); }
        if (chartArea.right - dividerX > 72) { ctx.textAlign = "left"; ctx.fillText("Forecast", dividerX + 6, chartArea.top + 6); }
      }

      ctx.restore();
    },
  };

  const data = {
    labels: resolvedLabels,
    datasets: [
      ...enrichedSeries.flatMap((entry) => {
        const fillColor = hasMultipleSeries
          ? entry.boundColor
          : mixWithWhite(entry.boundColor, 0.5);
        const fillOpacity =
          entry.boundOpacity ?? (hasMultipleSeries ? 0.42 : 0.28);
        const lowerBoundValues = entry.lower ?? entry.displayValues.map((value, index) => {
          return value === null ? null : value - (entry.bandValues[index] ?? overallValueRange * 0.06);
        });
        const upperBoundValues = entry.upper ?? entry.displayValues.map((value, index) => {
          return value === null ? null : value + (entry.bandValues[index] ?? overallValueRange * 0.06);
        });

        const lineDataset = {
          label: entry.label,
          data: entry.displayValues,
          borderColor: entry.color,
          borderWidth: hasSplitSeries ? 2.4 : 2.2,
          tension: isRecorded ? 0 : hasSplitSeries ? 0.2 : 0.4,
          pointRadius: (context: ScriptableContext<"line">) => {
            if (context.dataIndex === selectedIndex) {
              return compact
                ? hasSplitSeries
                  ? 4
                  : 4.5
                : hasSplitSeries
                  ? 5.2
                  : 5;
            }

            return compact
              ? hasSplitSeries || hasMultipleSeries
                ? 2.8
                : 2.2
              : hasSplitSeries || hasMultipleSeries
                ? 3.4
                : 2.8;
          },
          pointHoverRadius: compact ? 4.8 : 6,
          pointBackgroundColor: (context: ScriptableContext<"line">) => {
            return context.dataIndex === selectedIndex
              ? chartTheme.text
              : entry.color;
          },
          pointBorderColor: (context: ScriptableContext<"line">) => {
            return context.dataIndex === selectedIndex
              ? entry.color
              : chartTheme.text;
          },
          pointBorderWidth: (context: ScriptableContext<"line">) => {
            if (context.dataIndex === selectedIndex) {
              return 2.2;
            }

            return hasSplitSeries || hasMultipleSeries ? 1.2 : 1.6;
          },
          fill: !hasSplitSeries && !hasMultipleSeries && !entry.lower && !entry.estimatedBand,
          spanGaps: false,
          backgroundColor: (context: ScriptableContext<"line">) => {
            if (hasSplitSeries || hasMultipleSeries) {
              return "transparent";
            }

            const chart = context.chart;
            const { ctx, chartArea } = chart;
            if (!chartArea) {
              return withAlpha(entry.color, 0.2);
            }

            const gradient = ctx.createLinearGradient(
              0,
              chartArea.top,
              0,
              chartArea.bottom,
            );
            gradient.addColorStop(0, withAlpha(entry.color, 0.36));
            gradient.addColorStop(1, withAlpha(entry.color, 0.02));
            return gradient;
          },
          order: 2,
        };

        if ((!hasSplitSeries || isRecorded) && !(entry.lower && entry.upper) && !entry.estimatedBand) {
          return [lineDataset];
        }

        return [
          {
            label: `__bound__${entry.label} lower`,
            data: lowerBoundValues,
            borderColor: "transparent",
            backgroundColor: "transparent",
            pointRadius: 0,
            pointHoverRadius: 0,
            pointHitRadius: 0,
            borderWidth: 0,
            fill: false,
            spanGaps: false,
            order: -3,
          },
          {
            label: `__bound__${entry.label} upper`,
            data: upperBoundValues,
            borderColor: "transparent",
            backgroundColor: withAlpha(fillColor, fillOpacity),
            pointRadius: 0,
            pointHoverRadius: 0,
            pointHitRadius: 0,
            borderWidth: 0,
            fill: {
              target: "-1",
              above: withAlpha(fillColor, fillOpacity),
            } as const,
            spanGaps: false,
            order: -2,
          },
          lineDataset,
        ];
      }),
      ...simulationPointSeries.map((entry) => ({
        label: entry.label,
        data: entry.values,
        borderColor: "transparent",
        backgroundColor: chartTheme.simulation,
        pointBackgroundColor: chartTheme.simulation,
        pointBorderColor: entry.accentColor,
        pointBorderWidth: compact ? 1.8 : 2.2,
        pointRadius: compact ? 3.6 : hasMultipleSeries ? 4.2 : 4.8,
        pointHoverRadius: compact ? 4 : hasMultipleSeries ? 4.8 : 5.4,
        pointStyle: "circle" as const,
        pointHitRadius: compact ? 4 : 6,
        showLine: false,
        fill: false,
        spanGaps: false,
        order: 3,
      })),
    ],
  };

  const chartOptions = {
    responsive: true,
            font: { family: chartTheme.fontFamily, size: chartTheme.fontSize },
    maintainAspectRatio: false,
    animation: {
      duration: reducedMotion ? 0 : chartTheme.duration,
      easing: "easeOutQuart" as const,
    },
    interaction: {
      intersect: false,
      mode: "index" as const,
    },
    onClick: (_event: unknown, elements: ActiveElement[]) => {
      const element = elements[0];
      if (!element) {
        return;
      }

      onSelectIndex(element.index);
    },
    plugins: {
      legend: {
        display: hasLegend,
        onClick: (
          _event: unknown,
          legendItem: LegendItem,
          legend: { chart: ChartJS<"line"> },
        ) => {
          const chart = legend.chart;
          const datasetIndex = legendItem.datasetIndex;

          if (datasetIndex === undefined) {
            return;
          }

          const clickedDataset = chart.data.datasets[datasetIndex];
          const datasetLabel = clickedDataset?.label ?? "";
          const nextVisibility = !chart.isDatasetVisible(datasetIndex);

          chart.data.datasets.forEach(
            (dataset: { label?: string | undefined }, index: number) => {
              const label = dataset.label ?? "";
              const isMatchingBound =
                label === `__bound__${datasetLabel} lower` ||
                label === `__bound__${datasetLabel} upper`;
              const isMatchingPoints = label === `__points__${datasetLabel}`;

              if (
                index === datasetIndex ||
                isMatchingBound ||
                isMatchingPoints
              ) {
                chart.setDatasetVisibility(index, nextVisibility);
              }
            },
          );

          chart.update();
        },
        labels: {
          color: chartTheme.muted,
          boxWidth: 10,
          boxHeight: 10,
          usePointStyle: true,
          padding: chartTheme.spacing,
          generateLabels: (chart: ChartJS) => {
            return chart.data.datasets.flatMap(
              (
                dataset: {
                  label?: string | undefined;
                  showLine?: boolean | undefined;
                  pointBackgroundColor?: unknown;
                  pointBorderColor?: unknown;
                  borderColor?: unknown;
                  backgroundColor?: unknown;
                },
                datasetIndex: number,
              ) => {
                const label = dataset.label ?? "";
                if (
                  label.startsWith("__bound__") ||
                  label.startsWith("__points__")
                ) {
                  return [];
                }

                const color =
                  (typeof dataset.backgroundColor === "string" &&
                    dataset.backgroundColor) ||
                  (typeof dataset.pointBackgroundColor === "string" &&
                    dataset.pointBackgroundColor) ||
                  (typeof dataset.borderColor === "string" &&
                    dataset.borderColor) ||
                  lineColor;
                const strokeColor =
                  (typeof dataset.pointBorderColor === "string" &&
                    dataset.pointBorderColor) ||
                  (typeof dataset.borderColor === "string" &&
                    dataset.borderColor) ||
                  color;

                return [
                  {
                    text: label,
                    datasetIndex,
                    hidden: !chart.isDatasetVisible(datasetIndex),
                    fillStyle: color,
                    strokeStyle: strokeColor,
                    fontColor: chartTheme.muted,
                    lineWidth: 3,
                    pointStyle: "line" as const,
                  },
                ];
              },
            );
          },
          filter: (legendItem: LegendItem) => {
            return !legendItem.text.startsWith("__bound__");
          },
        },
      },
      tooltip: {
        backgroundColor: chartTheme.surface,
        borderColor: chartTheme.grid,
        borderWidth: 1,
        padding: chartTheme.spacing,
        displayColors: hasMultipleSeries,
        filter: (tooltipItem: TooltipItem<"line">) => {
          return !tooltipItem.dataset.label?.startsWith("__bound__");
        },
      },
    },
    scales: {
      x: {
        ticks: {
          color: chartTheme.muted,
          autoSkip: true,
          maxRotation: 0,
          maxTicksLimit: hasSplitSeries ? 8 : 10,
          font: {
            size: compact ? chartTheme.compactFontSize : chartTheme.fontSize,
          },
        },
        grid: {
          color: chartTheme.grid,
        },
      },
      y: {
        ticks: {
          color: chartTheme.muted,
          font: {
            size: compact ? chartTheme.compactFontSize : chartTheme.fontSize,
          },
        },
        grid: {
          color: chartTheme.grid,
        },
      },
    },
  };

  (
    chartOptions.plugins as typeof chartOptions.plugins & {
      dragData?: boolean;
    }
  ).dragData = false;

  if (statusMessage || !resolvedValues.length) return <div className={[styles.chartWrap, compact ? styles.chartWrapCompact : ""].filter(Boolean).join(" ")}><p role="status">{statusMessage ?? "No values are available for this selection."}</p></div>;

  return (
    <div
      className={[styles.chartWrap, compact ? styles.chartWrapCompact : ""]
        .filter(Boolean)
        .join(" ")}
    >
      <Line
        data={data}
        plugins={futureStartIndex > 0 ? [eraSplitPlugin] : []}
        options={chartOptions}
      />
    </div>
  );
};

export default OutputsTrendChart;
