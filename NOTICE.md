# Third-party material

The MIT licence in `LICENSE` covers Japa's own code and art. These parts keep their own terms:

| Part | Source | Terms |
|---|---|---|
| `src/lib/game/geo/{lagos,abuja,ph,london,toronto,houston,venues}.json` | © OpenStreetMap contributors | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| World globe outlines in `src/lib/game/geo/` | Natural Earth, through the `world-atlas` package | Public domain data |
| `static/models/world/` | Kenney (kenney.nl) | CC0 1.0, see the `LICENSE.txt` there |
| `static/audio/` | Listed one by one in `src/lib/audio/credits.ts` | CC0 1.0 or public domain |

The derived map databases must stay under the ODbL, and every screen that draws a city map must show
"© OpenStreetMap contributors". Details are in `docs/MAPS.md`. npm packages keep their own licences.
