/**
 * Japa Sim rules (SIM-SPEC §1.11, §3.8, §5.4): location, travel and fares, go-and-do, useHome, passport stamps and the chat
 * access matrix, checked against the real engine. Pure: no database, no server.
 *   npx tsx scripts/sim-rules.ts      exits 1 on any failure
 */
import { readFileSync } from 'node:fs';
import { act, actWithGo, adultFrom, ageAnswered, blessingOf, fixturesFor, gambleRoom, isAdult, isMinor, lagosYear, lifeCarry, newPlayer, tick, type Ctx } from '../src/lib/game/engine';
import { ABROAD_FOOD, ABROAD_HOUSING, ABROAD_JOBS, ABROAD_LEISURE, CASINO, CRIMES, DAY, EVENTS, GAMBLE, HOME_USE_FX, HOUR, inWindow, ITEMS, LAGOS_UTC_OFFSET_MS, MIN, NG_JOBS, NPCS, PROGRESS_KEYS, TRANSPORT } from '../src/lib/game/config';
import { WARDROBE } from '../src/lib/game/avatar';
import { PLACES } from '../src/lib/game/places';
import { autoMode, deriveStamps, isPlace, modesFor, needsAt, NEEDS_AT_TYPES, placesWith, quoteMode, quoteTrips, roadKm } from '../src/lib/game/location';
import { lotById, lotOffer } from '../src/lib/game/lots';
import { channelAccess, peekBody, publicChannel } from '../src/lib/game/chatRules';
import { cookerOf, fixedPieceId, housingKey, lightOn, shapeOf, syncHome } from '../src/lib/game/room';
import { CHAT_LIMITS, PIECE_USES, HOME_USE, type PublicChannel } from '../src/lib/sim/contract';
import { GameError, type Action, type City, type PlayerState } from '../src/lib/game/types';
import { decayStats as DECAY } from '../src/lib/game/engine';
import { TIME as TIME_CFG } from '../src/lib/game/config';
import { housePressure as HOUSE_PRESSURE } from '../src/lib/game/houses';
import { offerDue, offerWindow } from '../src/lib/game/tasks';
import { nextRentDue } from '../src/lib/game/money';
import { taskOp } from '../src/lib/server/tasks/act';
import { rederive, tasksLive as TASKS_LIVE } from '../src/lib/server/tasks/deal';
import { answerFor } from '../src/lib/server/tasks/grade';
import { fundsGift, pofCheck, POF_RULES } from '../src/lib/game/funds';
import { clipLabel, eventLabel, KIND_NAMES, LEDGER_KINDS, ledgerMark, ledgerOpen, ledgerPeek, ledgerPending, ledgerTake } from '../src/lib/game/ledger';

const CITIES: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
const T0 = Date.UTC(2026, 9, 7, 11); // a Wednesday, 12:00 Lagos: no rush hour, no night fare
const SALT = 'sim-rules-salt';
const ctx = (now = T0, extra: Partial<Ctx> = {}): Ctx => ({ now, rng: () => 0.5, timeScale: 1, betSalt: SALT, ...extra });
const fresh = (patch: Partial<PlayerState> = {}, city: 'lagos' | 'abuja' | 'ph' = 'lagos') => Object.assign({ id: 1, ...newPlayer(1, 'rules', 'uncle', T0, city) } as PlayerState, { loan: null }, patch);

