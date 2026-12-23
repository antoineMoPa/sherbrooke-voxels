import { Color, Vector3 } from "three";

export interface Atmosphere { sun: Color; sky: Color; background: Color; night: number }
const lin = (r: number, g: number, b: number) => new Color().setRGB(r, g, b);

/** Three moods of the same December day: 9:30 sun, blue hour, night. */
const KEYS: { at: number; mood: Atmosphere }[] = [
  { at: 0, mood: { sun: lin(2.1, 1.45, 0.95), sky: lin(0.36, 0.46, 0.66), background: lin(0.55, 0.66, 0.8), night: 0 } },
  { at: 0.5, mood: { sun: lin(0.12, 0.06, 0.09), sky: lin(0.17, 0.24, 0.47), background: lin(0.055, 0.085, 0.19), night: 0.8 } },
  { at: 1, mood: { sun: lin(0, 0, 0), sky: lin(0.062, 0.092, 0.195), background: lin(0.006, 0.01, 0.026), night: 1 } },
];

export function mixAtmosphere(time: number): Atmosphere {
  const upper = Math.max(1, KEYS.findIndex((k) => k.at >= time)), a = KEYS[upper - 1]!, b = KEYS[upper]!, t = (time - a.at) / (b.at - a.at);
  const mix = (key: "sun" | "sky" | "background") => a.mood[key].clone().lerp(b.mood[key], t);
  return { sun: mix("sun"), sky: mix("sky"), background: mix("background"), night: a.mood.night + (b.mood.night - a.mood.night) * t };
}

export function computeSunDirection({ azimuth, altitude }: { azimuth: number; altitude: number }): Vector3 {
  const a = (azimuth * Math.PI) / 180, h = (altitude * Math.PI) / 180;
  return new Vector3(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h));
}

const GREEN = lin(0.05, 1, 0.25), RED = lin(1, 0.06, 0.08), BLUE = lin(0.06, 0.3, 1), VIOLET = lin(0.62, 0.12, 1);

/** Abénaquis falls: "tantôt du vert au rouge, tantôt du bleu au violet" (La Tribune, 19 Dec 2009). */
export function mixFallsColour(seconds: number): Color {
  const phase = ((seconds / 6) % 4 + 4) % 4, from = Math.floor(phase), stops = [GREEN, RED, BLUE, VIOLET], t = Math.min(1, (phase - from) * 1.6);
  return stops[from]!.clone().lerp(stops[(from + 1) % 4]!, t * t * (3 - 2 * t));
}
