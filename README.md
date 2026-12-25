# Japa

The emigration sim. A browser life sim with one shared world: hustle in Lagos, Abuja or Port
Harcourt, pass the English test, get the offer, face the embassy, then land in London, Toronto or
Houston and survive that too.

Design: [docs/GAME-DESIGN.md](docs/GAME-DESIGN.md). Everything tunable is in
[src/lib/game/config.ts](src/lib/game/config.ts) (rooms and furniture in
[src/lib/game/home.ts](src/lib/game/home.ts)).

## Run it

Needs Node 22 and pnpm.

```bash
pnpm install
cp .env.example .env
pnpm dev
```

Open http://localhost:5173. The SQLite file and VAPID keys are created on first boot under `data/`.
Verification emails print to the console until `RESEND_API_KEY` is set.

For testing, set these in `.env`:

- `TIME_SCALE=2000` turns a 24-hour visa wait into 43 seconds (every real-time wait is divided by it).
- `RATE_LIMIT=off` so Playwright can create accounts quickly. Never in production.

Dev-only pages (404 in a production build): `/dev/cards` (every share card), `/dev/world` (the globe),
`/dev/map` (city maps), `/dev/rooms` (every room shell), `/dev/characters` (the character kit),
`/dev/avatars`, and `/trailer`.

## What's in the game

See [docs/GAME-DESIGN.md](docs/GAME-DESIGN.md). Short version: Lagos, Abuja and Port Harcourt in 3D,
drawn from real OpenStreetMap geography, with 60-odd places, 30 careers, cars, businesses, land,
casino, football betting, gist feed, squads, dating and weddings, a weekly governor, sea plots, street
wahala, the hustles people fall for before they japa, a report-to-immigration button, timed shifts,
DMs, parties, radio, flights and jets, and a daily treasure hunt. Then three cities abroad.

Also in the game:

- **Japa Home** (`/play/home`): a 3D room designer for every home in all six cities, with real
  effects, a power model with shared NEPA blackouts, a style score, room boards and visit pages.
- **Visa letters and share cards**: refusal letters with reasons tied to your application, and
  story/post pictures for refusals, grants, scams, deportations, landings, rooms and the rich list.
- **The Japa Score quiz** (`/score`): a public, no-signup quiz with a shareable result.
- **Real-world maps and a world globe** (`/play/world`, the Japa desk).
- **Blender characters**: rigged characters in the look editor, portraits and rooms.

## Stack

- SvelteKit 3, Svelte 5 (runes), TypeScript strict. Tabs. `#lib/...` imports carry file extensions
  (SvelteKit 3 convention), and `dev` comes from `$app/env`.
- SQLite via better-sqlite3 and Drizzle. The schema is created on boot from
  `src/lib/server/db/migrate.ts`; new columns are added with `ensureColumn` (`db/index.ts`).
  `players.state` holds the player as JSON, and new fields get defaults in `players.ts` `withDefaults`.
- Server-authoritative engine in `src/lib/game/engine.ts`, pure and shared with the client. The client
  only sends intents. Every action runs in one transaction; a failed action changes nothing.
  Pre-rolled outcomes never reach the browser (`players.ts` `toClientState`).
- Rooms: rules in `src/lib/game/room.ts`, catalogue in `home.ts`, 3D in `src/lib/scene/room3d.ts`
  and `pieces.ts`, editor in `RoomEditor.svelte`.
- Three.js for the city (`src/lib/scene/city.ts`, `CityScene.svelte`), the globe
  (`src/lib/scene/globe.ts`, `WorldMap.svelte`) and characters (`src/lib/game/character.ts`, kit in
  `static/models/characters/`, built by `tools/blender/`). Real geography is prebuilt JSON in
  `src/lib/game/geo/` ([docs/MAPS.md](docs/MAPS.md)).
- Share cards: 2D canvas only, in `src/lib/share/` (loaded on the first Share tap). Letters in
  `src/lib/game/letters.ts`. The quiz scoring is `src/lib/score/jpi.ts`.
- Web push via VAPID. Installable PWA. Service worker in `src/service-worker/` (with an offline page).
- Env vars are declared in `src/env.ts` and imported from `$app/env/private`.

