/** Downloads the OpenStreetMap extract for the map area through Overpass. */
import { mkdirSync, writeFileSync } from "node:fs";

const SELECTORS = ["way[building]", "relation[building]", "way[highway]", "way[railway]", "way[waterway]", "way[natural]", "relation[natural]", "way[landuse]", "relation[landuse]", "way[leisure]", 'way["man_made"]', 'node["man_made"]', "node[highway=street_lamp]", "way[aerialway]", 'way["piste:type"]', "way[amenity=parking]", "node[natural=tree]", 'way["building:part"]'];
const query = `[out:json][timeout:180][bbox:45.353,-71.963,45.438,-71.833];(${SELECTORS.join(";")};);out body geom;`;
const response = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: query }), headers: { "User-Agent": "voxel-map/1.0" } });
if (!response.ok) throw new Error(`Overpass answered HTTP ${response.status}`);
const text = await response.text();
if (!Array.isArray((JSON.parse(text) as { elements?: unknown }).elements)) throw new Error("Overpass returned no elements");
mkdirSync("data/raw", { recursive: true });
writeFileSync("data/raw/osm.json", text);
console.log("osm.json", (text.length / 1e6).toFixed(1), "MB");
