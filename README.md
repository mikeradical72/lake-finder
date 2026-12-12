# Lake Finder · MN + ND

A phone-friendly fishing map for Minnesota and North Dakota lakes. It installs as a PWA: open it in your phone browser and choose "Add to Home Screen."

**Live:** https://mikeradical72.github.io/lake-finder/

## What it does
- Your live location (blue dot) with follow mode. The locate button re-centers the map.
- Depth: live MN DNR lake bathymetry (shaded depth + contours) and live ND Game & Fish lake contours. Tap the water to get the nearest mapped contour depth.
- Public water accesses and boat ramps for MN and ND, with ramp details and navigation.
- Lake search by name (MN + ND). Lake panels show acres, max depth, species, special regulations (MN LakeFinder), the depth map or contour PDF, the fish survey and nearby accesses.
- Ice: MN DNR ice-out records (live) and the official MN/ND ice-thickness guidelines. **There is no live ice-thickness data. Always check the ice yourself.**
- Regulations: verified 2026 MN season dates and ND 2026–28 statewide limits, with links to the official sources.

**Check official regulations before fishing.** This app does not replace the MN DNR or ND Game & Fish.

## Data sources
| Data | Source | How it gets here |
|---|---|---|
| MN bathymetry | MN DNR `water_lake_bathymetry` MapServer (enterprise.gisdata.mn.gov) | Live |
| ND lake contours | ND Game & Fish `GNF_LakeContoursCached` (ndgishub.nd.gov) | Live tiles |
| MN lake details & special regs | MN DNR LakeFinder API (services.dnr.state.mn.us) | Live |
| MN ice-out | MN DNR climatology ice-out service (maps.dnr.state.mn.us) | Live |
| ND lake status/fish | ND G&F `GNF_FishingWaters` layer 7 | Live + bundled index |
| MN water accesses | MN DNR `struc_water_access_sites` | Bundled `data/mn_access.geojson` (Dec 12, 2026) |
| ND ramps/access | ND G&F Fishing Facilities (layer 9) | Bundled `data/nd_access.geojson` (Dec 12, 2026) |
| Lake name index | MN ice-out lakes + bathymetry metadata + access lakes; ND G&F lakes | Bundled `data/lakes.json` |

Static site: Leaflet 1.9.4 (vendored). No API keys.
