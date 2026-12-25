/**
 * Venue interiors and home pieces: rule checks (docs/SIM-SPEC.md §2.11, §3.8). Node only, plain assertions.
 *   npx tsx scripts/venue-rules.ts
 * Exits 0 when every check passes; prints each failure otherwise.
 *
 *  1. every place of the six cities has an interior except home, and nothing else does
 *  2. every template and variant in the table is one the contract names; venue3d builds every variant,
 *     headlessly, inside the §9 budgets (shell and props: draw calls, triangles), on both tiers,
 *     with exactly the slots interiors.ts slotsOf says
 *  3. every slot a spot or a table override names exists in its template, for a spread of players
 *  4. every clip in §2.6 and §2.7 is a SimClip; every job and leisure key has one
 *  5. PIECE_USES covers every catalogue item and every fixed prop used in a room shape, and nothing else;
 *     every use maps to a HOME_USE entry; POWERED uses are uses of their piece
 *  6. a dressed figure stays within PERF.figureTris (the kit manifest's own numbers), and a venue with
 *     its figures stays within the high and low budgets
 *  7. signs use fictional authority names; every clip fallback is a clip the old kit has
 *  8. (update 3) no single tap spends money or changes your job: only free, harmless options are oneTap,
 *     every priced button says its price, switching jobs asks "Quit X (n/m to promotion)?"; the furniture
 *     spot only where a furniture shop is (never a worship hall, club, bank, school, hotel) and it opens the
 *     in-venue shop; cooldowns read "Back in 23 h", never "1440 min"; every work spot has a view that sees
 *     the worker's chest and head (and the face of a seated one)
 *  9. (round 4) every prayer hall and church: the rows face the qibla (or the altar), straight and parallel to the wall,
 *     shoulder to shoulder with room for sujud; the imam alone in front at the mihrab, the minbar to its right; the women
 *     behind the screen; no table, chair or mat in a mosque; the congregation at its places in every mode, in step with the
 *     imam, never in yours; the full hall within the §9 budgets on both tiers; the salah's timeline the kit clip's;
 *     Jumu'ah only on Friday 13:00-14:30 Lagos; dressed for the mosque
 *     (hm M) the mosques abroad (London, Toronto, Houston): each its own building on the same hall; every mosque's rows
 *     face its real qibla (the great-circle bearing from its spot, and the hall's map yaw turns its mihrab wall onto it);
 *     the daily congregations at the sun's times on the city's clock, in order, Fajr's done before sunrise, every day of
 *     the year; Jumu'ah on Friday at the local khutbah (winter and summer), after Dhuhr and done before Asr every Friday,
 *     closed on Lagos time; the Pray and Jumu'ah actions abroad with Lagos's rules; no real church or mosque named
 * 10. (city-alive) offerAt is exactly the old /play and venueSpots derivations for every place and a spread of players;
 *     every lot of every city (the registry's, and a fixture per category a city's registry lacks): a home has no
 *     interior; every other category opens into its table's template, builds headlessly inside the §9 shell budgets on
 *     both tiers with its slots on walkable floor, its dressing its own among the category's lots in the city, its trade's
 *     furniture where the template's would say another trade (never dropping a boutique's rail), a mirrored
 *     lot slot for slot its twin's mirror image, a mosque's rows on the qibla from the lot; open, every key it offers has
 *     its option (needsAt agrees), its services post lotUse with their price, its job board opens the list, its keeper
 *     stands at a slot and has a spot; shut, every spot is grey with when it opens (the job board aside), nobody in
 * 11. (WORK-SPEC §11.2, "Routines") every one of the 65 jobs has a routine in its task family's file (38 by job, 27 by
 *     city:job; the five drive jobs flagged); every station resolves to a slot or a point inside its venue or workroom,
 *     on free floor unless it is a seat or a stage; a path from `in` to `front` of at most 7 m and between your consecutive
 *     stations; a view that sees you at every station you work at; the dressing inside the §10 budgets on both tiers,
 *     counted by its userData.routine tag; every workroom builds in budget; Now ≤ 40, sr ≤ 120, bubbles ≤ 70 and ≥ 8 a
 *     pool (W's files, when in); no banned name; every clip a SimClip with a fallback and an arm pose; hosts within the
 *     job's kinds and every kind hosted at every level; desk extras type off shift; NPC hours on the city's clock; the
 *     salon and Trans Amadi dressed for work off shift; the shift card's title for all 65 jobs; tickScreens ≤ once a second
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ABROAD_JOBS, ABROAD_LEISURE, CAMPUS, NG_JOBS, STARTS } from '../src/lib/game/config.ts';
import { PLACES } from '../src/lib/game/places.ts';
import { HOME_CATALOG } from '../src/lib/game/home.ts';
import { ROOM_SHAPES, CITY_CURRENCY, CITY_ORDER, HOUSING_ROOM, shapeOf } from '../src/lib/game/room.ts';
import { newPlayer } from '../src/lib/game/engine.ts';
import { isNgCity, type City, type PlayerState } from '../src/lib/game/types.ts';
import { againIn, barefootIn, compassPoint, HIJAB_READY, congregations, dressFor, hallLine, hallMode, INTERIORS, isJumuahSpot, JAMAAH_MIN, JOB_CLIP, LEISURE_CLIP, mosqueBearing, NOT_IN_VENUE, prayerDay, qiblaBearing, realSpot, SHOP_PANEL, shopItems, signOf, slotsOf, venueNpcs, venueSpots } from '../src/lib/game/interiors.ts';
import { act } from '../src/lib/game/engine.ts';
import { inWindow, JUMUAH_ABROAD, JUMUAH_PHASES, NPCS, windowNow, zoneClock } from '../src/lib/game/config.ts';
import { GameError } from '../src/lib/game/types.ts';
import { normalizeLook, WARDROBE } from '../src/lib/game/avatar.ts';
import { CLIPS, HOME_USE, PERF, PIECE_USES, POWERED, VARIANTS, VENUE_TEMPLATES, type SimClip, type SlotName, type VenueTemplate, type VenueVariant } from '../src/lib/sim/contract.ts';
import { FIXED, setRoundedBox } from '../src/lib/scene/pieces.ts';
import { buildCrowd, buildVenue, CROWD_MAX, CROWD_SCALE, crowdPose, hallScene, kitClipFor, RAKAH_S, SALAH_KEYS, workPose } from '../src/lib/scene/venue3d.ts';
const PI = Math.PI;
import { CAM_DIRS } from '../src/lib/scene/room3d.ts';
import { ABROAD_FOOD, CRIMES, ITEMS } from '../src/lib/game/config.ts';
import { interiorOf, offerAt, TRADE_RACK, TRADE_TEMPLATE, useFixtureLots } from '../src/lib/game/interiors.ts';
import { LOT_CATS, LOT_SERVICES, lotKeeper, lotOffer, lotOpen, lotOpensText, lotsOf, type Lot, type LotServiceKey } from '../src/lib/game/lots.ts';
import { galleryLots } from '../src/routes/dev/venues/fixtures.ts';
import { shiftCard, workroomFor } from '../src/lib/game/interiors.ts';
import { buildDressing, canDress, moversOf, type DressItem } from '../src/lib/scene/venue3d.ts';
import { buildPiece, releasePiece, sceneStats, tickScreens } from '../src/lib/scene/pieces.ts';
import { registerRoutines, routineFor } from '../src/lib/game/routine/schedule.ts';
import { PROP_KEYS, type Routine } from '../src/lib/game/routine/types.ts';
import { EVENT_KEYS, kindsFor, TASK_FAMILIES, TASK_JOBS } from '../src/lib/game/tasks.ts';
import { bannedIn, hasBanned } from '../src/lib/game/banned.ts';
import { DRIVE_KEYS, drivePlan, planIssues } from '../src/lib/game/drive.ts';
/** §5.8.8: no pressure in the copy (task-rules checks the cards and the chip words) */
const PRESSURE = /\b(hurry|is waiting|waiting for you|missed|angry)\b/i;

const failures: string[] = [];
let checks = 0;
const ok = (cond: unknown, msg: string): boolean => {
	checks++;
	if (!cond) failures.push(msg);
	return !!cond;
};
const section = (s: string) => console.log(`\n· ${s}`);

// ---------------------------------------------------------------- 1. every place → an interior
section('1. every place has an interior (home excepted)');
let venues = 0;
for (const city of CITY_ORDER) {
	const ids = new Set(PLACES[city].map((p) => p.id));
	for (const p of PLACES[city]) {
		if (p.id === 'home') {
			ok(!Object.hasOwn(INTERIORS[city], 'home'), `${city}: home must not have an interior (it is the room, §3)`);
			continue;
		}
		venues++;
		ok(Object.hasOwn(INTERIORS[city], p.id), `${city}:${p.id} (${p.name}) has no interior`);
	}
	for (const id of Object.keys(INTERIORS[city])) ok(ids.has(id), `${city}:${id} is in INTERIORS but is not a place`);
}
ok(venues === 101, `expected 101 venues (107 places minus 6 homes: round 4 had 98, hm M added the mosques in London, Toronto and Houston), found ${venues}`);
console.log(`  ${venues} venues`);

// ---------------------------------------------------------------- 2. templates build inside the budgets
section('2. templates and variants build headlessly inside the §9 budgets');
setRoundedBox(RoundedBoxGeometry as unknown as new (w: number, h: number, d: number, seg: number, r: number) => THREE.BufferGeometry);
const used = new Set<string>();
for (const city of CITY_ORDER) for (const d of Object.values(INTERIORS[city])) {
	ok((VENUE_TEMPLATES as readonly string[]).includes(d.template), `unknown template ${d.template}`);
	ok((VARIANTS[d.template] ?? []).includes(d.variant), `${d.template} has no variant ${d.variant} in the contract`);
	used.add(`${d.template}|${d.variant}`);
}
/** shell draw calls left for the figures: the stage needs room for you (kit) and the people */
const SHELL_CALLS = { high: 24, low: 18 } as const;
const worstShell = { high: { calls: 0, tris: 0, at: '' }, low: { calls: 0, tris: 0, at: '' } };
const built = new Map<string, ReturnType<typeof buildVenue>['slots']>();
for (const t of VENUE_TEMPLATES) {
	for (const v of VARIANTS[t]) {
		for (const tier of ['high', 'low'] as const) {
			// every variant builds, used by a place or not (the city wash of Lagos)
			const h = buildVenue(THREE, { template: t, variant: v, city: 'lagos', place: `${t}-${v}`, sign: 'TEST' }, { tier, night: tier === 'low' });
			const s = h.stats();
			const want = slotsOf(t, v);
			const have: Partial<Record<SlotName, number>> = {};
			for (const sl of h.slots) have[sl.name] = (have[sl.name] ?? 0) + 1;
			for (const [name, n] of Object.entries(want)) ok(have[name as SlotName] === n, `${t}/${v}: ${n} ${name} slots expected, built ${have[name as SlotName] ?? 0}`);
			for (const sl of h.slots) {
				const [W, D] = h.size;
				ok(Math.abs(sl.x) <= W / 2 && Math.abs(sl.z) <= D / 2, `${t}/${v}: slot ${sl.name}#${sl.i} outside the floor (${sl.x}, ${sl.z})`);
				// a raised slot (a stage) is reached by stepping up; everything else stops on free floor
				ok(h.free(sl.ax, sl.az) || h.info.open || (sl.floor ?? 0) > 0, `${t}/${v}: slot ${sl.name}#${sl.i} approach (${sl.ax}, ${sl.az}) is not walkable`);
			}
			ok(s.calls <= SHELL_CALLS[tier], `${t}/${v} ${tier}: shell ${s.calls} draw calls > ${SHELL_CALLS[tier]}`);
			ok(s.tris <= (tier === 'high' ? PERF.venue.shellTris : PERF.venue.low.tris / 2), `${t}/${v} ${tier}: shell ${s.tris} triangles over budget`);
			if (s.calls > worstShell[tier].calls) worstShell[tier] = { ...worstShell[tier], calls: s.calls, at: `${t}/${v}` };
			if (s.tris > worstShell[tier].tris) worstShell[tier] = { ...worstShell[tier], tris: s.tris };
			if (tier === 'high') built.set(`${t}|${v}`, h.slots);
			h.dispose();
		}
	}
}
console.log(`  worst shell: high ${worstShell.high.calls} calls (${worstShell.high.at}), ${worstShell.high.tris} tris; low ${worstShell.low.calls} calls, ${worstShell.low.tris} tris`);

// ---------------------------------------------------------------- 3. spot slots exist
section('3. every spot and table slot exists in its template');
const slotOk = (t: VenueTemplate, v: VenueVariant, s: SlotName) => (slotsOf(t, v)[s] ?? 0) > 0;
for (const city of CITY_ORDER) {
	for (const [place, d] of Object.entries(INTERIORS[city])) {
		for (const [key, r] of Object.entries(d.at ?? {})) ok(slotOk(d.template, d.variant, r.slot), `${city}:${place} '${key}' → slot ${r.slot} is not in ${d.template}/${d.variant}`);
		for (const [key, r] of Object.entries(d.at ?? {})) if (r.clip) ok(Object.hasOwn(CLIPS, r.clip), `${city}:${place} '${key}' clip ${r.clip} is not a SimClip`);
	}
}
/** a spread of players: a fresh life, every job of the city, a student abroad, a graduate */
function players(city: City, now: number): PlayerState[] {
	const base = (): PlayerState => {
		const p = { id: 1, ...newPlayer(1, 'simB_rules', Object.keys(STARTS)[0] as never, now, isNgCity(city) ? city : 'lagos') } as PlayerState;
		if (!isNgCity(city)) Object.assign(p, { city, phase: 'abroad', currency: CITY_CURRENCY[city], status: 'student', cash: 500_00 });
		return p;
	};
	const out = [base()];
	if (isNgCity(city)) for (const [k, j] of Object.entries(NG_JOBS)) if (j.city === city) out.push(Object.assign(base(), { job: k, jobLevel: 3 }));
	if (isNgCity(city)) out.push(Object.assign(base(), { uni: { dept: Object.keys(CAMPUS.depts)[0], semester: 2, lectures: 3, grades: [], done: false } }));
	else out.push(Object.assign(base(), { status: 'graduate' }), Object.assign(base(), { status: 'pr' }));
	return out;
}
let spotCount = 0;
const hours = [3, 9, 14, 21];
for (const city of CITY_ORDER) {
	for (const [place, d] of Object.entries(INTERIORS[city])) {
		for (const hr of hours) {
			const now = Date.UTC(2026, 9, 12, hr - 1, 0, 0);
			for (const p of players(city, now)) {
				Object.assign(p, { at: place });
				const spots = venueSpots(p, place, now);
				spotCount += spots.length;
				ok(spots.some((s) => s.kind === 'hunt'), `${city}:${place}: no "Look around" spot`);
				const ids = new Set<string>();
				for (const s of spots) {
					ok(!ids.has(s.id), `${city}:${place}: duplicate spot id ${s.id}`);
					ids.add(s.id);
					ok(slotOk(d.template, d.variant, s.slot), `${city}:${place}: spot ${s.id} → slot ${s.slot} missing in ${d.template}/${d.variant}`);
					ok(Object.hasOwn(CLIPS, s.clip), `${city}:${place}: spot ${s.id} clip ${s.clip} is not a SimClip`);
					ok(s.options.length > 0 || s.kind === 'people', `${city}:${place}: spot ${s.id} has no options`);
					for (const o of s.options) ok(!!(o.act || o.panel || o.disabled), `${city}:${place}: option "${o.label}" of ${s.id} does nothing`);
				}
				const npcs = venueNpcs(p, place, now, 0);
				ok(npcs.length <= 5, `${city}:${place}: ${npcs.length} people (max 5 besides you)`);
				ok(npcs.filter((n) => n.named).length <= 3, `${city}:${place}: more than 3 named NPCs`);
				for (const n of npcs) ok(slotOk(d.template, d.variant, n.slot), `${city}:${place}: ${n.key} stands at a missing slot ${n.slot}`);
				for (const n of npcs) ok(Object.hasOwn(CLIPS, n.clip), `${city}:${place}: ${n.key} clip ${n.clip} is not a SimClip`);
			}
		}
		// the built venue has every slot the spots use (the instances, not only the names)
		const sl = built.get(`${d.template}|${d.variant}`) ?? [];
		for (const s of Object.values(d.at ?? {})) ok(sl.some((x) => x.name === s.slot), `${city}:${place}: built ${d.template}/${d.variant} has no ${s.slot}`);
	}
}
console.log(`  ${spotCount} spots checked`);

