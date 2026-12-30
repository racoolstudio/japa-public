# Maps

- **World**: country outlines from [Natural Earth](https://www.naturalearthdata.com/) (public domain), taken from
  the `world-atlas@2` npm package. Crediting Natural Earth is appreciated, not required.
- **Cities** (Lagos, Abuja, Port Harcourt, London, Toronto, Houston): made up. They use the names of real cities and
  districts, but no map data was traced or downloaded, so the streets, coasts and distances are not real. They are
  covered by the MIT licence like the rest of the code.

## Files

| File | What |
| --- | --- |
| `src/lib/game/geo/world-light.json`, `world.json` | countries, for the globe and the detailed map |
| `src/lib/game/geo/{lagos,abuja,ph,london,toronto,houston}.json` | the six cities |
| `src/lib/game/geo/venues.json`, `landmarks.json` | where every place and landmark stands |
| `src/lib/game/lots/*.json` | the building plots, cut from the city maps |
| `src/lib/game/geo/index.ts` | the loader and helpers |
| `src/lib/game/geo/transform.ts`, `cities.ts` | coordinates, and each city's origin and scale |

City and world files load only when `loadCity` or `loadWorld` asks for them.

## Coordinates

1. **lat/lon**. A city's origin puts it in the right part of the world, which the prayer times and the qibla need.
2. **local metres**, east and north of the origin. City files store these, in steps of 10 m.
3. **map units**: the 360 x 300 box of `places.ts` and `map.ts`. x grows east, y grows south. The slab is
   x -30 to 390, y -30 to 330. `city3d.ts` turns them into world units with `x = (px - 180) / 6`, `z = (py - 150) / 6`.

A few places (Abuja's airport, Port Harcourt's airport, the Tilbury warehouse) are outside the slab on purpose.
`spreadVenues` pulls them to the edge and keeps the distance.

## Changing a city

Each city is a short design at the top of `scripts/geo/invent.ts`: water, districts and the places in them, big roads,
rail, airports and parks. The script adds the arterial roads, local streets, bridges and small parks, and finds a dry
spot off the road for every place. It is seeded, so the same design always writes the same files.

```
pnpm tsx scripts/geo/invent.ts [city]         # draw the maps
pnpm tsx scripts/geo/check.ts [city]          # sizes, bridges and every place's spot (exits 1 on a place in water)
rm src/lib/game/lots/<city>.json              # start its plots again (otherwise old plot ids are carried over)
pnpm tsx scripts/lots/build.ts [city]         # cut the building plots
node --import tsx scripts/lot-rules.ts        # check the plots
pnpm tsx scripts/geo/preview.ts [city|world]  # pictures of the maps
```

## The world

`scripts/geo/build.ts` downloads the Natural Earth files, simplifies each border once so that neighbours share it,
drops very small islands, picks a label point per country and writes both world files.
