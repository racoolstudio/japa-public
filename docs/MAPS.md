# Real maps

Japa's world map and its six city maps are drawn from real geography:

- **World**: country outlines from [Natural Earth](https://www.naturalearthdata.com/) (public domain),
  taken from the `world-atlas@2` npm package's TopoJSON files.
- **Cities** (Lagos, Abuja, Port Harcourt, London, Toronto, Houston): water, rivers, parks, roads,
  bridges, railways, airports and locality names from [OpenStreetMap](https://www.openstreetmap.org/)
  via the public Overpass API.
- **Venues**: the real location of every place in `src/lib/game/places.ts`, matched by name in OSM, or
  hand-picked for fictional places (Home, Mama Tee's, House of Grace…).

## Licence and attribution (read this before shipping)

- Natural Earth is public domain. Crediting "Natural Earth" is appreciated but not required.
- **OpenStreetMap data is © OpenStreetMap contributors, under the Open Database License (ODbL 1.0).**
  - Every screen that draws OSM-derived geometry (city maps, the 3D city when it uses
    `src/lib/game/geo`, venue pins placed from `venues.json`) must show
    **"© OpenStreetMap contributors"** (the loader exports it as `OSM_ATTRIBUTION`; each city file
    carries it as `attribution`). A link to https://www.openstreetmap.org/copyright is ideal where the
    UI allows one (an about/credits page is fine for the link; the short text belongs on the map).
  - The files `src/lib/game/geo/{lagos,abuja,ph,london,toronto,houston,venues}.json` are a
    **derived database** of OpenStreetMap and are licensed under the **ODbL 1.0**. If the
    data files themselves are distributed (they are, in the client bundle), they stay under the
    ODbL: keep the licence note inside them, do not claim other terms for them, and anyone may
    extract and reuse them under the ODbL. Rendered maps and the game itself are "produced works":
    they only need the attribution.
  - The rest of the game's code and art is not affected by the ODbL.

## Files

| File | What | Size |
| --- | --- | --- |
| `src/lib/game/geo/world-light.json` | countries, Natural Earth 1:110m (globe / small maps) | 65 KB |
| `src/lib/game/geo/world.json` | countries, Natural Earth 1:50m (detailed map) | 233 KB |
| `src/lib/game/geo/lagos.json` | Lagos (ODbL) | 63 KB |
| `src/lib/game/geo/abuja.json` | Abuja (ODbL) | 25 KB |
| `src/lib/game/geo/ph.json` | Port Harcourt (ODbL) | 69 KB |
| `src/lib/game/geo/london.json` | London (ODbL) | 111 KB |
| `src/lib/game/geo/toronto.json` | Toronto (ODbL) | 77 KB |
| `src/lib/game/geo/houston.json` | Houston (ODbL) | 91 KB |
| `src/lib/game/geo/venues.json` | real coordinates of every place (ODbL) | 14 KB |
| `src/lib/game/geo/index.ts` | the loader and helpers (below) | |
| `src/lib/game/geo/transform.ts` | lat/lon ↔ local metres ↔ map units | |
| `src/lib/game/geo/cities.ts` | each city's transform and the lat/lon box its slab shows | |
| `src/lib/game/geo/sphere.ts` | antimeridian unwrapping, globe projection, great circles | |
| `scripts/geo/*` | the build (below) | |

City and world files are lazy chunks (Vite `import.meta.glob`): nothing downloads until
`loadCity` / `loadWorld` is called. `venues.json` is small and imported statically.

## Coordinates

Three spaces, all in `transform.ts`:

1. **lat/lon** (WGS84).
2. **local metres**: east `e`, north `n` of the city's origin (equirectangular; exact to well under
   0.5 % across a city box). City files store geometry in these, quantised to 10 m.
3. **map units**: the 360 × 300 box `places.ts` / `map.ts` use. x grows east, **y grows south**
   (SVG style). `city3d.ts` turns map units into world units with
   `x = (px − 180) / 6`, `z = (py − 150) / 6`; its slab (±35 × ±30 world units) is map
   x −30…390, y −30…330 (`SLAB_MAP`).

Each city has one uniform, north-up transform (`CITY_TRANSFORMS` in `cities.ts`):
`x = cx + e / mPerUnit`, `y = cy − n / mPerUnit`, with the origin at the slab centre (180, 150).
The data box of each city is exactly the slab under that transform, so the city fills the slab
edge to edge. No distortion: a road that is straight in reality is straight in the game.

| City | Origin (lat, lon) | m per map unit | Slab covers | lat/lon box (S, W, N, E) |
| --- | --- | --- | --- | --- |
| Lagos | 6.524, 3.4277 | 74 | 31.1 × 26.6 km | 6.40354, 3.28719, 6.64446, 3.56821 |
| Abuja | 9.045, 7.45 | 50 | 21.0 × 18.0 km | 8.96361, 7.35449, 9.12639, 7.54551 |
| Port Harcourt | 4.828, 6.985 | 55 | 23.1 × 19.8 km | 4.73847, 6.88088, 4.91753, 7.08912 |
| London | 51.46, 0 | 60 | 25.2 × 21.6 km | 51.36233, −0.18166, 51.55767, 0.18166 |
| Toronto | 43.69, −79.511 | 115 | 48.3 × 41.4 km | 43.50280, −79.81102, 43.87720, −79.21098 |
| Houston | 29.8, −95.551 | 130 | 54.6 × 46.8 km | 29.58838, −95.83361, 30.01162, −95.26839 |

One map unit is `mPerUnit` metres and one city3d world unit is six map units (Lagos: 444 m).
Real roads are 10–40 m wide, i.e. well under one map unit; draw them at a readable width.

Places farther out than the slab (Abuja's airport and Gwagwalada, Port Harcourt's airport at
Omagwa, London's Tilbury warehouse) are pulled to the slab edge along their real bearing by
`spreadVenues`, flagged `offMap` with the real distance in km.

## Loader API (`src/lib/game/geo/index.ts`)

```ts
import { loadCity, spreadVenues, venue, venuePoint, isWater, mapToWorld, OSM_ATTRIBUTION,
         loadWorld, greatCircle, globePoint, spherePoint, distanceKm } from '#lib/game/geo/index.ts';

const geo = await loadCity('lagos');           // CityGeo, in map units
geo.water      // GeoArea<'sea'|'lagoon'|'lake'|'river'|'reservoir'|'basin'|'dock'|'water'>[]  (biggest first; rings[0] outline, rest holes, even-odd)
geo.green      // GeoArea<'park'|'golf'|'reserve'|'wood'|'wetland'|'grass'>[]
geo.rivers     // { kind, name?, hasArea, pts }[]  centrelines; hasArea → already drawn as water
geo.roads      // { cls: 'motorway'|'trunk'|'primary'|'secondary', major, name?, ref?, pts, bridges: Span[], tunnels: Span[] }[]
geo.rail       // { cls: 'rail'|'light_rail', name?, pts, bridges, tunnels }[]
               // Span = { from, to, name?, overWater? }: every segment pts[from]..pts[to]
geo.airports   // { name, iata?, rings, runways: { width, pts }[] }[]
geo.labels     // { name, kind: 'city'|'town'|'island'|'suburb'|'quarter'|'village'|'neighbourhood', x, y }[]
geo.bounds     // the data box (= SLAB_MAP); geo.transform; geo.mPerUnit; geo.attribution

isWater(geo, { x, y })                          // on any water area?
venue('lagos', 'ekoHotel')                     // { lat, lon, source: 'osm'|'chosen', note, osm?, osmName? }
venuePoint('lagos', 'ekoHotel')                // its real spot in map units
spreadVenues(geo, { minGap: 18 })              // [{ id, x, y, trueX, trueY, moved, offMap, km }]: real spots nudged apart, out of water, onto the slab
mapToWorld({ x, y })                           // → city3d world { x, z }

const world = await loadWorld('light');        // or 'detailed'
world.countries / world.byA2.NG                // { a2, a3, numeric, name, label: [lon, lat], bbox, polygons: [lon, lat][][][] }
world.land                                     // merged land polygons
world.lines                                    // { kind: 'coast'|'border'|'cut', pts }[]  each shared arc once; skip 'cut'
world.cities.lagos                             // { lat, lon, country, name } for the six cities
greatCircle([lon, lat], [lon, lat], 64)        // flight arc points
spherePoint([lon, lat], r)                     // three.js position on a globe (y up)
globePoint([lon, lat], centre)                 // orthographic 2D globe, with visibility
```

- `bridges` / `tunnels` are spans of vertex indices: every segment from `pts[from]` to `pts[to]` is on
  the deck. A bridge is a span of a longer road (the Third Mainland Bridge is the middle of a
  motorway that runs on to Ebute-Metta and Lagos Island), so a renderer can raise exactly that
  stretch (`city3d`'s `Lift` takes arc lengths; convert with the road's cumulative lengths).
  `name` is the bridge's own OSM name where it has one (Third Mainland, Eko, Carter, Falomo,
  Lekki–Ikoyi; Tower, London, Waterloo, Blackfriars, Southwark, Vauxhall…); `overWater` marks decks
  that cross water, the rest are flyovers and interchanges (Houston has hundreds). Decks shorter
  than 80 m (culverts, footbridge crossings) are left out; gaps under 40 m between decks are joined.
- Roads are merged across OSM ways into long polylines (same name or route number preferred, the
  straightest way on at junctions), and the second carriageway of dual roads, frontage roads and
  parallel tracks are dropped, so one road is one line.
- World rings have continuous longitudes: a ring across the antimeridian (Russia's far east, Fiji)
  runs past 180° instead of jumping across the map; Antarctica is closed through the pole. On a flat
  map, draw polygons whose `bbox[2] > 180` a second time shifted by −360°. On a globe nothing is
  needed.
- `decodeCity(raw, { transform, clip })` / `decodeWorld(raw)` are pure: scripts can `JSON.parse`
  the files and call them directly (the lazy loaders need Vite). `transform` overrides parts of the
  city's transform (e.g. a different scale for a minimap); `clip` clips everything to a map-unit box.

## The build (`scripts/geo`)

```
pnpm tsx scripts/geo/build.ts                 # everything
pnpm tsx scripts/geo/build.ts world lagos     # only these (also: venues, abuja, ph, london, toronto, houston)
pnpm tsx scripts/geo/build.ts --clean         # and delete the raw downloads afterwards
pnpm tsx scripts/geo/preview.ts [city|world]  # JPEG previews in .qa/geo/geo-data/previews (--box x0,y0,x1,y1 zooms, --svg keeps the SVG)
pnpm tsx scripts/geo/check.ts [city]          # sanity report: sizes, counts, named bridges, every venue's real and game spot
```

Raw downloads are cached in `.qa/geo/raw` (gitignored), one file per query named with a hash of
the query, so an edited query fetches again and an unchanged one never does. The build stops if
less than 300 MB of disk is free. Downloads, and only these:

- `https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json` and `countries-50m.json`
- the public Overpass API (`https://overpass-api.de/api/interpreter`, falling back to
  `https://overpass.kumi.systems/api/interpreter`), one query at a time, User-Agent
  `japa-game-dev/1.0 (local build script)`, `[timeout:180]`, backing off on 429/5xx and pausing 5 s
  between queries. Per city: `water`, `green`, `roads`, `aero`, `places`, `venues`.

Files:

| File | Does |
| --- | --- |
| `build.ts` | the entry point: world, venues, cities; disk check; writes `src/lib/game/geo/*.json` |
| `config.ts` | tolerances, minimum sizes and what is kept per city |
| `topojson.ts` | a ~50-line TopoJSON decoder (quantised, delta-encoded arcs) |
| `iso.ts` | ISO 3166-1 alpha-2/alpha-3 by numeric id; X-codes for Kosovo, Somaliland, N. Cyprus… |
| `world.ts` | world: arc-level simplification, small-island culling, label points, shared-arc output |
| `overpass.ts` | the polite Overpass client and cache |
| `city.ts` | queries and processing for a city |
| `venues-spec.ts`, `venues.ts` | what each place is and how to find it in OSM |
| `lib.ts` | Douglas–Peucker, clipping, areas, label points, encoding |
| `preview.ts` | previews |
| `check.ts` | the sanity report (exits 1 on broken data or a venue game spot in water) |

### World processing

1. Decode the TopoJSON arcs.
2. Douglas–Peucker each **arc** once (longitude scaled by cos latitude), so two neighbours share the
   exact same simplified border. Tolerance 0.03° (detailed) / 0.1° (light).
3. Snap to 0.01° (detailed) / 0.05° (light); drop islands under 0.015 / 0.05 deg² (a country always
   keeps its largest polygon, so Malta and Singapore survive).
4. Label point per country: the point inside the largest polygon farthest from its edges.
5. Output a mini topology: delta-encoded integer arcs, rings as arc references (`~i` = arc i
   reversed), `cut` lists the arcs that are map-edge cuts rather than coast.

### City processing

1. **Sea**: coastline ways (land on the left) are chained, clipped to the box, and closed clockwise
   along the box edge; closed coastline rings inside the box are islands (holes).
2. **Water areas**: `natural=water`, `waterway=riverbank`, reservoirs, basins, docks: closed ways and
   multipolygon relations (outer rings joined from member ways, inner rings as holes), kind from the
   `water=*` tag (lagoon, lake, river…).
3. **Rivers**: `waterway=river|canal` (and named bayous/creeks), chained by name; flagged `hasArea`
   when 80 % of the line is inside a water area.
4. **Green**: parks, golf courses, nature reserves, woods, wetlands, large grass; small ones dropped
   (≈ 6 × 6 map units; named parks half that).
5. **Roads**: motorway, trunk, primary everywhere; secondary everywhere in Lagos, Abuja and Port
   Harcourt, and within 9–14 km of the centre in London, Toronto and Houston. Ways are chained
   into long polylines; parallel duplicates within 70 m (35 m for rail) are dropped; bridge and
   tunnel stretches are kept as vertex ranges. Duplicates are dropped when they run parallel within
   70 m and share a name or route number (the other carriageway, a frontage road), or within 35 m
   otherwise. Decks are named from the OSM bridge ways they sit on and flagged when they cross water.
   Dry detention basins (Houston's Addicks and Barker reservoirs, `intermittent=yes`) are not water.
6. Everything is simplified (Douglas–Peucker at about a third of a map unit), clipped to the
   slab box, quantised to 10 m and delta-encoded.

## Venues

`venues.json`: `{ city: { placeId: { lat, lon, source: 'osm' | 'chosen', note, osm?, osmName? } } }`.
`source: 'osm'` means the coordinate is the named OSM feature (`osm` is its type/id); `'chosen'` means
a hand-picked spot (fictional places, or real ones OSM does not name), sometimes an OSM locality
node (then `osm` is set too). The table of every place is at the end of this file.

"Map x, y" is the real spot in map units with the default transform (before `spreadVenues`).

<!-- venues:start -->
| City | Id | Name | lat, lon | Map x, y | Source | Note |
| --- | --- | --- | --- | --- | --- | --- |
| lagos | `airport` | MMIA | 6.57413, 3.32008 | 19, 75 | osm ([way/370666112](https://www.openstreetmap.org/way/370666112)) | Murtala Muhammed International Airport, Ikeja |
| lagos | `shrine` | New Afrika Shrine | 6.62287, 3.35689 | 74, 2 | osm ([way/610011158](https://www.openstreetmap.org/way/610011158)) | New Afrika Shrine, Agidingbi, Ikeja |
| lagos | `computerVillage` | Computer Village | 6.59430, 3.34044 | 50, 45 | osm ([way/788708216](https://www.openstreetmap.org/way/788708216)) | Computer Village, Otigba Street, Ikeja |
| lagos | `hall` | Owambe hall | 6.57762, 3.35163 | 66, 70 | chosen ([node/14178015855](https://www.openstreetmap.org/node/14178015855)) | fictional owambe hall; placed in Ikeja GRA |
| lagos | `unilag` | UNILAG | 6.51201, 3.39414 | 130, 168 | osm ([way/539288366](https://www.openstreetmap.org/way/539288366)) | University of Lagos, Akoka |
| lagos | `radio` | Radio house | 6.61500, 3.35500 | 71, 14 | chosen | Radio Lagos / LTV, Agidingbi, Ikeja (the "Radio house" is a stand-in) |
| lagos | `hospital` | General Hospital | 6.58954, 3.34220 | 52, 52 | osm ([way/704991085](https://www.openstreetmap.org/way/704991085)) | LASUTH, the old General Hospital Ikeja |
| lagos | `church` | House of Grace | 6.50850, 3.37200 | 97, 173 | chosen | fictional church; placed in Sabo, Yaba |
| lagos | `yabaHub` | Tech hub | 6.50423, 3.37786 | 106, 180 | osm ([node/3631633695](https://www.openstreetmap.org/node/3631633695)) | Co-Creation Hub, Herbert Macaulay Way, Yaba (the tech hub stand-in) |
| lagos | `salon` | Mama Tee's Salon | 6.49350, 3.35550 | 72, 196 | chosen | fictional salon; placed on Adeniran Ogunsanya Street, Surulere |
| lagos | `ojuelegba` | Ojuelegba | 6.51077, 3.36230 | 82, 170 | osm ([node/14136598608](https://www.openstreetmap.org/node/14136598608)) | Ojuelegba junction and bridge, Surulere |
| lagos | `home` | Home | 6.48900, 3.34200 | 52, 202 | chosen | fictional home; placed in Aguda, Surulere (affordable mainland) |
| lagos | `stadium` | Surulere stadium | 6.49830, 3.36490 | 86, 188 | chosen | National Stadium, Surulere (the bowl is unnamed in OSM; hand-placed when no match) |
| lagos | `buka` | Amala joint | 6.50300, 3.35300 | 68, 181 | chosen | Amala Shitta, Surulere (the amala joint stand-in) |
| lagos | `viewingCentre` | Viewing centre | 6.49600, 3.35150 | 66, 192 | chosen | fictional viewing centre; placed off Bode Thomas Street, Surulere |
| lagos | `mosque` | Central Mosque | 6.49456, 3.38808 | 121, 194 | osm ([node/7382717017](https://www.openstreetmap.org/node/7382717017)) | a mainland central mosque |
| lagos | `danfo` | Danfo park | 6.48185, 3.36932 | 93, 213 | chosen ([way/1278524425](https://www.openstreetmap.org/way/1278524425)) | danfo park on the Apapa Road side; placed at Costain, Ebute-Metta |
| lagos | `balogun` | Balogun Market | 6.45950, 3.38800 | 121, 246 | chosen | Balogun Market, Lagos Island |
| lagos | `highCourt` | High Court | 6.44946, 3.40173 | 141, 261 | osm ([way/705862422](https://www.openstreetmap.org/way/705862422)) | Lagos State High Court, Igbosere |
| lagos | `marina` | Marina | 6.45120, 3.39250 | 127, 259 | chosen | Marina, the banking waterfront of Lagos Island (hand-placed on the street, by the banks) |
| lagos | `freedomPark` | Freedom Park | 6.44894, 3.39655 | 133, 262 | osm ([way/363761802](https://www.openstreetmap.org/way/363761802)) | Freedom Park (the old Broad Street prison), Lagos Island |
| lagos | `golf` | Ikoyi Golf Club | 6.44944, 3.42357 | 174, 261 | osm ([way/1373911725](https://www.openstreetmap.org/way/1373911725)) | Ikoyi Club 1938 golf course |
| lagos | `gym` | i-Fitness | 6.44700, 3.42900 | 182, 265 | chosen | i-Fitness, Ikoyi |
| lagos | `boat` | Boat cruise | 6.44248, 3.42725 | 179, 272 | osm ([way/593494003](https://www.openstreetmap.org/way/593494003)) | Five Cowries Creek, between Ikoyi and Victoria Island |
| lagos | `library` | Prep centre | 6.45500, 3.42700 | 179, 253 | chosen | fictional IELTS prep centre; placed on Awolowo Road, Ikoyi |
| lagos | `ekoHotel` | Eko Hotel | 6.42661, 3.43030 | 184, 296 | osm ([way/88264239](https://www.openstreetmap.org/way/88264239)) | Eko Hotel & Suites, Victoria Island |
| lagos | `rooftop` | Rooftop lounge | 6.43050, 3.42000 | 168, 290 | chosen | fictional rooftop lounge; placed on Adeola Odeku Street, Victoria Island |
| lagos | `quilox` | Club Eko | 6.43850, 3.43000 | 183, 278 | chosen | Quilox, Ozumba Mbadiwe Avenue, Victoria Island (the Club Eko stand-in) |
| lagos | `casino` | Eko Casino | 6.43079, 3.40726 | 149, 289 | osm ([way/567150477](https://www.openstreetmap.org/way/567150477)) | Federal Palace Hotel & Casino, Victoria Island (the Eko Casino stand-in) |
| lagos | `palms` | The Palms | 6.43602, 3.45108 | 215, 281 | osm ([way/567964432](https://www.openstreetmap.org/way/567964432)) | The Palms Shopping Mall, Lekki |
| lagos | `lcc` | Canopy walk | 6.43623, 3.53566 | 341, 281 | osm ([way/312105197](https://www.openstreetmap.org/way/312105197)) | Lekki Conservation Centre canopy walk |
| lagos | `elegushi` | Elegushi Beach | 6.42380, 3.47900 | 257, 300 | chosen | Elegushi Royal Beach, Lekki (at the end of Elegushi Beach Road) |
| lagos | `stateHouse` | State House | 6.44585, 3.39895 | 137, 267 | osm ([way/549391536](https://www.openstreetmap.org/way/549391536)) | Lagos State House, Marina |
| abuja | `abjAirport` | Nnamdi Azikiwe Airport | 9.01955, 7.26638 | -224, 206 (off slab) | osm ([relation/10749710](https://www.openstreetmap.org/relation/10749710)) | Nnamdi Azikiwe International Airport |
| abuja | `gwagwalada` | Gwagwalada | 8.93603, 7.08591 | -621, 391 (off slab) | osm ([node/501471969](https://www.openstreetmap.org/node/501471969)) | Gwagwalada town |
| abuja | `abjHospital` | Teaching Hospital | 8.94957, 7.06269 | -672, 361 (off slab) | osm ([way/452837831](https://www.openstreetmap.org/way/452837831)) | University of Abuja Teaching Hospital, Gwagwalada |
| abuja | `home` | Home | 9.11500, 7.49000 | 268, -5 | chosen | fictional home; placed in Mpape, on the hill above Maitama (cheap, and still far from town) |
| abuja | `wuse` | Wuse Market | 9.06862, 7.46601 | 215, 98 | osm ([way/299203155](https://www.openstreetmap.org/way/299203155)) | Wuse Market, Wuse Zone 5 |
| abuja | `secretariat` | Federal Secretariat | 9.06314, 7.49812 | 286, 110 | osm ([node/31386706](https://www.openstreetmap.org/node/31386706)) | Federal Secretariat, Shehu Shagari Way |
| abuja | `cbd` | Central Business District | 9.05371, 7.48835 | 264, 131 | osm ([node/31384765](https://www.openstreetmap.org/node/31384765)) | Central Business District |
| abuja | `transcorp` | Transcorp Hilton | 9.07444, 7.49510 | 279, 85 | osm ([way/176918832](https://www.openstreetmap.org/way/176918832)) | Transcorp Hilton, Maitama |
| abuja | `maitama` | Maitama lounge | 9.08500, 7.49500 | 279, 62 | chosen | fictional lounge; placed in Maitama |
| abuja | `jabi` | Jabi Lake Mall | 9.07643, 7.42557 | 126, 80 | osm ([way/424362497](https://www.openstreetmap.org/way/424362497)) | Jabi Lake Mall |
| abuja | `millennium` | Millennium Park | 9.07155, 7.50011 | 290, 91 | osm ([relation/12181857](https://www.openstreetmap.org/relation/12181857)) | Millennium Park, Maitama |
| abuja | `nationalMosque` | National Mosque | 9.06020, 7.48979 | 267, 116 | osm ([way/188837229](https://www.openstreetmap.org/way/188837229)) | Abuja National Mosque |
| abuja | `christianCentre` | Christian Centre | 9.05184, 7.49513 | 279, 135 | osm ([way/640533361](https://www.openstreetmap.org/way/640533361)) | National Christian Centre (Ecumenical Centre) |
| abuja | `ventures` | Ventures Park | 9.08300, 7.48800 | 264, 66 | chosen | Ventures Park, Maitama |
| abuja | `asoRadio` | Aso Radio | 9.10500, 7.43500 | 147, 17 | chosen | Aso Radio, Katampe |
| abuja | `nile` | Nile University | 9.02000, 7.40500 | 81, 205 | chosen | Nile University of Nigeria |
| abuja | `abjStadium` | National Stadium | 9.03800, 7.45324 | 187, 165 | osm ([relation/13989805](https://www.openstreetmap.org/relation/13989805)) | Moshood Abiola National Stadium, Kukwaba |
| abuja | `shehu` | Shehu Shagari Way | 9.06436, 7.49853 | 287, 107 | osm ([way/188837224](https://www.openstreetmap.org/way/188837224)) | Shehu Shagari Way, CBD |
| ph | `phAirport` | Omagwa Airport | 5.01697, 6.95018 | 110, -230 (off slab) | osm ([way/382275447](https://www.openstreetmap.org/way/382275447)) | Port Harcourt International Airport, Omagwa |
| ph | `uniport` | UNIPORT | 4.90450, 6.91700 | 43, -4 | chosen | University of Port Harcourt, Abuja campus, Choba (no single campus outline in OSM; placed among its buildings by the senate) |
| ph | `home` | Home | 4.85490, 7.00000 | 210, 96 | chosen | fictional home; placed at the south end of Rumuokoro, toward town |
| ph | `upth` | UPTH | 4.89767, 6.92914 | 67, 10 | osm ([relation/9324138](https://www.openstreetmap.org/relation/9324138)) | UPTH, Alakahia |
| ph | `phHub` | PH tech hub | 4.82400, 7.00000 | 210, 158 | chosen | fictional tech hub; placed in GRA Phase 2 |
| ph | `phGra` | GRA | 4.77899, 7.01250 | 235, 249 | osm ([node/7108115544](https://www.openstreetmap.org/node/7108115544)) | Government Reserved Area |
| ph | `rumuola` | Rumuola lounge | 4.83700, 7.00500 | 220, 132 | chosen | fictional lounge; placed at Rumuola, by GRA |
| ph | `phMall` | Port Harcourt Mall | 4.77534, 7.01338 | 237, 256 | osm ([way/755344367](https://www.openstreetmap.org/way/755344367)) | Port Harcourt Mall, Azikiwe Road |
| ph | `pleasurePark` | Pleasure Park | 4.83734, 7.01126 | 233, 131 | osm ([relation/10577020](https://www.openstreetmap.org/relation/10577020)) | Port Harcourt Pleasure Park, Aba Road |
| ph | `creekRoad` | Creek Road Market | 4.75806, 7.02381 | 258, 291 | osm ([node/7108115534](https://www.openstreetmap.org/node/7108115534)) | Creek Road Market, Old Township |
| ph | `boleSpot` | Bole spot | 4.84000, 7.00000 | 210, 126 | chosen | fictional bole spot; placed off Ikwerre Road, Rumuola |
| ph | `oilBase` | Trans Amadi | 4.81612, 7.03161 | 274, 174 | osm ([relation/14256555](https://www.openstreetmap.org/relation/14256555)) | Trans-Amadi industrial layout |
| ph | `bonny` | Bonny jetty | 4.76100, 7.02300 | 257, 285 | chosen | boats to Bonny leave from the Old Township waterfront |
| ph | `phChurch` | Dominion Overflow Cathedral | 4.84083, 6.98606 | 182, 124 | chosen ([node/501345646](https://www.openstreetmap.org/node/501345646)) | fictional Pentecostal church (Dominion Overflow Cathedral); placed in Rumuokwuta as the game says |
| ph | `phStadium` | Liberation Stadium | 4.82492, 7.02193 | 254, 156 | osm ([way/178248417](https://www.openstreetmap.org/way/178248417)) | Liberation (Yakubu Gowon) Stadium, Elekahia |
| ph | `aba` | Aba Road | 4.83624, 7.03000 | 271, 133 | osm ([way/174011464](https://www.openstreetmap.org/way/174011464)) | Aba Road (Port Harcourt–Aba Expressway) |
| london | `home` | Home | 51.44532, -0.01975 | 157, 177 | chosen ([node/13878144](https://www.openstreetmap.org/node/13878144)) | fictional home; placed in Catford, South London |
| london | `tesco` | Tesco | 51.47171, -0.06988 | 99, 128 | osm ([node/9404364725](https://www.openstreetmap.org/node/9404364725)) | Tesco, Peckham |
| london | `warehouse` | Amazon, Tilbury | 51.46792, 0.35277 | 588, 135 (off slab) | osm ([way/512564324](https://www.openstreetmap.org/way/512564324)) | Amazon fulfilment centre, Tilbury |
| london | `carehome` | Care home | 51.48800, 0.06000 | 249, 98 | chosen | fictional care home; placed in Woolwich |
| london | `peckham` | Peckham Rye | 51.47001, -0.06941 | 100, 132 | osm ([node/6991125522](https://www.openstreetmap.org/node/6991125522)) | Peckham Rye station |
| london | `shoreditch` | Shoreditch | 51.52325, -0.07447 | 94, 33 | osm ([node/6991130547](https://www.openstreetmap.org/node/6991130547)) | Shoreditch High Street |
| london | `canary` | Canary Wharf | 51.50603, -0.01747 | 160, 65 | osm ([relation/14142123](https://www.openstreetmap.org/relation/14142123)) | Canary Wharf |
| london | `nhs` | NHS hospital | 51.45378, -0.01792 | 159, 161 | osm ([way/484298094](https://www.openstreetmap.org/way/484298094)) | University Hospital Lewisham |
| london | `homeOffice` | Home Office | 51.37786, -0.09923 | 65, 301 | osm ([node/469773455](https://www.openstreetmap.org/node/469773455)) | Lunar House, Croydon |
| london | `oxford` | Oxford Street | 51.51524, -0.14200 | 16, 48 | osm ([way/209692629](https://www.openstreetmap.org/way/209692629)) | Oxford Street |
| london | `dagenham` | Wedding hall | 51.54133, 0.14811 | 351, 0 | chosen ([node/596796167](https://www.openstreetmap.org/node/596796167)) | fictional wedding hall; placed in Dagenham |
| london | `church` | Nigerian church | 51.49000, 0.07000 | 261, 95 | chosen | a Nigerian church in Woolwich |
| london | `mosque` | Masjid al-Bayan | 51.48000, -0.05600 | 115, 113 | chosen | fictional mosque (Masjid al-Bayan), a converted Victorian building; placed at the south-east end of the Old Kent Road, Southwark |
| london | `tube` | The Tube | 51.49793, -0.04984 | 122, 80 | osm ([node/5700149213](https://www.openstreetmap.org/node/5700149213)) | Canada Water station, Zone 2 |
| toronto | `home` | Home | 43.79920, -79.29670 | 330, 45 | chosen | fictional basement; placed in L'Amoreaux, west Scarborough |
| toronto | `brampton` | Brampton | 43.68583, -79.75994 | 6, 154 | osm ([node/156801478](https://www.openstreetmap.org/node/156801478)) | Brampton |
| toronto | `timmies` | Tim Hortons | 43.76555, -79.41226 | 249, 77 | osm ([node/1125538308](https://www.openstreetmap.org/node/1125538308)) | a Tim Hortons in North York Centre |
| toronto | `downtown` | Downtown | 43.64800, -79.39600 | 260, 190 | chosen | downtown: Queen West by Spadina |
| toronto | `bay` | Bay Street | 43.64799, -79.37998 | 272, 190 | osm ([way/34109834](https://www.openstreetmap.org/way/34109834)) | Bay Street, Financial District |
| toronto | `eaton` | Eaton Centre | 43.65420, -79.38080 | 271, 184 | osm ([way/4321312](https://www.openstreetmap.org/way/4321312)) | CF Toronto Eaton Centre |
| toronto | `mississauga` | Mississauga | 43.59262, -79.64370 | 87, 244 | chosen ([way/680646318](https://www.openstreetmap.org/way/680646318)) | fictional wedding hall; placed in Mississauga City Centre |
| toronto | `ircc` | IRCC office | 43.64400, -79.52500 | 170, 194 | chosen | fictional IRCC office; placed in Etobicoke |
| toronto | `transfer` | Money transfer | 43.65601, -79.43524 | 233, 183 | chosen ([way/15560300](https://www.openstreetmap.org/way/15560300)) | fictional money transfer; placed by Dufferin Mall |
| toronto | `hospital` | Scarborough General | 43.75648, -79.24828 | 364, 86 | osm ([way/681295729](https://www.openstreetmap.org/way/681295729)) | Scarborough General Hospital |
| toronto | `church` | Fountain of Increase Parish | 43.69900, -79.79500 | -19, 141 | chosen | fictional Nigerian Pentecostal church (Fountain of Increase Parish); placed in west Brampton |
| toronto | `ttc` | TTC streetcar | 43.64900, -79.39500 | 261, 189 | chosen | Queen Street West streetcar stop |
| toronto | `mosque` | Al-Manara Islamic Centre | 43.75800, -79.28500 | 338, 85 | chosen | fictional large Islamic centre (Al-Manara Islamic Centre); placed in central Scarborough |
| houston | `home` | Home | 29.69900, -95.58800 | 153, 236 | chosen | fictional apartment complex; placed in Alief |
| houston | `alief` | Alief | 29.71106, -95.59633 | 146, 226 | osm ([node/151795342](https://www.openstreetmap.org/node/151795342)) | Alief |
| houston | `katy` | Katy | 29.78579, -95.82440 | -23, 162 | osm ([node/151699317](https://www.openstreetmap.org/node/151699317)) | Katy |
| houston | `heb` | H-E-B | 29.70740, -95.46978 | 240, 229 | osm ([way/280287748](https://www.openstreetmap.org/way/280287748)) | an H-E-B supermarket in southwest Houston, the mapped one nearest the game's Westheimer spot |
| houston | `medcenter` | Medical Center | 29.71008, -95.39734 | 294, 226 | osm ([node/10093698005](https://www.openstreetmap.org/node/10093698005)) | Texas Medical Center |
| houston | `galleria` | The Galleria | 29.73797, -95.46382 | 245, 203 | osm ([way/48486703](https://www.openstreetmap.org/way/48486703)) | The Galleria, Uptown |
| houston | `downtown` | Downtown | 29.75656, -95.36524 | 318, 187 | osm ([node/12401104926](https://www.openstreetmap.org/node/12401104926)) | Downtown Houston |
| houston | `midtown` | Midtown | 29.74312, -95.37504 | 311, 198 | osm ([way/1336645072](https://www.openstreetmap.org/way/1336645072)) | Midtown |
| houston | `uscis` | USCIS | 29.94800, -95.41500 | 281, 24 | chosen | USCIS Houston field office, Greenspoint |
| houston | `warehouse` | Amazon warehouse | 29.93414, -95.42838 | 271, 36 | chosen ([way/685773891](https://www.openstreetmap.org/way/685773891)) | an Amazon warehouse on the north side |
| houston | `dealer` | Car dealership | 29.68300, -95.27800 | 383, 250 | chosen | fictional dealership; placed on the Gulf Freeway (I-45) |
| houston | `i10` | I-10 billboard | 29.78400, -95.56000 | 173, 164 | chosen | a billboard on the Katy Freeway (I-10) |
| houston | `mosque` | Masjid an-Nakhlah | 29.70500, -95.55500 | 177, 231 | chosen | fictional purpose-built masjid with a courtyard (Masjid an-Nakhlah); placed on the Bellaire Blvd side of Alief |
<!-- venues:end -->