// ---------------------------------------------------------------- 4. clips
section('4. every job and leisure clip is a SimClip');
const isClip = (c: string): c is SimClip => Object.hasOwn(CLIPS, c);
for (const [k, c] of Object.entries(JOB_CLIP)) ok(isClip(c), `JOB_CLIP.${k} = ${c} is not a SimClip`);
for (const [k, c] of Object.entries(LEISURE_CLIP)) ok(isClip(c.clip), `LEISURE_CLIP.${k} = ${c.clip} is not a SimClip`);
for (const k of Object.keys(NG_JOBS)) ok(Object.hasOwn(JOB_CLIP, k), `NG job ${k} has no clip (§2.6)`);
for (const city of CITY_ORDER) for (const k of Object.keys(ABROAD_JOBS[city] ?? {})) ok(Object.hasOwn(JOB_CLIP, k), `${city} job ${k} has no clip (§2.6)`);
for (const city of CITY_ORDER) for (const k of Object.keys(ABROAD_LEISURE[city] ?? {})) ok(NOT_IN_VENUE.has(k) || Object.hasOwn(LEISURE_CLIP, k), `${city} leisure ${k} has no clip (§2.7)`);
for (const [name, c] of Object.entries(CLIPS)) ok(isClip(c.fallback), `CLIPS.${name}.fallback ${c.fallback} is not a clip`);

// ---------------------------------------------------------------- 5. pieces and uses
section('5. PIECE_USES covers every catalogue item and fixed prop; every use has a HOME_USE');
const fixedKeys = new Set<string>();
for (const sh of Object.values(ROOM_SHAPES)) for (const f of sh.fixed) fixedKeys.add(f.key);
// variant patches add props too: read them from every housing's resolved shape
for (const [city, list] of Object.entries(HOUSING_ROOM)) for (const housing of Object.keys(list)) for (const f of shapeOf(city as City, housing).fixed) fixedKeys.add(f.key);
for (const k of Object.keys(HOME_CATALOG)) ok(Object.hasOwn(PIECE_USES, k), `catalogue item ${k} has no PIECE_USES entry`);
for (const k of fixedKeys) ok(Object.hasOwn(PIECE_USES, k), `fixed prop ${k} has no PIECE_USES entry`);
for (const k of Object.keys(PIECE_USES)) ok(Object.hasOwn(HOME_CATALOG, k) || fixedKeys.has(k) || Object.hasOwn(FIXED, k), `PIECE_USES.${k} is neither a catalogue item nor a fixed prop`);
for (const [k, uses] of Object.entries(PIECE_USES)) for (const u of uses) ok(Object.hasOwn(HOME_USE, u), `PIECE_USES.${k}: use ${u} has no HOME_USE entry`);
for (const [k, uses] of Object.entries(POWERED)) for (const u of uses) ok((PIECE_USES[k] ?? []).includes(u), `POWERED.${k}: ${u} is not a use of ${k}`);
for (const [u, h] of Object.entries(HOME_USE)) ok(isClip(h.clip), `HOME_USE.${u}.clip ${h.clip} is not a SimClip`);
console.log(`  ${Object.keys(HOME_CATALOG).length} catalogue items, ${fixedKeys.size} fixed props`);

// ---------------------------------------------------------------- 6. figures and the whole stage
section('6. a dressed figure and a full venue stay within the budgets');
const manifestPath = path.resolve(import.meta.dirname, '../static/models/characters/manifest.json');
const man = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { clips: Record<string, number>; tris?: Record<string, Record<string, number>>; figureTris?: { worst?: Record<string, { tris: number; look?: string }> } };
let worstFig = 0;
if (man.figureTris?.worst) for (const w of Object.values(man.figureTris.worst)) worstFig = Math.max(worstFig, w.tris);
else if (man.tris) {
	// the old manifest: the heaviest body + top + bottom + shoes + the heaviest head parts per body
	for (const sex of ['m', 'f']) {
		const t = man.tris[sex] ?? {};
		const head = man.tris.head ?? {};
		const max = (re: RegExp, tab: Record<string, number>) => Math.max(0, ...Object.entries(tab).filter(([k]) => re.test(k)).map(([, v]) => v));
		const fig = max(/^body_/, t) + max(/^top_/, t) + max(/^bottom_/, t) + max(/^shoes_/, t) + max(/^jewel_/, t) + max(/^hair_/, head) + max(/^beard_/, head) + max(/^glasses_/, head) + max(/^hat_/, head) + max(/^(eye|brow|mouth|eyeball)/, head) * 3;
		worstFig = Math.max(worstFig, fig);
	}
}
console.log(`  worst dressed figure: ${worstFig} triangles (budget ${PERF.figureTris})${man.figureTris ? '' : ' (estimated from the per-part table: the kit has no figureTris yet)'}`);
if (man.figureTris) ok(worstFig <= PERF.figureTris, `a dressed figure has ${worstFig} triangles > ${PERF.figureTris}`);
// you and two others as kit figures, the rest crowd figures, on the heaviest shell
const full = worstShell.high.tris + 3 * (worstFig || PERF.figureTris) + 3 * 1500;
ok(full <= PERF.venue.high.tris, `the heaviest venue with its figures: ${full} triangles > ${PERF.venue.high.tris}`);
const lowFull = worstShell.low.tris + 4 * 1500;
ok(lowFull <= PERF.venue.low.tris, `the heaviest low-tier venue with 4 crowd figures: ${lowFull} triangles > ${PERF.venue.low.tris}`);
console.log(`  heaviest high venue with figures: ${full} / ${PERF.venue.high.tris} triangles; low: ${lowFull} / ${PERF.venue.low.tris}`);

// ---------------------------------------------------------------- 7. signs, fallbacks
section('7. fictional authorities on signs; fallbacks the old kit has');
const REAL = /\b(HOME OFFICE|USCIS|IRCC|NIGERIA IMMIGRATION SERVICE|NIGERIAN IMMIGRATION|NIS\b|NPF\b|NIGERIA POLICE|EFCC|METROPOLITAN POLICE|SCOTLAND YARD|HMRC|CBP\b|FBI\b|RCMP\b|ROYAL CANADIAN MOUNTED)/i;
for (const city of CITY_ORDER) for (const place of Object.keys(INTERIORS[city])) {
	const s = signOf(city, place);
	ok(!REAL.test(s), `${city}:${place}: sign "${s}" names a real authority`);
	ok(s.length > 0 && s.length <= 60, `${city}:${place}: sign "${s}" is empty or too long`);
}
// hm M: no real church or mosque by name (places, signs, the leisure names, the NPCs' jobs): fictional names only
const REAL_FAITH = /\b(RCCG|REDEEMED CHRISTIAN|SALVATION MINISTRIES|WINNERS CHAPEL|LIVING FAITH|DAYSTAR|CHRIST EMBASSY|DEEPER LIFE|MOUNTAIN OF FIRE|MFM|HOUSE ON THE ROCK|DUNAMIS|COMMONWEALTH OF ZION|LATTER RAIN|NASFAT|ANSAR.?UD.?DEEN|JAMA.?ATU NASRIL|ISGH|ISLAMIC SOCIETY OF GREATER HOUSTON|ISLAMIC FOUNDATION OF TORONTO|EAST LONDON MOSQUE|OLD KENT ROAD MOSQUE|NEW PECKHAM MOSQUE|DARUL HIKMAH|SALAHEDDIN|JAME ABU BAKR|MASJID AL-?NOOR HOUSTON)\b/i;
for (const city of CITY_ORDER) {
	for (const p of PLACES[city]) ok(!REAL_FAITH.test(`${p.name} ${p.blurb}`), `${city}:${p.id}: "${p.name}" names a real church or mosque`);
	for (const place of Object.keys(INTERIORS[city])) ok(!REAL_FAITH.test(signOf(city, place)), `${city}:${place}: sign "${signOf(city, place)}" names a real church or mosque`);
	for (const [k, l] of Object.entries(ABROAD_LEISURE[city] ?? {})) ok(!REAL_FAITH.test(`${l.name} ${l.blurb} ${Object.values(l.nameAt ?? {}).join(' ')}`), `${city}: leisure ${k} "${l.name}" names a real church or mosque`);
	for (const [k, n] of Object.entries(NPCS[city] ?? {})) ok(!REAL_FAITH.test(`${n.name} ${n.job} ${n.line}`), `${city}: NPC ${k} (${n.job}) names a real church or mosque`);
}
const oldClips = new Set(Object.keys(man.clips));
// a clip plays itself, or its fallback, or the fallback's fallback (WORK-SPEC §9.1: trayWalk → carryWalk → walk)
const playable = (name: string, hops = 0): boolean => oldClips.has(name) || (hops < 3 && Object.hasOwn(CLIPS, name) && CLIPS[name as SimClip].fallback !== name && playable(CLIPS[name as SimClip].fallback, hops + 1));
for (const [name, c] of Object.entries(CLIPS)) ok(playable(name), `clip ${name}: neither it nor its fallbacks (${c.fallback} …) are in the kit`);