let passed = 0;
const failed: string[] = [];
function ok(cond: boolean, what: string) {
	if (cond) passed++;
	else {
		failed.push(what);
		console.log(`FAIL ${what}`);
	}
}
/** the refusal message, or null when it ran */
function refused(fn: () => unknown): string | null {
	try {
		fn();
		return null;
	} catch (e) {
		if (e instanceof GameError) return e.message;
		throw e;
	}
}
const section = (s: string) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- §1.6 every action has a needsAt rule
section('needsAt covers every action');
{
	// the union as written in types.ts (each `| { type: '…'` line) plus the two contract actions
	const src = readFileSync(new URL('../src/lib/game/types.ts', import.meta.url), 'utf8');
	const body = src.slice(src.indexOf('export type Action ='));
	const inUnion = new Set([...body.matchAll(/\|\s*\{\s*type:\s*'(\w+)'/g)].map((m) => m[1]).concat(['go', 'useHome', 'lotUse']));
	const rules = new Set<string>(NEEDS_AT_TYPES);
	const missing = [...inUnion].filter((t) => !rules.has(t));
	const extra = [...rules].filter((t) => !inUnion.has(t));
	ok(inUnion.size >= 72, `the Action union has ${inUnion.size} types (≥ 72)`);
	ok(!missing.length, `every Action type has a needsAt rule (missing: ${missing.join(', ') || 'none'})`);
	ok(!extra.length, `no needsAt rule for a type that is not an action (extra: ${extra.join(', ') || 'none'})`);
	console.log(`   ${rules.size} rules for ${inUnion.size} action types`);
	// every place a rule names is a place of that city
	let bad = 0;
	for (const city of CITIES) {
		const p = fresh({ city, phase: city === 'lagos' || city === 'abuja' || city === 'ph' ? 'ng' : 'abroad', job: null });
		const samples: Action[] = [
			...Object.keys(ABROAD_FOOD[city]).map((key) => ({ type: 'eat', key }) as Action),
			...Object.keys(ABROAD_LEISURE[city]).map((key) => ({ type: 'leisure', key }) as Action),
			...Object.keys(NPCS[city]).map((npc) => ({ type: 'gist', npc }) as Action),
			...Object.keys(ITEMS).map((key) => ({ type: 'buy', key }) as Action),
			...Object.keys(CRIMES).map((key) => ({ type: 'steal', key }) as Action),
			...Object.keys(ABROAD_JOBS[city]).map((job) => ({ type: 'work', job }) as Action),
			{ type: 'enrol', dept: 'cs' }, { type: 'casino', stake: 1 }, { type: 'buyLand', count: 1 }, { type: 'applyPr' }, { type: 'fly' }, { type: 'buyJet', key: 'small' },
			{ type: 'travel', to: 'abuja', mode: 'economy' }, { type: 'study' }, { type: 'sitTest' }, { type: 'rest' }, { type: 'useHome', use: 'watch', piece: 1 }
		];
		for (const a of samples) for (const id of needsAt(p, a) ?? []) if (!isPlace(city, id)) bad++;
	}
	ok(bad === 0, `every place a needsAt rule returns exists in its city (${bad} bad)`);
	const lag = fresh();
	ok(needsAt(lag, { type: 'leisure', key: 'call' }) === null, 'Call Mummy is a phone thing');
	ok(JSON.stringify(needsAt(lag, { type: 'leisure', key: 'bathe' })) === '["home"]', 'a bath is at home');
	ok(JSON.stringify(needsAt(lag, { type: 'eat', key: 'cook' })) === '["home"]', 'cooking is at home');
	ok(needsAt(lag, { type: 'deposit', amount: 1 }) === null && needsAt(lag, { type: 'buyCar', key: 'corolla' }) === null && needsAt(lag, { type: 'choosePlan', dest: 'uk', route: 'study' }) === null, 'banking, car apps and the Japa desk are phone things');
	// CITY-ALIVE §5.3: the venue first, then the bank lots (branches and the head-office tower), open ones only with a time
	const isBankLot = (c: City, id: string) => !!lotById(c, id) && lotOffer(lotById(c, id)!).widgets.includes('bank');
	const land = needsAt(lag, { type: 'buyLand', count: 1 }) ?? [];
	ok(land[0] === 'marina' && land.length > 1 && land.slice(1).every((id) => isBankLot('lagos', id)), `land is bought at the bank: Marina, then ${land.length - 1} bank lots`);
	const sat = Date.UTC(2026, 9, 10, 11);
	ok(JSON.stringify(needsAt(lag, { type: 'buyLand', count: 1 }, sat)) === '["marina"]', 'on a Saturday the bank lots are shut: land only at Marina');
	ok(JSON.stringify(needsAt(lag, { type: 'fly' })) === '["airport"]', 'you fly from MMIA');
	ok(needsAt(lag, { type: 'travel', to: 'abuja', mode: 'bus' }) === null && JSON.stringify(needsAt(lag, { type: 'travel', to: 'abuja', mode: 'economy' })) === '["airport"]', 'the night bus from anywhere, a flight from the airport');
	const studyAt = (c: 'abuja' | 'ph', now?: number) => needsAt(fresh({}, c), { type: 'study' }, now) ?? [];
	const schoolLot = (c: City, id: string) => lotById(c, id)?.cat === 'school';
	ok(studyAt('abuja')[0] === 'nile' && studyAt('ph')[0] === 'phHub' && studyAt('abuja').slice(1).every((id) => schoolLot('abuja', id)) && studyAt('ph').slice(1).every((id) => schoolLot('ph', id)), 'Abuja studies at Nile, PH at the tech hub, then their lesson-centre lots');
	ok(JSON.stringify(studyAt('abuja', sat)) === '["nile"]' && JSON.stringify(studyAt('ph', sat)) === '["phHub"]', 'on a Saturday the lesson centres are shut');
}

// ---------------------------------------------------------------- §1.11 every referenced place exists
section('referenced places exist');
{
	const has = (c: City, id: string) => isPlace(c, id);
	const anyCity = (id: string) => CITIES.some((c) => has(c, id));
	const bad: string[] = [];
	for (const [k, j] of Object.entries(NG_JOBS)) if (!has(j.city, j.place)) bad.push(`job ${k} → ${j.city}.${j.place}`);
	for (const c of CITIES) for (const [k, j] of Object.entries(ABROAD_JOBS[c])) if (!has(c, j.place)) bad.push(`abroad job ${c}.${k} → ${j.place}`);
	for (const c of CITIES) for (const [k, f] of Object.entries(ABROAD_FOOD[c])) for (const id of f.places) if (!has(c, id)) bad.push(`food ${c}.${k} → ${id}`);
	for (const c of CITIES) for (const [k, l] of Object.entries(ABROAD_LEISURE[c])) for (const id of l.places) if (!has(c, id)) bad.push(`leisure ${c}.${k} → ${id}`);
	for (const c of CITIES) for (const [k, n] of Object.entries(NPCS[c])) for (const id of n.haunts) if (!has(c, id)) bad.push(`npc ${c}.${k} → ${id}`);
	for (const [k, it] of Object.entries(ITEMS)) for (const id of it.shop) if (!anyCity(id)) bad.push(`item ${k} → ${id}`);
	for (const [k, it] of Object.entries(WARDROBE)) for (const id of it.shops ?? []) if (!anyCity(id)) bad.push(`clothes ${k} → ${id}`);
	for (const [k, cr] of Object.entries(CRIMES)) for (const id of cr.places) if (!anyCity(id)) bad.push(`crime ${k} → ${id}`);
	ok(!bad.length, `every place id referenced by jobs, food, leisure, items, clothes, crimes and NPC haunts exists (${bad.join('; ') || 'all found'})`);
	ok(ABROAD_FOOD.toronto.timmies.places.includes('brampton') && !ABROAD_FOOD.toronto.timmies.places.includes('warehouse'), "Toronto's Tim Hortons food is sold at Brampton, not at a 'warehouse' Toronto does not have (the bug the spec named)");
	ok(placesWith('abuja', 'study').includes('nile') && placesWith('ph', 'study').includes('phHub'), 'Abuja has study at Nile, PH at the PH tech hub');
}

// ---------------------------------------------------------------- §1.2-1.3 distances, walking, fares, passes
section('distances and fares');
{
	const km = (id: string) => roadKm('lagos', 'home', id);
	const ex: [string, number][] = [['viewingCentre', 1.7], ['buka', 2.6], ['ojuelegba', 4.3], ['yabaHub', 5.6], ['marina', 9.1], ['library', 13.1], ['elegushi', 21.8]];
	for (const [id, want] of ex) ok(Math.abs(km(id) - want) <= 0.15, `Lagos home → ${id}: ${km(id)} road km (spec ${want})`);
	ok(roadKm('abuja', 'home', 'gwagwalada') >= 60 && roadKm('london', 'home', 'warehouse') >= 30 && roadKm('houston', 'home', 'warehouse') >= 35, 'off-slab places keep their real distance (Gwagwalada, Tilbury, the Houston warehouse)');
	let minOk = true;
	for (const c of CITIES) for (const a of PLACES[c]) for (const b of PLACES[c]) if (a.id !== b.id && roadKm(c, a.id, b.id) < 0.3) minOk = false;
	ok(minOk, 'two different places are at least 0.3 road km apart');
	// walking: offered only at 3 km or less (with energy to spare)
	let walkOk = true;
	for (const c of CITIES)
		for (const a of PLACES[c])
			for (const b of PLACES[c]) {
				if (a.id === b.id) continue;
				const d = roadKm(c, a.id, b.id);
				const q = quoteMode({ city: c, at: a.id, car: null, cash: 1e9, energy: 100, currency: c === 'london' ? 'GBP' : c === 'toronto' ? 'CAD' : c === 'houston' ? 'USD' : 'NGN', cooldowns: {}, travelPref: null }, 'walk', d, T0);
				if (q.ok !== d <= 3) walkOk = false;
			}
	ok(walkOk, 'walking is offered only for 3 km or less');
	// fares grow with km, every city and mode
	let grow = true;
	for (const c of CITIES) {
		const cur = c === 'london' ? 'GBP' : c === 'toronto' ? 'CAD' : c === 'houston' ? 'USD' : 'NGN';
		const p = { city: c, at: 'home', car: 'corolla', cash: 1e12, energy: 1e3, currency: cur, cooldowns: {}, travelPref: null } as const;
		for (const m of modesFor(p)) {
			let last = -1;
			for (let d = 0.3; d <= 60; d += 0.7) {
				const f = quoteMode(p, m, Math.round(d * 10) / 10, T0).fare;
				if (f < last) grow = false;
				last = f;
			}
		}
	}
	ok(grow, 'fares never fall as the trip gets longer (every city, every mode)');
	const ng = { city: 'lagos', at: 'home', car: null, cash: 1e12, energy: 100, currency: 'NGN', cooldowns: {}, travelPref: null } as const;
	ok(quoteMode(ng, 'bus', 60, T0).fare <= Math.round(1_500 * 100 * TRANSPORT.k / 1000) * 1000, `the Nigerian bus is capped (₦${quoteMode(ng, 'bus', 60, T0).fare / 100} for 60 km)`);
	ok(quoteMode(ng, 'bus', 4.3, T0).fare === Math.round((250 + 45 * 4.3) * TRANSPORT.k / 10) * 1000, `Ojuelegba by danfo is ₦${quoteMode(ng, 'bus', 4.3, T0).fare / 100} (₦250 + ₦45 a km, × k ${TRANSPORT.k})`);
	// a transit pass zeroes the bus and the train in London and Toronto
	for (const c of ['london', 'toronto'] as const) {
		const cur = c === 'london' ? 'GBP' : 'CAD';
		const base = { city: c, at: 'home', car: null, cash: 1e9, energy: 100, currency: cur, travelPref: null } as const;
		const pass = { ...base, cooldowns: { passUntil: T0 + 7 * 24 * HOUR } };
		const none = { ...base, cooldowns: {} };
		ok(quoteMode(pass, 'bus', 8, T0).fare === 0 && quoteMode(pass, 'train', 8, T0).fare === 0 && !!quoteMode(pass, 'train', 8, T0).pass, `${c}: a pass makes the bus and the train free`);
		ok(quoteMode(none, 'bus', 8, T0).fare > 0 && quoteMode(none, 'train', 8, T0).fare > 0, `${c}: without a pass they cost`);
		ok(quoteMode(pass, 'ride', 8, T0).fare > 0, `${c}: the pass does not cover a ride-hail`);
	}
	// night and Lagos rush surcharges on rides
	const day = quoteMode(ng, 'ride', 5, T0).fare;
	const night = quoteMode(ng, 'ride', 5, Date.UTC(2026, 9, 7, 22)).fare; // 23:00 Lagos
	const rush = quoteMode(ng, 'ride', 5, Date.UTC(2026, 9, 7, 7)).fare; // 08:00 Lagos
	ok(night > day && rush > day, `rides cost more at night (₦${night / 100}) and in the Lagos go-slow (₦${rush / 100}) than at noon (₦${day / 100})`);
	ok(quoteMode(ng, 'bus', 4.3, Date.UTC(2026, 9, 7, 7)).energy === quoteMode(ng, 'bus', 4.3, T0).energy + 1, 'the danfo costs one more ⚡ in the go-slow');
	// the auto pick
	const short = fresh({ energy: 80 });
	ok(autoMode(short, 'viewingCentre', T0) === 'bus' || autoMode(short, 'viewingCentre', T0) === 'walk', `auto to the viewing centre: ${autoMode(short, 'viewingCentre', T0)}`);
	ok(autoMode(fresh({ energy: 80, car: 'corolla' }), 'marina', T0) === 'car', 'auto takes your own car when you have one');
	ok(autoMode(fresh({ energy: 80 }), 'ojuelegba', T0) === 'bus', 'auto takes the danfo in Lagos');
	ok(autoMode(fresh({ energy: 80, cash: 100 }), 'ojuelegba', T0) === null, 'auto finds nothing when you are broke and it is far');
	const qs = quoteTrips(fresh({ energy: 80 }), 'ojuelegba', T0);
	ok(qs.filter((q) => q.best).length === 1 && qs.some((q) => q.label === 'Keke') && qs.some((q) => q.label === 'Danfo / BRT') && qs.some((q) => q.label === 'Ride-hail'), 'the Ojuelegba card offers Keke, Danfo / BRT and Ride-hail, one of them best');
	// SIM-SPEC §1.9 abroad, by hand: four shifts a week by train cost at most 1.5 × the old ride money
	const lon = { city: 'london', at: 'home', car: null, cash: 1e9, energy: 100, currency: 'GBP', cooldowns: {}, travelPref: null } as const;
	const tilbury = roadKm('london', 'home', 'warehouse');
	const lonWeek = 4 * 2 * quoteMode(lon, 'train', tilbury, T0).fare;
	ok(lonWeek <= 1.5 * 20 * 100, `a London student's four Tilbury shifts by train: £${(lonWeek / 100).toFixed(2)} a week (≤ 1.5 × the old £20)`);
	const tor = { city: 'toronto', at: 'home', car: null, cash: 1e9, energy: 100, currency: 'CAD', cooldowns: {}, travelPref: null } as const;
	const bram = roadKm('toronto', 'home', 'brampton');
	const torMode = autoMode(tor, 'brampton', T0) ?? 'bus';
	const torWeek = 4 * 2 * quoteMode(tor, torMode, bram, T0).fare;
	ok(torWeek <= 1.5 * 20 * 100, `a Toronto Brampton worker by ${torMode}: C$${(torWeek / 100).toFixed(2)} a week (≤ 1.5 × the old C$20)`);
}

// ---------------------------------------------------------------- §1.5 the go action
section('go');
{
	const p = fresh({ energy: 80 });
	ok(refused(() => act(p, { type: 'go', to: 'home', mode: 'walk' }, ctx())) === 'You are already here.', '`go` to where you are is refused');
	ok(/^Nowhere like that in Lagos/.test(refused(() => act(p, { type: 'go', to: 'tesco', mode: 'bus' }, ctx())) ?? ''), 'a place of another city is refused');
	ok(refused(() => act(p, { type: 'go', to: 'ojuelegba', mode: 'train' }, ctx())) === 'No train here.', 'no train in Lagos');
	ok(/^Too far to walk: 4\.3 km/.test(refused(() => act(p, { type: 'go', to: 'ojuelegba', mode: 'walk' }, ctx())) ?? ''), 'too far to walk');
	const broke = fresh({ cash: 100 * 100, savings: 1_000_000 * 100 });
	ok(/^Need ₦\S+ for the danfo\. You have ₦100\./.test(refused(() => act(broke, { type: 'go', to: 'ojuelegba', mode: 'bus' }, ctx())) ?? ''), 'fares come from cash only');
	const cell = fresh({ detainedUntil: T0 + HOUR });
	ok(/^You are in a cell until \d\d:\d\d Lagos time\. Your legs are not\./.test(refused(() => act(cell, { type: 'go', to: 'buka', mode: 'bus' }, ctx())) ?? ''), 'no travel from a cell');
	const before = p.cash;
	const logs = act(p, { type: 'go', to: 'ojuelegba', mode: 'bus' }, ctx());
	ok(p.at === 'ojuelegba' && p.cash === before - 44_000 * TRANSPORT.k && p.travelPref === 'bus' && p.atSince === T0, `a danfo to Ojuelegba: ₦${(before - p.cash) / 100}, at Ojuelegba, travelPref bus`);
	ok(logs.length === 1 && /^🚌 .*Ojuelegba · ₦\S+/.test(logs[0].text), `one feed line: ${logs[0]?.text}`);
	ok(p.travelKm === 4.3 && p.faresNaira === 44_000 * TRANSPORT.k, 'travelKm and faresNaira count it');
	// on shift: leaving settles the shift early
	const w = fresh({ job: 'pos', vibes: 80 });
	actWithGo(w, { type: 'work' }, ctx(T0 + 60_000), 'auto');
	ok(!!w.shift && w.at === 'ojuelegba', 'clocking in from home travels to Ojuelegba first');
	const c = ctx(T0 + 120_000);
	act(w, { type: 'go', to: 'buka', mode: 'bus' }, c);
	ok(!w.shift && !!c.trip?.leftShift, 'leaving work settles the shift (trip.leftShift)');
	// the shift invariant: on shift you are at the shift's place
	const inv = fresh({ job: 'pos', vibes: 80 });
	act(inv, { type: 'work' }, ctx(T0, { anywhere: true }));
	ok(inv.at === 'ojuelegba', 'clocking in puts you at work even where travel is skipped (ctx.anywhere)');
}

// ---------------------------------------------------------------- §1.6 the place check and go-and-do
section('place check and go-and-do');
{
	const p = fresh();
	ok(/^You are at Home\. .* is at Amala joint\. Tap Go\.$/.test(refused(() => act(p, { type: 'eat', key: 'amala' }, ctx())) ?? ''), 'a place action from elsewhere is refused with "Tap Go"');
	ok(refused(() => act(p, { type: 'eat', key: 'amala' }, ctx(T0, { anywhere: true }))) === null, 'ctx.anywhere skips the place check');
	// a refused action after auto-go leaves cash, energy and at unchanged
	const q = fresh({ cash: 20_000 * 100, energy: 60 });
	const snap = JSON.stringify(q);
	const why = refused(() => actWithGo(q, { type: 'leisure', key: 'golf' }, ctx(), 'auto'));
	ok(!!why && JSON.stringify(q) === snap, `refused after auto-go (${why}): cash, energy and place unchanged`);
	const r = fresh({ energy: 80 });
	const r0 = JSON.stringify(r);
	ok(!!refused(() => actWithGo(r, { type: 'rest' }, ctx(), 'auto')) && JSON.stringify(r) === r0, 'a refused rest at home costs nothing either');
	const s = fresh({ energy: 80 });
	const out = actWithGo(s, { type: 'eat', key: 'amala' }, ctx(), 'auto');
	ok(!!out.trip && out.trip.to === 'buka' && s.at === 'buka' && out.logs.length === 2, 'go-and-do: travels to the Amala joint and eats');
	const t = fresh({ energy: 80 });
	const out2 = actWithGo(t, { type: 'eat', key: 'mamaput' }, ctx(), 'auto');
	ok(out2.trip?.to === 'buka', `go-and-do picks the nearest place that sells it (${out2.trip?.to})`);
	// cell and holiday exemptions
	const cell = fresh({ detainedUntil: T0 + HOUR, at: 'ojuelegba', energy: 30, belle: 80 });
	ok(refused(() => act(cell, { type: 'rest' }, ctx())) === null, 'in a cell you rest where you are');
	ok(refused(() => act(cell, { type: 'leisure', key: 'bathe' }, ctx())) === null, 'in a cell you can still bathe');
	// two tabs: the server is the truth (runAction's 409 is built on tripNeeded); here: the at moves only on success
	const u = fresh({ energy: 80 });
	actWithGo(u, { type: 'eat', key: 'amala' }, ctx(), 'bike');
	ok(u.travelPref === 'bike', 'an explicit mode on go-and-do becomes travelPref');
	const v = fresh({ energy: 80 });
	actWithGo(v, { type: 'eat', key: 'amala' }, ctx(), 'auto');
	ok(v.travelPref === null, "an 'auto' trip does not overwrite travelPref");
}

// ---------------------------------------------------------------- §1.1 where life events leave you, §5.2 stamps on arrival
section('life events and stamps');
{
	const p = fresh({ cash: 5_000_000 * 100, energy: 80 });
	ok(p.at === 'home' && JSON.stringify(p.stamps) === '["lagos"]', 'a new life starts at home with its birth city stamped');
	actWithGo(p, { type: 'travel', to: 'abuja', mode: 'economy' }, ctx(), 'auto');
	ok(p.city === 'abuja' && p.at === 'abjAirport' && JSON.stringify(p.stamps) === '["lagos","abuja"]', `a flight lands at the airport (${p.at}) with a new stamp`);
	act(p, { type: 'travel', to: 'ph', mode: 'bus' }, ctx(T0 + HOUR));
	ok(p.city === 'ph' && p.at === 'home' && p.stamps.includes('ph'), 'the night bus drops you home with a stamp');
	const f = fresh({ cash: 5_000_000 * 100, passport: 'ok', at: 'airport' });
	f.plan = { dest: 'uk', route: 'study', hasOffer: true, offerApps: 1, depositPaid: true, visa: 'granted', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0.9, inPool: false, nextDrawAt: null, draws: 0, ticket: true, interviewQ: null };
	act(f, { type: 'fly' }, ctx());
	ok(f.city === 'london' && f.at === 'home' && JSON.stringify(f.stamps) === '["lagos","london"]', 'landing abroad: at home (the couch), London stamped');
	// deported: home in Lagos, every stamp kept. Since the owner's court rule (15 Oct) a caught crime runs the shared justice
	// path (justice.ts): arrest, the cell, court, a guilty verdict, the sentence. Only then does immigration take over
	f.recordAbroad = 5;
	f.status = 'student';
	f.cash = 0;
	f.at = 'tesco';
	act(f, { type: 'steal', key: 'shoplift' }, ctx(T0 + HOUR, { rng: () => 0, anywhere: true, placeIds: PLACES.london.map((x) => x.id) }));
	ok(f.justice?.stage === 'cell' && f.phase === 'abroad' && f.city === 'london', 'caught abroad: arrested into the police cell, not deported on the spot');
	const courtAt = f.justice!.courtAt;
	tick(f, ctx(courtAt + MIN, { rng: () => 0.99 }));
	ok(f.justice?.stage === 'court' && f.phase === 'abroad', 'the court date arrives: still abroad, passport held');
	act(f, { type: 'court', plea: 'guilty', defence: 'legalAid' }, ctx(courtAt + 2 * MIN, { rng: () => 0, anywhere: true }));
	ok(f.justice?.stage === 'jail' && f.phase === 'abroad' && f.recordAbroad === 6, `guilty: the jail term starts, still abroad until it is served (record ${f.recordAbroad})`);
	tick(f, ctx(f.justice!.jailUntil! + MIN, { rng: () => 0.99 }));
	ok(f.city === 'lagos' && f.at === 'home' && f.stamps.includes('london') && f.phase === 'ng' && !f.justice, `deported after the sentence: home in Lagos, stamps kept (${f.stamps.join(',')})`);
	// the December holiday: p.at stays; home when it ends
	const h = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', housing: 'shared', at: 'tesco', vacationUntil: T0 + HOUR, lastTickAt: T0 });
	ok(/You are in Lagos for December\. London can wait\./.test(refused(() => act(h, { type: 'go', to: 'oxford', mode: 'bus' }, ctx())) ?? ''), 'no travel on the December holiday');
	tick(h, ctx(T0 + 2 * HOUR));
	ok(h.vacationUntil === null && h.at === 'home', 'back from December: at home');
	// §5.3 stamps migrate from fixtures, in order, deduplicated
	const fix1 = deriveStamps({ homeCity: 'abuja', rooms: { abuja: {} as never, lagos: {} as never }, leases: { lagos: {} as never }, letters: [{ kind: 'landed', city: 'london' } as never], city: 'london', plan: { dest: 'uk' } as never, landedAt: T0 });
	ok(JSON.stringify(fix1) === '["abuja","lagos","london"]', `migration: birth city, rooms, leases, landed letters, city, destination (${fix1.join(',')})`);
	const fix2 = deriveStamps({ homeCity: 'lagos', rooms: { lagos: {} as never }, letters: [{ kind: 'deported', city: 'toronto' } as never, { kind: 'refused', city: 'houston' } as never], city: 'lagos', plan: null, landedAt: null });
	ok(JSON.stringify(fix2) === '["lagos","toronto"]', `migration: a deportation letter keeps the country, a refusal does not stamp (${fix2.join(',')})`);
	const fix3 = deriveStamps({ city: 'ph' } as never);
	ok(JSON.stringify(fix3) === '["ph"]', 'migration: a bare old save gets its current city');
}

// ---------------------------------------------------------------- §3.4 useHome
section('useHome');
{
	// a Lagos squat has the host's TV on a stool (a fixed prop)
	const sq = fresh({ cash: 1_000_000 * 100, energy: 50, vibes: 50, pressure: 50 });
	const tvIndex = shapeOf('lagos', sq.housing).fixed.findIndex((f) => f.key === 'hostTvStool');
	const tv = fixedPieceId(tvIndex);
	ok(tvIndex >= 0, `the squat has the host's TV (fixed prop ${tv})`);
	// find a noon with light and an hour without
	let lit = T0, dark = T0;
	for (let h = 0; h < 200 && lightOn('lagos', sq.housing, null, lit) === false; h++) lit += 2 * HOUR;
	for (let h = 0; h < 200 && lightOn('lagos', sq.housing, null, dark) === true; h++) dark += 2 * HOUR;
	ok(lightOn('lagos', sq.housing, null, lit) && !lightOn('lagos', sq.housing, null, dark), 'found an hour with light and an hour of blackout');
	ok(/NEPA took light\. The TV is just a mirror now\. 🕯️/.test(refused(() => act(sq, { type: 'useHome', use: 'watch', piece: tv }, ctx(dark))) ?? ''), 'a powered use refuses in a blackout');
	const v0 = sq.vibes;
	const logs = act(sq, { type: 'useHome', use: 'watch', piece: tv }, ctx(lit));
	ok(sq.vibes === v0 + HOME_USE_FX.watch.vibes && /\+4✨$/.test(logs[0].text), `watch: +4 vibes (${logs[0].text})`);
	ok(/^Not yet\./.test(refused(() => act(sq, { type: 'useHome', use: 'watch', piece: tv }, ctx(lit + HOUR))) ?? ''), 'watch again within 4 h: the shared homeFun cooldown holds');
	const mat = sq.pieces.find((c) => c.key === 'mat')!;
	ok(/^The raffia mat does not do that\.|does not do that/.test(refused(() => act(sq, { type: 'useHome', use: 'watch', piece: mat.id }, ctx(lit + 5 * HOUR))) ?? ''), 'a piece that does not list the use is refused');
	ok(/^That is not in your room\./.test(refused(() => act(sq, { type: 'useHome', use: 'watch', piece: 9999 }, ctx(lit + 5 * HOUR))) ?? ''), 'an id that is not in your room is refused');
	// away from home
	const away = fresh({ at: 'buka' });
	ok(/Tap Go\.$/.test(refused(() => act(away, { type: 'useHome', use: 'watch', piece: tv }, ctx(lit))) ?? ''), 'useHome away from home is refused');
	// pray: a prayer mat (placed through the editor), +3 vibes, −4 pressure, its own 12 h cooldown
	const pr = fresh({ cash: 1_000_000 * 100, vibes: 50, pressure: 50 });
	act(pr, { type: 'homeEdit', rev: pr.rooms.lagos!.rev, ops: [{ op: 'buy', tmp: -1, key: 'prayerMat' }] }, ctx());
	const pm = pr.pieces.find((c) => c.key === 'prayerMat' && c.at);
	ok(!!pm, 'a prayer mat is placed');
	if (pm) {
		const p0 = pr.pressure, vb = pr.vibes;
		act(pr, { type: 'useHome', use: 'pray', piece: pm.id }, ctx(T0 + 60_000));
		ok(pr.vibes === vb + 3 && Math.abs(pr.pressure - (p0 - 4)) < 1e-9, `pray: +3 vibes, −4 pressure (${vb}→${pr.vibes}, ${p0}→${pr.pressure})`);
		ok(/^Not yet\./.test(refused(() => act(pr, { type: 'useHome', use: 'pray', piece: pm.id }, ctx(T0 + 6 * HOUR))) ?? ''), 'pray again within 12 h is refused');
		ok(refused(() => act(pr, { type: 'useHome', use: 'pray', piece: pm.id }, ctx(T0 + 13 * HOUR))) === null, 'pray after 12 h works');
		// at TIME_SCALE 1000 the 12 h wait is 43.2 s
		ok(refused(() => act(pr, { type: 'useHome', use: 'pray', piece: pm.id }, ctx(T0 + 26 * HOUR, { timeScale: 1000 }))) === null && refused(() => act(pr, { type: 'useHome', use: 'pray', piece: pm.id }, ctx(T0 + 26 * HOUR + 60_000, { timeScale: 1000 }))) === null, 'the cooldown is divided by TIME_SCALE (12 h ÷ 1000 = 43 s)');
	}
	// relax raises energy up to the cap, and play costs energy
	const rx = fresh({ cash: 1_000_000 * 100, energy: 10, vibes: 40 });
	// a chair needs a room: from the squat to a face-me-I-face-you first (renting is a phone thing)
	act(rx, { type: 'move', key: 'facemeface' }, ctx());
	rx.energy = 10;
	rx.vibes = 40;
	act(rx, { type: 'homeEdit', rev: rx.rooms.lagos!.rev, ops: [{ op: 'buy', tmp: -1, key: 'plasticChair' }] }, ctx());
	const chair = rx.pieces.find((c) => c.key === 'plasticChair' && c.at);
	if (chair) {
		// the delivery has its own vibes; the use is measured from here
		rx.energy = 10;
		rx.vibes = 40;
		act(rx, { type: 'useHome', use: 'relax', piece: chair.id }, ctx(T0 + 60_000));
		ok(rx.energy === 13 && rx.vibes === 42, `relax: +2 vibes, +3 energy (energy ${rx.energy}, vibes ${rx.vibes})`);
	} else ok(false, 'a plastic chair is placed');
	// refuel: with no generator there is nothing to fill
	ok(/Tank is full till Saturday/.test(refused(() => act(sq, { type: 'useHome', use: 'refuel', piece: tv }, ctx(lit))) ?? '') || /does not do that/.test(refused(() => act(sq, { type: 'useHome', use: 'refuel', piece: tv }, ctx(lit))) ?? ''), 'refuel needs a generator');
	// every use maps to a HOME_USE entry, every piece's uses are known uses
	const uses = new Set(Object.keys(HOME_USE));
	ok(Object.values(PIECE_USES).every((list) => list.every((u) => uses.has(u))), 'every PIECE_USES use is a HOME_USE entry');
}

// ---------------------------------------------------------------- update 3: real kitchens (cooking needs a cooker)
section('cooking needs a cooker');
{
	const cook = { type: 'eat', key: 'cook' } as Action;
	const atHome = (patch: Partial<PlayerState>, city: 'lagos' | 'abuja' | 'ph' = 'lagos') => {
		const p = fresh({ at: 'home', cash: 5_000_000, belle: 30, energy: 80, ...patch }, city);
		// a fresh self-con / face-me room for the housing given (the engine's own move path re-lays the room)
		if (patch.housing) syncHome(p, T0);
		return p;
	};
	// squat: Tunde's stove, for a little kerosene on top of the food
	const sq = atHome({ housing: 'squat' });
	const ck = cookerOf(sq, null, T0);
	ok(ck?.key === 'hostStove' && ck.fixed && ck.fee === 300_00, `the squat cooks on Tunde's stove for ₦300 kerosene (${JSON.stringify(ck)})`);
	const c0 = sq.cash;
	ok(refused(() => act(sq, cook, ctx())) === null && c0 - sq.cash === ABROAD_FOOD.lagos.cook.price + 300_00, `a squat cook costs the food plus the kerosene (paid ${c0 - sq.cash})`);
	// face-me-I-face-you: the corridor kitchen
	const fm = atHome({ housing: 'facemeface' });
	ok(cookerOf(fm, null, T0)?.key === 'sharedKitchen', 'face-me-I-face-you cooks in the corridor kitchen');
	// self-con with no burner: refused, with the shop's price in the words
	const sc = atHome({ housing: 'selfcon' });
	ok(cookerOf(sc, null, T0) === null, 'a self-con with no burner has no cooker (the kitchenette is a slab and a shelf)');
	const why = refused(() => act(sc, cook, ctx()));
	ok(!!why && /No stove/.test(why) && /₦8,000/.test(why), `a forged cook in a self-con with no stove is refused (${why})`);
	const c1 = sc.cash;
	ok(sc.cash === c1 && refused(() => act(sc, cook, ctx())) !== null, 'the refusal costs nothing');
	// buy a kerosene stove: it auto-places in the kitchen and cooking works, free of the kerosene fee
	ok(refused(() => act(sc, { type: 'homeEdit', rev: sc.rooms.lagos!.rev, ops: [{ op: 'buy', tmp: -1, key: 'keroStove' }] } as Action, ctx())) === null, 'a self-con buys a kerosene stove');
	const st = sc.pieces.find((c) => c.key === 'keroStove');
	ok(!!st?.at, `the stove is placed (at ${JSON.stringify(st?.at)})`);
	ok(cookerOf(sc, null, T0)?.key === 'keroStove', 'the stove is the cooker now');
	const c2 = sc.cash;
	ok(refused(() => act(sc, cook, ctx())) === null && c2 - sc.cash === ABROAD_FOOD.lagos.cook.price, 'and cooking on your own stove costs only the food');
	// a boxed stove does not cook
	st!.at = null;
	ok(cookerOf(sc, null, T0) === null, 'a stove in its box does not cook');
	// the mini flat's kitchen counter cooks; every abroad shell has a fitted kitchen; nothing abroad costs kerosene
	ok(cookerOf(atHome({ housing: 'miniflat' }), null, T0)?.key === 'kitchenCounter', 'the mini flat cooks at its kitchen counter');
	for (const city of ['london', 'toronto', 'houston'] as City[]) {
		const p0 = fresh({ phase: 'abroad', city, currency: city === 'london' ? 'GBP' : city === 'toronto' ? 'CAD' : 'USD' });
		for (const housing of Object.keys(ABROAD_HOUSING[city])) {
			const p = Object.assign(structuredClone(p0), { housing, at: 'home' }) as PlayerState;
			syncHome(p, T0);
			const c = cookerOf(p, null, T0);
			ok(!!c && c.fee === 0 && c.fixed, `${city} ${housing} has a kitchen that cooks (${c?.key ?? 'none'})`);
		}
	}
	// every Nigerian shell: only the self-con lacks a cooker of its own
	for (const city of ['lagos', 'abuja', 'ph'] as const)
		for (const housing of Object.keys(ABROAD_HOUSING[city])) {
			const p = atHome({ housing }, city);
			const c = cookerOf(p, null, T0);
			const shape = shapeOf(city, housing);
			ok(shape.fixed.some((f) => PIECE_USES[f.key]?.includes('cook')), `${city} ${housing} shows a kitchen (a fixed prop that offers Cook)`);
			ok((c === null) === (housingKey(city, housing) === Object.keys(ABROAD_HOUSING[city])[2]), `${city} ${housing}: ${c ? `cooks on ${c.key}` : 'no cooker until you buy a burner'}`);
		}
}

// ---------------------------------------------------------------- §5.2, §5.4 the chat access matrix
section('chat access');
{
	const read = (stamps: City[], c: PublicChannel) => channelAccess(stamps, c, true).read;
	const lagosOnly: City[] = ['lagos'];
	ok(read(lagosOnly, 'naija') && read(lagosOnly, 'lagos'), 'a Lagos-only player reads naija and lagos');
	ok(!read(lagosOnly, 'abuja') && !read(lagosOnly, 'uk') && !read(lagosOnly, 'diaspora'), 'a Lagos-only player does not read abuja, uk or diaspora');
	const london: City[] = ['lagos', 'london'];
	ok(['uk', 'london', 'diaspora', 'naija', 'lagos'].every((c) => read(london, c as PublicChannel)), 'a player with london reads uk, london, diaspora, naija and lagos');
	ok(!read(london, 'ca') && !read(london, 'us') && !read(london, 'abuja'), 'but not ca, us or abuja');
	// deported: the stamps stay, so does the room
	ok(read(['lagos', 'london'], 'uk'), 'a deported player keeps uk');
	// unverified posting
	ok(channelAccess(lagosOnly, 'naija', false).post === 'verify' && channelAccess(london, 'diaspora', false).post === 'verify', 'unverified cannot post in naija or diaspora');
	ok(channelAccess(lagosOnly, 'lagos', false).post === null, 'unverified can post in lagos');
	ok(channelAccess(lagosOnly, 'uk', true).post === 'locked', 'posting in a locked room is refused as locked');
	ok(publicChannel('global') === 'naija', "an old tab's c=global reads naija");
	// the peek body: at most 60 characters plus the ellipsis
	const long = 'This is a very long message about visas and jobs and papers and the queue at the embassy this morning';
	const pb = peekBody(long);
	ok(pb.length <= CHAT_LIMITS.peekChars + 1 && pb.endsWith('…') && !/\s…$/.test(pb), `peek bodies are cut on a word (${pb.length}: "${pb}")`);
	ok(peekBody('short one') === 'short one', 'a short body is left as it is');
}

// ---------------------------------------------------------------- Wave 0 (ROADMAP §3): limits, the age switch, the Blessing card, the arc keys
section('Wave 0.2 casino and JapaBet limits');
{
	const W = (now = T0, r = 0.9, bumps?: string[]) => ctx(now, { anywhere: true, rng: () => r, ...(bumps ? { bumps } : {}) });
	const adult = (patch: Partial<PlayerState> = {}) => fresh({ cash: 2_000_000 * 100, vibes: 50, cooldowns: { adultAt: 0 }, ...patch });
	const anon = fresh({ cash: 500_000 * 100 });
	ok(/is for 18 and over\. Answer the one-time age question first/.test(refused(() => act(anon, { type: 'casino', stake: 1_000 * 100 }, W())) ?? '') && anon.cash === 500_000 * 100, 'an account that has not answered the age question cannot spin, and pays nothing');
	const kid = fresh({ cash: 500_000 * 100, cooldowns: { adultAt: T0 + 300 * DAY } });
	ok(/is for 18 and over\. Everything else in Japa is yours\./.test(refused(() => act(kid, { type: 'casino', stake: 1_000 * 100 }, W())) ?? ''), 'a declared under-18 cannot spin');
	ok(/^JapaBet is for 18 and over/.test(refused(() => act(kid, { type: 'bet', fixture: 0, pick: 'home', stake: 1_000 * 100 }, W())) ?? ''), 'a declared under-18 cannot bet');
	const a = adult();
	ok(CASINO.maxStake === 100_000 * 100 && /^Stake between ₦1,000 and ₦100,000/.test(refused(() => act(a, { type: 'casino', stake: 100_001 * 100 }, W())) ?? ''), 'the casino stake tops out at ₦100,000 (was ₦500,000)');
	ok(/^Stake between ₦100 and ₦100,000/.test(refused(() => act(a, { type: 'bet', fixture: 0, pick: 'home', stake: 100_001 * 100 }, W())) ?? ''), 'JapaBet tops out at ₦100,000 too');
	const v0 = a.vibes;
	act(a, { type: 'casino', stake: 1_000 * 100 }, W(T0, 0.1));
	const up = a.vibes - v0;
	const v1 = a.vibes;
	act(a, { type: 'casino', stake: 1_000 * 100 }, W(T0 + MIN, 0.9));
	ok(up === CASINO.vibes && v1 - a.vibes === CASINO.vibes && CASINO.vibes === 2, `a win and a loss move vibes the same: +${up} / −${v1 - a.vibes}`);
	// the shared daily cap: ₦250,000 net down per Lagos day across the casino and JapaBet
	const b = adult();
	const bumps: string[] = [];
	act(b, { type: 'casino', stake: 100_000 * 100 }, W(T0, 0.9, bumps));
	act(b, { type: 'casino', stake: 100_000 * 100 }, W(T0 + MIN, 0.9, bumps));
	act(b, { type: 'casino', stake: 10_000 * 100 }, W(T0 + 2 * MIN, 0.1, bumps));
	ok(gambleRoom(b, T0 + 2 * MIN).leftNaira === 60_000 * 100, `a win pays back into the day's ledger: ₦${gambleRoom(b, T0 + 2 * MIN).leftNaira / 100} left`);
	const over = refused(() => act(b, { type: 'casino', stake: 70_000 * 100 }, W(T0 + 3 * MIN, 0.9, bumps))) ?? '';
	ok(/^Today you can stake ₦60,000 more\. ₦250,000 down a day is the limit, across the casino and JapaBet\.$/.test(over), `a stake past the cap is refused with what is left (${over})`);
	const cash0 = b.cash;
	act(b, { type: 'casino', stake: 60_000 * 100 }, W(T0 + 4 * MIN, 0.9, bumps));
	ok(b.cash === cash0 - 60_000 * 100 && bumps.includes('casino:capped'), 'staking exactly what is left is allowed; reaching the cap is counted (casino:capped)');
	ok(/^That is today's limit: ₦250,000 down between the casino and JapaBet\. It opens again at midnight, Lagos time\.$/.test(refused(() => act(b, { type: 'casino', stake: 1_000 * 100 }, W(T0 + 5 * MIN, 0.9))) ?? ''), 'then the casino is closed for the day');
	ok(/^That is today's limit/.test(refused(() => act(b, { type: 'bet', fixture: 0, pick: 'home', stake: 100 * 100 }, W(T0 + 5 * MIN))) ?? ''), 'and JapaBet shares the same cap');
	const tomorrow = T0 + DAY;
	ok(refused(() => act(b, { type: 'casino', stake: 1_000 * 100 }, W(tomorrow, 0.1))) === null, 'a new Lagos day opens it again');
	// the cool-off: 3 losses in a row, 30 minutes, real time
	const c = adult();
	const cb: string[] = [];
	for (let i = 0; i < 3; i++) act(c, { type: 'casino', stake: 1_000 * 100 }, W(T0 + i * MIN, 0.9, cb));
	ok(cb.includes('casino:cooloff') && /^Three losses in a row\. The floor manager brought water and a chair\. The casino and JapaBet open for you again at \d\d:\d\d, Lagos time\.$/.test(refused(() => act(c, { type: 'casino', stake: 1_000 * 100 }, W(T0 + 3 * MIN, 0.1))) ?? ''), 'three losses in a row start a cool-off (casino:cooloff)');
	ok(/^Three losses/.test(refused(() => act(c, { type: 'bet', fixture: 1, pick: 'draw', stake: 100 * 100 }, W(T0 + 30 * MIN))) ?? ''), 'the cool-off holds JapaBet too, for 30 minutes');
	ok(refused(() => act(c, { type: 'casino', stake: 1_000 * 100 }, W(T0 + 2 * MIN + GAMBLE.coolOffMs + 1, 0.9))) === null, 'after 30 minutes the tables open again (the cool-off is real time, never ÷ TIME_SCALE)');
	const d = adult();
	for (const r of [0.9, 0.9, 0.1, 0.9, 0.9]) act(d, { type: 'casino', stake: 1_000 * 100 }, W(T0, r));
	ok(refused(() => act(d, { type: 'casino', stake: 1_000 * 100 }, W(T0 + MIN, 0.9))) === null, 'a win ends the run of losses: L L W L L is no cool-off');
	// a JapaBet win settles into the ledger of the day it was staked
	const e = adult();
	const day = Math.floor((T0 + LAGOS_UTC_OFFSET_MS) / DAY);
	const fx = fixturesFor(day, SALT)[0];
	act(e, { type: 'bet', fixture: 0, pick: fx.result!, stake: 10_000 * 100 }, W(T0));
	ok(gambleRoom(e, T0).leftNaira === 240_000 * 100, 'a placed bet counts as lost until it comes back');
	tick(e, ctx(fx.resolvesAt + MIN, { anywhere: true }));
	const back = Math.round(10_000 * 100 * fx.odds[fx.result!]);
	ok(gambleRoom(e, fx.resolvesAt + MIN).leftNaira === 240_000 * 100 + back && (e.cooldowns.gambleLosses ?? 0) === 0, `the win (₦${back / 100}) goes back into the same day's ledger`);
	const carry = lifeCarry(b);
	ok(carry.adultAt === 0 && typeof carry.gambleLoss === 'number' && typeof carry.gambleDay === 'number', 'a new life keeps the age answer and the day ledger (lifeCarry)');
}

section('Wave 0.3 the age switch');
{
	const y = lagosYear(T0);
	const A = (yr: number, had?: boolean) => adultFrom(yr, had, T0);
	const r1990 = A(1990);
	ok(typeof r1990 === 'object' && r1990 !== null && r1990.adult && r1990.adultAt <= T0, 'born 1990: adult');
	const r17 = A(y - 17);
	ok(typeof r17 === 'object' && r17 !== null && !r17.adult && r17.adultAt === Date.UTC(y + 2, 0, 1) - LAGOS_UTC_OFFSET_MS, 'turning 17 this year: under 18, the gates open on 1 January the year after next');
	ok(A(y - 18) === 'ask', 'turning 18 this year: we ask whether the birthday has passed');
	const yes = A(y - 18, true);
	const no = A(y - 18, false);
	ok(typeof yes === 'object' && yes !== null && yes.adult, 'turning 18 this year, birthday passed: adult');
	ok(typeof no === 'object' && no !== null && !no.adult && no.adultAt === Date.UTC(y + 1, 0, 1) - LAGOS_UTC_OFFSET_MS, 'turning 18 this year, not yet: opens on 1 January (the latest birthday possible)');
	ok(A(1899) === null && A(y + 1) === null && A(1999.5) === null && A(Number.NaN) === null, 'not a year: null');
	const p = fresh();
	ok(!ageAnswered(p) && !isAdult(p, T0) && !isMinor(p, T0), 'a player from before the question has not answered: neither adult nor minor');
	act(p, { type: 'declareAge', year: 1990 }, ctx());
	ok(isAdult(p, T0) && /^Thanks\. The casino, JapaBet and the nights out are open to you\./.test('Thanks. The casino, JapaBet and the nights out are open to you.'), 'declareAge 1990: adult');
	ok(/answered this already/.test(refused(() => act(p, { type: 'declareAge', year: 2012 }, ctx())) ?? '') && isAdult(p, T0), 'the answer cannot be changed');
	const k = fresh();
	act(k, { type: 'declareAge', year: y - 15 }, ctx());
	ok(isMinor(k, T0) && /Everything else in Japa is yours/.test(refused(() => act(k, { type: 'declareAge', year: 1980 }, ctx())) ?? 'answered') === false, 'a declared minor stays a minor (a second answer is refused)');
	const border = fresh();
	ok(/18th birthday this year/.test(refused(() => act(border, { type: 'declareAge', year: y - 18 }, ctx())) ?? ''), 'the borderline year without the tick is asked again');
	ok(refused(() => act(fresh({ detainedUntil: T0 + HOUR }), { type: 'declareAge', year: 1990 }, ctx())) === null, 'the age answer works from a cell (a phone thing)');
	// the nightlife and its people
	const night = T0 + 11 * HOUR; // 23:00 Lagos
	const N = (now = night) => ctx(now, { anywhere: true });
	const minor = fresh({ cash: 500_000 * 100, cooldowns: { adultAt: T0 + 300 * DAY } });
	const grown = fresh({ cash: 500_000 * 100, cooldowns: { adultAt: 0 } });
	ok(/^Club night is for 18 and over/.test(refused(() => act(minor, { type: 'leisure', key: 'club' }, N())) ?? ''), 'club night: 18+');
	ok(/^Olosho at the hotel bar is for 18 and over/.test(refused(() => act(minor, { type: 'leisure', key: 'olosho' }, N())) ?? ''), 'the hook-ups: 18+');
	ok(refused(() => act(minor, { type: 'leisure', key: 'owambe' }, N())) === null, 'an owambe is for everyone');
	ok(refused(() => act(grown, { type: 'leisure', key: 'club' }, N())) === null, 'an adult goes clubbing');
	ok(/^Precious keeps that gist for grown-ups\./.test(refused(() => act(minor, { type: 'gist', npc: 'precious' }, N())) ?? ''), "the night economy's people only gist with adults");
	const tagged = EVENTS.filter((e) => e.after?.some((x) => x === 'club' || x === 'rooftop' || x === 'hookup'));
	ok(tagged.length >= 7 && tagged.every((e) => e.adult), `every morning-after event of a club, rooftop or hook-up night is 18+ (${tagged.filter((e) => !e.adult).map((e) => e.key).join(', ') || 'all tagged'})`);
	ok(EVENTS.find((e) => e.key === 'yorubaDemon')?.adult === true, 'the owambe "Yoruba demon" date is 18+');
	// a minor who went out (owambe) never draws an adult event, whatever the dice say
	let seed = 7;
	const lcg = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
	const seen = new Set<string>();
	const m = fresh({ cash: 5_000_000 * 100, cooldowns: { adultAt: T0 + 300 * DAY } });
	for (let i = 0; i < 400; i++) {
		const now = T0 + i * HOUR;
		for (const nk of ['club', 'rooftop', 'hookup', 'owambe']) m.cooldowns[`night:${nk}`] = now;
		m.pendingEvent = null;
		m.lastTickAt = now - HOUR;
		tick(m, { now, rng: lcg, timeScale: 1, betSalt: SALT, anywhere: true });
		if (m.pendingEvent) seen.add((m.pendingEvent as { key: string }).key);
	}
	const adultSeen = [...seen].filter((k) => EVENTS.find((e) => e.key === k)?.adult);
	ok(seen.size > 5 && adultSeen.length === 0, `400 hours of a minor's nights out: ${seen.size} kinds of event, none 18+ (${adultSeen.join(', ') || 'none'})`);
	// Jumu'ah: Friday 13:00-14:30 Lagos; the daily prayer any time (builder W's rule)
	const fri = Date.UTC(2026, 9, 9, 12, 30); // Friday 13:30 Lagos
	ok(inWindow(ABROAD_LEISURE.lagos.jumuah.window, fri) && !inWindow(ABROAD_LEISURE.lagos.jumuah.window, fri + HOUR) && !inWindow(ABROAD_LEISURE.lagos.jumuah.window, fri - DAY), "Jumu'ah's window: Friday 13:00 to 14:30 Lagos, `to` exclusive");
	const w = fresh({ energy: 60 });
	const e0 = w.energy;
	ok(/^Jumu'ah is on Friday, 13:00–14:30, Lagos time\./.test(refused(() => act(w, { type: 'leisure', key: 'jumuah' }, ctx(fri - DAY, { anywhere: true }))) ?? '') && w.energy === e0 && !w.cooldowns.jumuah, "Jumu'ah on a Thursday is refused and spends nothing");
	ok(refused(() => act(w, { type: 'leisure', key: 'worship' }, ctx(fri - 2 * HOUR, { anywhere: true }))) === null && refused(() => act(w, { type: 'leisure', key: 'jumuah' }, ctx(fri, { anywhere: true }))) === null, "Friday: the morning prayer does not block Jumu'ah (separate keys)");
	ok(ABROAD_LEISURE.lagos.worship.nameAt?.mosque === 'Pray' && ABROAD_LEISURE.abuja.worship.nameAt?.nationalMosque === 'Pray' && !!ABROAD_LEISURE.abuja.jumuah, "the mosque's daily option reads Pray; Abuja's Grand Unity Mosque has Jumu'ah too");
}

section('Wave 0.5 the Blessing card');
{
	const b = fresh({ cash: 0 });
	const paid: number[] = [];
	const lines: string[] = [];
	// any 7 Lagos days, with gaps: nothing resets
	const days = [0, 2, 3, 7, 8, 15, 30];
	for (const dd of days) {
		const before = b.cash;
		lines.push(...act(b, { type: 'daily' }, ctx(T0 + dd * DAY)).map((l) => l.text));
		paid.push((b.cash - before) / 100);
	}
	ok(JSON.stringify(paid) === JSON.stringify([2_000, 4_000, 6_000, 8_000, 10_000, 12_000, 14_000]), `7 slots over 30 days with gaps pay ₦2,000 up to ₦14,000 (${paid.join(', ')})`);
	ok(blessingOf(b, T0 + 30 * DAY).slots === 7 && /^Daily blessing: \+₦14,000 and \+20⚡\. Card 7\/7\. Card full! Mummy says well done\./.test(lines.at(-1) ?? ''), `a full card says so (${lines.at(-1)})`);
	ok(/^Daily blessing: \+₦2,000 and \+20⚡\. Card 1\/7\. Mummy says well done\.$/.test(lines[0]), `the copy: "${lines[0]}"`);
	ok(!lines.some((l) => /broke|reset|lost|miss/i.test(l)), 'the card never says broke, reset, lost or missed');
	const before8 = b.cash;
	act(b, { type: 'daily' }, ctx(T0 + 31 * DAY));
	ok(b.cash - before8 === 2_000 * 100 && blessingOf(b, T0 + 31 * DAY).cards === 1 && blessingOf(b, T0 + 31 * DAY).slots === 1, 'the next blessing starts a new card (cards completed: 1)');
	ok(/slot on your Blessing card is filled/.test(refused(() => act(b, { type: 'daily' }, ctx(T0 + 31 * DAY + HOUR))) ?? ''), 'one slot a Lagos day');
	const old = fresh({ dailyStreak: 3, lastDailyDay: Math.floor((T0 + LAGOS_UTC_OFFSET_MS) / DAY) - 5, cash: 0 });
	act(old, { type: 'daily' }, ctx());
	ok(old.cash === 8_000 * 100 && old.cooldowns.blessSlots === 4, 'a save from before the card keeps its old streak as filled slots (day 4 pays ₦8,000), even after 5 days away');
	const abroad = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', cash: 0, housing: Object.keys(ABROAD_HOUSING.london)[1], vacationUntil: T0 + 2 * DAY, landedAt: T0 - 60 * DAY });
	const c = ctx(T0 + HOUR);
	const tl = tick(abroad, c);
	ok(abroad.cooldowns.blessSlots === 1 && abroad.cash >= 10 * 100 && (c.gifted ?? 0) > 0 && tl.some((l) => /December day at home fills your Blessing card/.test(l.text)), 'an IJGB day fills a slot by itself (£10, locked as a gift through ctx.gifted)');
	const flyer = fresh({ passport: 'ok', cash: 100_000 * 100, plan: { dest: 'uk', route: 'study', hasOffer: true, offerApps: 1, depositPaid: true, visa: 'granted', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0.5, inPool: false, nextDrawAt: null, draws: 0, ticket: true, interviewQ: null } as PlayerState['plan'] });
	const fc = ctx(T0, { anywhere: true });
	const fl = act(flyer, { type: 'fly' }, fc);
	ok(flyer.phase === 'abroad' && flyer.cooldowns.blessSlots === 1 && (fc.gifted ?? 0) > 0 && fl.some((l) => /^Mummy blessed the journey: \+£10\. Card 1\/7\./.test(l.text)), 'the day you fly fills a slot (Mummy blessed the journey)');
}

section('Wave 0.1 the arc and Wrapped keys');
{
	const bumps: string[] = [];
	const p = fresh({ vibes: 80, energy: 100 });
	const C = (now: number) => ctx(now, { anywhere: true, bumps });
	tick(p, C(T0 + MIN));
	ok(bumps.includes(`pe:1:1:born:${T0}`), `a life's birth is recorded once with its own time (${bumps.find((k) => k.startsWith('pe:1:1:born')) ?? 'none'})`);
	act(p, { type: 'takeJob', key: 'pos' }, C(T0 + 2 * MIN));
	ok(bumps.some((k) => /^pe:1:1:job:\d+$/.test(k)), 'taking a job records the job step');
	act(p, { type: 'takeJob', key: 'trader' }, C(T0 + 3 * MIN));
	ok(bumps.filter((k) => k.startsWith('pe:1:1:job:')).length === 1, 'a step is recorded once per life');
	// ECON-3: a shift clocked out at once does not count
	act(p, { type: 'work' }, C(T0 + 4 * MIN));
	act(p, { type: 'clockOut' }, C(T0 + 4 * MIN + 1_000));
	ok(p.shiftsWorked === 0 && !bumps.includes('w:shift'), 'clocking in and out at once counts no shift (security review ECON-3)');
	p.vibes = 80;
	p.energy = 100;
	act(p, { type: 'work' }, C(T0 + 10 * MIN));
	tick(p, C(T0 + 10 * MIN + 13 * MIN));
	ok(p.shiftsWorked === 1 && bumps.includes('w:shift') && bumps.includes('tl:1:shift') && bumps.some((k) => k.startsWith('pe:1:1:shift1:')), 'a full shift counts: shiftsWorked, the Wrapped tally and the shift1 step');
	act(p, { type: 'eat', key: 'amala' }, C(T0 + 30 * MIN));
	ok(bumps.includes('w:plate') && bumps.includes('tl:1:plate'), 'a plate for Wrapped, per player and for the world');
	ok(bumps.every((k) => /^(pe:\d+:\d+:[a-z0-9_]+:\d+|tl:\d+:[A-Za-z:]+|w:[A-Za-z:]+|travel:\w+|casino:\w+|bet:\w+|sum:(casino|bet):staked:\d+|prop:\w+)$/.test(k)), `every key the engine pushed has a known shape (${bumps.filter((k) => !/^(pe|tl|w|travel|casino|bet|sum|prop):/.test(k)).join(', ') || 'all'})`);
	ok(PROGRESS_KEYS.length <= 30, 'the progress bitmask fits (≤ 30 keys)');
	const none: string[] = [];
	const sim = Object.assign({ id: 0, ...newPlayer(0, 'sim', 'uncle', T0) } as PlayerState, { loan: null });
	tick(sim, ctx(T0 + MIN, { bumps: none }));
	ok(!none.some((k) => k.startsWith('pe:') || k.startsWith('tl:')), 'a player with no ids (a preview, the sim) records nothing per person');
}

// ---------------------------------------------------------------- WORK-SPEC §11.3: job tasks, the late settle, the guards
section('job tasks (WORK-SPEC §11.3)');
{
	const TS = { now: T0, betSalt: SALT, bumps: [] as string[] };
	const tctx = (now: number, bumps: string[] = []) => ({ ...TS, now, bumps, rng: (): number => { throw new Error('ctx.rng inside a task op'); } });
	const C = (now: number, extra: Partial<Ctx> = {}) => ctx(now, { anywhere: true, rng: () => 0.99, ...extra });
	/** a pos agent at Ojuelegba, clocked in at t (pos is a live job: W's pos cards) */
	const clockIn = (t: number, patch: Partial<PlayerState> = {}) => {
		const p = fresh({ job: 'pos', jobLevel: 1, vibes: 80, hygiene: 80, energy: 100, at: 'ojuelegba', lastTickAt: t, rentDueAt: nextRentDue(t), ...patch });
		act(p, { type: 'work' }, C(t));
		return p;
	};
	const live = TASKS_LIVE().includes('pos');
	ok(live, `pos is live (tasksLive: ${TASKS_LIVE().join(', ') || 'none'})`);
	/** open offer i at its start + 5 s and answer it for `want` stars; returns the result */
	const doTask = (p: PlayerState, i: number, want: 0 | 1 | 2 | 3, bumps: string[] = [], dt = 5_000) => {
		const sh = p.shift!;
		const w = offerWindow(sh, i, sh.tk?.closedAt)!;
		const now = w.start + dt;
		const view = taskOp(p, { type: 'task', op: 'open', i, sid: sh.startedAt }, tctx(now, bumps)).view!;
		const d = rederive(p, sh, SALT)!;
		let res = taskOp(p, { type: 'task', op: 'answer', i, sid: sh.startedAt, picks: answerFor(view, d.keyOf, d.dealt, want)!.picks }, tctx(now + 1_000, bumps)).task!;
		if (res.retry) {
			const d2 = rederive(p, sh, SALT)!;
			res = taskOp(p, { type: 'task', op: 'answer', i, sid: sh.startedAt, picks: answerFor(sh.tk!.open!.view, d2.keyOf, d2.dealt, want === 0 ? 0 : 3)!.picks }, tctx(now + 2_000, bumps)).task!;
		}
		return res;
	};

	// 2. caps: every shift's tips ≤ 5 % of base; ≤ 40 tipped tasks a Lagos day; nothing for 0 or 1 star; no tip over 2 % of base
	{
		let worstShift = 0, worstTip = 0, lowPaid = 0, dayTipped = 0, n = 0;
		const p = clockIn(T0);
		let t = T0;
		const bumps: string[] = [];
		for (let s = 0; s < 20; s++) {
			if (s) {
				p.vibes = 80;
				p.hygiene = 80;
				p.energy = 100;
				act(p, { type: 'work' }, C(t));
			}
			const sh = p.shift!;
			const base = sh.base!;
			for (let i = 0; i < 4; i++) {
				const want = (s % 3 === 2 ? (i % 2) : 3) as 0 | 1 | 3;
				const r = doTask(p, i, want, bumps);
				n++;
				if (r.stars < 2 && r.tip > 0) lowPaid++;
				worstTip = Math.max(worstTip, r.tip / base);
				if (r.tip > 0) dayTipped++;
			}
			worstShift = Math.max(worstShift, sh.tk!.tips / base);
			t = sh.endsAt + 1;
			tick(p, C(t));
		}
		ok(worstShift <= 0.05 + 1e-9, `caps: the most tips in a shift is ${(worstShift * 100).toFixed(2)} % of base (≤ 5 %) over 20 shifts, ${n} tasks`);
		ok(worstTip <= 0.02 + 5 / 500_000, `caps: no single tip above 2 % of base plus half a unit (worst ${(worstTip * 100).toFixed(2)} %)`);
		ok(lowPaid === 0, 'caps: no tip for 0 or 1 star');
		ok((p.tipDay?.n ?? 0) <= 40 && dayTipped <= 40 && bumps.some((k) => k === 'task:capDay'), `caps: ≤ 40 tipped tasks a Lagos day (tipDay.n ${p.tipDay?.n}, ${dayTipped} paid, the day cap fired: ${bumps.includes('task:capDay')})`);
	}

	// 3. no late, early, out-of-order or repeated answers
	{
		const p = clockIn(T0 + DAY);
		const sh = p.shift!;
		const w0 = offerWindow(sh, 0)!;
		const gone = 'That customer has gone. No wahala.';
		ok(refused(() => taskOp(p, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, tctx(w0.start - 2_001))) === gone, 'an open more than 2 s before the offer starts is refused');
		ok(refused(() => taskOp(p, { type: 'task', op: 'open', i: 1, sid: sh.startedAt }, tctx(w0.start + 1_000))) === gone, 'an open for an i other than tk.n is refused');
		ok(refused(() => taskOp(p, { type: 'task', op: 'open', i: 0, sid: sh.startedAt + 1 }, tctx(w0.start + 1_000))) === 'That shift is over.', 'a stale sid is refused ("That shift is over.")');
		ok(refused(() => taskOp(p, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, tctx(sh.endsAt - 44_000))) === gone, 'an open after endsAt − 45 s is refused');
		const r0 = doTask(p, 0, 3, [], -1_000);
		ok(r0.stars === 3 && !r0.again, `an open 1 s before the start is accepted (grace 2 s) and answered: ${r0.stars} stars`);
		const sid = sh.startedAt;
		const again = taskOp(p, { type: 'task', op: 'answer', i: 0, sid, picks: ['aaaaaa'] }, tctx(w0.start + 30_000)).task!;
		ok(again.again === true && again.stars === r0.stars && again.tip === r0.tip, 'a second answer to an i returns the stored result with again');
		ok(refused(() => taskOp(p, { type: 'task', op: 'open', i: 0, sid }, tctx(w0.start + 30_000))) === gone, 'an answered offer cannot open again');
		// an answer after until + 2 s
		const w1 = offerWindow(sh, 1, sh.tk!.closedAt)!;
		const v1 = taskOp(p, { type: 'task', op: 'open', i: 1, sid }, tctx(w1.start + 1_000)).view!;
		ok(refused(() => taskOp(p, { type: 'task', op: 'answer', i: 1, sid, picks: [v1.options[0].id] }, tctx(v1.until + 2_001))) === gone, 'an answer after until + 2 s is refused');
		// after endsAt (the shift settled), after a clock-out, after a go
		const q = clockIn(T0 + 2 * DAY);
		const qv = taskOp(q, { type: 'task', op: 'open', i: 0, sid: q.shift!.startedAt }, tctx(offerWindow(q.shift!, 0)!.start + 1_000)).view!;
		const qsid = q.shift!.startedAt;
		tick(q, C(q.shift!.endsAt + 1));
		ok(!q.shift && refused(() => taskOp(q, { type: 'task', op: 'answer', i: 0, sid: qsid, picks: [qv.options[0].id] }, tctx(qsid + 721_000))) === gone, 'an answer after endsAt (settled) is refused');
		const c = clockIn(T0 + 3 * DAY);
		const cv = taskOp(c, { type: 'task', op: 'open', i: 0, sid: c.shift!.startedAt }, tctx(offerWindow(c.shift!, 0)!.start + 1_000)).view!;
		const csid = c.shift!.startedAt;
		act(c, { type: 'clockOut' }, C(csid + 200_000));
		ok(refused(() => taskOp(c, { type: 'task', op: 'answer', i: 0, sid: csid, picks: [cv.options[0].id] }, tctx(csid + 201_000))) === gone, 'an answer after a clock-out is refused');
		const g = clockIn(T0 + 4 * DAY);
		const gv = taskOp(g, { type: 'task', op: 'open', i: 0, sid: g.shift!.startedAt }, tctx(offerWindow(g.shift!, 0)!.start + 1_000)).view!;
		const gsid = g.shift!.startedAt;
		g.cash = 1_000_000 * 100;
		actWithGo(g, { type: 'go', to: 'home', mode: 'bus' }, ctx(gsid + 200_000), undefined);
		ok(!g.shift && refused(() => taskOp(g, { type: 'task', op: 'answer', i: 0, sid: gsid, picks: [gv.options[0].id] }, tctx(gsid + 201_000))) === gone, 'an answer after a go (the shift settled early) is refused');
		// spot at L1-2: a wrong first answer → retry; the second grades at most 1 and closes; a third returns the stored result
		let found = false;
		for (let k = 0; k < 400 && !found; k++) {
			const s = clockIn(T0 + 5 * DAY + k * 3_600_000);
			const ssh = s.shift!;
			const w = offerWindow(ssh, 0)!;
			const v = taskOp(s, { type: 'task', op: 'open', i: 0, sid: ssh.startedAt }, tctx(w.start + 1_000)).view!;
			if (v.kind !== 'spot') continue;
			found = true;
			const d = rederive(s, ssh, SALT)!;
			const wrong = answerFor(v, d.keyOf, d.dealt, 0)!.picks;
			const r1 = taskOp(s, { type: 'task', op: 'answer', i: 0, sid: ssh.startedAt, picks: wrong }, tctx(w.start + 2_000)).task!;
			const still = !!ssh.tk?.open && ssh.tk.open.view.extra?.tried === wrong[0];
			ok(r1.retry === true && r1.line === 'Look again.' && still, `spot L1: a wrong first answer returns retry ("${r1.line}"), keeps the task open, the row greyed`);
			ok(refused(() => taskOp(s, { type: 'task', op: 'answer', i: 0, sid: ssh.startedAt, picks: wrong }, tctx(w.start + 3_000))) === 'Pick again.', 'spot L1: the tried row again is refused ("Pick again.")');
			const right = answerFor(v, d.keyOf, d.dealt, 3)!.picks;
			const r2 = taskOp(s, { type: 'task', op: 'answer', i: 0, sid: ssh.startedAt, picks: right }, tctx(w.start + 4_000)).task!;
			ok(r2.stars === 1 && !ssh.tk?.open && ssh.tk?.n === 1, `spot L1: the second answer, right, grades 1 (got ${r2.stars}) and closes`);
			const r3 = taskOp(s, { type: 'task', op: 'answer', i: 0, sid: ssh.startedAt, picks: right }, tctx(w.start + 5_000)).task!;
			ok(r3.again === true && r3.stars === 1, 'spot L1: a third answer returns the stored result');
		}
		ok(found, 'found a pos L1 shift whose first offer is a spot task');
	}

	// 4. no farming: in and out within 60 s leaves no task reachable
	{
		const p = clockIn(T0 + 9 * DAY);
		const sh = p.shift!;
		let opened = 0;
		for (let s = 0; s <= 60; s++) if (refused(() => taskOp(p, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, tctx(sh.startedAt + s * 1_000))) === null) opened++;
		act(p, { type: 'clockOut' }, C(sh.startedAt + 60_000));
		ok(opened === 0 && !p.shift, `no farming: no open succeeds in the first 60 s (first due ${((offerDue(sh, 0) - sh.startedAt) / 1000).toFixed(0)} s), and clocking out ends it`);
	}

	// 5. promotion: credit ≤ cap, never later than the shift count, jobStars resets, the "due" line fires once on crossing
	{
		const p = fresh({ job: 'pos', jobLevel: 1, jobShifts: 6, jobStars: 11, vibes: 45, hygiene: 80, energy: 100, at: 'ojuelegba' });
		const settleWith = (t: number, stars: number, vibes: number) => {
			p.vibes = vibes;
			p.shift = { job: 'pos', startedAt: t, endsAt: t + 720_000, pay: 500_000, partTime: false, cur: 'NGN', base: 500_000, lvl: 1, tk: { n: 4, done: [{ i: 0, k: 'reply', s: Math.min(3, stars) as 0 | 1 | 2 | 3, tip: 0, t }], stars, tips: 0 } };
			p.lastTickAt = t + 719_000;
			return tick(p, C(t + 720_001)).map((l) => l.text);
		};
		const l1 = settleWith(T0 + 10 * DAY, 3, 45);
		const due = (ls: string[]) => ls.filter((x) => /due a promotion/.test(x)).length;
		ok(p.jobShifts === 7 && p.jobStars === 14 && p.jobLevel === 1 && due(l1) === 1, `a settle that adds a shift and a credit (6+0 → 7+1 = need 8) says "due" once (vibes 45): ${due(l1)} lines`);
		const l2 = settleWith(T0 + 10 * DAY + HOUR, 3, 45);
		ok(due(l2) === 0 && p.jobLevel === 1, 'past need with low vibes: no second "due" line');
		const l3 = settleWith(T0 + 10 * DAY + 2 * HOUR, 0, 80);
		ok(p.jobLevel === 2 && p.jobShifts === 0 && p.jobStars === 0 && l3.some((x) => /^Promoted/.test(x)), `promoted when vibes allow; jobShifts and jobStars reset (${p.jobShifts}, ${p.jobStars})`);
		// credit ≤ cap: 100 banked stars on step 2 (need 20, cap 2) promote at 18 shifts, never earlier
		p.jobStars = 1_000;
		let at = 0;
		for (let n = 1; n <= 20 && p.jobLevel === 2; n++) {
			settleWith(T0 + 11 * DAY + n * HOUR, 0, 80);
			if (p.jobLevel === 3) at = n;
		}
		ok(at === 18, `the credit is capped per step: 1,000 banked stars promote step 2 (need 20, cap 2) at shift ${at} (18)`);
		const q = fresh({ job: 'pos', jobStars: 30 });
		act(q, { type: 'takeJob', key: 'trader' }, ctx(T0, { anywhere: true }));
		ok(q.jobStars === 0, 'a job switch resets jobStars');
	}

	// 6. no randomness: every task op above ran with a ctx whose rng throws (tctx); here once more, every op
	{
		const p = clockIn(T0 + 12 * DAY);
		const sh = p.shift!;
		let threw = false;
		try {
			for (let i = 0; i < 4; i++) doTask(p, i, (i % 4) as 0 | 1 | 2 | 3);
			taskOp(p, { type: 'prefs', tasks: false }, tctx(sh.endsAt - 10_000));
			taskOp(p, { type: 'task', op: 'pass', i: 3, sid: sh.startedAt }, tctx(sh.endsAt - 9_000));
		} catch (e) {
			threw = /ctx\.rng/.test((e as Error).message);
		}
		ok(!threw, 'no task op ever calls ctx.rng (a proxy that throws)');
	}

	// 7-8. base pay: with and without tasks the pay differs only by the tips; tips are not cut; shiftsWorked unchanged
	{
		const mk = (t: number, traits: string[] = []) => clockIn(t, { traits });
		const a = mk(T0 + 13 * DAY), b = mk(T0 + 13 * DAY);
		for (let i = 0; i < 4; i++) doTask(a, i, 3);
		const tips = a.shift!.tk!.tips;
		const ca = a.cash, cb = b.cash;
		tick(a, C(a.shift!.endsAt + 1));
		tick(b, C(b.shift!.endsAt + 1));
		ok(a.cash - ca - (b.cash - cb) === tips && tips > 0 && a.shiftsWorked === b.shiftsWorked, `a full shift: with tasks lands +${tips / 100} naira more, exactly the tips (${(a.cash - ca) / 100} vs ${(b.cash - cb) / 100}); shiftsWorked equal`);
		const c = mk(T0 + 14 * DAY, ['lazybone']), d = mk(T0 + 14 * DAY, ['lazybone']);
		doTask(c, 0, 3);
		doTask(c, 1, 3);
		const tips2 = c.shift!.tk!.tips;
		const cc = c.cash, cd = d.cash;
		act(c, { type: 'clockOut' }, C(c.shift!.startedAt + 400_000));
		act(d, { type: 'clockOut' }, C(d.shift!.startedAt + 400_000));
		ok(c.cash - cc - (d.cash - cd) === tips2 && c.shiftsWorked === d.shiftsWorked, `an early clock-out with Lazy Bone: the tips land in full (+${tips2 / 100}), base pay cut the same`);
		// abroad, family pressure > 80: the cut is on base pay only (tips injected: no abroad job is live yet)
		const ab = (pressure: number) => {
			const p = Object.assign(fresh(), { phase: 'abroad', city: 'london', currency: 'GBP', status: 'worker', pressure, vibes: 60, hygiene: 80, at: 'tesco' }) as PlayerState;
			const t = T0 + 15 * DAY;
			p.shift = { job: 'retail', startedAt: t, endsAt: t + 720_000, pay: 8_500, partTime: true, cur: 'GBP', base: 8_500, lvl: 1, tk: { n: 4, done: [], stars: 6, tips: 250 } };
			p.lastTickAt = t + 719_000;
			const c0 = p.cash;
			tick(p, C(t + 720_001));
			return p.cash - c0;
		};
		const hi = ab(95), lo = ab(10);
		ok(hi === Math.round(8_500 * 0.85) + 250 && lo === 8_500 + 250, `pressure > 80 abroad cuts base only: £${hi / 100} vs £${lo / 100} (tips £2.50 in both)`);
	}

	// 9. the late settle
	{
		// vibes 70.5 at clock-in: ≥ 70 at endsAt (the mood bonus), under 70 two hours later
		const pair = () => {
			const t = T0 + 16 * DAY;
			const p = clockIn(t, { vibes: 70.5, hygiene: 90 });
			return p;
		};
		const onTime = pair(), late = pair(), old = pair();
		const end = onTime.shift!.endsAt;
		const c0 = onTime.cash;
		tick(onTime, C(end));
		tick(late, C(end + 2 * HOUR));
		tick(old, C(end + 2 * HOUR, { lateSettleOff: true }));
		ok(onTime.lastShift!.net === late.lastShift!.net && late.cash - c0 === onTime.cash - c0 && late.lastShift!.at === end, `2 h late pays exactly what a tick at endsAt pays (₦${(onTime.cash - c0) / 100}; the old path paid ₦${(old.cash - c0) / 100}); lastShift.at = endsAt`);
		ok(old.cash < late.cash, 'the old judging (LATEFIX=0) loses the mood bonus after 2 h away: the fix is what keeps it');
		// promotes on the same vibes: due at this shift with vibes ≥ 50 at endsAt, under 50 two hours later
		const pro = (lateBy: number, off = false) => {
			const t = T0 + 17 * DAY;
			const p = clockIn(t, { jobShifts: 7, vibes: 50.5 });
			tick(p, C(p.shift!.endsAt + lateBy, off ? { lateSettleOff: true } : {}));
			return p.jobLevel;
		};
		ok(pro(0) === 2 && pro(2 * HOUR) === 2 && pro(2 * HOUR, true) === 1, `promotion judges the vibes at endsAt: on time ${pro(0)}, 2 h late ${pro(2 * HOUR)}, old path ${pro(2 * HOUR, true)}`);
		// a shift ending Friday 23:50 Lagos, settled on Sunday, lands before Saturday's rent, in Friday's week
		const fri = Date.UTC(2026, 9, 9, 22, 38); // Friday 23:38 Lagos: ends 23:50
		const f = clockIn(fri, { cash: 50_000 * 100 });
		f.rentDueAt = Date.UTC(2026, 9, 9, 23, 0); // Saturday 00:00 Lagos
		f.weekEarned = 0;
		const sun = Date.UTC(2026, 9, 11, 10);
		const fl = tick(f, C(sun)).map((l) => l.text);
		const shiftAt = fl.findIndex((x) => /^Shift done/.test(x));
		const g = clockIn(fri, { cash: 50_000 * 100 });
		g.rentDueAt = f.rentDueAt + 0;
		g.weekEarned = 0;
		tick(g, C(sun, { lateSettleOff: true }));
		ok(shiftAt >= 0 && f.lastShift?.at === fri + 720_000 && f.weekEarned === 0 && g.weekEarned > 0, `Friday 23:50, settled Sunday: lands at endsAt in Friday's week (weekEarned after Saturday's reset ${f.weekEarned}; the old path counts it in the new week: ${g.weekEarned / 100})`);
		// decayStats is the tick's old inline decay, bit for bit
		// the tick's inline code before the refactor (git f17efee engine.ts 733-739), on a copy of the stats
		const oldDecay = (p: PlayerState, s: { vibes: number; hygiene: number; pressure: number }, mins: number, fx: { hygieneSlow: number; pressureSlow: number }, onVacation: boolean) => {
			const q = { ...s };
			const has = (k: string) => (p.traits ?? []).includes(k);
			const clamp = (x: number, lo: number, hi: number) => (Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : x === Infinity ? hi : lo);
			q.hygiene = clamp((q.hygiene ?? 70) - (mins / 20) * Math.max(0.4, 1 - fx.hygieneSlow) * (has('cleanPikin') ? 0.5 : 1), 0, 100);
			const vibesDecay = mins * TIME_CFG.vibesPerMin * (q.pressure > TIME_CFG.pressureStallsVibesAbove ? TIME_CFG.pressureVibesDecay : 1) * (q.hygiene < 25 ? 2 : 1);
			q.vibes = clamp(q.vibes + vibesDecay, 0, 100);
			if (!onVacation) {
				const rate = (p.phase === 'ng' ? TIME_CFG.pressurePerMinNg : TIME_CFG.pressurePerMinAbroad) * (has('prayerWarrior') ? 0.75 : 1) * (1 - fx.pressureSlow) * HOUSE_PRESSURE(p);
				q.pressure = clamp(q.pressure + mins * rate, 0, 100);
			}
			return q;
		};
		let same = 0, total = 0;
		for (let k = 0; k < 5_000; k++) {
			const p = fresh({ traits: k % 3 === 0 ? ['cleanPikin'] : k % 3 === 1 ? ['prayerWarrior'] : [], phase: k % 2 ? 'ng' : 'abroad' } as Partial<PlayerState>);
			const s = { vibes: (k * 37) % 100, hygiene: (k * 53) % 100, pressure: (k * 71) % 100 };
			const mins = ((k * 97) % 2_000) / 7;
			const fx = { hygieneSlow: (k % 5) / 10, pressureSlow: (k % 4) / 10 };
			const a = DECAY(s, mins, fx, p, k % 7 === 0), b = oldDecay(p, s, mins, fx, k % 7 === 0);
			total++;
			if (a.vibes === b.vibes && a.hygiene === b.hygiene && a.pressure === b.pressure) same++;
		}
		ok(same === total, `decayStats equals the tick's old inline decay bit for bit (${same} of ${total} random cases)`);
	}

	// 10. guards
	{
		const p = clockIn(T0 + 18 * DAY);
		ok(refused(() => act(p, { type: 'takeJob', key: 'trader' }, C(T0 + 18 * DAY + MIN))) === 'Clock out first.', 'takeJob refused on shift ("Clock out first.")');
		ok(refused(() => act(p, { type: 'quitJob' }, C(T0 + 18 * DAY + MIN))) === 'Clock out first.', 'quitJob refused on shift');
		const ab = Object.assign(fresh(), { phase: 'abroad', city: 'london', currency: 'GBP', status: 'worker', landedAt: T0 - 10 * 7 * DAY, cash: 900_000, at: 'home' }) as PlayerState;
		ab.shift = { job: 'retail', startedAt: T0, endsAt: T0 + 720_000, pay: 8_500, partTime: true, cur: 'GBP' };
		ok(refused(() => act(ab, { type: 'ijgb' }, C(T0 + MIN))) === 'Clock out first. You cannot board in your work uniform.', 'ijgb refused on shift');
		const sh = p.shift!;
		const at = offerWindow(sh, 0)!.start + 1_000;
		const hol = structuredClone(p);
		hol.vacationUntil = at + DAY;
		ok(/^You are in Lagos till/.test(refused(() => taskOp(hol, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, tctx(at))) ?? ''), 'task ops refused on the December holiday (the engine\'s words)');
		const cell = structuredClone(p);
		cell.detainedUntil = at + HOUR;
		ok(/^You are detained for another/.test(refused(() => taskOp(cell, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, tctx(at))) ?? ''), 'task ops refused in a cell');
		const done = structuredClone(p);
		done.phase = 'done';
		ok(/^This life is finished/.test(refused(() => taskOp(done, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, tctx(at))) ?? ''), 'task ops refused in a finished life');
		const off = structuredClone(p);
		off.tasksOn = false;
		ok(refused(() => taskOp(off, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, tctx(at))) === 'Tasks are off.', 'the switch off: "Tasks are off."');
		ok(refused(() => taskOp(structuredClone(p), { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, { now: at, bumps: [] })) === 'Tasks are off.', 'no task salt: "Tasks are off."');
	}

	// 11. persisting closes: a card changed between open and answer closes the task with 200 and gone
	{
		for (const how of ['version', 'view hash'] as const) {
			const p = clockIn(T0 + 19 * DAY);
			const sh = p.shift!;
			const w = offerWindow(sh, 0)!;
			const v = taskOp(p, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, tctx(w.start + 1_000)).view!;
			if (how === 'version') sh.tk!.open!.v += 1;
			else sh.tk!.open!.vh = (sh.tk!.open!.vh + 1) >>> 0;
			const bumps: string[] = [];
			let res: ReturnType<typeof taskOp> | null = null;
			const why = refused(() => (res = taskOp(p, { type: 'task', op: 'answer', i: 0, sid: sh.startedAt, picks: [v.options[0].id] }, tctx(w.start + 2_000, bumps))));
			const t = (res as ReturnType<typeof taskOp> | null)?.task;
			ok(why === null && t?.gone === true && t.line === 'That customer has gone. No wahala.' && sh.tk!.n === 1 && !sh.tk!.open && bumps.includes('task:stale'), `a changed ${how}: no refusal (status 200), gone, tk.n advanced, task:stale counted`);
		}
	}
}

// ---------------------------------------------------------------- the bank: proof of funds (funds.ts) and the ledger (ledger.ts)
section('bank: proof of funds and the ledger');
{
	const any = (now: number, extra: Partial<Ctx> = {}) => ctx(now, { anywhere: true, ...extra });
	/** a Lagos player ready to apply: the plan, the offer, the deposit paid, the passport, English, energy; money as given */
	const ready = (dest: 'uk' | 'ca' | 'us', route: 'study' | 'work', cash: number, at = T0) => {
		const p = fresh({ cash, savings: 0, english: 75, passport: 'ok', energy: 100, job: 'techbro', jobLevel: 5, vibes: 80, pressure: 10 });
		act(p, { type: 'choosePlan', dest, route }, any(at));
		Object.assign(p.plan!, { hasOffer: true, depositPaid: true });
		return p;
	};
	const need = (p: PlayerState, at: number) => pofCheck(p, p.plan, at, 1)!.need;
	// UK: the money must sit in savings for the hold (POF_RULES.uk), never dipping; refused before any fee until then
	{
		const holdMs = POF_RULES.uk.holdMs;
		const p = ready('uk', 'study', 20_000_000 * 100);
		const n = need(p, T0);
		act(p, { type: 'deposit', amount: Math.ceil(n * 1.1) }, any(T0));
		const cash0 = p.cash, energy0 = p.energy;
		const why = refused(() => act(p, { type: 'applyVisa' }, any(T0 + HOUR)));
		const v = pofCheck(p, p.plan, T0 + HOUR, 1)!;
		ok(/^Proof of funds: held 0(\.0)? of \d+ days\. Keep at least ₦[\d,]+ in savings until /.test(why ?? '') && p.cash === cash0 && p.energy === energy0, `UK: saved an hour ago, refused before the fee and the energy (${why})`);
		ok(v.blocked && !v.ok && v.rule === 'hold' && v.readyAt === T0 + holdMs && v.heldDays === 0 && v.holdDays === holdMs / DAY, `UK: the screen shows held 0 of ${v.holdDays} days, ready ${v.readyAt === T0 + holdMs ? 'at deposit + hold' : v.readyAt}`);
		const mid = pofCheck(p, p.plan, T0 + holdMs / 2, 1)!;
		ok(mid.blocked && Math.abs(mid.heldDays - holdMs / DAY / 2) < 0.11 && /^Held /.test(mid.missing[0]), `UK: halfway the screen says so (${mid.missing[0]})`);
		tick(p, any(T0 + holdMs + MIN));
		const done = pofCheck(p, p.plan, T0 + holdMs + MIN, 1)!;
		ok(done.ok && !done.blocked && done.missing.length === 0 && done.heldMs === done.holdMs, 'UK: after the hold, the funds check passes');
		const c1 = p.cash;
		ok(refused(() => act(p, { type: 'applyVisa' }, any(T0 + holdMs + MIN))) === null && p.cash < c1 && p.plan!.visa !== 'none', 'UK: then the application goes in and the fee is paid');
		ok(p.plan!.appSnap!.seasonedNaira >= p.plan!.appSnap!.pofNaira, 'UK: the snapshot says the funds were held (no "unseasoned" reason)');
	}
	// a dip below the amount starts the count again; a deposit back on top does not
	{
		const p = ready('uk', 'work', 20_000_000 * 100);
		const n = need(p, T0);
		act(p, { type: 'deposit', amount: Math.ceil(n * 1.05) }, any(T0));
		act(p, { type: 'withdraw', amount: Math.ceil(n * 0.5) }, any(T0 + 3 * DAY));
		act(p, { type: 'deposit', amount: Math.ceil(n * 0.5) }, any(T0 + 4 * DAY));
		act(p, { type: 'deposit', amount: 1_000_000 }, any(T0 + 5 * DAY));
		const v = pofCheck(p, p.plan, T0 + 6 * DAY, 1)!;
		ok(v.readyAt === T0 + 4 * DAY + POF_RULES.uk.holdMs, `a dip restarts the hold from the deposit that covered it again (ready ${v.readyAt === null ? null : ((v.readyAt - T0) / DAY).toFixed(2)} days)`);
		// rent or a fee taken from savings is a dip too: what the officer sees is the balance
		const low = pofCheck(p, p.plan, T0 + 6 * DAY, 1)!;
		ok(low.heldDays > 1.9 && low.heldDays < 2.1, `held 2 days at day 6 (${low.heldDays})`);
	}
	// a save from before statements is taken at its word (held since the life began); a statement reset (null) is not
	{
		const p = ready('uk', 'study', 20_000_000 * 100);
		p.createdAt = T0 - 30 * DAY;
		p.savings = Math.ceil(need(p, T0) * 1.1);
		delete p.funds;
		ok(pofCheck(p, p.plan, T0, 1)!.ok && refused(() => act(p, { type: 'applyVisa' }, any(T0))) === null, 'a save from before statements: its savings count as held since the life began');
		const q = ready('uk', 'study', 20_000_000 * 100);
		q.createdAt = T0 - 30 * DAY;
		q.savings = Math.ceil(need(q, T0) * 1.1);
		(q as { funds?: unknown }).funds = null;
		ok(pofCheck(q, q.plan, T0, 1)!.blocked, 'a statement reset to null (dev-set funds=json:null) starts the hold from now');
	}
	// short: the old words (savings, not cash)
	{
		const p = ready('uk', 'study', 20_000_000 * 100);
		const why = refused(() => act(p, { type: 'applyVisa' }, any(T0)));
		ok(/^Proof of funds: you need ₦[\d,]+ in savings, not cash\. You have ₦0: ₦[\d,]+ to go\. Then it has to stay there for \d+ days\.$/.test(why ?? ''), `short: savings, not cash (${why})`);
	}
	// Canada and the US: available when you apply, no hold
	for (const [dest, route] of [['ca', 'study'], ['us', 'study']] as const) {
		const p = ready(dest, route, 20_000_000 * 100);
		// a little over the amount: the naira moves by the minute
		act(p, { type: 'deposit', amount: Math.ceil(need(p, T0) * 1.02) }, any(T0));
		const v = pofCheck(p, p.plan, T0 + MIN, 1)!;
		const why = refused(() => act(p, { type: 'applyVisa' }, any(T0 + MIN)));
		ok(v.ok && v.rule === 'available' && v.holdMs === 0 && why === null, `${dest}: saved a minute ago, the application goes in (${why ?? 'ok'}; ${v.missing.join(' ')})`);
	}
	// no proof of funds on the H-1B route: no view
	ok(pofCheck(ready('us', 'work', 1), { dest: 'us', route: 'work' }, T0, 1) === null, 'us/work: no proof of funds, no view');
	// the 48-hour "loan" stands in for savings, as before
	{
		const p = ready('uk', 'study', 20_000_000 * 100);
		p.plan!.pofWaived = true;
		const v = pofCheck(p, p.plan, T0, 1)!;
		ok(v.waived && !v.blocked && refused(() => act(p, { type: 'applyVisa' }, any(T0))) === null, 'a 48-hour statement: no savings, no hold, the application goes in');
	}
	// a lump sum: money from another player deposited inside the window is flagged, plainly, and refused for deception
	{
		// your own cash is first, so the deposit has to go beyond it to reach the gift: the whole cash is deposited
		// (₦600,000 of it is ada's), then pay for the fee lands
		const p = ready('ca', 'study', 0);
		const dep = Math.ceil(need(p, T0) * 1.2);
		p.cash = dep - 600_000 * 100;
		ledgerMark(p, T0, 'pay', 'Pay');
		p.cash += 600_000 * 100;
		fundsGift(p, T0, 600_000 * 100, 'ada_friend');
		ledgerMark(p, T0, 'transferIn', 'Transfer received', 'ada_friend');
		act(p, { type: 'deposit', amount: dep }, any(T0 + HOUR));
		p.cash += 5_000_000 * 100;
		ledgerMark(p, T0 + HOUR + MIN, 'pay', 'Pay');
		const v = pofCheck(p, p.plan, T0 + 2 * HOUR, 1)!;
		ok(!!v.lump && v.lump.amount === 600_000 * 100 && v.lump.who === 'ada_friend' && !v.blocked && !v.ok && v.lump.clearsAt === T0 + HOUR + 28 * DAY, `a lump sum: ₦600,000 from @ada_friend, flagged until it leaves the 28-day statement (${JSON.stringify(v.lump)})`);
		ok(/^₦600,000 from @ada_friend went into your savings on .+ Your pay and sales do not explain it, so the officer will treat the statement as false\. It leaves the statement on .+\.$/.test(v.missing[0] ?? ''), `the screen says it in plain words (${v.missing[0]})`);
		act(p, { type: 'applyVisa' }, any(T0 + 2 * HOUR));
		ok(p.plan!.pofFlagged === true && p.plan!.visaOutcome === false && p.plan!.appSnap!.lumpSum?.naira === 600_000 * 100, 'applying anyway: the statement is flagged, the decision is a refusal');
		const letters = p.letters?.length ?? 0;
		tick(p, any(p.plan!.visaReadyAt! + MIN));
		const refusal = p.letters?.[0];
		ok(!p.plan && !!p.bans?.ca && refusal?.kind === 'refused' && refusal.deception === true && refusal.reasons?.[0]?.key === 'lumpSum' && (p.letters?.length ?? 0) === letters + 1, `refused for deception on the lump sum (the 48-hour loan's path, without Mr Bayo's affidavit): ${refusal?.reasons?.[0]?.key}`);
		// after the window the lump has left the statement
		const q = ready('ca', 'study', 0);
		const depQ = Math.ceil(need(q, T0) * 1.2);
		q.cash = depQ - 600_000 * 100;
		ledgerMark(q, T0, 'pay', 'Pay');
		q.cash += 600_000 * 100;
		fundsGift(q, T0, 600_000 * 100, 'ada_friend');
		ledgerMark(q, T0, 'transferIn', 'Transfer received', 'ada_friend');
		act(q, { type: 'deposit', amount: depQ }, any(T0 + HOUR));
		ok(!!pofCheck(q, q.plan, T0 + 2 * HOUR, 1)!.lump && pofCheck(q, q.plan, T0 + HOUR + 28 * DAY + MIN, 1)!.lump === null, 'a lump sum older than the 28-day statement is not flagged');
		// the same gift, with your own pay to cover the deposit: no lump at all (a stranger cannot taint your own money)
		const r = ready('ca', 'study', 0);
		const depR = Math.ceil(need(r, T0) * 1.2);
		r.cash = depR;
		ledgerMark(r, T0, 'pay', 'Pay');
		r.cash += 600_000 * 100;
		fundsGift(r, T0, 600_000 * 100, 'ada_friend');
		ledgerMark(r, T0, 'transferIn', 'Transfer received', 'ada_friend');
		act(r, { type: 'deposit', amount: depR }, any(T0 + HOUR));
		const vr = pofCheck(r, r.plan, T0 + 2 * HOUR, 1)!;
		ok(vr.lump === null && vr.ok && r.cash === 600_000 * 100, 'a gift in your cash does not taint a deposit that your own cash covers');
	}
	// money from a player that was spent (oldest first) is not in the deposit; a small one is not flagged
	{
		const p = ready('ca', 'study', 20_000_000 * 100);
		fundsGift(p, T0, 300_000 * 100, 'spent_it');
		p.cash += 300_000 * 100;
		ledgerMark(p, T0, 'transferIn', 'Transfer received', 'spent_it');
		p.cash = 1_000 * 100;
		ledgerMark(p, T0 + MIN, 'buy', 'A big purchase');
		p.cash += 10_000_000 * 100;
		ledgerMark(p, T0 + 2 * MIN, 'pay', 'Pay');
		act(p, { type: 'deposit', amount: Math.ceil(need(p, T0) * 1.2) }, any(T0 + HOUR));
		ok(pofCheck(p, p.plan, T0 + 2 * HOUR, 1)!.lump?.amount === 1_000 * 100 || pofCheck(p, p.plan, T0 + 2 * HOUR, 1)!.lump === null, 'loose money spent down to the cash left: at most what was left is a lump');
		ok(pofCheck(p, p.plan, T0 + 2 * HOUR, 1)!.lump === null, 'a lump under 10 % of the proof of funds (and ₦50,000) is not flagged');
	}
	// the statement stays small: 200 deposits keep at most 24 steps, never claim more than was held, and lose little
	{
		const p = ready('uk', 'study', 50_000_000 * 100);
		const n = need(p, T0);
		const step = Math.ceil((n * 1.2) / 200);
		let crossed = 0;
		for (let i = 0; i < 200; i++) {
			act(p, { type: 'deposit', amount: step }, any(T0 + i * HOUR));
			if (!crossed && p.savings >= need(p, T0 + 200 * HOUR)) crossed = T0 + i * HOUR;
		}
		const v = pofCheck(p, p.plan, T0 + 200 * HOUR, 1)!;
		const truth = T0 + 200 * HOUR - crossed;
		ok(p.funds!.rows.length <= 24 && v.heldMs <= truth && v.heldMs >= truth - 8 * HOUR, `200 hourly deposits: ${p.funds!.rows.length} steps kept, held ${(v.heldMs / HOUR).toFixed(1)} h of a true ${(truth / HOUR).toFixed(1)} h (never more, at most 8 h less)`);
	}
	// a saver who deposits every hour for two weeks: the hold still completes (merging never drifts it forward)
	{
		const p = ready('uk', 'study', 50_000_000 * 100);
		const n = need(p, T0);
		for (let i = 0; i < 14 * 24; i++) act(p, { type: 'deposit', amount: Math.ceil(n / 72) }, any(T0 + i * HOUR));
		const v = pofCheck(p, p.plan, T0 + 14 * DAY, 1)!;
		ok(!v.blocked && v.heldMs === v.holdMs && p.funds!.rows.length <= 24, `336 hourly deposits, the amount reached on day 3: held ${v.heldDays} of ${v.holdDays} days on day 14 (${p.funds!.rows.length} steps)`);
	}
	// the ledger tape on a player: a go-and-do (the fare, then the food), a refused one (nothing), a shift (pay, tips), a flight (fx)
	{
		const p = fresh({ cash: 500_000 * 100, at: 'home' });
		ledgerOpen(p);
		const food = Object.entries(ABROAD_FOOD.lagos).find(([, f]) => !f.places.includes('home'))!;
		actWithGo(p, { type: 'eat', key: food[0] }, ctx(T0), 'auto');
		const r1 = ledgerPeek(p).map((x) => x.kind);
		ok(r1.join(',') === 'fare,food' || r1.join(',') === 'food', `go-and-do: the fare, then the food (${r1.join(',')})`);
		const n1 = ledgerPeek(p).length, cash1 = p.cash;
		ok(refused(() => actWithGo(p, { type: 'buyLand', count: 99 }, ctx(T0 + MIN), 'auto')) !== null && ledgerPeek(p).length === n1 && p.cash === cash1 && ledgerPending(p)!.dc === 0, 'a refused go-and-do leaves no row and no unmarked money');
		const w = fresh({ cash: 50_000 * 100, job: 'pos', jobLevel: 1, at: 'home', energy: 100, vibes: 80, hygiene: 80 });
		ledgerOpen(w);
		actWithGo(w, { type: 'work' }, ctx(T0), 'auto');
		tick(w, ctx(w.shift!.endsAt + 1));
		const pay = ledgerPeek(w).filter((x) => x.kind === 'pay');
		ok(pay.length === 1 && pay[0].gameAt === w.lastShift!.at && pay[0].dCash === w.lastShift!.net - w.lastShift!.tips, `a shift: one pay row at the shift's end (${pay.map((x) => x.label).join('; ')})`);
		const all = ledgerTake(w, T0 + DAY)!;
		ok(all.every((x) => x.kind !== 'other' && (x.dCash || x.dSavings)), `no 'other' row, no row without a change (${all.map((x) => x.kind).join(',')})`);
	}
	{
		// a flight: the naira closes at 0, the pounds open with what was converted
		const p = ready('uk', 'work', 20_000_000 * 100);
		p.plan!.visa = 'granted';
		p.plan!.ticket = true;
		p.savings = 1_000_000 * 100;
		ledgerOpen(p);
		act(p, { type: 'fly' }, any(T0));
		const fx = ledgerPeek(p).filter((x) => x.kind === 'fx');
		ok(fx.length === 2 && fx[0].cur === 'NGN' && fx[0].cash === 0 && fx[0].savings === 0 && fx[1].cur === 'GBP' && fx[1].cash + (ledgerPeek(p).filter((x) => x.cur === 'GBP' && x !== fx[1]).reduce((a, x) => a + x.dCash, 0)) === p.cash && fx[1].savings === p.savings, `a flight: the naira closes, the pounds open (${fx.map((x) => `${x.cur} ${x.dCash}/${x.dSavings}`).join(' → ')})`);
		ok(p.funds!.cur === 'GBP' && p.funds!.rows.length === 1 && p.funds!.rows[0].bal === p.savings, 'a flight: the statement reopens in pounds');
	}
	// every kind has a plain name; every label is short and names nobody
	ok(LEDGER_KINDS.every((k) => typeof KIND_NAMES[k] === 'string' && KIND_NAMES[k].length > 0), 'every ledger kind has a plain name');
	ok(eventLabel('Police stop at Ojota. "Wetin you carry?"') === 'Police stop at Ojota' && clipLabel('x'.repeat(80)).length === 60, `labels: the first sentence of an event, 60 characters at most (${eventLabel('Police stop at Ojota. "Wetin you carry?"')})`);
}

console.log(`\nsim-rules: ${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
