# EVE Mining Scan Calculator

A static page: paste your in-game **mining scanner** results and see what the grid is worth,
raw or reprocessed, at Jita prices. You can also pick up to 3 minerals to see which rocks to mine first.

No login and no server. It uses only public data:
CCP's Static Data Export (SDE) and public ESI market endpoints.

## Use it

1. Open `index.html` in your browser (double-click works).
2. In game, open the mining scanner, select all rows, press Ctrl+C, then paste into the left box.
3. Read the results:
   - **Unique detected**: each ore type on grid, and whether it's ore, moon or ice mining.
   - **Raw**: sell value of the ore as-is. It uses the compressed-ore price, because compression is 1:1 in units.
   - **Reprocessed**: value of the reprocessed output, minus the reprocessing tax.
     The higher of Raw and Reprocessed shows in green.
   - **ISK/m³**: the better of the two values divided by volume. Mining is limited by m³, so this measures efficiency.
4. Click **Yield** to set your facility, rigs, security, skills, implant and tax.
   Settings are saved in the browser.
5. In the **Priority** column, click up to 3 minerals.
   Rocks are ranked by how much of those minerals they give per m³ mined, and the best ones are highlighted.

A `~` in front of a price means Jita had no usable order, so the ESI average price was used instead.

## Updates

When the page opens, it asks GitHub for the latest release of this repo
(one public request, cached for 6 hours). If that release is newer than your copy, a banner shows with a download link.
If you're offline or the request fails, nothing shows.

To publish a new version: change `VERSION` in `js/update.js`, commit, then create a GitHub release tagged `vX.Y.Z`.

## When CCP adds new ores

Normally nothing needs doing. When the page sees an ore name it doesn't know, it looks it up live
(ESI + [EVE Ref](https://ref-data.everef.net)) and caches the result.

To bake new ores into the data file:

```bash
python tools/build_data.py --refresh   # downloads the latest SDE (~100 MB) and rebuilds data/eve-data.js
```

No ore names are hard-coded. Every published type in the *Asteroid* category is exported.
The ore / moon / ice kind comes from group-name rules in `tools/kinds.json`.

## Project layout

| Path | What |
|---|---|
| `index.html`, `css/style.css` | Page |
| `js/util.js` | Number parsing for any client number format, and formatting |
| `js/parser.js` | Scanner paste → rows, kind detection, unique types |
| `js/reprocess.js` | Yield formula, facility presets, reprocess output |
| `js/prices.js` | Jita 4-4 best buy/sell via ESI, with a cache |
| `js/picker.js` | 1–3 mineral priority scoring |
| `js/resolver.js` | Live lookup for unknown ore names |
| `js/update.js` | App version and the check for a newer GitHub release |
| `js/ui.js` | Rendering and events |
| `tools/build_data.py` | SDE → `data/eve-data.js` |
| `tests/test.html`, `tests/run.sh` | Unit tests (open the HTML, or run `bash tests/run.sh` for headless Edge/Chrome) |

## Formulas

- Yield = base × (1 + 0.03·Reprocessing) × (1 + 0.02·Reprocessing Efficiency) × (1 + 0.02·ore skill) × (1 + implant)
- Structure base = (50 + rig) × (1 + security bonus) × (1 + structure bonus)
  - rig: T1 = 1, T2 = 3
  - security bonus: high-sec 0, low-sec 0.06, null/WH 0.12
  - structure bonus: Athanor 2%, Tatara 5.5%
- Priority score = average over the selected minerals of (this ore's mineral per m³ ÷ best ore on grid for that mineral).
  Minerals that nothing on grid yields are ignored.

EVE Online and all related marks are property of CCP hf.