// ---------------------------------------------------------------- 8. taps, prices, the shop, the shift view
section('8. no one-tap spend, priced buttons, job-switch confirm, furniture shops, readable cooldowns, shift view');
/** actions that cost money, change your job or plan, start a shift or risk a cell: never on a single tap */
const LASTING = new Set(['eat', 'leisure', 'buy', 'takeJob', 'work', 'steal', 'enrol', 'lecture', 'exam', 'study', 'sitTest', 'applyPr', 'applyCitizenship']);
const NO_FURNITURE: ReadonlySet<VenueTemplate> = new Set(['worship', 'club', 'lounge', 'counter', 'classroom', 'office', 'gym', 'terminal', 'restaurant']);
let tapChecks = 0;
for (const city of CITY_ORDER) {
	for (const [place, d] of Object.entries(INTERIORS[city])) {
		ok(!(NO_FURNITURE.has(d.template) && Object.hasOwn(d.at ?? {}, 'furniture')), `${city}:${place}: a ${d.template} names a furniture spot (it sells no furniture)`);
		const now = Date.UTC(2026, 9, 12, 13, 0, 0);
		for (const p of players(city, now)) {
			Object.assign(p, { at: place, cash: isNgCity(city) ? 150_000_00 : 2_000_00 });
			// a player with a job and two shifts done, to see the switch confirm
			if (isNgCity(city) && !p.job) Object.assign(p, { job: Object.entries(NG_JOBS).find(([, j]) => j.city === city && j.place !== place)?.[0] ?? null, jobLevel: 1, jobShifts: 2 });
			for (const s of venueSpots(p, place, now)) {
				for (const o of s.options) {
					tapChecks++;
					const t = o.act?.type ?? '';
					if (LASTING.has(t)) ok(!o.oneTap, `${city}:${place}: ${s.id} "${o.label}" (${t}) runs on one tap`);
					if (o.oneTap) ok(!o.act || t === 'gist' || t === 'hunt', `${city}:${place}: ${s.id} "${o.label}" is oneTap but posts ${t}`);
					if (o.oneTap && o.panel) ok(!o.panel.startsWith('/'), `${city}:${place}: ${s.id} "${o.label}" leaves the venue on one tap (${o.panel})`);
					ok(!!(o.cta ?? o.label), `${city}:${place}: ${s.id} option has no words`);
					// a priced action says its price on its button
					if ((t === 'buy' || t === 'eat' || t === 'enrol' || t === 'study' || t === 'sitTest' || t === 'exam') && !o.disabled) ok(/[₦£$]|C\$/.test(o.cta ?? ''), `${city}:${place}: ${s.id} "${o.label}" button "${o.cta}" has no price`);
					// (WORK-SPEC §5.3, U's quitLine: "Quit X? You lose 2/8 shifts to promotion[ and your ⭐ 1 shift sooner]." or "Quit X? You leave level 5, the top.")
					if (t === 'takeJob' && p.job) ok(/^Quit .+\?( You lose (\d+\/\d+ shifts to promotion( and your ⭐ \d+ shifts? sooner)?|your ⭐ \d+ shifts? sooner)\.| You leave level \d+, the top\.)?$/.test(o.confirm ?? ''), `${city}:${place}: switching jobs does not ask "Quit X? You lose n/m shifts to promotion." (${o.confirm})`);
					for (const txt of [o.label, o.sub ?? '', o.disabled ?? '', o.cta ?? '', o.confirm ?? '', s.disabled ?? '']) ok(!/\b\d{3,} min\b|Again in/.test(txt), `${city}:${place}: ${s.id} reads "${txt}"`);
				}
				if (s.id === 'furniture') {
					ok(Object.hasOwn(d.at ?? {}, 'furniture'), `${city}:${place}: a furniture spot the table does not name`);
					ok(s.options.length === 1 && s.options[0].panel === SHOP_PANEL, `${city}:${place}: the furniture spot does not open the in-venue shop`);
					ok(shopItems(p, place).length > 0, `${city}:${place}: a furniture spot with nothing to sell`);
				}
			}
		}
	}
}
ok(againIn(1_440 * 60_000 - 60_000) === 'Back in 23 h', `againIn(23 h 59) reads "${againIn(1_440 * 60_000 - 60_000)}"`);
ok(againIn(90 * 60_000) === 'Back in 1 h 30 min', `againIn(90 min) reads "${againIn(90 * 60_000)}"`);
ok(againIn(12 * 60_000) === 'Back in 12 min', `againIn(12 min) reads "${againIn(12 * 60_000)}"`);
ok(!venueSpots(Object.assign(players('lagos', Date.now())[0], { at: 'mosque' }), 'mosque', Date.now()).some((s) => s.id === 'furniture'), 'Masjid Al-Mizan (Lagos) has a furniture spot');
ok(venueSpots(Object.assign(players('lagos', Date.now())[0], { at: 'balogun' }), 'balogun', Date.now()).some((s) => s.id === 'furniture'), 'Balogun Market has no furniture spot');
console.log(`  ${tapChecks} options checked`);
// the shift view: every work spot has a view that sees the worker (the stage turns the camera to it)
let workSpots = 0, turned = 0;
for (const city of CITY_ORDER) {
	for (const [place, d] of Object.entries(INTERIORS[city])) {
		const jobs = isNgCity(city) ? Object.entries(NG_JOBS).filter(([, j]) => j.city === city && j.place === place).map(([k]) => k) : Object.entries(ABROAD_JOBS[city] ?? {}).filter(([, j]) => j.place === place).map(([k]) => k);
		if (!jobs.length) continue;
		const h = buildVenue(THREE, { ...d, city, place, sign: signOf(city, place) }, { tier: 'high' });
		const now = Date.UTC(2026, 9, 12, 13, 0, 0);
		for (const job of jobs) {
			const p = players(city, now)[0];
			Object.assign(p, { at: place, ...(isNgCity(city) ? { job, jobLevel: 1 } : { status: 'worker' }) });
			const all = venueSpots(p, place, now);
			const sp = all.find((s) => s.kind === 'work' && s.id.includes(job));
			if (!ok(!!sp, `${city}:${place}: no work spot for ${job}`) || !sp) continue;
			const labels = [...new Set(all.filter((s) => s.slot === 'door' && s.door).map((s) => s.door!))];
			const sl = sp.slot === 'door' ? h.slot('door', sp.door ? labels.indexOf(sp.door) + 1 : 0) : h.slot(sp.slot);
			if (!ok(!!sl, `${city}:${place}: ${job} has no ${sp.slot} slot`) || !sl) continue;
			const wp = workPose(sl, sp.clip);
			workSpots++;
			let seen = -1;
			for (let v = 0; v < 4 && seen < 0; v++) {
				const facing = wp.yaw === null ? 1 : Math.cos(wp.yaw - Math.atan2(CAM_DIRS[v][0], CAM_DIRS[v][1]));
				if (h.blocked(wp.x, wp.z, wp.seat ?? null, v, sl.floor ?? 0) === 0 && facing > 0.3) seen = v;
			}
			if (seen > 0) turned++;
			ok(seen >= 0, `${city}:${place}: no view sees the ${job} worker at (${wp.x}, ${wp.z})`);
			ok(h.free(wp.x, wp.z) || (sl.floor ?? 0) > 0 || wp.seat !== undefined, `${city}:${place}: the ${job} worker stands on blocked floor (${wp.x}, ${wp.z})`);
		}
		h.dispose();
	}
}
console.log(`  ${workSpots} work spots seen from some view (${turned} with the camera turned)`);

