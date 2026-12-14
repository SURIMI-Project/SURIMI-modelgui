import type { Plugin } from "chart.js";
import type { GraphPoint } from "./types";
import { formatHcrValue as format, roundHcr } from "./format";

// The chart uses tonnes; form values and the API continue to use kilograms.
export function createTacHoverPlugin(theme: { text: string; surface: string; border: string; primary: string; font: string }): Plugin<"line"> & { setDragging: (value: boolean) => void } {
  let hover: GraphPoint | null = null;
  let dragging = false;
  return {
    id: "hcrTacHover",
    setDragging(value) { dragging = value; hover = null; },
    afterEvent(chart, args) {
      const previous = hover;
      hover = null;
      const { x, y, type } = args.event;
      const points = chart.data.datasets[0]?.data as GraphPoint[] | undefined;
      if (!dragging && type !== "mouseout" && x != null && y != null && points?.length === 4) {
        const pixels = points.map(point => ({ x: chart.scales.x.getPixelForValue(point.x), y: chart.scales.y.getPixelForValue(point.y) }));
        let closest: { distance: number; point: GraphPoint } | undefined;
        // Project onto each straight segment in screen coordinates. This keeps
        // hover equally easy on horizontal and steep parts of the curve.
        for (let index = 0; index < pixels.length - 1; index++) {
          const start = pixels[index];
          const end = pixels[index + 1];
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          // A switch jumps immediately above the limit; intermediate F values
          // on its vertical drawing segment are not part of the rule.
          if (dx === 0 && dy !== 0) continue;
          const lengthSquared = dx * dx + dy * dy;
          const ratio = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - start.x) * dx + (y - start.y) * dy) / lengthSquared));
          const distance = Math.hypot(x - start.x - ratio * dx, y - start.y - ratio * dy);
          if (!closest || distance < closest.distance) closest = { distance, point: {
            x: points[index].x + ratio * (points[index + 1].x - points[index].x),
            y: points[index].y + ratio * (points[index + 1].y - points[index].y),
          } };
        }
        const handle = [1, 2].find(index => Math.hypot(x - pixels[index].x, y - pixels[index].y) <= 13);
        if (handle !== undefined) hover = { ...points[handle] };
        else if (closest && closest.distance <= (previous ? 18 : 12)) hover = closest.point;
      }
      if (previous || hover) args.changed = true;
    },
    afterDraw(chart) {
      if (!hover || dragging) return;
      const { ctx, width, height } = chart;
      const pointX = chart.scales.x.getPixelForValue(hover.x);
      const pointY = chart.scales.y.getPixelForValue(hover.y);
      // Multiply the shown (rounded) values so the formula line adds up.
      const biomass = roundHcr(hover.x);
      const mortality = roundHcr(hover.y);
      const lines = [
        `Biomass: ${format(biomass)} tonnes`,
        `Fishing mortality: ${format(mortality)} per year`,
        `TAC = ${format(biomass)} t × ${format(mortality)} per year`,
        `Total allowable catch: ${format(biomass * mortality)} t/year`,
      ];
      ctx.save();
      ctx.font = `500 14px ${theme.font}`;
      const padding = 14;
      const lineHeight = 24;
      const textWidth = lines.reduce((maximum, line, index) => {
        ctx.font = `${index === lines.length - 1 ? 600 : 500} 14px ${theme.font}`;
        return Math.max(maximum, ctx.measureText(line).width);
      }, 0);
      const boxWidth = Math.min(width - 8, 380, Math.ceil(textWidth) + padding * 2);
      const boxHeight = lines.length * lineHeight + padding * 2;
      const gap = 36;
      const above = pointY - boxHeight - gap >= 4;
      const boxX = Math.max(4, Math.min(pointX - boxWidth / 2, width - boxWidth - 4));
      const boxY = above ? pointY - boxHeight - gap : Math.min(pointY + gap, height - boxHeight - 4);
      const anchorX = Math.max(boxX + 12, Math.min(pointX, boxX + boxWidth - 12));
      const anchorY = above ? boxY + boxHeight : boxY;
      const tipY = pointY + (above ? -14 : 14);
      const direction = above ? 1 : -1;
      ctx.strokeStyle = theme.text;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(anchorX, anchorY);
      ctx.lineTo(pointX, tipY);
      ctx.moveTo(pointX - 4, tipY - direction * 6);
      ctx.lineTo(pointX, tipY);
      ctx.lineTo(pointX + 4, tipY - direction * 6);
      ctx.stroke();
      ctx.fillStyle = theme.surface;
      ctx.strokeStyle = theme.border;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme.text;
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      lines.forEach((line, index) => {
        ctx.font = `${index === lines.length - 1 ? 600 : 500} 14px ${theme.font}`;
        ctx.fillText(line, boxX + padding, boxY + padding + index * lineHeight, boxWidth - padding * 2);
      });
      ctx.restore();
    },
  };
}
