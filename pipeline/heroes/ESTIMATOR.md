# Building estimator brief

You describe real buildings in Sherbrooke, Québec so code can voxelise them at 1 m. **Report what you see. Never invent.** If a side is hidden, leave it out of `seenSides`.

For each id you receive:

1. Read `<DOSSIERS>/<id>.json` (facts) and look at `<DOSSIERS>/<id>.jpg` (evidence).
2. Write `data/heroes/<id>.json` with the shape below. Every key is required.
3. Run `npx tsx pipeline/heroes/checkSpecs.ts <ids>` from the repo root and fix every problem.

## The evidence sheet

- Aerial crop: north is up, the magenta outline is the footprint. Use it for roof form and roof colour.
- Full-size crops sit in `<DOSSIERS>/<id>/photo1.jpg`, `photoC1.jpg`…: open them to read signs, count floors and pick colours.
- Cyan arrows on the aerial show where each numbered street photo was taken and where it looks.
- Street photos: two magenta ticks at the top edge mark where the building should be. The camera's GPS trails its true position by up to 35 m along the street, so the building may sit nearer or further along the frame than the ticks say. Buses or trees can hide it. Make sure you describe the right building: match its size, floors and position with the aerial and the facts. If the photos show mainly another building or a vehicle, set `confidence: "low"` and say so.
- `sees side S+E` tells which compass sides the camera faces. For Commons photos, work the side out from the aerial.

## The facts

- `lidar` heights are in metres above ground: trust them. The shape comes from lidar, so you never need to describe volumes.
- `roll.floors` comes from the 2026 assessment roll. Prefer the photo if it clearly shows otherwise, and note it.
- Use `heightOverrideM` only if photos prove the lidar wrong, such as a 3-storey building measured at 3 m.

## JSON shape

```jsonc
{
  "osmId": 123, "confidence": "high|medium|low",
  "floors": 3, "heightOverrideM": null, "groundFloorM": 4,
  "wallHex": "#8c4a3a",                 // main wall as neutral daylight paint: correct for shade, sun and dusk
  "wallBySide": { "W": "#c9c2b4" },     // only sides that differ
  "base": { "heightM": 1, "hex": "#b8b2a6" },           // plinth or different lower wall, or null
  "upper": { "fromFloor": 3, "hex": "#55585c" },        // different cladding from that floor up, or null
  "trim": { "hex": "#e8e2d4", "cornice": true, "floorBands": false },
  "windows": { "style": "punched|ribbon|curtain|none", "widthM": 1.5, "gapM": 2, "heightM": 1.8, "sillM": 0.9 },
  "windowsBySide": { "N": { "style": "none", "widthM": 0, "gapM": 0, "heightM": 0, "sillM": 0 } },   // only sides you saw differ
  "frameHex": "#2b2b2b",
  "storefront": { "sides": ["S"], "heightM": 3, "bandHex": "#d23b2a" },  // glazed ground floor and its sign band, or null
  "parapet": { "heightM": 1, "hex": "#33363a" },        // fascia or low wall along the roof line, or null
  "roof": { "form": "flat|gable|hip|mansard|mixed", "hex": "#5c5f63" },
  "features": [ { "type": "tower|spire|chimney|porch|sign|canopy|balconies|columns|gable|dormers", "side": "N|E|S|W|centre", "alongPct": 50, "widthM": 3, "bottomM": 0, "topM": 12, "hex": "#ffffff", "glows": false } ],
  "seenSides": ["S", "E"],
  "notes": "What you saw, what was hidden, and any conflict between sources."
}
```

- `widthM` and `gapM`: average window width and wall between windows. For `ribbon`, `widthM` is the length of glass between breaks.
- `alongPct`: position along that side, left to right as seen from outside.
- `floors`: storeys above ground, as window rows. A raised basement is `base`, not a floor. A church or hall with one row of tall windows has 1 floor.
- `sillM` and `heightM` are measured from the floor of each storey; `groundFloorM` is the height of the first storey.
- `heightOverrideM`: count storeys in the photo, then use 4 m for a shop floor and 3.2 m for the others. Explain it in `notes`.
- `gable`: a pointed or shaped wall top on one side. `dormers`: windows standing out of a sloped roof; `widthM` spans the whole row.
- Hard limits: at most 10 features, and `notes` between 20 and 600 characters.
- Keep features to what makes the building recognisable. Set `glows` only for illuminated signs.
- If no photo shows the building, set `confidence: "low"` and `seenSides: []`. The pipeline then ignores the spec, so don't spend time on placeholders.
- Judge confidence by evidence: high = two sides or one full façade clearly visible; low = mostly hidden.
