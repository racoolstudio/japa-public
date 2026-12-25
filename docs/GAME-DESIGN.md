# Japa — game design

A browser life sim with one shared world. You are a young Nigerian in Lagos.
Act 1: hustle, save, pass the English test, get an offer, survive the visa.
Act 2: land in London, Toronto or Houston. Two jobs, rent in pounds, black tax,
winter. Endgame: PR, citizenship, the December IJGB flex, or come back for good.

Everything below is data in `src/lib/game/config.ts`. Tune there, not in code.

## Time

Real time. Everything is lazy: the server applies elapsed time
when the player next loads (`engine.tick`). A small in-process scheduler only
exists to send push notifications.

| Thing | Rate |
|---|---|
| Energy | +1 every 2 min while fed, up to the housing cap (70 / 100 / 110). Rest (a nap at home) gives 30 % of the cap back, once every 3 h, for −5 belle |
| Belle (hunger) | −1 every 10 min. Below 20, energy stops regenerating |
| Vibes (mood) | −1 every 60 min; ×1.25 while pressure is above 80, ×2 while hygiene is below 25 |
| Family pressure | +1 every 60 min in Nigeria, +1 every 50 min abroad (three calls home a day hold it under 80) |
| Rent | Due every Saturday 00:00 Lagos time, charged lazily |
| FX | A 28-day cycle: the naira weakens 0.25 % a day, compounding, for 26 days (about 6.7 % at the low), then "the CBN defends the naira" and it climbs back to the base rate over 2 days. A small wobble on top. Every run races a falling naira, but the trend never compounds over the game's lifetime (`FX_CYCLE`, `fxTrend`) |

Waiting for a decision (visa, Express Entry draw, H-1B lottery, US interview
appointment) is real time. That is the retention loop and the push moment.
`TIME_SCALE` in `.env` divides every wait for testing.

Pacing target: a focused hustler reaches abroad in about two weeks (`pnpm sim`: 14 days on
uk/study). A casual player (a session every 3 hours) takes 14–28 days, median about 21
(`pnpm sim casual`); the last week or so is saving the deposit, proof of funds and visa fee.

## Starts (the birth lottery)

| Start | Odds | Cash | Effect |
|---|---|---|---|
| Uncle in Canada | 25 % | ₦120,000 | +15 visa odds. Can borrow ₦300,000 once |
| Hustler | 55 % | ₦30,000 | Energy cap +10 |
| Trust fund | 20 % | ₦600,000 | Pressure starts at 40. "Daddy wants you in the family business" |

Every new life starts with energy at its cap (80/80 for a Hustler in a face-me, not 100/80). You choose
Lagos, Abuja or Port Harcourt; all copy that names "home" (the welcome, December, the returnee line,
street events) uses that city (`engine.homeName`).

## Stats

- **Cash** and **Savings**. Only savings count as proof of funds. Integer minor
  units in the player's current currency.
- **Energy** 0–cap. Every action costs energy.
- **Belle** 0–100. Eat to restore. Low belle stops energy regen.
- **Vibes** 0–100. Below 30 you cannot work and visa odds drop.
- **Pressure** 0–100. Rises with time, drops when you call home or send money.
  Above 80, vibes fall 25 % faster, and abroad the phone rings all shift: shift pay −15 %.
- **English** band ×10 (0 = never sat). Study builds progress, sitting the test
  converts progress into a band with some luck.

## City screen

Each city is a low-poly 3D isometric scene: one WebGL canvas
(Three.js), drag to pan, pinch or wheel to zoom, white pill labels projected from 3D positions over each
place, and billboards as textured panels standing in the scene. Tapping a pill opens that place's card:
distance and minutes, who is there, and a transport row where each mode shows its fare and energy, or
why it can't go ("Too far to walk"). Go plays the trip along real roads and opens the place's 3D
interior. An action at a place you are not at travels there first with the picked mode and charges the
fare only if the action goes through (SIM-SPEC §1). Fares follow the road distance, cost more at night
and in Lagos rush hour, and a transit pass makes London and Toronto buses and trains free. The workbar's
Clock in names the ride and its fare ("Clock in · Danfo ₦440 → Ojuelegba"), picks the cheapest sensible
mode, and asks first when the ride costs more than a third of the shift's pay.

