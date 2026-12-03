// In-app navigation: place search (Photon / OpenStreetMap) and bike routing with turn-by-turn steps (OSRM).
// Both are free public services meant for light use; for production traffic use a hosted provider.
import { formatDistance, Key, Lang, translate } from "./i18n";

export interface Place { name: string; detail: string; lat: number; lng: number }
export interface LatLng { lat: number; lng: number }

export interface Step {
  type: string;
  modifier: string;
  exit?: number;
  road: string;
  distance: number; // metres of this step
  location: LatLng; // where the manoeuvre happens
}

export interface Route {
  coords: [number, number][]; // [lat, lng]
  distance: number; // metres
  duration: number; // seconds (OSRM bike profile)
  steps: Step[];
}

const UA = { "User-Agent": "SUMER-mobility-app/1.0" };

export async function searchPlaces(query: string, near: LatLng | null): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const bias = near ?? { lat: 33.312, lng: 44.37 }; // Baghdad
  const url = "https://photon.komoot.io/api/?limit=8&q=" + encodeURIComponent(q) + "&lat=" + bias.lat + "&lon=" + bias.lng;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error("search_failed");
  const data = await res.json();
  return (data.features || []).map((f: any) => {
    const p = f.properties || {};
    const detail = [p.street, p.district, p.city, p.country].filter(Boolean).join("، ");
    return { name: p.name || p.street || detail, detail, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
  });
}

export async function getRoute(from: LatLng, to: LatLng): Promise<Route> {
  const path = from.lng + "," + from.lat + ";" + to.lng + "," + to.lat + "?overview=full&geometries=geojson&steps=true";
  // Bike profile first; the general OSRM demo server is the fallback.
  let data: any = null;
  for (const base of ["https://routing.openstreetmap.de/routed-bike/route/v1/driving/", "https://router.project-osrm.org/route/v1/driving/"]) {
    try {
      const res = await fetch(base + path, { headers: UA });
      if (res.ok) {
        data = await res.json();
        if (data.code === "Ok") break;
      }
    } catch {
      /* try the next server */
    }
  }
  if (!data) throw new Error("route_failed");
  const r = data.routes && data.routes[0];
  if (!r) throw new Error("no_route");
  const steps: Step[] = [];
  for (const leg of r.legs) {
    for (const s of leg.steps) {
      steps.push({
        type: s.maneuver.type,
        modifier: s.maneuver.modifier || "",
        exit: s.maneuver.exit,
        road: s.name || "",
        distance: s.distance,
        location: { lat: s.maneuver.location[1], lng: s.maneuver.location[0] },
      });
    }
  }
  return {
    coords: r.geometry.coordinates.map((c: number[]) => [c[1], c[0]] as [number, number]),
    distance: r.distance,
    duration: r.duration,
    steps,
  };
}

/** Human instruction for a step, e.g. "انعطف يمينًا على شارع 14 رمضان". */
export function instruction(step: Step, lang: Lang): string {
  let key: Key;
  if (step.type === "arrive") key = "arrive";
  else if (step.type === "depart") key = "depart";
  else if (step.type === "roundabout" || step.type === "rotary") {
    return translate(lang, "roundabout", { n: step.exit ?? 1 });
  } else {
    key = ({
      left: "turn_left", right: "turn_right", "slight left": "slight_left", "slight right": "slight_right",
      "sharp left": "sharp_left", "sharp right": "sharp_right", uturn: "uturn", straight: "straight",
    } as Record<string, Key>)[step.modifier] ?? "straight";
  }
  const base = translate(lang, key);
  return step.road && step.type !== "arrive" ? translate(lang, "onto", { step: base, road: step.road }) : base;
}

/** Arrow glyph for the manoeuvre banner. */
export function arrow(step: Step): string {
  if (step.type === "arrive") return "◎";
  if (step.type === "roundabout" || step.type === "rotary") return "↻";
  return ({
    left: "↰", right: "↱", "slight left": "↖", "slight right": "↗", "sharp left": "↰", "sharp right": "↱", uturn: "↶",
  } as Record<string, string>)[step.modifier] ?? "↑";
}

export function distanceM(a: LatLng, b: LatLng): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Shortest distance (metres, approximate) from a point to the route line — used to detect going off route. */
export function distanceToRoute(p: LatLng, coords: [number, number][]): number {
  let best = Infinity;
  const kx = Math.cos((p.lat * Math.PI) / 180) * 111320, ky = 110540;
  for (let i = 1; i < coords.length; i++) {
    const ax = (coords[i - 1][1] - p.lng) * kx, ay = (coords[i - 1][0] - p.lat) * ky;
    const bx = (coords[i][1] - p.lng) * kx, by = (coords[i][0] - p.lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    const x = ax + t * dx, y = ay + t * dy;
    best = Math.min(best, Math.sqrt(x * x + y * y));
  }
  return best;
}

export { formatDistance };
