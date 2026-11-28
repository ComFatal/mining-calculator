# EVE Mining Scan Calculator — Dev Plan

Static HTML page: paste an in-game mining scanner result, get reprocess value + ISK potential,
and a mineral priority picker telling you what to mine on grid.

## Decisions
- **Price hub:** Jita only (The Forge 10000002, Jita 4-4 station 60003760).
- **Language:** English client only.
- **Scanner format:** identical for ore / moon / ice:
  `name <TAB> units <TAB> volume m3 <TAB> ISK estimate <TAB> distance` (any locale number format).
- **No authentication:** only public data (SDE + public ESI endpoints).
- **Picker:** select 1 to 3 minerals max; rocks are scored and the best ones highlighted.
- **No hard-coded ore names:** everything comes from data generated from CCP's SDE.

## Layout
```
┌──────────────┬──────────────────────────────────────────────┐
│ PASTE ZONE   │  FILTER BAR: kind badge · yield % · price · sort │
│              ├────────┬─────────────────────────────────────┤
│              │ MINERAL│  RESULTS TABLE                       │
├──────────────┤ PICKER │  rock · units · m3 · raw · reproc ·  │
│ UNIQUE       │ (max 3)│  ISK/m3 · target/m3 · distance       │
│ DETECTED     │        │  + totals                            │
└──────────────┴────────┴─────────────────────────────────────┘
```

## Data sources
| Need | Source |
|---|---|
| Name, volume, portion size, group/category, reprocess materials, processing skill | SDE → `tools/build_data.py` → `data/eve-data.js` |
| Kind detection (ore/moon/ice) | rules on group names in `config` section of generated data (`tools/kinds.json`) |
| Unknown name at runtime | ESI `POST /universe/ids/` + `/universe/types/{id}` (no materials → flagged) |
| Prices | ESI `/markets/10000002/orders/` filtered to Jita 4-4 (buy max / sell min), fallback ESI `/markets/prices/` average |

## Calculations
- Reprocessed qty = floor(units / portionSize) × matQty × yield
- Yield = base × (1+0.03·Reprocessing) × (1+0.02·Reprocessing Efficiency) × (1+0.02·OreSkill) × (1+implant)
- Base: presets (NPC 50%, Athanor/Tatara + rigs × security) or manual.
- Picker score per rock: Σ over selected minerals of (mineral units per m3 × normalised weight)
  — minerals normalised by Jita price so 3 picks combine fairly.

## Phases (each on its own branch, merged to main when good)
0. Spikes: ESI CORS from file://, SDE download format.
1. Data build script → `data/eve-data.js`.
2. Scanner parser + kind detection (`js/parser.js`).
3. Price service with cache (`js/prices.js`).
4. Reprocess engine + settings (`js/reprocess.js`).
5. UI layout (`index.html`, `css/style.css`, `js/ui.js`).
6. Mineral picker (max 3) with highlight.
7. Polish: unknown-name fallback, README.