Inside a venue, every spot is a labelled chip in a row above the list, with a matching ring on the floor.
Anything that costs money, changes your job or is a crime opens a small card with the price and effect
and needs a second tap ("Buy · ₦60,000"); a spend over a quarter of your cash, a crime or a job switch
asks once more. Only free, harmless spots (a regular's gist, Look around, a list section, opening a shop)
work on one tap. The Furniture spot exists only where furniture is sold (markets, malls, supermarkets,
the electronics market, the furniture market); it opens that shop's own list in the venue and delivers
to your home storage.

The scene is generated from real geography (see "Real-world maps and the globe" below).
`src/lib/game/map.ts` loads the city's OpenStreetMap layout (water, parks, roads, bridges, rail,
airports, district names, venue spots) and `src/lib/game/city3d.ts` and `src/lib/scene/city.ts` turn
it into a world: landmark buildings per pin, seeded filler buildings and trees on the free land, palms
along warm shorelines, bridges with railings, rail lines with ties. Each city has its own ground
colour, building paint and street van (a yellow danfo in Lagos, a red bus in London).
`CityScene.svelte` draws the camera and pins on demand; background life (cars, crowds) runs at 30 fps
on desktop and 20 fps on phones and the landing page, drops to 10 fps after 20 s without input and
pauses after 90 s (a tap wakes it). Shadows are redrawn once per 9 units of pan and once when the
camera stops. The map opens centred on the player, whose "Home YOU" pill wins label collisions, and a
billboard between the camera and the player fades out. "© OpenStreetMap contributors" sits in the
corner of every city map.

Red dots on pills mean attention: no job, hungry, low vibes, squatting, or a plan
that needs you. Pins that do not apply (Uncle without an uncle, Status in Lagos)
are hidden. Live billboard ads come from the `billboards` table; empty slots show
"Your ad here".

## Lagos

Jobs have 5 levels. Pay multipliers 1 / 1.3 / 1.7 / 2.2 / 3. Promotion after
8 / 20 / 40 / 70 shifts at the level, vibes ≥ 50. Exportable careers (tech,
nurse, accountant) unlock the Work routes abroad.

Housing sets the energy cap and a weekly vibes delta. Missing rent evicts you to
squatting at a friend's (cap 70, −5 vibes a week).

Leisure, food and study are flat-priced actions with cooldowns where noted.

## Japa desk

One active plan at a time: a destination (UK, Canada, USA) and a route (Study
or Work). Switching plans forfeits offers and pending applications.

Every amount shows the real-life figure greyed out next to the game figure.
The game ones are about a fifth of reality so a run is winnable in roughly two
weeks of casual play. The real ones are the joke.

| | UK | Canada | USA |
|---|---|---|---|
| Study: English | 6.0 | 6.0 | 6.0 |
| Study: offer odds / app | 45 % (£25) | 45 % (C$100) | 40 % ($75) |
| Study: tuition deposit | £1,000 | C$1,500 | $2,000 |
| Study: proof of funds | £1,500 (real £12,006) | C$2,500 (real C$20,635) | $2,500 (real I-20 amount, $30k+) |
| Study: visa fee | £1,266 incl. health surcharge | C$235 incl. biometrics | $535 incl. SEVIS |
| Study: base odds | 85 % | 40 % | 50 % |
| Study: wait | 24 h | 48 h | 12 h to interview, then a question |
| Work: needs | exportable career L3 | exportable L3, English 6.5 | exportable L4 |
| Work: offer | 15 % / app, free | Express Entry pool, draw every 24 h, 20 % | Employer 10 % / app, then H-1B lottery every 72 h, 25 % |
| Work: proof of funds | £1,270 (real: same) | C$2,000 (real C$14,690) | none |
| Work: visa fee | £1,754 | C$1,450 | $315 |
| Work: base odds | 90 % | 95 % | 95 % |
| Ticket | £650 | C$1,400 | $1,100 |

Odds modifiers: +15 Uncle start, +5 per half band of English above the minimum
(max +15), +10 if savings ≥ 2× proof of funds, −15 if vibes < 30. Fees are
burned on refusal. 10 % of decisions go to "administrative processing" for an
extra 24 h. Diversity Visa: Nigeria is not eligible. Shown, disabled, with the
fact.

US interview question (one, random): the answer shifts odds by −20 to +5.

## Abroad

Currency switches. Status: student, graduate (after 6 weeks as a student),
worker, PR, citizen.

- Students get at most 4 part-time shifts per rent week (the 20-hour rule). Every third week on a
  student visa (weeks 3 and 6) is a term break with no cap, as real student visas allow full-time work
  in the vacations (`engine.studentShiftCap`; the Shifts list shows "Term break · no cap").
- Workers, graduates and PR holders can work their career plus any part-time job.
- Getting to work costs a real trip, as everywhere else (the old flat per-shift ride cost is retired).
  A monthly transit pass makes buses and trains free in London and Toronto. Houston has no pass and no
  train: drive your own car or pay per trip for the METRO bus ($1.25) or a ride-hail.