// ---------------------------------------------------------------- 9. worship halls (round 4)
section('9. prayer halls and churches: the qibla, the rows, the imam alone in front, the women behind the screen, Jumu\'ah on Friday');
{
	const unit = (1.2 / 1.72) * CROWD_SCALE;
	/** a mannequin's sujud reaches this far ahead of its feet (the kit: about 1.1 kit metres) */
	const SUJUD = 1.12, HEEL = 0.12;
	const NEEDS: Record<string, string[]> = {
		mosque: ['mihrab', 'minbar', 'carpet', 'saff', 'shoeRacks', 'wudu', 'sistersWudu', 'womenScreen', 'calligraphy', 'windows'],
		pentecostal: ['pews', 'cross', 'pulpit', 'choir', 'keyboard', 'drums'],
		parish: ['pews', 'cross', 'altar', 'ambo', 'choir']
	};
	let halls = 0, hallChecks0 = checks;
	for (const city of CITY_ORDER) for (const [place, d] of Object.entries(INTERIORS[city])) {
		if (d.template !== 'worship') continue;
		halls++;
		const at = `${city}:${place}`;
		const h = buildVenue(THREE, { ...d, city, place, sign: signOf(city, place) }, { tier: 'high' });
		const hall = h.hall;
		if (!ok(!!hall, `${at}: a worship hall with no rows (hall info)`) || !hall) { h.dispose(); continue; }
		const mosque = d.variant === 'mosque';
		ok(hall.kind === (mosque ? 'mosque' : d.style ?? 'pentecostal'), `${at}: hall kind ${hall.kind}`);
		if (!mosque) ok(!!d.style, `${at}: a church with no style (parish or pentecostal)`);
		for (const f of NEEDS[hall.kind]) ok(hall.features.includes(f), `${at}: the hall has no ${f}`);
		if (mosque) {
			ok(['chandelier', 'pendants', 'lanterns'].some((f) => hall.features.includes(f)), `${at}: the hall has no light (chandelier, pendants or lanterns)`);
			// hm M: each building dressed for its city (the round-4 hall in Nigeria)
			const STYLE: Record<string, [string, string[]]> = {
				london: ['victorian', ['sashWindows', 'ironColumns', 'radiators', 'fireplace', 'encausticTiles']],
				toronto: ['centre', ['bigChandelier', 'geometricScreen', 'noticeScreen', 'marbleMihrab']],
				houston: ['courtyard', ['courtyard', 'arcade', 'palm', 'stainedGlass', 'horseshoeMihrab']]
			};
			const want = STYLE[city];
			ok((hall.style ?? 'hall') === (want?.[0] ?? 'hall') && d.hall === want?.[0], `${at}: the building is ${hall.style} (want ${want?.[0] ?? 'hall'})`);
			for (const f of want?.[1] ?? []) ok(hall.features.includes(f), `${at}: the ${want![0]} building has no ${f}`);
			// the qibla: the rows face the mihrab wall (local −z); the hall's map yaw turns that onto the great-circle bearing
			// to the Kaaba from the mosque's real spot (map: x east, z south, north −z)
			const spot = realSpot(city, place);
			const b = spot ? qiblaBearing(spot.lat, spot.lon) : NaN;
			ok(Number.isFinite(b) && hall.bearing === b && mosqueBearing(city, place) === b, `${at}: the hall's bearing ${hall.bearing} is not the qibla from its real spot (${b})`);
			const yaw = hall.mapYaw ?? NaN;
			// R_y(yaw)·(0, 0, −1) = (−sin yaw, 0, −cos yaw) must be the compass direction (sin b, −cos b)
			ok(Math.abs(-Math.sin(yaw) - Math.sin((b * PI) / 180)) < 1e-9 && Math.abs(-Math.cos(yaw) + Math.cos((b * PI) / 180)) < 1e-9, `${at}: the hall's map yaw ${yaw} does not turn the mihrab wall to ${b}°`);
			const EXPECT: Record<string, number> = { lagos: 63.3, abuja: 64.6, london: 119.0, toronto: 54.7, houston: 45.4 };
			ok(Math.abs(b - EXPECT[city]) < 0.6, `${at}: qibla ${b.toFixed(2)}° (published for ${city}: about ${EXPECT[city]}°)`);
			const hl = hallLine(city, place, Date.UTC(2026, 9, 13, 9, 0));
			ok(!!hl && hl.text.startsWith(`Qibla ${Math.round(b)}° ${compassPoint(b)}`), `${at}: the hall's line reads "${hl?.text}"`);
		}
		// every place faces the qibla (or the altar): the north wall, straight ahead
		const rowsPlaces = hall.places.filter((p) => p.section !== 'choir' && p.section !== 'band');
		for (const p of rowsPlaces) ok(Math.abs(Math.sin(p.yaw - hall.facing)) < 1e-9 && Math.cos(p.yaw - hall.facing) > 0, `${at}: place ${p.section} r${p.row} c${p.col} does not face the ${mosque ? 'qibla' : 'altar'}`);
		ok(Math.abs(Math.sin(hall.facing - PI)) < 1e-9 && Math.cos(hall.facing - PI) > 0, `${at}: the rows do not face the north wall`);
		// straight rows parallel to the wall: one z per row; shoulder to shoulder along it; room for sujud between rows
		const bySec = new Map<string, Map<number, typeof rowsPlaces>>();
		for (const p of rowsPlaces) {
			const m = bySec.get(p.section) ?? new Map();
			m.set(p.row, [...(m.get(p.row) ?? []), p]);
			bySec.set(p.section, m);
		}
		for (const [sec, rows] of bySec) {
			const zs: number[] = [];
			for (const [row, ps] of rows) {
				ok(ps.every((p) => p.z === ps[0].z), `${at}: ${sec} row ${row} is not straight`);
				zs.push(ps[0].z);
				const xs = ps.map((p) => p.x).sort((a, b) => a - b);
				const gaps = xs.slice(1).map((x, i) => x - xs[i]).filter((g) => g < 1.2);
				if (mosque) ok(gaps.every((g) => g >= 0.6 && g <= 0.72), `${at}: ${sec} row ${row}: places ${gaps.map((g) => g.toFixed(2)).join(',')} apart (shoulder to shoulder is 0.6-0.72 m)`);
				else ok(gaps.every((g) => g >= 0.6), `${at}: ${sec} row ${row}: places closer than 0.6 m`);
				for (const p of ps) ok(h.free(p.x, p.z), `${at}: ${sec} r${row} c${p.col} stands on blocked floor (${p.x}, ${p.z})`);
			}
			zs.sort((a, b) => a - b);
			for (let i = 1; i < zs.length; i++) ok(zs[i] - zs[i - 1] >= (mosque ? SUJUD * unit + HEEL * unit - 0.01 : 0.95), `${at}: ${sec} rows ${(zs[i] - zs[i - 1]).toFixed(2)} m apart (sujud needs ${(SUJUD * unit + HEEL * unit).toFixed(2)})`);
		}
		if (mosque) {
			const men = rowsPlaces.filter((p) => p.section === 'men'), women = rowsPlaces.filter((p) => p.section === 'women');
			ok(men.length >= 48 && women.length >= 16, `${at}: ${men.length} men's places, ${women.length} women's`);
			const first = Math.min(...men.map((p) => p.z));
			// the imam alone in front, at the mihrab, a metre and more ahead of the first row; his sujud clear of the wall
			ok(Math.abs(hall.front.x) < 0.7 && first - hall.front.z >= 1.0, `${at}: the imam (${hall.front.x}, ${hall.front.z}) is not alone in front of the first row (${first})`);
			ok(!hall.places.some((p) => p.z < first), `${at}: a place in front of the first row besides the imam`);
			ok(hall.front.z - SUJUD * unit > hall.wallZ + 0.05, `${at}: the imam's sujud reaches the qibla wall`);
			ok(first - SUJUD * unit > hall.front.z + HEEL * unit, `${at}: the first row's sujud reaches the imam`);
			ok(Math.abs(Math.sin(hall.front.yaw - hall.facing)) < 1e-9 && Math.cos(hall.front.yaw - hall.facing) > 0, `${at}: the imam does not face the qibla`);
			// the minbar to the right of the mihrab as the rows face it (facing north, the right is east), raised, facing the people
			ok(hall.pulpit.x > hall.front.x + 0.6 && hall.pulpit.y > 0.5 && Math.cos(hall.pulpit.yaw) > 0.99, `${at}: the minbar is not to the right of the mihrab, raised, facing the people`);
			// the women behind the screen (their sujud too); the men in front of it
			const sz = hall.screenZ ?? NaN;
			ok(women.every((p) => p.z - SUJUD * unit > sz + 0.05), `${at}: a woman's place too close behind the screen (sujud)`);
			ok(men.every((p) => p.z + HEEL * unit < sz - 0.3), `${at}: a man's place on or behind the women's screen`);
			// no table, chair or loose mat; four places of yours in the rows (the daily prayer and Jumu'ah, men and women)
			const sl = slotsOf(d.template, d.variant);
			ok(!sl.table && !sl.chair && !sl.bench && !sl.pew, `${at}: a mosque with a table, chair, bench or pew slot`);
			const mats = h.slots.filter((x) => x.name === 'mat');
			ok(mats.length === 4 && mats.filter((m) => m.section === 'men').length === 2 && mats.filter((m) => m.section === 'women').length === 2, `${at}: your places are not two in the men's rows and two in the women's section`);
			for (const m of mats) ok(m.place !== undefined && hall.places[m.place]?.section === m.section && hall.places[m.place].x === m.ax && hall.places[m.place].z === m.az, `${at}: your ${m.section} place #${m.i} is not a place in its rows`);
			ok(barefootIn(d), `${at}: shoes are not off in the prayer hall`);
		}
		// the congregation in every mode: at places, facing the qibla or the altar, never in your places, in step with the imam
		const free = new Set(h.slots.filter((x) => x.place !== undefined).map((x) => x.place!));
		const T = (dd: number, hh: number, mm: number) => Date.UTC(2026, 9, dd, hh - 1, mm);
		for (const t of [T(13, 10, 0), T(13, 13, 20), T(16, 13, 20), T(16, 13, 50), T(16, 14, 10), T(18, 10, 0), T(13, 23, 0), T(14, 18, 0)]) {
			const mode = hallMode(d, city, place, t);
			const sc = hallScene(hall, mode, { now: t, clock: (ms) => (ms - t) / 1000, seed: 11, free, max: 120 });
			const people = sc.members.filter((m) => m.tag?.startsWith('p:'));
			for (const m of people) {
				const i = Number(m.tag!.slice(2));
				const p = hall.places[i];
				ok(!!p && p.x === m.x && p.z === m.z && m.yaw === p.yaw, `${at} ${mode.kind}: ${m.tag} is not at its place`);
				ok(!free.has(i), `${at} ${mode.kind}: someone in your place ${i}`);
				if (mosque) ok(!!m.women === (p.section === 'women'), `${at} ${mode.kind}: a ${m.women ? 'woman' : 'man'} in the ${p.section}'s rows`);
			}
			ok(sc.members.length <= CROWD_MAX.men + CROWD_MAX.women, `${at} ${mode.kind}: ${sc.members.length} people (the crowd holds ${CROWD_MAX.men + CROWD_MAX.women})`);
			if (mosque) {
				const imam = sc.members.find((m) => m.tag === 'imam');
				ok(!!imam && !!sc.imam, `${at} ${mode.kind}: no imam`);
				if (mode.kind === 'jamaah' || (mode.kind === 'jumuah' && mode.phase === 'prayer')) {
					ok(sc.imam?.at === 'front', `${at} ${mode.kind}: the imam is not at the mihrab for the prayer`);
					const t0 = sc.imam?.act.kind === 'salah' ? sc.imam.act.t0 : NaN;
					ok(people.length > 0 && people.every((m) => m.act.kind === 'salah' && m.act.t0 === t0), `${at} ${mode.kind}: the rows are not in step with the imam`);
				}
				if (mode.kind === 'jumuah' && mode.phase === 'khutbah') {
					ok(sc.imam?.at === 'pulpit' && sc.imam.act.kind === 'hold' && sc.imam.act.pose === 'TALK', `${at}: no khutbah from the minbar`);
					ok(people.length >= 60 && people.every((m) => m.act.kind === 'hold' && ['J', 'CROSS'].includes(m.act.pose)), `${at}: the hall is not full and sitting for the khutbah (${people.length})`);
				}
				if (mode.kind === 'quiet') ok(people.length >= 2 && people.length <= 8, `${at}: ${people.length} people between the prayers`);
			} else {
				if (mode.kind === 'service' && sc.key.endsWith('praise') && hall.kind === 'pentecostal') ok(people.filter((m) => hall.places[Number(m.tag!.slice(2))].section === 'all').every((m) => m.act.kind === 'praise'), `${at}: the Sunday service is not standing in praise`);
				if (mode.kind === 'vigil') ok(people.some((m) => m.act.kind === 'hold' && m.act.pose === 'KP'), `${at}: nobody kneeling at the vigil`);
			}
		}
		// the budgets with the hall full: two kit figures (you, the imam) and the congregation (three calls)
		const crowd = buildCrowd(THREE, { church: !mosque });
		const full = hallScene(hall, mosque ? { kind: 'jumuah', phase: 'khutbah', start: 0, prayerAt: 1, afterAt: 2, end: 3 } : { kind: 'service', start: 0 }, { now: 0, clock: () => 0, seed: 3, free, max: 120 });
		crowd.set(full.members, 0);
		const cs = crowd.stats();
		const shell = h.stats();
		ok(shell.calls + 3 + cs.calls + 2 * 15 <= PERF.venue.high.calls, `${at}: the full hall ${shell.calls} + ${cs.calls} + 2 kit figures > ${PERF.venue.high.calls} draw calls`);
		ok(shell.tris + cs.tris + 2 * (worstFig || PERF.figureTris) <= PERF.venue.high.tris, `${at}: the full hall ${shell.tris} + ${cs.tris} + two figures > ${PERF.venue.high.tris} triangles`);
		crowd.set(full.members.slice(0, 44), 0);
		const low = buildVenue(THREE, { ...d, city, place, sign: signOf(city, place) }, { tier: 'low' });
		ok(low.stats().calls + 3 + crowd.stats().calls + 2 <= PERF.venue.low.calls && low.stats().tris + crowd.stats().tris + 1500 <= PERF.venue.low.tris, `${at}: the low tier's hall (44 people) over ${PERF.venue.low.calls} calls / ${PERF.venue.low.tris} tris`);
		console.log(`  ${at}: ${hall.kind}, ${hall.places.length} places, full hall ${full.members.length} people = ${cs.calls} calls ${cs.tris} tris on a ${shell.calls}-call ${shell.tris}-tri shell`);
		low.dispose();
		crowd.dispose();
		h.dispose();
	}
	ok(halls === 10, `expected 10 worship halls (5 mosques: Lagos, Abuja, London, Toronto, Houston; 5 churches), found ${halls}`);
	for (const c of ['london', 'toronto', 'houston'] as const) ok(INTERIORS[c].mosque?.variant === 'mosque' && barefootIn(INTERIORS[c].mosque), `${c} has no mosque`);
	// the salah's timeline: the kit clip's, from qiyam to qiyam in a rak'ah; the crowd and a kit figure agree on it
	ok(SALAH_KEYS[0][1] === 'Q' && SALAH_KEYS[SALAH_KEYS.length - 1][0] === RAKAH_S && SALAH_KEYS[SALAH_KEYS.length - 1][1] === 'Q', 'the salah does not run qiyam to qiyam in one rak\'ah');
	ok(SALAH_KEYS.every(([t], i) => i === 0 || t >= SALAH_KEYS[i - 1][0]), 'the salah timeline is not in order');
	for (const [t, pose] of [[2.5, 'R'], [5.9, 'S'], [7.3, 'J'], [8.5, 'S'], [0.6, 'Q']] as const) {
		const pa = crowdPose({ kind: 'salah', t0: 0, rakahs: 2 }, t + RAKAH_S);
		ok(pa[0] === pose && pa[1] === pose, `the rows at ${t} s into a rak'ah are in ${pa.join('/')} (the kit: ${pose})`);
		const k = kitClipFor({ kind: 'salah', t0: 0, rakahs: 2 }, t + RAKAH_S);
		ok(k.clip === 'salah' && Math.abs(k.time - t) < 1e-9, `a kit figure at ${t} s into the second rak'ah plays ${k.clip} @ ${k.time}`);
	}
	ok(kitClipFor({ kind: 'salah', t0: 0, rakahs: 2 }, 21).clip === 'salahSit' && crowdPose({ kind: 'salah', t0: 0, rakahs: 2 }, 22)[1] === 'J', 'after two rak\'ahs the rows and the kit do not sit for the tashahhud');
	// Jumu'ah only on Friday 13:00-14:30 Lagos; the daily prayer reads "Pray" any day
	const lp = (t: number) => Object.assign(players('lagos', t)[0], { at: 'mosque' });
	const spotAt = (t: number, id: string) => venueSpots(lp(t), 'mosque', t).find((s) => s.id === id || (id === 'jumuah' && isJumuahSpot(s)));
	for (const [t, open, what] of [[Date.UTC(2026, 9, 16, 12, 0), true, 'Friday 13:00'], [Date.UTC(2026, 9, 16, 13, 29), true, 'Friday 14:29'], [Date.UTC(2026, 9, 16, 11, 59), false, 'Friday 12:59'], [Date.UTC(2026, 9, 16, 13, 30), false, 'Friday 14:30'], [Date.UTC(2026, 9, 13, 12, 20), false, 'Tuesday 13:20'], [Date.UTC(2026, 9, 17, 12, 20), false, 'Saturday 13:20']] as const) {
		const j = spotAt(t, 'jumuah');
		ok(!!j && (open ? !j.disabled : !!j.disabled), `Jumu'ah at ${what}: ${j ? (j.disabled ?? 'open') : 'no spot'} (want ${open ? 'open' : 'closed'})`);
		if (j && !open && Object.hasOwn(ABROAD_LEISURE.lagos, 'jumuah')) ok(j.disabled === 'Fridays 13:00–14:30', `Jumu'ah closed at ${what} reads "${j.disabled}"`);
		const pray = venueSpots(lp(t), 'mosque', t).find((s) => s.id === 'leisure:worship');
		ok(pray?.label === (Object.hasOwn(ABROAD_LEISURE.lagos, 'jumuah') || !open ? 'Pray' : "Jumu'ah prayers"), `the daily prayer at ${what} reads "${pray?.label}"`);
	}
	// ---- hm M: the mosques abroad keep their city's clock
	{
		const DAYMS = 86_400_000, HOURMS = 3_600_000;
		const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
		const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
		let days = 0, fridays = 0, t0 = checks;
		for (const c of ['london', 'toronto', 'houston'] as const) {
			const j = JUMUAH_ABROAD[c]!;
			const w = ABROAD_LEISURE[c].jumuah?.window;
			ok(!!w && w.tz === j.tz && w.days.join() === '5' && w.from === j.winter && w.dst?.from === j.summer && w.to - w.from === JUMUAH_PHASES.after && w.dst.to - w.dst.from === JUMUAH_PHASES.after, `${c}: Jumu'ah's window is not Friday on ${j.tz} (winter ${hm(j.winter)}, summer ${hm(j.summer)}), from the khutbah to the prayer's end`);
			ok(ABROAD_LEISURE[c].worship?.nameAt?.mosque === 'Pray' && ABROAD_LEISURE[c].worship.places.includes('mosque') && !ABROAD_LEISURE[c].worship.window && ABROAD_LEISURE[c].worship.cooldownMs === ABROAD_LEISURE.lagos.worship.cooldownMs, `${c}: the mosque's daily Pray is not Lagos's rule (any time, once a day)`);
			// every day of 2026 and 2027: the five congregations at the sun's times, in order, each done before the next
			// prayer's time; Fajr's before sunrise; Isha's before midnight. Every Friday: the khutbah after Dhuhr, the prayer
			// done before Asr, and the hall in step with it
			let worstK = Infinity, worstA = Infinity;
			for (let t = Date.UTC(2026, 0, 1, 12); t < Date.UTC(2028, 0, 1); t += DAYMS) {
				days++;
				const pd = prayerDay(c, 'mosque', t)!;
				const at = Object.fromEntries(congregations(c, 'mosque', t).map((x) => [x.key, x.at])) as Record<string, number>;
				const tag = `${c} ${iso(t)}`;
				ok(pd.fajr < pd.sunrise && pd.sunrise < pd.dhuhr && pd.dhuhr < pd.asr && pd.asr < pd.maghrib && pd.maghrib < pd.isha && pd.isha < 24 * 60, `${tag}: prayer times out of order ${JSON.stringify(pd)}`);
				ok(at.fajr >= pd.fajr && at.fajr + JAMAAH_MIN <= pd.sunrise, `${tag}: Fajr's congregation ${hm(at.fajr)} is not between Fajr ${hm(pd.fajr)} and sunrise ${hm(pd.sunrise)}`);
				ok(at.dhuhr >= pd.dhuhr && at.dhuhr + JAMAAH_MIN <= pd.asr, `${tag}: Dhuhr's congregation ${hm(at.dhuhr)} out of its time`);
				ok(at.asr >= pd.asr && at.asr + JAMAAH_MIN <= pd.maghrib, `${tag}: Asr's congregation ${hm(at.asr)} out of its time`);
				ok(at.maghrib >= pd.maghrib && at.maghrib + JAMAAH_MIN <= pd.isha, `${tag}: Maghrib's congregation ${hm(at.maghrib)} out of its time`);
				ok(at.isha >= pd.isha && at.isha + JAMAAH_MIN <= 24 * 60, `${tag}: Isha's congregation ${hm(at.isha)} out of its time`);
				const clk = zoneClock(j.tz, t);
				if (clk.day !== 5) continue;
				fridays++;
				const from = clk.dst ? j.summer : j.winter;
				worstK = Math.min(worstK, from - pd.dhuhr);
				worstA = Math.min(worstA, pd.asr - (from + JUMUAH_PHASES.after));
				ok(from >= pd.dhuhr + 2, `${tag}: the khutbah at ${hm(from)} is not after Dhuhr (${hm(pd.dhuhr)})`);
				ok(from + JUMUAH_PHASES.after <= pd.asr - 2, `${tag}: Jumu'ah's prayer ends at ${hm(from + JUMUAH_PHASES.after)}, after Asr (${hm(pd.asr)})`);
				// (gate) the button's own window, as the engine reads it: it closes when the prayer is over, before Asr
				const wn = windowNow(w!, t);
				ok(wn.from === from && wn.to === from + JUMUAH_PHASES.after && wn.to <= pd.asr, `${tag}: Jumu'ah can be joined ${hm(wn.from)}–${hm(wn.to)}, past the prayer or Asr (${hm(pd.asr)})`);
				// that Friday in the hall: the khutbah, the prayer, the hall emptying, on the local clock; no Dhuhr congregation
				const midnight = t - clk.min * 60_000;
				const d = INTERIORS[c].mosque;
				const mode = (m: number) => hallMode(d, c, 'mosque', midnight + m * 60_000);
				ok(mode(from + 5).kind === 'jumuah' && (mode(from + 5) as { phase: string }).phase === 'khutbah', `${tag}: no khutbah at ${hm(from + 5)}`);
				ok((mode(from + JUMUAH_PHASES.prayer + 5) as { phase?: string }).phase === 'prayer', `${tag}: no Jumu'ah prayer at ${hm(from + JUMUAH_PHASES.prayer + 5)}`);
				ok((mode(from + JUMUAH_PHASES.after + 5) as { phase?: string }).phase === 'after', `${tag}: the hall is not emptying at ${hm(from + JUMUAH_PHASES.after + 5)}`);
				ok(mode(from - 1).kind !== 'jumuah' && mode(from + JUMUAH_PHASES.end).kind !== 'jumuah', `${tag}: Jumu'ah outside ${hm(from)}–${hm(from + JUMUAH_PHASES.end)}`);
				// (gate) the hall's "after" gives way to Asr's congregation when Asr comes first (a London December)
				ok(mode(at.asr + 1).kind === 'jamaah' && (mode(at.asr + 1) as { prayer?: string }).prayer === 'Asr', `${tag}: no Asr congregation at ${hm(at.asr + 1)} (${JSON.stringify(mode(at.asr + 1))})`);
				ok(mode(at.dhuhr + 1).kind !== 'jamaah', `${tag}: a Dhuhr congregation on a Friday`);
			}
			console.log(`  ${c}: Jumu'ah ${hm(j.winter)} (winter) / ${hm(j.summer)} (summer) on ${j.tz}; over 2026-27 the khutbah starts at least ${worstK} min after Dhuhr and the prayer ends at least ${worstA} min before Asr`);
			// a daily congregation in the hall at its time (13 Oct 2026), on the local clock
			const tue = Date.UTC(2026, 9, 13, 12);
			const clkT = zoneClock(j.tz, tue);
			for (const g of congregations(c, 'mosque', tue)) {
				const m = hallMode(INTERIORS[c].mosque, c, 'mosque', tue - clkT.min * 60_000 + (g.at + 2) * 60_000);
				ok(m.kind === 'jamaah' && m.prayer === g.name && m.rakahs === g.rakahs, `${c} 13 Oct: no ${g.name} congregation at ${hm(g.at + 2)} local (${JSON.stringify(m)})`);
			}
			// Jumu'ah's spot and the engine, on the local clock: open at the khutbah (summer: 16 Oct 2026; winter: 6 Nov 2026),
			// closed a minute before and at Lagos's 13:30, refused (spending nothing) with the local times; Pray any time
			const p0 = () => Object.assign(players(c, Date.UTC(2026, 9, 16))[0], { at: 'mosque', energy: 80 });
			for (const [y, mo, dd] of [[2026, 9, 16], [2026, 10, 6]] as const) {
				const noonish = Date.UTC(y, mo, dd, 12);
				const z = zoneClock(j.tz, noonish);
				const midnight = noonish - z.min * 60_000;
				const from = z.dst ? j.summer : j.winter;
				const open = midnight + (from + 10) * 60_000, before = midnight + (from - 1) * 60_000, lagos1330 = Date.UTC(y, mo, dd, 12, 30);
				const tag = `${c} ${iso(noonish)} (${z.dst ? 'summer' : 'winter'})`;
				ok(inWindow(w, open) && !inWindow(w, before) && inWindow(w, midnight + (from + JUMUAH_PHASES.after - 1) * 60_000) && !inWindow(w, midnight + (from + JUMUAH_PHASES.after) * 60_000) && !inWindow(w, open - DAYMS), `${tag}: Jumu'ah's window is not ${hm(from)}–${hm(from + JUMUAH_PHASES.after)} local`);
				// Lagos's Jumu'ah (13:30 Lagos) is a different hour on this clock: open only if the local window says so
				ok(inWindow(w, lagos1330) === (zoneClock(j.tz, lagos1330).min >= from && zoneClock(j.tz, lagos1330).min < from + JUMUAH_PHASES.after), `${tag}: Lagos 13:30 does not follow the local window`);
				const spot = (t: number) => venueSpots(Object.assign(p0(), {}), 'mosque', t).find((s) => s.id === 'leisure:jumuah');
				ok(!!spot(open) && !spot(open)!.disabled, `${tag}: the Jumu'ah spot is closed at the khutbah (${hm(from + 10)} local): ${spot(open)?.disabled}`);
				ok(spot(before)?.disabled === `Fridays ${hm(from)}–${hm(from + JUMUAH_PHASES.after)}`, `${tag}: a minute before, the Jumu'ah spot reads "${spot(before)?.disabled}"`);
				// (gate) once the imam has finished, a latecomer cannot start a khutbah of his own
				ok(!!spot(midnight + (from + JUMUAH_PHASES.after + 5) * 60_000)?.disabled, `${tag}: the Jumu'ah spot is open after the prayer (${hm(from + JUMUAH_PHASES.after + 5)})`);
				const pray = venueSpots(p0(), 'mosque', before).find((s) => s.id === 'leisure:worship');
				ok(pray?.label === 'Pray' && !pray.disabled, `${tag}: the daily prayer reads "${pray?.label}" (${pray?.disabled ?? 'open'})`);
				const ctx = (now: number) => ({ now, rng: () => 0.5, timeScale: 1, betSalt: 'venue-rules', anywhere: true });
				const pl = p0();
				const e0 = pl.energy;
				let why: string | null = null;
				try { act(pl, { type: 'leisure', key: 'jumuah' }, ctx(before)); } catch (e) { why = e instanceof GameError ? e.message : String(e); }
				ok(!!why && why.includes(`${j.clock} time`) && pl.energy === e0 && !pl.cooldowns.jumuah, `${tag}: Jumu'ah a minute early was not refused with the local times: ${why}`);
				let err: string | null = null;
				try { act(pl, { type: 'leisure', key: 'worship' }, ctx(before)); act(pl, { type: 'leisure', key: 'jumuah' }, ctx(open)); } catch (e) { err = e instanceof GameError ? e.message : String(e); }
				ok(err === null && (pl.cooldowns.jumuah ?? 0) > open && (pl.cooldowns.worship ?? 0) > before, `${tag}: Pray then Jumu'ah at the khutbah: ${err}`);
				let again: string | null = null;
				try { act(pl, { type: 'leisure', key: 'worship' }, ctx(open + HOURMS)); } catch (e) { again = e instanceof GameError ? e.message : String(e); }
				ok(!!again && /^Not yet/.test(again), `${tag}: Pray twice in a day was not refused like Lagos's: ${again}`);
			}
		}
		console.log(`  abroad prayer times: ${days} days, ${fridays} Fridays, ${checks - t0} checks`);
	}
	// dressed for the mosque: a woman's hair covered, a man's hat off unless a fila, shorts become trousers
	const lm = (o: Record<string, unknown>) => dressFor(INTERIORS.lagos.mosque, normalizeLook(o));
	// her hair covered: the hijab once builder H's wardrobe has it (hm M), the gele until then; in every mosque
	for (const [c, pl] of [['lagos', 'mosque'], ['abuja', 'nationalMosque'], ['london', 'mosque'], ['toronto', 'mosque'], ['houston', 'mosque']] as const) {
		const her = dressFor(INTERIORS[c][pl], normalizeLook({ body: 'f', hair: 'afro', top: 'tee', bottom: 'shorts' }));
		ok(HIJAB_READY ? her.hat === 'hijab' && her.hair !== 'gele' : her.hair === 'gele' && her.hat === 'none', `${c}:${pl}: a woman's hair is not covered (${her.hair}, ${her.hat}; hijab ${HIJAB_READY ? 'ready' : 'not yet'})`);
		ok(her.bottom === 'iro' && her.top === 'buba', `${c}:${pl}: a woman's short clothes stay short`);
		// (gate) every top and bottom she can wear: in the hall her arms are covered to the wrist and her legs to the ankle
		for (const top of Object.keys(WARDROBE).filter((k) => WARDROBE[k].slot === 'top' && (!WARDROBE[k].body || WARDROBE[k].body === 'f')))
			for (const bottom of Object.keys(WARDROBE).filter((k) => WARDROBE[k].slot === 'bottom' && (!WARDROBE[k].body || WARDROBE[k].body === 'f'))) {
				const d = dressFor(INTERIORS[c][pl], normalizeLook({ body: 'f', top, bottom }));
				ok(['buba', 'senator', 'gown'].includes(d.top) && d.bottom !== 'shorts' && d.bottom !== 'skirt' && (d.top !== 'buba' || d.bottom === 'iro'), `${c}:${pl}: a woman in ${top}/${bottom} prays in ${d.top}/${d.bottom}`);
			}
		if (HIJAB_READY) ok(dressFor(INTERIORS[c][pl], normalizeLook({ body: 'f', hair: 'gele' })).hat === 'hijab', `${c}:${pl}: her gele keeps the hijab off`);
	}
	console.log(`  a woman in the mosque wears ${HIJAB_READY ? 'the hijab' : 'the gele (the hijab is not in the wardrobe yet)'}`);
	ok(lm({ body: 'm', hat: 'cap', bottom: 'shorts' }).hat === 'none' && lm({ body: 'm', bottom: 'shorts' }).bottom === 'trousers' && lm({ body: 'm', hat: 'fila' }).hat === 'fila', 'a man in the mosque keeps a cap or his shorts');
	// (gate) gold is not for men: his gold chain and gold earrings come off; a woman keeps hers (out of sight under the hijab)
	ok(lm({ body: 'm', jewelry: 'chain' }).jewelry === 'noJewelry' && lm({ body: 'm', jewelry: 'earrings' }).jewelry === 'noJewelry' && lm({ body: 'm', jewelry: 'beads' }).jewelry === 'beads', 'a man prays in his gold chain or gold earrings');
	// (gate) the hijab and the khimar are a woman's: a man's look cannot wear them
	ok(normalizeLook({ body: 'm', hat: 'hijab' }).hat === 'none' && normalizeLook({ body: 'm', hat: 'khimar' }).hat === 'none' && normalizeLook({ body: 'f', hat: 'khimar' }).hat === 'khimar', 'a man can wear the hijab or the khimar');
	ok(dressFor(INTERIORS.lagos.church, normalizeLook({ body: 'f', hair: 'afro' })).hair === 'afro', 'a church changes your clothes');
	console.log(`  ${halls} halls, ${checks - hallChecks0} checks`);
}