## Scripts

| Command | What |
|---|---|
| `pnpm dev` | dev server on :5173 |
| `pnpm build` then `pnpm start` | production build and Node server (adapter-node, port 3000) |
| `pnpm check` | svelte-check; must end at 0 errors |
| `pnpm test:e2e` | the Playwright suite against the running dev server (see Testing) |
| `pnpm sim uk study hustler techbro 1` | play a greedy bot through Act 1 and print how long it took |
| `pnpm sim casual` | the casual-player matrix: every start and route, 3 seeds, days to japa |
| `pnpm sim home` | room balance check: a furnishing player vs greedy (exits 1 if more than +10 %) |
| `pnpm sim checks` | exploit regressions: no money printer survives (exits 1 on failure) |
| `node --import tsx scripts/room-rules.ts` | room rule assertions |
| `N=500 node --import tsx scripts/room-fuzz.ts` | random room edits against every room shape; `SEED=` to vary |
| `node --import tsx scripts/share-checks.ts` | letters, refusal reasons, caption lengths, fail-state copy |
| `pnpm tsx scripts/geo/check.ts [city]` | sanity report on the geo data (exits 1 on broken data) |
| `pnpm tsx scripts/geo/build.ts [world lagos …]` | rebuild the geo data from Natural Earth and OpenStreetMap (downloads; see MAPS.md) |
| `pnpm tsx scripts/geo/preview.ts [city\|world]` | JPEG previews of the geo data |
| `pnpm dev:set <handle> cash=5000000 english=70` | patch a player's state for testing; `key=json:<JSON>`, `a,b` lists, `key=null`, `verify=1` |
| `pnpm exec tsx scripts/make-admin.ts <handle>` | grant /admin to a verified account (`--revoke` removes it) |
| `sh scripts/smoke-prod.sh` | build a throwaway production copy and check CSRF, cookies, headers and the fail-closed boot |
| `pnpm icons` | regenerate PNG icons |
| Blender: see `tools/blender/README.md` | rebuild the character kit (about 6 minutes, byte-identical output) |

## Testing

Start the dev server with `TIME_SCALE=2000` and `RATE_LIMIT=off` in `.env`, then `pnpm test:e2e`.
The suite (`tests/e2e/00`–`08`, 112 tests, about 11 minutes) runs in one worker, in file order, and
creates fresh throwaway accounts in the dev database each run. It renders 3D in software (SwiftShader),
where building the city, a globe or a character can freeze a page for several seconds; the helpers in
`tests/e2e/helpers.ts` (`settle()`, `recordToasts()`) wait those freezes out. Don't edit source files
while it runs: a hot reload mid-test fails the test.

Before a release, run all of: `pnpm check`, the four scripts above (room-rules, room-fuzz,
share-checks, geo/check), `pnpm sim checks`, the e2e suite twice, and `pnpm build`.

## Deploy

**With Docker** (any Linux machine, home network or a domain with https): `sh scripts/docker-setup.sh`.
The rest of this section is
for running `node build` yourself.

Any Node host with a persistent disk (Fly.io, Railway, a VPS). Set in the environment:

```
DATABASE_URL=/data/japa.db
ORIGIN=https://your-domain
# your real email; it only grants /admin once verified (or leave empty and use scripts/make-admin.ts)
ADMIN_EMAILS=
VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com
RESEND_API_KEY=...
MAIL_FROM="Japa <noreply@your-domain>"
TIME_SCALE=1
BET_SALT=a-long-random-secret
# leave unset (or 'on') in production; 'off' only for local end-to-end tests
RATE_LIMIT=on
# behind a reverse proxy (see below)
PROTOCOL_HEADER=x-forwarded-proto
HOST_HEADER=x-forwarded-host
ADDRESS_HEADER=x-forwarded-for
XFF_DEPTH=1
```

Then `pnpm build && node build`. `node build` does not read `.env`: pass these as real environment
variables.

- **ORIGIN** is the public URL, used in emails, push links and link previews. Production refuses to
  start while it is unset or still the localhost default, and warns when it is plain http (session
  cookies are Secure in production, so logins only stick over https).