- Winter is November to February in real time. Without a coat (£120 / C$150),
  energy regen drops 30 %. Houston has no winter and everyone will mention it.
- Black tax events spawn at random while abroad (about 0.7 a day). Send or refuse. Sending can go to
  a real player's handle (they receive naira at today's rate) or to "family". The ask grows with what
  home hears you earn: the listed amount × max(1, your best shift's pay in naira ÷ ₦200,000), so a
  student gets the listed ask and a Houston field engineer about 2.6×. Saying no costs +15 pressure and
  vibes, and calls home bring no relief for 24 hours after. Refusing every ask ends a run 6–15 % poorer
  than paying every ask, because pressure climbs past 80 and cuts shift pay.
- Weekly rent, same Saturday ritual, in local currency.

Milestones: landed, first pay, first winter, graduate, PR (8 weeks abroad,
savings ≥ threshold, status ≥ graduate/worker, then the fee from savings: £2,885 /
C$1,525 / $1,440), citizen (16 weeks + PR, pass the citizenship test, 75 % before
English, 15⚡, retake after 24 h; then the fee: £1,605 / C$630 / $760), IJGB
(fly to Lagos for 3 real days, vibes +40, pressure 0), returnee (end of run).

When PR and later citizenship open, the feed says so once and names the immigration office; the closed
Japa desk shows a "Next:" line with a button to that office.

## Shared world

Global and per-city chat (short polling). Leaderboards: score, fastest japa,
most sent home. Send money between players with a 2 % fee, cross-currency at
today's rate. World counters on the landing page.

Score = net worth in naira at today's rate + milestone points.

## Monetization

Billboard slots in-world: Lagos danfo, Lagos airport, London tube, Toronto TTC,
Houston freeway. Data in the `billboards` table, edited at `/admin`. Empty
slots say "Your ad here" and link to `/advertise`, which has a public rate card.

## Integrity

- All state changes happen in one SQLite transaction per action. The client
  sends intents, never values.
- Decisions are pre-rolled at application time and hidden until the wait ends,
  so reloading cannot re-roll.
- Per-user token bucket on actions and chat.
- Email verification is optional to play, but leaderboards and the public
  counters only count verified accounts. Advertisers get numbers they can trust.

## Features (added 2026-10-06)

Everything below is data-driven and server-authoritative, same as the core loop.

- **Places.** 33 in Lagos, 12–13 in each abroad city (`src/lib/game/places.ts`).
  Each is a composition of Kenney pieces on the 3D map; the sheet is assembled
  from whatever references the place: careers, food, activities, shop items, widgets.
- **Careers.** 17 Lagos careers with five titled levels (DJ, chef, stylist, bouncer,
  presenter, lawyer, banker, trader, lifeguard…). Pay comes from the level title,
  plus 3 % per level of the career's skill.
- **Skills.** Nine (cooking, charisma, fitness, coding, music, hustle, dance, comedy,
  photography). Every shift and activity adds a point.
- **Hygiene.** Decays; bathe at home or get a fresh cut. Below 25 blocks client-facing jobs.
- **Cars.** Twenty, Bajaj Boxer to Bugatti, with weekly upkeep and a weekly vibes flex.
  Your car is parked outside your home on the map. Trade-in at 60 %.
- **Businesses and land.** Passive income every Saturday; land appreciates 2 % a week.
- **Daily blessing.** Streak reward, resets if you miss a day (Lagos time).
- **Casino and football betting.** Two Eko League fixtures a day, odds seeded from the
  date, results decided server-side with `BET_SALT`, settled after the final whistle.
- **Gist feed.** 280-character posts tagged with a place, likes, per-city and global.
- **Squads.** Create or join with a code, private chat channel.
- **Family.** Dating → engaged → married between players, with a ₦2M wedding.
- **Governor.** Weekly election at the State House: pay to run, one vote each,
  winner governs next week and collects a stipend. Shown on the landing page.
- **Sea plots.** Rent a square of the lagoon for a week; your handle stands on it.
- **Street events in Lagos.** Police stops, NEPA bills, fuel scarcity (if you own a car),
  omo onile (if you own land), danfo change wahala, the yahoo offer that can get you detained.
- **Hustles on the Japa desk.** Express passport connection, Agent Emeka, the LinkedIn
  CoS seller, the 48-hour proof-of-funds loan, the IELTS special centre, the embassy slot
  agent, visa prophecy. Printed odds. Fake documents get the visa refused and a week-long
  ban from that country. A borrowed statement that passes marks you as *tainted*.
- **Report to immigration.** From any abroad player's profile. If they are tainted,
  50 % they are deported back to Lagos and you collect a bounty. If not, you pay a fine.
- **Passport.** Required before any visa. 48 hours at NIS, or the express hustle.

## Second feature pass (2026-10-06, later)

- **Three Nigerian cities.** Lagos, Abuja and Port Harcourt, each with its own map, places,
  careers, food, housing and activities. You choose where you are born. Careers are
  city-bound. Flights (economy to first class), the GIG night bus, and private jets move you.
- **Timed shifts.** Clock in, pay lands when the shift ends (12 real minutes), leaving early
  cuts 20 %. Good vibes add 10 %, bad hygiene removes 10 %. This is the loop fix for
  "earning money is boring".
- **Avatar and crowds.** Body, outfit and skin tone; your figure stands outside your home.
  Procedural crowds at busy places, cars that drive the roads.
- **Furnished homes.** Thirteen pieces with real effects: energy cap, hunger and hygiene decay,
  weekly vibes, and a generator that ends NEPA events. (Replaced by Japa Home, the 3D room designer:
  see the 10 October release below. The 13 names and keys live on as legacy keys.)
- **Direct messages**, knock, food gifts, bail for detained friends.
- **Parties.** Host at a hall with a pot, guests attend and pick 5–20 % of the pot each.
- **Radio requests.** Pay to put a song "on air"; the station shows what's playing.
- **Governor policies.** The sitting governor signs one law a week (owambe season, tax
  holiday, fuel subsidy, light for all, curfew). It changes the economy for everyone in
  Lagos and shows as a banner on the map and the landing page.
- **Player billboards.** Rent a real ad slot for a week with game money.
- **Daily hunt.** Money hidden at one place per city per day; "Look around" to find it.
- **Dreams.** Your signup dream gives +3 % odds at that country.
- **Landing page** is the live Lagos map with a floating header, chips and a signup card.

- **Black tax between real players.** Ask any player for naira with a reason; they send (pressure down) or say they are "managing too" (pressure up anyway).
- **Public economy page** at `/economy`: money supply, sent home, cars, businesses, weddings, a verified-only Rich List, ad views and taps. Computed live, never hand-edited.
- **Global chat is verified-only**; city, squad and direct chats are open to everyone.
- **LAPO loan** on the Hustler start, ₦12,000 every Saturday until ₦72,000 is paid.
- **First minute**: a checklist card with a +10 vibes reward, and a "jobs near you" card for jobless players.

- **Personality.** Pick two of eight traits at birth (Hustler, Lazy Bone, Clean Pikin, Night
  Crawler, Iron Belle, Sweet Mouth, Bookworm, Prayer Warrior). Each is one multiplier in the
  engine: skill gain, shift energy and pay, hygiene and hunger decay, night-time vibes, visa
  odds, study gain, pressure growth. Shown on Me and used in `visaOdds` parts.
- **Income tax.** ₦150,000 of shift pay a week is tax-free (£300 / C$550 / $390 abroad),
  then 10 % (20 % abroad) comes off each shift. Abroad, pay above £1,000 / C$1,800 / $1,300
  in a week is taxed at 40 %. The governor's tax holiday zeroes it for Lagos. The Me page
  says how much is still tax-free this week; `/economy` shows tax collected, all time.
- **Health insurance.** A 4-week HMO card from any hospital. Covers the hospital check-up and
  the clinic bill in the malaria event ("Insurance covered the clinic 🛡️").
- **The cabinet.** The governor appoints six commissioners (transport, works, lagoon affairs,
  owambe, light, japa affairs) by handle on `/play/gov`. Holders get a title on their profile
  and a ₦100,000 weekly allowance.
- **Campus.** Enrol at UNILAG, UNIPORT or UniAbuja (Gwagwalada) in one of five departments:
  acceptance fee, six lectures a semester (one every 8 hours, so a degree takes about a
  week of real time), an exam with a 1–5 grade, four semesters, a CGPA and a class. Graduates earn 10 % more per shift, start new jobs at level 2, get +5 at the
  embassy, and the matching degree waives the bootcamp, law school, nursing licence or ICAN
  requirement. Milestone "degree" is 300 points.
- **People here.** Every venue lists named NPCs with jobs, haunts and hours in Lagos time
  (DJ Tunde at Quilox 21:00–04:00, "Agent" Jide at the airport). "Gist" once a day each for
  vibes and a skill point. Busy venues also list real players active in the last ten minutes.
- **Embassy days.** In production (`TIME_SCALE=1`) every visa decision is rounded up to the
  next Monday or Thursday 09:00 Lagos, so the whole city hears together. The landing page
  shows the next drop and a "Japa'd this week" reel.
- **Desktop shortcuts.** M map, 1–9 places, H home, Esc close, J Japa, S stats, G gist,
  P phone, B board, V government, ? help.
- **Sponsors page** at `/sponsors`: every live board with its views and taps.

- **The phone.** A phone-shaped overlay (Phone in the nav, or P) with an app grid: Jobs,
  Messages (DM inbox, "message someone: @handle", city and squad rooms), Contacts, Bank
  (deposit and withdraw), Japa desk, Embassy (next drop and your plan), Family (relation and
  money requests), Gist, Rich List, Houses, Cars, Furniture, Campus, Hustle, JapaBet, Casino,
  Owambe, Radio, Send home, Gov house, Immigration (players abroad to report), Economy, My
  Ads, Settings. Live billboards appear as sponsored "NEW" apps. `/api/phone` feeds it;
  `/play?open=<placeId>` deep-links a venue sheet.
- **Avatars and the wardrobe.** `src/lib/game/avatar.ts` builds a Bitmoji-style character from
  primitives with cel (toon) shading: face shape, eyes, brows, mouth and beard; fifteen
  hairstyles (low cut, fade, 360 waves, afro, afro puff, curls, locs, box braids, cornrows, bun,
  ponytail, long weave, gele, durag, bald); and a wardrobe of tops, bottoms, shoes, hats,
  glasses and jewellery, each with a price, a tier (free, street, premium, luxury), a drip score
  and the shops that sell it. Tops, iro, skirts, fila and gele can be cut from Ankara, Adire,
  Aso-oke or stripes (canvas-drawn prints). Street clothes sell at Balogun, Computer Village,
  Wuse, PH Mall, Aba, Peckham, Brampton and Alief; premium at The Palms, Lekki, Jabi, GRA,
  Oxford Street, Eaton Centre and the Galleria; luxury at Eko Hotel, Transcorp, Oxford Street and
  the Galleria, where the door checks your net worth (chain ₦15m, Rolex ₦60m, crown ₦200m).
  Graduation gowns need the degree; puffers and boots are sold only abroad. `PlayerState.wardrobe`
  holds what you own; `buyCloth` buys, `setAvatar` refuses anything you do not own. Everyone is
  born in free clothes. The look editor (signup and Me) has tabs for body, face, hair, clothes
  and extras, lets you try on locked items and buy them in place. Drip (the sum of what you wear)
  shows on profiles. In winter abroad the coat, beanie and boots go on if you own the coat;
  otherwise the figure shivers.
- **Portraits.** `src/lib/game/portrait.ts` renders head-and-shoulders faces with one shared
  offscreen renderer, cached in memory and local storage, handed out as blob URLs, drawn only
  when they scroll into view. Faces appear on the board, gist, phone messages, "players around",
  the landing card and profiles.
- **Performance.** Crowd figures on the live map use a light version of the avatar (about 1,800
  vertices, one draw call); the player's own map figure too. The map caches its shadow map and
  only recomputes it when the camera moves or a model arrives; moving cars do not cast shadows.
  The look-editor preview renders on demand at 30 fps and pauses off screen.
- **Crime and the court.** "Shady business" at markets, parks and shops: pick a pocket,
  POS "network error", phone snatching in Nigeria; shoplifting and dipping the till abroad. Each
  has a catch chance (lower with Hustle levels). **Every crime, when caught, runs one justice
  path** (`src/lib/game/justice.ts`, owner's court rule): arrest and a night in the police cell;
  bail (the size of the fine, more with priors, refused for a repeat or high-value charge) lets
  you wait for court outside, free to work and move in your city but with the passport held (no
  flights, not even the December trip home or flying home for good; no visa, PR or citizenship) and no new crime; a court date one to three game days out,
  where you choose a plea (guilty: a shorter sentence, certain conviction; not guilty: a trial)
  and a defence (free legal aid, weak; a private lawyer, paid up front, better odds; an envelope
  never works and adds a charge). The server decides the verdict from the evidence (your priors) and your defence. Not guilty: released, no record, the bail
  comes back. Guilty: jail for days scaled by the crime and priors (no work, travel, shopping or
  applications; a few jail actions), a fine, restitution, the bail back, and an entry on your
  record; abroad a conviction ends in deportation after the sentence. Skip the court date and the
  bail is forfeited and a warrant stands: the next police contact is an arrest with no bail. The
  cell, the court and the jail are clear screens with a countdown (`Justice.svelte`).
  A shift you were on settles
  with the early-leave cut. No crime while on an IJGB holiday.
- **The night economy, the prophets and the street.** Sixteen more events from a writers'
  room: olosho nights and the morning after, sugar mummies, Yoruba demons, bottle girls and
  a ₦250,000 Moët bill, "the itch" and the clinic, Visa Sunday seed-sowing, Japa Oil, the
  mountain, a prophet's DM, a prophet's arrest, one-chance buses, and abroad: the Peckham
  link, church aunties, diaspora vigils and village-people calls. Three new hustles at the
  visa stage (the prophet's seed, Baba Agba's charm, Madam Ronke's "friend at the embassy"),
  six Lagos NPCs (Precious, Demola, Madam Ronke, Prophet Ezekiel, Baba Agba, Chairman the
  agbero) and five night activities with a dice roll afterwards: hook-up, olosho, sugar
  brunch, the visa vigil, suya under the bridge. `LeisureDef.risk` carries the downside
  (phone gone, clinic, a pledge list with your name on it); Hustle levels shave the odds.
- **In-engine trailer.** Buildings, trees and billboards standing between the trailer camera and
  its subject fade out, as do people and anything right next to the lens; billboards have painted
  backs.
  Pipeline: `/trailer` (dev only) renders the game's own cities with a scripted
  camera and no UI: `src/lib/trailer/runtime.ts` (camera paths, time of day, rain and snow,
  a walking avatar, an okada, a police car with lights, a plane, plus set dressing: shop signs,
  buka stalls, waving flags, raised arms), `shots.ts` (the shot list with captions and overlays
  drawn like the game's own cards), and the page draws kinetic captions. Every location is
  staged so it reads without sound: a sign naming the place and the people the caption talks
  about (Mama Tee's buka, Club Eko's bouncer and queue, the officer at the police stop, the
  prophet on his pulpit with a congregation, Agent Emeka at his desk, the Balogun police car
  sliding in, the embassy queue). Cameras frame subjects from the kerb with the venue behind,
  pull in closer for widescreen, and keep captions clear of faces. Trailer cast and signs use
  fictional names only (Club Eko, Embassy of Your Dreams, Mountain of Visa Fire).
  The 3D city construction now
  lives in `src/lib/scene/city.ts`, shared by the map component and the trailer.

## Release of 10 October 2026

Six bodies of work landed together. The map work is described in [MAPS.md](MAPS.md).

### Japa Home: the room designer

Every home in all six cities can now be seen and furnished in 3D at `/play/home` (D on desktop,
Phone › Furniture, or "Design" on the Home sheet).

- **Rooms.** 24 housing keys map onto 9 room shapes (`room.ts` `ROOM_SHAPES`, `HOUSING_ROOM`): the
  squatter's corner, the couch abroad, the face-me-I-face-you room, self-con, flat, shared room, the
  abroad room, the Toronto basement and the studio. Each has local detail: louvres behind burglar bars,
  a face-me corridor whose doors really face each other, the OCCUPIED toilet plate, PH soot, the London
  sash window with rain and mould, boots walking past the Toronto egress window.
- **Catalogue.** 90 pieces in `home.ts`, 61 on sale now (the other 29 are phase 2), plus wall paints
  and floors. Naira prices at home; abroad every piece has a fixed local price, not a naira price
  converted at today's rate. Shops are real places (Balogun, Computer Village, The Palms, Tesco,
  Brampton, Alief…), and some pieces need a bigger room or a net worth.
- **The editor.** Ghost pieces show the stat change before you buy; the cart shows the total and what
  share of your proof of funds it eats, warns about a style penalty, and asks for a second tap on a
  big order. Tap to place, nudge, rotate, box, sell; a 30-step undo; a List mode that does everything
  without the 3D view (accessible, and the fallback when WebGL is lost). Changes save after 1.2 s idle,
  on Done and on leaving the page. Your avatar hides while you edit.
- **Effects come only from placed pieces in the city you are in**, best of each kind: the bed sets
  the energy cap, plus weekly vibes, slower hunger and hygiene decay, cooking, bathing, study, winter
  heating, creator pay. Delivery vibes are paid once per checkout (at most +6, 2-hour cooldown), so
  cheap pieces are not a vibes farm.
- **Cooking needs a stove where you live** (update 3, 12 October; `COOKERS` and `cookerOf` in `room.ts`).
  Every home shows a kitchen that fits it: Tunde's kerosene stove in the squat, a corridor kitchen in
  the face-me-I-face-you room, a kitchenette in the self-con, a counter with a built-in gas cooker in the
  mini flat, and a fitted kitchen with an electric hob in every home abroad. Cook uses the best heat
  source there: your own gas cooker or kerosene stove, the room's own kitchen, an air fryer while it has
  power, or Tunde's stove or the corridor kitchen for ₦300 of kerosene on top of the food. The
  self-con's kitchenette has no burner of its own. With no stove, Cook offers "Buy a kerosene stove
  ₦8,000" and "Eat out", and the engine refuses a cook without one. You watch it: the figure walks to
  the stove, stirs a pot over a flame for about 3 s, then sits to eat.
- **Power.** Each Nigerian home gets fixed hours of light a day; appliances run at that share unless a
  power source covers their wattage. The 900 W generator carries bulbs, fan and fridge but not the
  AC, and burns fuel every week before rent (unpaid fuel switches it off). A prepaid meter ends the
  estimated-bill event; a mosquito net cuts malaria to ×0.4. Blackouts are shared: every home in the
  same light band goes dark at the same moment, moonlight comes through the louvres and the
  rechargeable lamp keeps glowing.
- **Style 0–100**, explained like `visaOdds`: a breakdown, live hints ("Add a lamp: +4") and a
  first-room checklist.
- **Money.** Resale is 40 / 50 / 60 % by tier. When the visa is granted, a two-tap Japa sale on the
  desk sells the room up. Moving re-lays your pieces; rooms are kept per city, and when you come back
  for good the family has kept your Nigerian room as you left it.
- **Social.** A Rooms tab on the board, split by city and size ("Best face-me in Lagos", "Best
  basement in Scarborough"), verified players only in production, top 6 as picture cards. A public
  read-only visit page at `/u/<handle>/home` (turn, zoom, tap a piece to see where it is sold) with
  Knock and Send a plate. A 1080×1350 room picture, drawn in the browser, for sharing.
- **Integrity.** One `?/home` action with its own rate-limit bucket and a 4 KB JSON cap. The server
  validates the final state on a cloned piece list (no overlap, no blocked door, nothing across a wall,
  caps per room), and a stale revision gets a 409. `scripts/room-rules.ts` (4,329 assertions) and
  `scripts/room-fuzz.ts` (random batches against every room shape) hold the rules.

### Visa letters and share cards

- **Pre-rolled outcomes stay on the server.** `players.ts` `toClientState` strips the hidden plan keys
  and `secret:` cooldowns before anything reaches the browser.
- **Letters.** `src/lib/game/letters.ts` turns each outcome into a letter with an id like
  `EYD/UK/26/048213`: granted, refused, scammed (an affidavit), deported, landed. A refusal lists up to
  three reasons taken from a snapshot of your application (thin funds, weak ties, a police record, a
  fake offer, "Daddy" as sponsor, a passport smelling of anointing oil…), each an official line plus
  the joke people screenshot. A grant carries the officer's note from your strongest odds part and
  says "Next stop: {city}" (the ticket is still to buy). The last 12 letters are kept.
- **Moments.** Big outcomes open a full-screen card that stays until you close it, with Share. A
  deception refusal says the plan, offer and deposit are void.
- **The card kit** (`src/lib/share/`) draws 1080×1920 story and 1080×1350 post pictures on a 2D
  canvas (no Three.js, loaded only when Share is tapped): refused, granted, scammed, deported, landed
  ("DAYS IT TOOK"), the rich-list card, the room and the quiz score. It shares through the system share
  sheet, falls back to a long-press overlay in in-app browsers, or downloads. Every fictional authority
  is "of Your Dreams"; no real one is named. Shares are counted anonymously through `/api/metric`.
- **Fail-state copy.** Every bad outcome in the feed carries a number and ends with an emoji or a
  closing quote (`scripts/share-checks.ts` checks this, the 140-character caption limit and that no
  real authority is named).

### The Japa Score quiz (`/score`)

A public, no-signup quiz built for sharing. Five questions, one per screen (savings, English, work,
ties at home, age), with a joke under every answer and country chips (🇳🇬 🇬🇭 🇰🇪 🇿🇦) that change the
money brackets and a few words. The result is a 3–97 % "Japa Probability Index" in one of five bands
(Village people are watching → Uncle-in-Canada energy), a suggested route, two strengths and one
wahala. Share my score (story or post), Copy caption, Challenge a friend (`/score?vs=n` shows "Your
friend got n %. Beat it."), Retake, and Play it for real, which opens signup with the dream already
picked. Nothing is gated and the optional name stays on the phone. About 50 KB of gzip JS and no
WebGL. `/`, `/score` and `/u/<handle>` carry large-image link previews.

### Real-world maps and the globe

- **City maps** for Lagos, Abuja, Port Harcourt, London, Toronto and Houston come from OpenStreetMap
  (water, parks, roads, bridges, rail, airports, district names), and every venue in `places.ts`
  sits at its real location, matched by name in OSM or hand-picked for fictional places (Home, Mama
  Tee's). Venues that fall outside a city's map show as signposts at the edge. The data is built
  offline by `scripts/geo` into `src/lib/game/geo/*.json`; nothing is fetched at runtime.
- **The world** comes from Natural Earth. `/play/world` (in the nav) is a 3D globe with pins for
  Nigeria and the three destinations, player counts per city, route arcs and who japa'd this week
  (`/api/world`, counts only, cached a minute; a returnee counts in neither). After you land, a plane
  flies the route once. The Japa desk and your plan card show the same globe, built only when on
  screen; there is a flat 2D fallback without WebGL, and reduced motion is respected.
- **Licence.** OSM data is ODbL 1.0: every city map shows "© OpenStreetMap contributors" linking to the
  copyright page, and the shipped geo JSON stays under the ODbL. See [MAPS.md](MAPS.md).

### Blender characters

The avatar is now a rigged character made in Blender: `static/models/characters/` holds two bodies
and a head kit (about 2.1 MB of GLB plus a manifest), built reproducibly by `tools/blender/build.py`
and loaded by `src/lib/game/character.ts`. It covers every Look option in `avatar.ts` (bodies, faces,
hairstyles, clothes, fabrics, winter wear) with skin hidden under clothes, cloth that follows the legs
and arms, and a sit shape for skirts and robes. It appears in the look editor at signup and on Me
(idle, a cheer after saving, the camera moves in for the face and hair tabs), in every portrait
(boards, gist, chat, profiles, share cards), and as the owner in higher-tier rooms. The old procedural
avatar still draws the crowds and takes over automatically on low-end devices, software WebGL, 2G or
data-saver connections (unless the kit is cached), after two failed loads, or with `?kit=off`.

### Audit and release fixes

A 155-finding audit (`.qa/fix/REPORT-*.md`) and a release review were fixed before this release.
The ones that change how the game plays or is run:

- **Exploits closed.** Land grows from its purchase date and sells with a 10 % fee; football results
  and the daily hunt come from an HMAC keyed by `BET_SALT`, odds carry an 8 % bookie cut; bets and
  borrowing are Nigeria only and pay in the stake's currency; no flying or quitting on a shift; jets
  give their bonus once a Lagos day; prophecy bonuses do not stack; casinos, bookies, parties and sea
  plots need a venue in your city; every number field is checked on the server.
- **Rules fixed.** Abuja and PH players can move house and keep their careers abroad (new oil
  careers in all three cities); winter only in London and Toronto; deportation bans the country for
  14 days, never touches citizens, and PR holders only at 3 arrests; arrests cost −5 visa odds each
  (at most −20); net worth values cars, jets and clothes at resale; leaving early, rent on move-in and
  the trust-fund allowance are fair; an 8-hour gap between lectures (a degree takes about a week).
- **Accounts and server.** DMs and squad chats are readable only by their members; admin by email
  needs a verified address; login is limited per account and network (only failures count, an
  unknown name gets the same answer); signup is one transaction with a case-insensitive unique handle;
  links expire after 24 h; "Log out of every device"; security headers and a CSP; production refuses
  to boot without ORIGIN or a real BET_SALT; billboard views count once per viewer an hour.
- **Interface.** Contrast and 44 px tap targets across the game, reduced motion, per-route titles and
  labelled fields; Moments cards for every big outcome; toasts that merge and queue; "Need ₦X more" on
  unaffordable buttons; a desktop side sheet; the HUD shows local time, the visa countdown and labelled
  stats with a one-tap fix for the worst one; an offline page; an in-game error page; faces that look
  at the camera; the Rooms board and profiles with room cards and milestone chips.
- **Balance.** The FX cycle, black tax with teeth, student term breaks and energy at the cap (all
  above). A greedy run takes about 14 days, a casual one a median of about 21.

Still not built: real-money wallet top-ups and paid music uploads, 3D interiors you walk
through, the embassy interview boss battle and BLUEPRINT-GAPS items 6–11 (proof-of-funds seasoning,
FX shocks and hedging, visa-centre slots, the airport turn-back, the family meeting), password reset.