// ---------------------------------------------------------------- 10. city-alive: offerAt and the lots' interiors
section('10. city-alive: offerAt is the old derivations for every place; every lot of every city opens into its interior');
{
	const c0 = checks;
	// (a) offerAt for every place (homes too) = what the /play page and venueSpots derived before (f3edcf8, +page.svelte 76-85)
	let offers = 0;
	for (const city of CITY_ORDER) {
		const now = Date.UTC(2026, 9, 13, 10, 0);
		const spread = players(city, now);
		spread.push(Object.assign(players(city, now)[0], { avatar: normalizeLook({ ...normalizeLook(players(city, now)[0].avatar), body: 'f' }) }));
		spread.push(Object.assign(players(city, now)[0], { avatar: normalizeLook({ ...normalizeLook(players(city, now)[0].avatar), body: 'm' }) }));
		for (const pl of PLACES[city]) {
			for (const p of spread) {
				const ng = p.phase === 'ng';
				const o = offerAt(p, pl.id);
				const old = {
					jobs: ng ? Object.entries(NG_JOBS).filter(([, j]) => j.place === pl.id && j.city === p.city).map(([k]) => k) : [],
					shifts: !ng ? Object.entries(ABROAD_JOBS[p.city]).filter(([, j]) => j.place === pl.id).map(([k]) => k) : [],
					eat: Object.entries(ABROAD_FOOD[p.city]).filter(([, f]) => f.places.includes(pl.id)).map(([k]) => k),
					leisure: Object.entries(ABROAD_LEISURE[p.city]).filter(([, l]) => l.places.includes(pl.id)).map(([k]) => k),
					buy: Object.entries(ITEMS).filter(([, it]) => it.shop.includes(pl.id) && (it.phase === 'any' || it.phase === p.phase) && (!it.cities || it.cities.includes(p.city))).map(([k]) => k),
					widgets: [...(pl.widgets ?? [])],
					clothes: Object.entries(WARDROBE).filter(([, it]) => (it.shops ?? []).includes(pl.id) && (!it.body || it.body === p.avatar?.body)).map(([k]) => k),
					crimes: Object.entries(CRIMES).filter(([, c]) => c.places.includes(pl.id) && !!c.abroad === !ng).map(([k]) => k),
					npcs: Object.entries(NPCS[p.city] ?? {}).filter(([, n]) => n.haunts.includes(pl.id)).map(([k]) => k),
					wares: Object.hasOwn(INTERIORS[city][pl.id]?.at ?? {}, 'furniture') ? pl.id : null
				};
				const got = { jobs: o.jobs, shifts: o.shifts, eat: o.eat, leisure: o.leisure, buy: o.buy, widgets: o.widgets, clothes: o.clothes, crimes: o.crimes, npcs: o.npcs, wares: o.wares };
				offers++;
				ok(JSON.stringify(got) === JSON.stringify(old), `${city}:${pl.id}: offerAt differs from the old derivations: ${JSON.stringify(got)} vs ${JSON.stringify(old)}`);
				ok(o.lot === null && o.services.length === 0 && o.sectors.length === 0, `${city}:${pl.id}: a venue with lot services or a job board`);
			}
		}
	}
	console.log(`  offerAt = the old derivations at ${offers} place × player pairs`);

	// (b) every lot of every city (the registry's), and a fixture for any category a city's registry lacks
	const gl = galleryLots();
	useFixtureLots(gl.fixtures);
	const every: Lot[] = [];
	for (const city of CITY_ORDER) every.push(...lotsOf(city));
	every.push(...gl.fixtures);
	const T = Date.UTC(2026, 9, 13, 0, 0);
	/** a time this lot is open and one it is shut (Tuesday 13 Oct 2026, hour by hour; a bank on Sunday too) */
	const openAtT = (l: Lot) => { for (let h = 0; h < 48; h++) if (lotOpen(l, T + h * 3_600_000)) return T + h * 3_600_000; return null; };
	const shutAtT = (l: Lot) => { for (let h = 0; h < 24 * 7; h++) if (!lotOpen(l, T + h * 3_600_000)) return T + h * 3_600_000; return null; };
	const REAL_SIGN = /\b(SHOPRITE|MR BIGGS|CHICKEN REPUBLIC|GTBANK|GUARANTY TRUST|ZENITH|FIRST BANK|ACCESS BANK|UBA\b|TESCO|SAINSBURY|BOOTS|BARCLAYS|HSBC|LLOYDS|NATWEST|TIM HORTONS|SHOPPERS DRUG|RBC\b|TD BANK|SCOTIABANK|WALGREENS|CVS\b|WALMART|CHASE\b|WELLS FARGO|NHS\b|RCCG|MFM\b|WINNERS|DEEPER LIFE|CHRIST EMBASSY|ANSAR|NASFAT)/i;
	const tally = { lots: 0, residential: 0, builds: 0, spots: 0, closed: 0, keepers: 0, mirrored: 0, trades: 0 };
	// venues keep their own furniture: no trade on any of the 107
	// (WORK-SPEC §2.6: Mama Tee's Salon wears the salon trade's chairs and dryers, on and off shift)
	for (const city of CITY_ORDER) for (const [id, vd] of Object.entries(INTERIORS[city])) ok(vd.trade === undefined || (city === 'lagos' && id === 'salon' && vd.trade === 'salon'), `${city}:${id}: a venue with a lot's trade (${vd.trade})`);
	const worstLot = { calls: 0, tris: 0, at: '' };
	const seenDress = new Map<string, string>();
	const lowDone = new Set<string>();
	for (const l of every) {
		tally.lots++;
		const at = `${l.city}:${l.id} (${l.cat})`;
		const cat = LOT_CATS[l.cat];
		const d = interiorOf(l.city, l.id);
		if (cat.residential || !cat.interior) {
			tally.residential++;
			ok(d === null, `${at}: a home lot has an interior (its inside is the doorstep)`);
			continue;
		}
		if (!ok(!!d, `${at}: no interior`) || !d) continue;
		const ng = isNgCity(l.city);
		const want = ng ? cat.interior.ng : cat.interior.abroad;
		ok(d.template === cat.interior.template && (d.variant === want || (l.cat === 'office' && d.variant === 'hub')), `${at}: ${d.template}/${d.variant}, the table says ${cat.interior.template}/${want}`);
		ok((VARIANTS[d.template] ?? []).includes(d.variant), `${at}: ${d.template} has no variant ${d.variant}`);
		ok(d === interiorOf(l.city, l.id), `${at}: the interior is not memoised`);
		const sign = signOf(l.city, l.id);
		ok(sign.length > 0 && sign.length <= 60 && !REAL.test(sign) && !REAL_FAITH.test(sign) && !REAL_SIGN.test(sign), `${at}: sign "${sign}"`);
		// the dressing: from the id, the same twice, not shared with another lot of the category in the city (while looks last)
		ok(!!d.dress && /^#[0-9a-f]{6}$/.test(d.dress.accent) && /^#[0-9a-f]{6}$/.test(d.dress.wall), `${at}: no dressing`);
		// the trade's furniture (a chemist's shelves, a barber's chairs): its own template, and never the rail a boutique needs
		if (d.trade) {
			tally.trades++;
			const lo = lotOffer(l);
			ok(TRADE_TEMPLATE[d.trade] === d.template && (TRADE_RACK.has(d.trade) || !(lo.clothesAt || lo.clothesFabric)), `${at}: trade ${d.trade} on ${d.template}/${d.variant} (or it drops the rail the boutique stands at)`);
		} else ok(!Object.hasOwn(TRADE_TEMPLATE, l.cat) || TRADE_TEMPLATE[l.cat as keyof typeof TRADE_TEMPLATE] !== d.template || !!(lotOffer(l).clothesAt || lotOffer(l).clothesFabric), `${at}: a ${l.cat} without its trade's furniture`);
		if (d.dress) {
			const look = `${l.city}|${l.cat}|${d.variant}|${d.dress.accent}|${d.dress.wall}|${d.dress.mirror}`;
			const n = every.filter((x) => x.city === l.city && x.cat === l.cat).length;
			const looks = 6 * (d.template === 'worship' ? 1 : 2);
			if (n <= looks) ok(!seenDress.has(look), `${at}: looks the same as ${seenDress.get(look)}`);
			seenDress.set(look, l.id);
		}
		// it builds headlessly inside the §9 budgets, with the slots slotsOf names, inside the floor and reachable
		const h = buildVenue(THREE, { ...d, city: l.city, place: l.id, sign }, { tier: 'high' });
		tally.builds++;
		if (h.info.mirror) tally.mirrored++;
		ok(h.info.mirror === (!!d.dress?.mirror && d.template !== 'worship') && h.view0 === (h.info.mirror ? 1 : 0), `${at}: mirror ${h.info.mirror}, view0 ${h.view0}`);
		const s = h.stats();
		ok(s.calls <= SHELL_CALLS.high && s.tris <= PERF.venue.shellTris, `${at}: shell ${s.calls} calls ${s.tris} tris over the budget`);
		if (s.calls > worstLot.calls) Object.assign(worstLot, { calls: s.calls, at });
		worstLot.tris = Math.max(worstLot.tris, s.tris);
		const cnt: Partial<Record<SlotName, number>> = {};
		for (const sl of h.slots) cnt[sl.name] = (cnt[sl.name] ?? 0) + 1;
		for (const [name, n] of Object.entries(slotsOf(d.template, d.variant))) ok(cnt[name as SlotName] === n, `${at}: ${n} ${name} slots expected, built ${cnt[name as SlotName] ?? 0}`);
		const [W, D] = h.size;
		for (const sl of h.slots) {
			ok(Math.abs(sl.x) <= W / 2 && Math.abs(sl.z) <= D / 2, `${at}: slot ${sl.name}#${sl.i} outside the floor`);
			ok(h.free(sl.ax, sl.az) || h.info.open || (sl.floor ?? 0) > 0, `${at}: slot ${sl.name}#${sl.i} approach (${sl.ax}, ${sl.az}) is not walkable`);
		}
		ok(h.free(h.entry.to[0], h.entry.to[1]), `${at}: the way in (${h.entry.to}) is blocked`);
		// a mirrored lot is its twin's mirror image, slot for slot
		if (h.info.mirror) {
			const twin = buildVenue(THREE, { ...d, dress: { ...d.dress!, mirror: false }, city: l.city, place: l.id, sign }, { tier: 'high' });
			ok(twin.slots.length === h.slots.length && twin.slots.every((t, i) => { const m = h.slots[i]; return m.name === t.name && Math.abs(m.x + t.x) < 1e-9 && Math.abs(m.ax + t.ax) < 1e-9 && m.z === t.z && Math.abs(Math.sin(m.yaw + t.yaw)) < 1e-9 && Math.cos(m.yaw + t.yaw) > 0; }), `${at}: the mirrored slots are not the twin's mirror image`);
			ok(twin.stats().calls === s.calls && twin.stats().tris === s.tris, `${at}: mirroring changed the draw cost`);
			twin.dispose();
		}
		// a mosque lot: its rows face the qibla from its own spot
		if (h.hall?.kind === 'mosque') ok(h.hall.bearing === qiblaBearing(l.lat, l.lon), `${at}: the hall's bearing ${h.hall.bearing} is not the qibla from the lot (${qiblaBearing(l.lat, l.lon)})`);
		const lowKey = `${d.template}|${d.variant}|${l.city}`;
		if (!lowDone.has(lowKey)) {
			lowDone.add(lowKey);
			const lo = buildVenue(THREE, { ...d, city: l.city, place: l.id, sign }, { tier: 'low', closed: true });
			ok(lo.stats().calls <= SHELL_CALLS.low && lo.stats().tris <= PERF.venue.low.tris / 2, `${at}: the low tier's shell (shut) ${lo.stats().calls} calls ${lo.stats().tris} tris over the budget`);
			ok(lo.info.closed, `${at}: the shut build has no CLOSED board`);
			lo.dispose();
		}
		// open: the spots, the keeper, the services, the job board; what the lot offers is all there (needsAt agrees)
		const tOpen = openAtT(l);
		if (ok(tOpen !== null, `${at}: never open on a Tuesday`) && tOpen !== null) {
			for (const p of players(l.city, tOpen)) {
				Object.assign(p, { at: l.id, cash: ng ? 150_000_00 : 2_000_00 });
				const spots = venueSpots(p, l.id, tOpen);
				const o = offerAt(p, l.id);
				tally.spots += spots.length;
				ok(o.lot?.id === l.id, `${at}: offerAt does not know the lot`);
				ok(!spots.some((x) => x.kind === 'hunt' || x.kind === 'work'), `${at}: a hunt or a work spot at a lot`);
				const ids = new Set<string>();
				for (const sp of spots) {
					ok(!ids.has(sp.id), `${at}: duplicate spot ${sp.id}`);
					ids.add(sp.id);
					ok(slotOk(d.template, d.variant, sp.slot), `${at}: spot ${sp.id} → slot ${sp.slot} missing in ${d.template}/${d.variant}`);
					ok(Object.hasOwn(CLIPS, sp.clip), `${at}: spot ${sp.id} clip ${sp.clip}`);
					ok(sp.options.length > 0, `${at}: spot ${sp.id} has no options`);
					for (const op of sp.options) {
						ok(!!(op.act || op.panel || op.disabled || sp.id === 'keeper'), `${at}: option "${op.label}" of ${sp.id} does nothing`);
						if (op.act && ['eat', 'leisure', 'buy', 'steal', 'lotUse', 'study', 'sitTest'].includes(op.act.type)) ok(!op.oneTap, `${at}: ${sp.id} "${op.label}" runs on one tap`);
						if (op.act?.type === 'lotUse') ok(op.act.params.lot === l.id && o.services.includes(op.act.params.use as LotServiceKey) && (!!op.disabled || /[₦£$]/.test(op.cta ?? '')), `${at}: ${sp.id} posts ${JSON.stringify(op.act.params)} / "${op.cta}"`);
						for (const txt of [op.label, op.sub ?? '', op.disabled ?? '', op.cta ?? '']) ok(!/\b\d{3,} min\b/.test(txt), `${at}: ${sp.id} reads "${txt}"`);
					}
				}
				// every key the lot offers has its option (a key needsAt refuses here would vanish: L's index and this agree)
				const optKeys = (kind: string) => new Set(spots.flatMap((x) => x.options).filter((op) => op.act?.type === kind).map((op) => String(op.act!.params.key)));
				for (const k of o.eat) if (!NOT_IN_VENUE.has(k)) ok(optKeys('eat').has(k), `${at}: offers food ${k} but no option (needsAt?)`);
				for (const k of o.leisure) if (!NOT_IN_VENUE.has(k)) ok(optKeys('leisure').has(k), `${at}: offers ${k} but no option (needsAt?)`);
				for (const k of o.buy) ok(optKeys('buy').has(k), `${at}: sells ${k} but no option (needsAt?)`);
				for (const k of o.crimes) ok(optKeys('steal').has(k), `${at}: offers crime ${k} but no option (needsAt?)`);
				for (const w of o.widgets) if (w !== 'campus' && w !== 'travel') ok(spots.some((x) => x.id === `widget:${w}`) || ((w === 'study') && !ng), `${at}: widget ${w} has no spot`);
				for (const u of o.services) if (LOT_SERVICES[u].price[p.currency] !== undefined) ok(ids.has(`service:${u}`), `${at}: service ${u} has no spot`);
				ok(o.sectors.length === 0 || ids.has('widget:jobs'), `${at}: a job board with no spot`);
				ok(o.clothes.length === 0 || ids.has('clothes'), `${at}: clothes on offer but no rack`);
				ok(!o.wares || shopItems(p, l.id).length === 0 || ids.has('furniture'), `${at}: furniture on offer but no shop`);
				// the keeper: at a slot the template has, a role figure the stage draws with the kit; their line in the card
				const npcs = venueNpcs(p, l.id, tOpen, 0);
				const keeper = npcs.find((n) => n.key === 'role:keeper' || n.key === 'role:imam');
				const k = lotKeeper(l, tOpen);
				if (k) {
					tally.keepers++;
					ok(!!keeper && slotOk(d.template, d.variant, keeper.slot) && keeper.name === k.tag, `${at}: the keeper ${k.tag} is not standing at a slot (${keeper?.slot})`);
					ok(ids.has('keeper') && spots.find((x) => x.id === 'keeper')!.npc === keeper?.key, `${at}: no keeper spot tied to the keeper`);
				}
				ok(npcs.length <= 5 && npcs.every((n) => slotOk(d.template, d.variant, n.slot) && Object.hasOwn(CLIPS, n.clip)), `${at}: people ${npcs.map((n) => `${n.key}@${n.slot}`).join(', ')}`);
			}
		}
		// shut: every spot grey with when it opens, the job board aside; no keeper
		const tShut = shutAtT(l);
		if (tShut !== null) {
			tally.closed++;
			const p = Object.assign(players(l.city, tShut)[0], { at: l.id, cash: ng ? 150_000_00 : 2_000_00 });
			const spots = venueSpots(p, l.id, tShut);
			const why = lotOpensText(l, tShut);
			for (const sp of spots) {
				if (sp.id === 'widget:jobs') ok(!sp.disabled, `${at}: the job board is shut with the lot`);
				else ok(!!sp.disabled && sp.options.every((op) => !!op.disabled) && (!why || sp.disabled === why), `${at}: ${sp.id} is open while the lot is shut (${sp.disabled ?? 'open'}; want "${why}")`);
			}
			ok(!spots.some((x) => x.id === 'keeper') && !venueNpcs(p, l.id, tShut, 0).some((n) => n.key.startsWith('role:')), `${at}: the keeper is in while the lot is shut`);
		}
		h.dispose();
	}
	console.log(`  ${tally.lots} lots (${gl.fixtures.length} fixtures), ${tally.residential} homes (doorstep), ${tally.builds} interiors built (${tally.mirrored} mirrored, ${tally.trades} with their trade's furniture), ${tally.spots} spots, ${tally.keepers} keeper checks, ${tally.closed} shut checks`);
	console.log(`  worst lot shell: ${worstLot.calls} calls (${worstLot.at}), ${worstLot.tris} tris`);
	console.log(`  ${checks - c0} checks`);
}

// ---------------------------------------------------------------- 11. Routines (WORK-SPEC §11.2, builder R2)
section('11. Routines: every job has one; stations, paths, views, dressing, words, clips, hosts; NPC hours; titles');
{
	const c0 = checks;
	const FAMILY_FILES = TASK_FAMILIES as readonly string[];
	const all: Record<string, Routine> = {};
	for (const f of FAMILY_FILES) {
		const file = path.resolve(import.meta.dirname, `../src/lib/game/routine/families/${f}.ts`);
		if (!ok(fs.existsSync(file), `routine family file families/${f}.ts is missing`)) continue;
		const mod = (await import(file)) as { ROUTINES?: Record<string, Routine> };
		for (const [k, r] of Object.entries(mod.ROUTINES ?? {})) {
			ok(!Object.hasOwn(all, k), `routine ${k} is in two files`);
			ok(r.key === k, `routine ${k} says its key is ${r.key}`);
			ok(TASK_JOBS[k]?.family === f, `routine ${k} is in families/${f}.ts, its task family is ${TASK_JOBS[k]?.family}`);
			ok(r.lines === f, `routine ${k}: lines '${r.lines}', want '${f}' (W's pool file)`);
			all[k] = r;
		}
	}
	registerRoutines(all);
	// 1. every job has a routine: 38 Nigerian keys, 27 abroad
	const ngKeys = Object.keys(NG_JOBS);
	const abKeys = CITY_ORDER.filter((c) => !isNgCity(c)).flatMap((c) => Object.keys(ABROAD_JOBS[c] ?? {}).map((j) => `${c}:${j}`));
	ok(ngKeys.length === 38 && abKeys.length === 27, `expected 38 + 27 jobs, found ${ngKeys.length} + ${abKeys.length}`);
	for (const k of [...ngKeys, ...abKeys]) ok(Object.hasOwn(all, k), `job ${k} has no routine`);
	for (const k of Object.keys(all)) ok(ngKeys.includes(k) || abKeys.includes(k), `routine ${k} is not a job`);
	const DRIVE = ['okada', 'abjKeke', 'london:delivery', 'toronto:uber', 'houston:uber'];
	for (const k of DRIVE) ok(all[k]?.drive === true, `${k}: a drive job's routine without drive: true`);
	for (const k of Object.keys(all)) if (!DRIVE.includes(k)) ok(!all[k].drive, `${k}: drive: true on a job that does not drive`);
	// §11.2.1 and §11.2.7 for D's drive timelines (gate, 14 Oct: D's loop, R2's section had it pending): legs between
	// valid pins, no banned pin, segments end to end, the last leg home at endsAt, Now ≤ 40, sr ≤ 120, no banned word
	{
		let plans = 0;
		ok(DRIVE_KEYS.length === DRIVE.length && DRIVE.every((k) => DRIVE_KEYS.includes(k)), `drive.ts DRIVE_KEYS ${DRIVE_KEYS.join(',')} vs the five drive jobs`);
		for (const key of DRIVE_KEYS) for (const lvl of [1, 2, 3, 4, 5]) for (let i = 0; i < 40; i++) {
			const [city, job] = key.includes(':') ? (key.split(':') as [City, string]) : [({ okada: 'lagos', abjKeke: 'abuja' } as Record<string, City>)[key], key];
			const s0 = 1_760_000_000_000 + i * 7_919_000;
			const plan = drivePlan({ phase: key.includes(':') ? 'abroad' : 'ng', city, job, lvl, handle: `vr${i}`, startedAt: s0, endsAt: s0 + 720_000 });
			if (plan) {
				plans++;
				for (const why of planIssues(plan)) ok(false, `${key} L${lvl} seed ${i}: ${why}`);
			} else ok(!(key === 'okada' && lvl <= 4) && !(key === 'abjKeke' && lvl <= 2) && !key.includes(':'), `${key} L${lvl}: no drive plan`);
		}
		ok(plans > 0, 'drive plans were built');
		console.log(`  drive timelines: ${plans} plans checked (§11.2.1)`);
	}

	/** where a routine plays: its job's place (or its workroom) */
	const placeOf = (k: string): { city: City; place: string } => {
		if (Object.hasOwn(NG_JOBS, k)) return { city: NG_JOBS[k].city as City, place: NG_JOBS[k].place };
		const [c, j] = k.split(':') as [City, string];
		return { city: c, place: ABROAD_JOBS[c][j].place };
	};
	const WORDS = { now: 40, sr: 120, bubble: 70 };
	const kindsAll = (k: string) => new Set(TASK_JOBS[k]?.kinds.map((x) => x.k) ?? []);
	const builtFor = new Map<string, ReturnType<typeof buildVenue>>();
	const venueFor = (k: string, r: Routine) => {
		const { city, place } = placeOf(k);
		const d = r.room ? { template: r.room.template, variant: r.room.variant, sign: r.room.sign } : INTERIORS[city][place];
		const ck = `${city}|${place}|${r.room?.sign ?? ''}`;
		let h = builtFor.get(ck);
		if (!h) {
			h = buildVenue(THREE, { ...d, city, place, sign: r.room?.sign ?? signOf(city, place) }, { tier: 'high' });
			builtFor.set(ck, h);
		}
		return h;
	};
	/**
	 * gridPath (src/lib/scene/actor.ts, read only: that module pulls in character.ts and SvelteKit, so it cannot load
	 * here): A* over 4-connected free cells, then string pulling; the same walk the stage takes
	 */
	const gridPath = (w: number, d: number, free: (x: number, z: number) => boolean, from: [number, number], to: [number, number], limit = 4000): [number, number][] | null => {
		const [sx, sz] = from, [gx, gz] = to;
		if (sx === gx && sz === gz) return [];
		if (gx < 0 || gz < 0 || gx >= w || gz >= d || !free(gx, gz)) return null;
		const key = (x: number, z: number) => z * w + x;
		const g = new Map<number, number>([[key(sx, sz), 0]]);
		const came = new Map<number, number>();
		const open: [number, number, number][] = [[Math.abs(gx - sx) + Math.abs(gz - sz), sx, sz]];
		let n = 0;
		while (open.length && n++ < limit) {
			let bi = 0;
			for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
			const [, x, z] = open[bi];
			open.splice(bi, 1);
			if (x === gx && z === gz) break;
			const gc = g.get(key(x, z))!;
			for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
				const nx = x + dx, nz = z + dz;
				if (nx < 0 || nz < 0 || nx >= w || nz >= d || !free(nx, nz)) continue;
				const k2 = key(nx, nz), ng = gc + 1;
				if (g.has(k2) && g.get(k2)! <= ng) continue;
				g.set(k2, ng);
				came.set(k2, key(x, z));
				open.push([ng + Math.abs(gx - nx) + Math.abs(gz - nz), nx, nz]);
			}
		}
		if (!came.has(key(gx, gz))) return null;
		const cells: [number, number][] = [];
		for (let k2 = key(gx, gz); k2 !== key(sx, sz); k2 = came.get(k2)!) cells.push([k2 % w, Math.floor(k2 / w)]);
		cells.reverse();
		const sight = (a: [number, number], b: [number, number]) => {
			const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 3);
			for (let i = 1; i < steps; i++) { const t = i / steps; if (!free(Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t))) return false; }
			return true;
		};
		const out: [number, number][] = [];
		let anchor: [number, number] = [sx, sz];
		for (let i = 0; i < cells.length; i++) { const next = cells[i + 1]; if (next && sight(anchor, next)) continue; out.push(cells[i]); anchor = cells[i]; }
		return out;
	};
	type Pt = { x: number; z: number; yaw: number | null; seat: number | null; floor: number; slot: boolean };
	const resolve = (h: ReturnType<typeof buildVenue>, st: Routine['stations'], name: string, depth = 0): Pt | null => {
		const s = st[name];
		if (!s || depth > 4) return null;
		if (s.slot) {
			const sl = h.slot(s.slot, s.i ?? 0);
			if (!sl || (s.i ?? 0) !== sl.i) return null;
			return { x: sl.ax, z: sl.az, yaw: s.yaw ?? sl.yaw, seat: s.seat ?? sl.seat ?? null, floor: s.floor ?? sl.floor ?? 0, slot: true };
		}
		if (s.at) return { x: s.at[0], z: s.at[1], yaw: s.yaw ?? null, seat: s.seat ?? null, floor: s.floor ?? 0, slot: false };
		if (s.from) {
			const b = resolve(h, st, s.from, depth + 1);
			if (!b) return null;
			const y = b.yaw ?? 0, [ox, oz] = s.off ?? [0, 0];
			return { x: b.x + ox * Math.cos(y) + oz * Math.sin(y), z: b.z - ox * Math.sin(y) + oz * Math.cos(y), yaw: s.yaw !== undefined ? y + s.yaw : y, seat: s.seat ?? null, floor: s.floor ?? 0, slot: false };
		}
		return null;
	};
	const cellPath = (h: ReturnType<typeof buildVenue>, a: Pt, b: Pt): number | null => {
		const [W, D] = h.size;
		const c = 0.5, gw = Math.round(W / c), gd = Math.round(D / c);
		const free = (cx: number, cz: number) => h.free(-W / 2 + (cx + 0.5) * c, -D / 2 + (cz + 0.5) * c);
		// the walkable cell a point steps off from: its own, else the nearest free cell centre within 0.6 m (a point
		// tucked against a counter or a wall, as behind a bar)
		const cell = (x: number, z: number): [number, number] | null => {
			let best: [number, number] | null = null, bd = 0.6;
			for (let cz = 0; cz < gd; cz++) for (let cx = 0; cx < gw; cx++) {
				const dd = Math.hypot(-W / 2 + (cx + 0.5) * c - x, -D / 2 + (cz + 0.5) * c - z);
				if (dd <= bd && free(cx, cz)) { best = [cx, cz]; bd = dd; }
			}
			return best;
		};
		const ca = cell(a.x, a.z), cb = cell(b.x, b.z);
		if (!ca || !cb) return null;
		const p = gridPath(gw, gd, free, ca, cb);
		if (!p) return null;
		let len = 0, px = a.x, pz = a.z;
		const pts = [...p.slice(0, -1).map(([cx, cz]) => [-W / 2 + (cx + 0.5) * c, -D / 2 + (cz + 0.5) * c] as [number, number]), [b.x, b.z] as [number, number]];
		for (const [x, z] of pts) { len += Math.hypot(x - px, z - pz); px = x; pz = z; }
		return len;
	};
	const SEATED = new Set<SimClip>(['sit', 'sitEat', 'sitType', 'ride']);
	let stationChecks = 0, pathChecks = 0, viewChecks = 0, beatChecks = 0, worstIn = { len: 0, at: '' };
	const lowSum = { calls: 0, tris: 0, at: '' }, highSum = { calls: 0, tris: 0, at: '' };
	for (const k of Object.keys(all)) {
		const base = all[k];
		const room = k === 'creator';
		for (const lvl of [1, 2, 3, 4, 5] as const) {
			const r = routineFor(k, lvl)!;
			const at = `${k} L${lvl}`;
			const beats = [...r.open, ...r.cycle, ...r.close, r.hold, ...(r.variants ?? []).map((v) => v.beat)];
			// 6, 7, 8: words, banned names, clips, hosts
			for (const b of beats) {
				beatChecks++;
				ok(b.now.length > 0 && b.now.length <= WORDS.now, `${at} beat ${b.id}: Now "${b.now}" is ${b.now.length} characters (≤ ${WORDS.now})`);
				if (b.sr !== undefined) ok(b.sr.length > 0 && b.sr.length <= WORDS.sr, `${at} beat ${b.id}: sr is ${b.sr.length} characters (≤ ${WORDS.sr})`);
				ok(!hasBanned(b.now) && !hasBanned(b.sr ?? ''), `${at} beat ${b.id}: a banned name in "${b.now}" / "${b.sr}" (${bannedIn(`${b.now} ${b.sr ?? ''}`)})`);
				for (const c of [b.clip, b.them?.clip].filter(Boolean) as SimClip[]) ok(Object.hasOwn(CLIPS, c) && Object.hasOwn(CLIPS, CLIPS[c].fallback) && !!CLIPS[c].arm, `${at} beat ${b.id}: clip ${c} is not a SimClip with a fallback and an arm pose`);
				ok(b.s[0] > 0 && b.s[0] <= b.s[1] && b.s[1] <= 120, `${at} beat ${b.id}: seconds ${b.s}`);
				ok(Object.hasOwn(r.stations, b.at), `${at} beat ${b.id}: station ${b.at} is not in stations`);
				if (b.them) ok(Object.hasOwn(r.stations, b.them.at), `${at} beat ${b.id}: their station ${b.them.at} is not in stations`);
				for (const kind of b.hosts ?? []) ok(kindsAll(k).has(kind), `${at} beat ${b.id}: hosts ${kind}, not one of ${k}'s kinds`);
				for (const pr of [b.hold?.R, b.hold?.L, b.them?.hold?.R].filter(Boolean)) ok(PROP_KEYS.includes(pr as never), `${at} beat ${b.id}: prop ${pr} is not a PropKey`);
			}
			const hosted = new Set(beats.flatMap((b) => b.hosts ?? []));
			for (const kind of kindsFor(k, lvl)) ok(hosted.has(kind), `${at}: no beat hosts ${kind}`);
			ok(r.cycle.length >= 3, `${at}: a cycle of ${r.cycle.length} beats`);
			ok(r.open.length >= 1 && r.close.length >= 1, `${at}: no open or close beat`);
			for (const n of ['front', 'q1', 'q2', 'in']) ok(Object.hasOwn(r.stations, n), `${at}: no ${n} station`);
			for (const z of r.zone) ok(Object.hasOwn(r.stations, z), `${at}: zone names ${z}, not a station`);
			if (r.cast.coworker) ok(Object.hasOwn(r.stations, r.cast.coworker.at), `${at}: the co-worker's station ${r.cast.coworker.at} is missing`);
			const { city, place } = placeOf(k);
			for (const reg of r.cast.regulars ?? []) ok(Object.hasOwn(NPCS[city] ?? {}, reg), `${at}: regular ${reg} is not an NPC of ${city}`);
			for (const reg of r.cast.regulars ?? []) ok(!hasBanned(NPCS[city]?.[reg]?.name ?? ''), `${at}: regular ${reg}'s name is banned`);
			for (const e of r.events) ok(EVENT_KEYS.includes(e), `${at}: event ${e}`);
			for (const d of r.dress ?? []) {
				ok(d.kind === 'prop' ? PROP_KEYS.includes(d.name as never) : canDress(d.kind, d.name), `${at}: dressing ${d.kind} ${d.name} cannot be built`);
				if (typeof d.at === 'string') ok(Object.hasOwn(r.stations, d.at), `${at}: dressing at ${d.at}, not a station`);
			}
			if (r.room) ok(!!workroomFor(city, place, k.includes(':') ? k.split(':')[1] : k), `${at}: a room, but ${city}:${place} has no workroom for it`);
			if (room) continue; // the creator's stations are the room's (RoomStage resolves them)
			// 2, 3, 4: stations on free floor, paths, a view that sees you
			const h = venueFor(k, r);
			const pts = new Map<string, Pt>();
			for (const name of Object.keys(r.stations)) {
				const p = resolve(h, r.stations, name);
				stationChecks++;
				if (!ok(!!p, `${at}: station ${name} does not resolve (a missing slot?)`) || !p) continue;
				const [W, D] = h.size;
				ok(Math.abs(p.x) <= W / 2 && Math.abs(p.z) <= D / 2, `${at}: station ${name} (${p.x}, ${p.z}) is outside the ${W} × ${D} floor`);
				ok(h.free(p.x, p.z) || p.seat !== null || p.floor > 0 || p.slot, `${at}: station ${name} (${p.x}, ${p.z}) is not on free floor`);
				pts.set(name, p);
			}
			const fr = pts.get('front'), inn = pts.get('in');
			if (fr && inn) {
				const len = cellPath(h, inn, fr);
				pathChecks++;
				if (ok(len !== null, `${at}: no path from in to front`) && len !== null) {
					ok(len <= 7.05, `${at}: the path from in to front is ${len.toFixed(1)} m (≤ 7)`);
					if (len > worstIn.len) worstIn = { len, at };
				}
			}
			// your stations, in the order you walk them (the cycle, then back to its start)
			const mine = r.cycle.map((b) => b.at);
			for (let i = 0; i < mine.length; i++) {
				const a = pts.get(mine[i]), b = pts.get(mine[(i + 1) % mine.length]);
				if (!a || !b || mine[i] === mine[(i + 1) % mine.length]) continue;
				const walkable = (p: Pt) => h.free(p.x, p.z);
				if (!walkable(a) || !walkable(b)) continue;
				pathChecks++;
				ok(cellPath(h, a, b) !== null, `${at}: no path from ${mine[i]} to ${mine[(i + 1) % mine.length]}`);
			}
			for (const b of [...r.cycle, r.hold]) {
				const p = pts.get(b.at);
				if (!p) continue;
				const seated = SEATED.has(b.clip) && p.seat !== null ? p.seat : null;
				let seen = false;
				for (let v = 0; v < 4 && !seen; v++) {
					// today's rule (§8): the face counts for a seated figure; a standing one is seen when nothing hides it
					const facing = p.yaw === null || seated === null ? 1 : Math.cos(p.yaw - Math.atan2(CAM_DIRS[v][0], CAM_DIRS[v][1]));
					if (h.blocked(p.x, p.z, seated, v, p.floor) === 0 && facing > 0.3) seen = true;
				}
				viewChecks++;
				ok(seen, `${at}: no view sees you at ${b.at} (beat ${b.id}, ${p.x}, ${p.z})`);
			}
			// 5: the dressing inside the §10 budgets on both tiers, counted by the routine tag
			if (lvl === 1 || lvl === 5) for (const tier of ['high', 'low'] as const) {
				const items: DressItem[] = (r.dress ?? []).filter((d) => d.kind !== 'prop' && (d.level ?? 1) <= lvl).flatMap((d) => {
					const p = typeof d.at === 'string' ? pts.get(d.at) : { x: d.at[0], z: d.at[1], yaw: null };
					return p ? [{ kind: d.kind, name: d.name, x: p.x, z: p.z, yaw: d.yaw ?? p.yaw ?? 0 }] : [];
				});
				if (!items.length) continue;
				const g = buildDressing(THREE, `${k}|L${lvl}`, items, { tier });
				const st = sceneStats(g);
				let untagged = 0;
				g.traverse((o) => { if (!o.userData.routine) untagged++; });
				ok(untagged === 0, `${at} ${tier}: ${untagged} dressing objects without userData.routine`);
				const cap = tier === 'high' ? { calls: 4, tris: 2_500 } : { calls: 2, tris: 2_500 };
				ok(st.calls <= cap.calls && st.tris <= cap.tris, `${at} ${tier}: the dressing is ${st.calls} calls, ${st.tris} triangles (≤ ${cap.calls}, ${cap.tris})`);
				const tot = tier === 'high' ? highSum : lowSum;
				if (st.calls > tot.calls || (st.calls === tot.calls && st.tris > tot.tris)) Object.assign(tot, { calls: st.calls, tris: st.tris, at });
				// the venue with it: the shell, the dressing, the routine's people and props, and you, inside the venue budget
				const vh = r.room ? buildVenue(THREE, { template: r.room.template, variant: r.room.variant, city, place, sign: r.room.sign }, { tier }) : buildVenue(THREE, { ...INTERIORS[city][place], city, place, sign: signOf(city, place) }, { tier });
				const shell = vh.stats();
				const people = tier === 'high' ? { calls: 3 + 3 + 15, tris: 3 * 1_600 + 200 + 10_317 } : { calls: 2 + 2 + 3, tris: 2 * 1_600 + 100 + 6_000 };
				const B = PERF.venue[tier];
				ok(shell.calls + st.calls + people.calls <= B.calls && shell.tris + st.tris + people.tris <= B.tris, `${at} ${tier}: venue ${shell.calls} + dressing ${st.calls} + cast ${people.calls} calls, ${shell.tris + st.tris + people.tris} triangles (≤ ${B.calls}, ${B.tris})`);
				vh.dispose();
			}
		}
		void base;
	}
	for (const h of builtFor.values()) h.dispose();
	console.log(`  ${Object.keys(all).length} routines, ${beatChecks} beats, ${stationChecks} stations, ${pathChecks} paths (longest in → front ${worstIn.len.toFixed(1)} m, ${worstIn.at}), ${viewChecks} views`);
	console.log(`  heaviest dressing: high ${highSum.calls} calls ${highSum.tris} tris (${highSum.at}); low ${lowSum.calls} calls ${lowSum.tris} tris (${lowSum.at})`);
	// every workroom builds in budget (both tiers) and has the slot its work spot names
	for (const city of CITY_ORDER) for (const [place, d] of Object.entries(INTERIORS[city])) for (const [door, w] of Object.entries(d.workrooms ?? {})) {
		ok(Object.values(d.at ?? {}).some((s) => s.door === door), `${city}:${place}: workroom behind '${door}', a door the place does not have`);
		ok(!hasBanned(w.sign) && w.sign.length <= 60, `${city}:${place}: workroom sign "${w.sign}"`);
		for (const tier of ['high', 'low'] as const) {
			const h = buildVenue(THREE, { template: w.template, variant: w.variant, city, place, sign: w.sign }, { tier });
			const s = h.stats();
			ok(s.calls <= SHELL_CALLS[tier] && s.tris <= PERF.venue[tier].tris / 2, `${city}:${place} workroom ${w.sign} ${tier}: ${s.calls} calls, ${s.tris} tris`);
			ok(!!h.slot(w.work.slot), `${city}:${place} workroom ${w.sign}: no ${w.work.slot} slot`);
			h.dispose();
		}
		const job = w.jobs[0];
		const now = Date.UTC(2026, 9, 13, 14, 0);
		const p = Object.assign(players(city, now)[0], isNgCity(city) ? { at: place, job, jobLevel: 1 } : { at: place, status: 'worker' });
		const inside = venueSpots(p, place, now, door);
		ok(inside.length >= 1 && inside.every((s) => s.kind === 'work' && s.slot === w.work.slot && !s.door), `${city}:${place} workroom ${w.sign}: spots inside are ${inside.map((s) => `${s.id}@${s.slot}`).join(', ')}`);
		ok(venueNpcs(p, place, now, 0, door).every((n) => !n.named), `${city}:${place} workroom ${w.sign}: a yard NPC came in`);
	}
	// 6: W's bubble pools: every pool that exists has ≥ 8 lines per beat that has bubbles, each ≤ 70 characters, no banned name
	let pools = 0;
	for (const f of FAMILY_FILES) {
		const file = path.resolve(import.meta.dirname, `../src/lib/game/routine/lines/${f}.ts`);
		if (!fs.existsSync(file)) { console.log(`  (pending: routine/lines/${f}.ts, W)`); continue; }
		const mod = (await import(file)) as { default?: Record<string, Record<string, Partial<Record<string, string[]>>>> };
		for (const [key, pool] of Object.entries(mod.default ?? {})) for (const [beatId, by] of Object.entries(pool)) {
			const lines = Object.values(by).flat().filter((x): x is string => typeof x === 'string');
			pools++;
			if (!beatId.startsWith('@')) ok(lines.length >= 8, `lines/${f}.ts ${key} beat ${beatId}: ${lines.length} lines (≥ 8)`);
			for (const l of lines) ok(l.length <= WORDS.bubble && !hasBanned(l), `lines/${f}.ts ${key} ${beatId}: "${l}" (${l.length} characters${hasBanned(l) ? `, ${bannedIn(l)}` : ''})`);
			for (const l of lines) ok(!PRESSURE.test(l), `lines/${f}.ts ${key} ${beatId}: a pressure word (§5.8.8) in "${l}"`);
		}
	}
	// (gate, 14 Oct; atk) the shared pools too (common.ts, keyed by city), and §5.8.8's pressure words in every pool
	{
		const mod = (await import(path.resolve(import.meta.dirname, '../src/lib/game/routine/lines/common.ts'))) as { default?: Record<string, Record<string, Partial<Record<string, string[]>>>> };
		for (const [key, pool] of Object.entries(mod.default ?? {})) for (const [beatId, by] of Object.entries(pool)) {
			pools++;
			for (const l of Object.values(by).flat().filter((x): x is string => typeof x === 'string')) ok(l.length <= WORDS.bubble && !hasBanned(l) && !PRESSURE.test(l), `lines/common.ts ${key} ${beatId}: "${l}"`);
		}
	}
	console.log(`  ${pools} bubble pools checked`);
	// 9: desk extras type; NPCs keep the city's local hours; the salon and Trans Amadi wear their work dressing off shift
	for (const [city, place] of [['lagos', 'yabaHub'], ['abuja', 'secretariat'], ['london', 'canary'], ['lagos', 'unilag'], ['toronto', 'bay']] as const) {
		for (const hr of [9, 11, 14, 16]) {
			const now = Date.UTC(2026, 9, 13, hr, 0);
			const desk = venueNpcs({ city }, place, now, 0).filter((n) => n.slot === 'desk');
			for (const n of desk) ok(n.clip === 'sitType', `${city}:${place}: a desk extra plays ${n.clip} (want sitType, off shift too)`);
		}
	}
	{
		// Toronto 19:30 EDT is 00:30 in Lagos: Seun (08:00-20:00) is at Bay Street by the city's clock, not by Lagos's
		const t = Date.UTC(2026, 9, 13, 23, 30);
		ok(venueNpcs({ city: 'toronto' }, 'bay', t, 0).some((n) => n.key === 'seun'), 'toronto:bay at 19:30 local: Seun (08-20) is missing (NPC hours on the Lagos clock?)');
		const p = Object.assign(players('toronto', t)[0], { at: 'bay' });
		ok(venueSpots(p, 'bay', t).some((s) => s.id === 'gist:seun'), 'toronto:bay at 19:30 local: no gist spot for Seun');
		// London 05:30 BST is 05:30 in Lagos too (both UTC+1 in October); Houston 06:30 CDT is 12:30 Lagos: Uche (06-22) is in
		const tH = Date.UTC(2026, 9, 13, 11, 30);
		ok(venueNpcs({ city: 'houston' }, 'medcenter', tH, 0).some((n) => n.key === 'uche'), 'houston:medcenter at 06:30 local: Uche (06-22) is missing');
		const tH2 = Date.UTC(2026, 9, 13, 10, 30);
		ok(!venueNpcs({ city: 'houston' }, 'medcenter', tH2, 0).some((n) => n.key === 'uche'), 'houston:medcenter at 05:30 local: Uche (06-22) is there before her hours');
	}
	ok(INTERIORS.lagos.salon.trade === 'salon', "Mama Tee's Salon does not wear the salon dressing (barber chairs, hood dryers) off shift");
	{
		// Trans Amadi: the stalls are a workbench and a tool rack (venue3d's industrial yard); no stall goods
		const a = buildVenue(THREE, { ...INTERIORS.ph.oilBase, city: 'ph', place: 'oilBase', sign: signOf('ph', 'oilBase') }, { tier: 'high' }).stats();
		const b = buildVenue(THREE, { template: 'yard', variant: 'industrial', city: 'ph', place: 'oilBase', sign: 'X' }, { tier: 'high' }).stats();
		ok(a.tris === b.tris, 'Trans Amadi builds differently from the plain industrial yard (the work dressing is not the yard\'s own)');
	}
	ok(JOB_CLIP.warehouse !== 'lift' && JOB_CLIP.phFerry !== 'lift' && JOB_CLIP.phOil !== 'lift', 'lift is still a work clip (WORK-SPEC §9.1 retires it)');
	for (const city of CITY_ORDER) for (const [place, d] of Object.entries(INTERIORS[city])) for (const [key, s] of Object.entries(d.at ?? {})) if (key.startsWith('work:')) ok(s.clip !== 'lift', `${city}:${place} ${key}: lift is still the work clip`);
	// the moving parts are their own named objects
	for (const [city, place, mover] of [['ph', 'bonny', 'mover:boat'], ['london', 'warehouse', 'mover:belt'], ['lagos', 'radio', 'mover:onair']] as const) {
		const h = buildVenue(THREE, { ...INTERIORS[city][place], city, place, sign: signOf(city, place) }, { tier: 'low' });
		ok(!!h.root.getObjectByName(mover) && moversOf(INTERIORS[city][place].variant).includes(mover), `${city}:${place}: no ${mover}`);
		h.setPower(0.3);
		h.setPower(1);
		h.dispose();
	}
	// 10: the shift card's title for all 65 jobs at levels 1 and 5, and "lands at" on the city's clock
	let cards = 0;
	for (const [k, j] of Object.entries(NG_JOBS)) for (const lvl of [1, 5]) {
		cards++;
		const c = shiftCard({ shift: { job: k, startedAt: 0, endsAt: 720_000, pay: 100, partTime: false }, currency: 'NGN', job: k, jobLevel: lvl, phase: 'ng', city: j.city } as never, 0);
		const want = j.levels[Math.min(j.levels.length, lvl) - 1].title;
		ok(c?.title === want, `shift card ${k} L${lvl}: "${c?.title}", want "${want}"`);
	}
	for (const city of CITY_ORDER.filter((c) => !isNgCity(c))) for (const [k, j] of Object.entries(ABROAD_JOBS[city] ?? {})) for (const lvl of [1, 5]) {
		cards++;
		const ends = Date.UTC(2026, 9, 13, 18, 0);
		const c = shiftCard({ shift: { job: k, startedAt: ends - 720_000, endsAt: ends, pay: j.pay, partTime: j.partTime }, currency: CITY_CURRENCY[city], job: null, jobLevel: lvl, phase: 'abroad', city } as never, ends - 1);
		ok(c?.title === j.name, `shift card ${city}:${k} L${lvl}: "${c?.title}", want "${j.name}"`);
		const local = new Date(ends).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: city === 'london' ? 'Europe/London' : city === 'toronto' ? 'America/Toronto' : 'America/Chicago' });
		ok(c?.lands === local, `shift card ${city}:${k}: lands at ${c?.lands}, the city's clock says ${local}`);
	}
	console.log(`  ${cards} shift cards`);
	// 11: tickScreens changes a screen at most once a second
	{
		const tv = buildPiece(THREE, 'tvSmall');
		let mat: THREE.MeshBasicMaterial | null = null;
		tv.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && o.parent?.userData.anim === 'screen') mat = m.material as THREE.MeshBasicMaterial; });
		if (ok(!!mat, 'tvSmall has no screen to tick')) {
			let changes = 0, prev = '';
			for (let i = 0; i <= 200; i++) {
				tickScreens(THREE, i * 0.05);
				const now = (mat as unknown as THREE.MeshBasicMaterial).color.getHexString();
				if (i && now !== prev) changes++;
				prev = now;
			}
			ok(changes <= 10, `tickScreens: ${changes} colour changes in 10 s (at most one a second, WORK-SPEC §2.8)`);
		}
		releasePiece(tv);
	}
	console.log(`  ${checks - c0} checks`);
}

// ---------------------------------------------------------------- done
console.log(`\n${checks} checks, ${failures.length} failed`);
for (const f of failures.slice(0, Number(process.env.SHOW ?? 80))) console.log(`  ✗ ${f}`);
if (failures.length > Number(process.env.SHOW ?? 80)) console.log(`  … ${failures.length - Number(process.env.SHOW ?? 80)} more`);
process.exit(failures.length ? 1 : 0);
