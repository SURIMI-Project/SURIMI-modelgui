import { useEffect, useEffectEvent, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import { readChartTheme } from "../../../../styles/chartTheme";
import styles from "./PortsLayer.module.css";

export type PortMarker = { code: string; label: string; latitude: number; longitude: number; value: number | null };
type Props = {
  ports: PortMarker[];
  // Selected port (clicked here or in the ranking) and port hovered in the ranking.
  selected?: string;
  highlighted?: string;
  onSelect: (code: string | undefined) => void;
  onHover: (code: string | undefined) => void;
  valueLabel: (value: number | null) => string;
};

const SOURCE = "surimi-ports";
const LAYER = "surimi-ports-circles";
const style: maplibregl.StyleSpecification = {
  version: 8,
  sources: { osm: { type: "raster", tileSize: 256, attribution: "© OpenStreetMap contributors",
    tiles: ["a", "b", "c"].map(host => `https://${host}.tile.openstreetmap.org/{z}/{x}/{y}.png`) } },
  layers: [{ id: "osm", source: "osm", type: "raster" }],
};
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Circle area follows sales (square root of the share of the largest port), so a port
// with four times the sales has twice the radius. Ports without sales stay small rings.
function features(ports: PortMarker[], selected?: string, highlighted?: string): FeatureCollection<Point> {
  const max = Math.max(...ports.map(port => port.value ?? 0), 0);
  return { type: "FeatureCollection", features: ports.map(port => ({
    type: "Feature", geometry: { type: "Point", coordinates: [port.longitude, port.latitude] },
    properties: { code: port.code, radius: 3 + (max > 0 && port.value ? Math.sqrt(port.value / max) * 11 : 0),
      empty: !port.value, selected: port.code === selected, highlighted: port.code === highlighted,
      // Selected, then hovered, ports draw above their neighbours.
      order: port.code === selected ? 2 : port.code === highlighted ? 1 : 0 },
  })) };
}

export default function PortsMap({ ports, selected, highlighted, onSelect, onHover, valueLabel }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; port: PortMarker } | null>(null);
  const [pin, setPin] = useState<{ x: number; y: number } | null>(null);
  const fitted = useRef("");
  const select = useEffectEvent((code: string | undefined) => onSelect(code));
  const hoverPort = useEffectEvent((code: string | undefined) => onHover(code));
  const fit = useEffectEvent(() => {
    const instance = map.current;
    const key = ports.map(port => port.code).join();
    if (!instance || !ports.length || fitted.current === key || instance.getContainer().clientHeight < 50) return;
    const bounds = new maplibregl.LngLatBounds();
    ports.forEach(port => bounds.extend([port.longitude, port.latitude]));
    instance.fitBounds(bounds, { padding: 48, maxZoom: 8, duration: 0 });
    fitted.current = key;
  });
  const portFor = useEffectEvent((code: string | undefined) => ports.find(port => port.code === code));
  // Screen position of the selected port's label; follows pans and zooms.
  const placePin = useEffectEvent(() => {
    const port = portFor(selected);
    const instance = map.current;
    if (!port || !instance) { setPin(null); return; }
    const point = instance.project([port.longitude, port.latitude]);
    setPin({ x: point.x, y: point.y });
  });

  useEffect(() => {
    if (!container.current) return;
    const theme = readChartTheme();
    const accent = theme.comparison ?? "#ffb340";
    const instance = new maplibregl.Map({ container: container.current, style, attributionControl: { compact: true }, center: [1, 40], zoom: 5 });
    map.current = instance;
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    instance.on("load", () => {
      instance.addSource(SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      instance.addLayer({ id: LAYER, type: "circle", source: SOURCE, layout: { "circle-sort-key": ["get", "order"] }, paint: {
        "circle-radius": ["case", ["get", "selected"], ["+", ["get", "radius"], 3], ["get", "highlighted"], ["+", ["get", "radius"], 2], ["get", "radius"]],
        "circle-color": ["case", ["get", "selected"], accent, theme.series ?? "#5ac8fa"],
        "circle-opacity": ["case", ["get", "selected"], 0.9, ["get", "empty"], 0, 0.6],
        "circle-stroke-color": ["case", ["any", ["get", "selected"], ["get", "highlighted"]], theme.text ?? "#fff", theme.series ?? "#5ac8fa"],
        "circle-stroke-width": ["case", ["get", "selected"], 3, ["get", "highlighted"], 2.5, 1.5],
      } });
      // A click on a port selects it; a click on open water clears the selection.
      instance.on("click", event => {
        const code = instance.queryRenderedFeatures(event.point, { layers: [LAYER] })[0]?.properties?.code;
        select(code ? String(code) : undefined);
      });
      instance.on("mousemove", LAYER, event => {
        instance.getCanvas().style.cursor = "pointer";
        const port = portFor(String(event.features?.[0]?.properties?.code ?? ""));
        setHover(port ? { x: event.point.x, y: event.point.y, port } : null);
        hoverPort(port?.code);
      });
      instance.on("mouseleave", LAYER, () => { instance.getCanvas().style.cursor = ""; setHover(null); hoverPort(undefined); });
      instance.on("move", () => placePin());
      setReady(true);
    });
    // The container can start at zero height; refit once it has a real size.
    const observer = new ResizeObserver(() => { instance.resize(); fit(); placePin(); });
    observer.observe(container.current);
    return () => { observer.disconnect(); instance.remove(); map.current = null; setReady(false); };
  }, []);

  useEffect(() => {
    const source = map.current?.getSource(SOURCE) as maplibregl.GeoJSONSource | undefined;
    if (ready && source) source.setData(features(ports, selected, highlighted));
  }, [ready, ports, selected, highlighted]);

  // Fit to the ports once per set of ports (and once the map has a size), not on
  // every selection, so a user's own pan and zoom stay put.
  const extentKey = ports.map(port => port.code).join();
  useEffect(() => { fitted.current = ""; fit(); }, [ready, extentKey]);

  // A port chosen in the ranking is brought into view if it is off screen.
  const selectedPort = ports.find(port => port.code === selected);
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || !selectedPort) return;
    const position: [number, number] = [selectedPort.longitude, selectedPort.latitude];
    if (!instance.getBounds().contains(position)) instance.easeTo({ center: position, duration: reducedMotion() ? 0 : 600 });
  }, [ready, selectedPort]);
  useEffect(() => { placePin(); }, [ready, selected, ports]);

  return <div className={styles.mapWrap}>
    <div ref={container} className={styles.mapCanvas} role="img" aria-label="Map of ports with sales for the selected species" />
    {pin && selectedPort && hover?.port.code !== selected ? <div className={`${styles.tooltip} ${styles.pin}`} style={{ left: pin.x, top: pin.y }} aria-hidden="true">
      <strong>{selectedPort.label}</strong><span>{valueLabel(selectedPort.value)}</span>
    </div> : null}
    {hover ? <div className={styles.tooltip} style={{ left: hover.x, top: hover.y }}>
      <strong>{hover.port.label}</strong><span>{valueLabel(hover.port.value)}</span><small>{hover.port.code === selected ? "Selected" : "Click to select"}</small>
    </div> : null}
  </div>;
}