- **BET_SALT** decides football results and the daily hunt (an HMAC keyed by it). Production refuses
  to start on a placeholder or anything shorter than 12 characters. Rotate it when you deploy this
  version over an older one: results from the old seed can be worked back to it.
- **TLS and PROTOCOL_HEADER.** Serve it behind TLS. adapter-node takes the request's scheme from
  `PROTOCOL_HEADER` and assumes https when it is unset, and the CSRF check compares form posts against
  that origin, so served over plain http every form POST gets a 403. Behind a proxy, set
  `PROTOCOL_HEADER=x-forwarded-proto` and `HOST_HEADER=x-forwarded-host`.
- **ADDRESS_HEADER and XFF_DEPTH.** Behind a proxy, also set `ADDRESS_HEADER=x-forwarded-for` and
  `XFF_DEPTH` to the number of proxies in front of the app (usually 1). Without them every request
  seems to come from the proxy, and every per-IP limit (login, signup, `/api/metric`, public
  profiles) becomes one bucket shared by all players. The server warns at boot when
  `PROTOCOL_HEADER` or `HOST_HEADER` is set without `ADDRESS_HEADER`.
- **Admin.** `pnpm exec tsx scripts/make-admin.ts <handle>` (verified accounts only), or list a
  verified address in `ADMIN_EMAILS`.
- `sh scripts/smoke-prod.sh` builds an isolated production copy and checks CSRF, cookies, headers and
  the fail-closed boot.
- The character kit (about 2.1 MB of GLB) and the map data are static files. Serve `/models/` with
  compression and long cache headers if your host allows it; the service worker also caches them.

One process, one SQLite file in WAL mode. That carries tens of thousands of players. When it stops
being enough, the Drizzle schema moves to Postgres mechanically; nothing in the engine knows which
database it is on. Existing databases are upgraded on boot (new columns and indexes are added). The
case-insensitive unique index on handles is skipped, with a warning, if the database already holds two
handles that differ only in case; clean those up and restart to get it.

## Licence

The code is [MIT](LICENSE). The city map data stays under the ODbL and other bundled assets keep their own terms: see
[NOTICE.md](NOTICE.md).

Some code comments name internal design specs (for example `PLACE-CHAT-SPEC`) that are not part of this repository. Contact
addresses at `japa.example` are placeholders: replace them before you host a copy.

## Attribution (required)

- **OpenStreetMap.** The six city maps and venue positions are derived from OpenStreetMap data,
  © OpenStreetMap contributors, under the Open Database License (ODbL 1.0). Every screen that draws a
  city map must show "© OpenStreetMap contributors" (`CityScene.svelte` does, linking to
  https://www.openstreetmap.org/copyright; the text is `OSM_ATTRIBUTION`). The files
  `src/lib/game/geo/{lagos,abuja,ph,london,toronto,houston,venues}.json` ship in the client bundle and
  stay under the ODbL: keep the licence note inside them. Details in [docs/MAPS.md](docs/MAPS.md).
- **Natural Earth** (the world globe) is public domain; crediting it is appreciated, not required.
- **Kenney** 3D models in `static/models/world/` are CC0 (see `LICENSE.txt` there).
- **Characters** in `static/models/characters/` are generated from code in `tools/blender/`; no
  third-party assets.
- **Fonts**: Fredoka and Plus Jakarta Sans from Google Fonts (SIL Open Font License), loaded from Google, not bundled.
- **Sounds and music**: CC0 or public domain; every source is on `/credits` (`src/lib/audio/credits.ts`).

## Monetization

In-world billboards (`/advertise` for the rate card, `/admin` to publish). Each slot tracks views and
taps (a view counts once per viewer an hour, a tap once a day). Leaderboards and the public counters
only count verified emails, so the numbers you quote to advertisers are numbers you can defend.

## Known gaps

- No password reset by email yet (a signed-in player can change their password).
- Chat is short polling, not websockets.
- Dev-mode service worker registration fails in some browsers (module worker from `/@fs/`). The
  production build is fine.
- Scripts still allow `'unsafe-inline'` in the CSP because of the boot script in `app.html`.
