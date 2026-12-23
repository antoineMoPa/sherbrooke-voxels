# sherbrooke-voxels

This is an isometric voxel map of Sherbrooke on a winter night.

- The map covers 9.2 × 8.2 km, from the Carrefour to Bishop's University and Fleurimont.
- Houses and ground steps use 0.5 m voxels, big buildings 1 m. Far views fall back to 2 m.

**[Open the map](https://antoinemopa.github.io/sherbrooke-voxels/)** (each push to `main` updates it)

![Sherbrooke at night](docs/night.jpg)
![Homes by day](docs/homes.jpg)

Git LFS stores the voxel files: run `git lfs install` once before you clone.

```
npm install
npm run dev          # http://localhost:5187
npm test             # mesher + checks against real-world facts
npm run data:fetch   # re-download raw data (~750 MB, git-ignored)
npm run data:colours # aerial photos -> data/colours.json.gz (about 5 min)
npm run data:build   # raw data -> public/data (34 MB, about 90 s)
```

Drag to pan, scroll to zoom, `Q`/`E` to rotate. On a phone, drag and pinch. Deep links: `?place=croix&time=0.5&zoom=10&quarter=1`.

## What comes from data

| Layer | Source |
|---|---|
| Ground, roofs, trees | NRCan HRDEM 1 m lidar mosaic (terrain and surface models) |
| Streets, footprints, water, bridges, dams | OpenStreetMap, 23 Dec 2026 |
| Floor counts | Québec property assessment roll 2026, reduced by `pipeline/extractRoll.py` (no addresses, no owners) |
| Ice, open water, conifers | Sentinel-2, 6 Feb 2024. Ice: visible brightness > 0.08. Conifer: NDVI > 0.25 |
| Mont Bellevue cross | Lidar: 34 m tall, 17 m arms, east-west. OSM says 33.5 m |
| Morning sun and shadows | Computed for 23 December, 9:30 solar time |

## Buildings

| Step | What the pipeline does |
|---|---|
| Position | Slides each OSM footprint up to 5 m, to where the lidar height drops most sharply |
| Direction | Turns each building's voxel grid to its own walls. Houses under 700 m² then follow their street if the two differ by less than 7° |
| Roof | Fits a flat, gable or hip roof to the lidar and ignores branches above it. Big buildings keep their measured levels |
| Hidden roofs | Uses the roll's floor count where trees cover the whole roof (780 houses) |
| Pavement | Stores the distance to each mapped road, driveway, path and parking edge, so the viewer draws straight kerbs |
| Trees | Finds one tree per lidar peak. Bare trees get a trunk and limbs, so houses stay visible |
| Colours | Reads each roof off the 2023 aerial photos, and 4,653 house walls that catch the midday sun. Large buildings keep the colour of their type |
| 54 detailed buildings | Sonnet agents read photos and wrote colours, windows and features to `data/heroes`; the lidar keeps control of the shape |

- We budgeted 60 detailed buildings. Agents examined 89 and rejected 35, because no photo showed them clearly.
- `pipeline/heroes/ESTIMATOR.md` holds the agents' brief.
- To pick new candidates, `selectHeroes.ts` needs a Panoramax photo list in `data/raw/panoramax/index.json`.

## Night lighting

We used photos as references only. The repo contains none.

| Landmark | Look | Evidence |
|---|---|---|
| Mont Bellevue cross | Red neon outline, dark oval | Commons photo, 20 Dec 2022 (the oval was green in 2006) |
| Mena'sen cross | White, 15 m | Commons photo, 2010; waymarking.com |
| Abénaquis dam | Falls cycle green → red, blue → violet; red and blue footbridge | La Tribune, 19 Dec 2009; Commons photo, 2019 |
| Grandes-Fourches bridge | Amber curved lamps, white arches | EXP photos, 2025 |
| Cycle bridge beside it | Red truss | EXP photos, 2025 |
| City hall, cathedral | Amber, cool white | EXP photos, 2025; Commons photo, 2007 |
| Christmas market, Marché de la Gare | Icicle lights on the eaves, lantern-lit shelters, garland arch, cut firs, coloured globes by the lake | Bonjour Québec event photos; open 14 Nov to 20 Dec 2026 |
| Holiday lights | Wellington N/S, Alexandre, two bridges, big tree | City release, 13 Nov 2026 |

## What is estimated

- The other walls are estimates: the building type picks brick or siding, and the shade comes from a building we did measure. Aerial photos rarely show brick.
- Cars are invented. They follow real streets, one-way rules and speed limits, but no open traffic count covers the city.
- Lit windows are estimates.
- The photos show the market's globes, cut firs and arch, but not their exact spots.
- On detailed buildings, sides that no photo shows repeat the visible façade.
- Tree limbs are estimates, and so are trunk positions within a few metres. The lidar gives height and crown position.
- We scaled the total height of the Monument aux Braves (9.3 m) from photos, using two measured lengths.
- OSM maps only 511 street lamps. The pipeline adds the rest at regular spacing along streets and ski runs.
- The Frontenac and Paton dams get white light. The 2009 La Tribune article says the gorge dams have lights but gives no colour for these two.
- We read the Grandes-Fourches width (20 m) and arch curve off photos. The lidar predates this bridge.
- The height of the big holiday tree is an estimate.
- The pipeline draws 130 buildings without lidar, tag or floor count 2 m tall.
- The pipeline flattens the upper Mont Bellevue cross to one plane so its neon stays readable.

## Attribution

[DATA-LICENSE.md](DATA-LICENSE.md) lists the sources and licences.
