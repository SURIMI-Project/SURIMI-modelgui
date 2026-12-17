// Ports in the MARKET model outputs (`market_code`, UN/LOCODE). The output files carry
// codes only, so their positions are kept here.
// Sources (2026-12-16): "unlocode" = the coordinates in the UN/LOCODE code list
// (datasets/un-locode mirror, minute precision); "osm" = the town found by name in
// OpenStreetMap Nominatim, for codes whose UN/LOCODE entry has no coordinates.
// ESQAJ is in the outputs but not in UN/LOCODE, so it has no position.
// Two-letter codes (ES, FR, EU) are national or regional totals, not ports.
export type MarketPort = { name: string; latitude: number; longitude: number; source: "unlocode" | "osm" };

export const marketPorts: Record<string, MarketPort> = {
  ESALC: { name: "Alicante", latitude: 38.3436, longitude: -0.4882, source: "osm" },
  ESAQA: { name: "Altea", latitude: 38.5833, longitude: -0.05, source: "unlocode" },
  ESARN: { name: "Arenys de Mar", latitude: 41.5797, longitude: 2.5492, source: "osm" },
  ESBCN: { name: "Barcelona", latitude: 41.3826, longitude: 2.1771, source: "osm" },
  ESBLA: { name: "Blanes", latitude: 41.6756, longitude: 2.7932, source: "osm" },
  ESBNI: { name: "Benicarló", latitude: 40.4167, longitude: 0.4333, source: "unlocode" },
  ESBRX: { name: "Burriana", latitude: 39.8877, longitude: -0.0846, source: "osm" },
  ESCAR: { name: "Cartagena", latitude: 37.6, longitude: -0.9833, source: "unlocode" },
  ESCAS: { name: "Castellón de la Plana", latitude: 39.9833, longitude: -0.0333, source: "unlocode" },
  ESCBL: { name: "Cambrils", latitude: 41.0667, longitude: 1.0667, source: "unlocode" },
  ESCDK: { name: "Las Casas de Alcanar", latitude: 40.55, longitude: 0.5333, source: "unlocode" },
  ESCLP: { name: "Calpe", latitude: 38.6333, longitude: 0.0667, source: "unlocode" },
  ESDNA: { name: "Denia", latitude: 38.8408, longitude: 0.1061, source: "osm" },
  ESERA: { name: "Cullera", latitude: 39.1667, longitude: -0.25, source: "unlocode" },
  ESGAN: { name: "Gandía", latitude: 38.9667, longitude: -0.1833, source: "unlocode" },
  ESGLE: { name: "La Escala (L'Escala)", latitude: 42.1167, longitude: 3.1333, source: "unlocode" },
  ESJAV: { name: "Jávea", latitude: 38.7833, longitude: 0.1667, source: "unlocode" },
  ESKLL: { name: "La Ametlla de Mar", latitude: 40.9, longitude: 0.8, source: "unlocode" },
  ESLAA: { name: "La Ampolla", latitude: 40.8, longitude: 0.7167, source: "unlocode" },
  ESLLC: { name: "Llansa", latitude: 42.3667, longitude: 3.1667, source: "unlocode" },
  ESPAL: { name: "Palamós", latitude: 41.85, longitude: 3.1333, source: "unlocode" },
  ESPNL: { name: "Peñiscola", latitude: 40.35, longitude: 0.4, source: "unlocode" },
  ESROS: { name: "Rosas", latitude: 42.2632, longitude: 3.1755, source: "osm" },
  ESSAG: { name: "Sagunto", latitude: 39.6833, longitude: -0.2667, source: "unlocode" },
  ESSCR: { name: "San Carlos de la Rápita", latitude: 40.6167, longitude: 0.6, source: "unlocode" },
  ESSFU: { name: "Sant Feliu de Guixols", latitude: 41.7833, longitude: 3.0333, source: "unlocode" },
  ESSPO: { name: "Santa Pola", latitude: 38.1924, longitude: -0.5555, source: "osm" },
  ESSPP: { name: "San Pedro del Pinatar", latitude: 37.8315, longitude: -0.7855, source: "osm" },
  ESTAR: { name: "Tarragona", latitude: 41.1172, longitude: 1.2546, source: "osm" },
  ESTOR: { name: "Torrevieja", latitude: 37.9775, longitude: -0.6828, source: "osm" },
  ESTRR: { name: "Torredembarra", latitude: 41.15, longitude: 1.4, source: "unlocode" },
  ESVJY: { name: "Villajoyosa", latitude: 38.5, longitude: -0.2333, source: "unlocode" },
  ESVLC: { name: "Valencia", latitude: 39.4697, longitude: -0.3763, source: "osm" },
  ESVLG: { name: "Villanueva y Geltrú (Vilanova i la Geltrú)", latitude: 41.2167, longitude: 1.7333, source: "unlocode" },
  ESVZR: { name: "Vinaroz", latitude: 40.4704, longitude: 0.4746, source: "osm" },
};

// ES and FR hold far more than their ports together (sample run: about 10,000 t for ES
// against about 2,000 t for all ES ports), so they are national markets, not port sums.
const totals: Record<string, string> = { ES: "Spain · national market", FR: "France · national market", EU: "European Union market" };
export const isMarketTotal = (code: string) => code.length === 2;
export const marketLabel = (code: string) => marketPorts[code]?.name ?? totals[code] ?? code;
