/**
 * The Shady app and the police station acceptance rules (gc C, 15 Oct). Exits 0 when every check passes, 1 otherwise.
 * Run: pnpm tsx scripts/police-rules.ts
 *
 *   stations   one in every city (Lagos, Abuja, Port Harcourt, London, Toronto, Houston): an existing lot re-badged to
 *              category 'police', named "<District> Police Station", open at every hour, offering the police desk, with
 *              a counter-hall interior (front desk, benches, notice board) and the desk spot's five options
 *   registry   the frozen lot registry is untouched: only the decoded category of the six lots differs; ids are stable
 *   desk       check my case, pay bail (the existing payBail), hand yourself in (a warrant's way out: a small fine, the
 *              cell, a court date, bail allowed again), collect passport (only with no case and no warrant), report
 *   arrest     any arrest takes you to the city's station
 *   shady      the list of crimes and machines, by phase and city, with the nearest places, pay and odds; the age gate
 */
import { act, newPlayer } from '../src/lib/game/engine';
import { arrest, collectPassport, handIn, JUSTICE, payBail, tickJustice } from '../src/lib/game/justice';
import { interiorOf, slotsOf, venueSpots } from '../src/lib/game/interiors';
import { lotById, lotName, lotOffer, lotOpen, lotsOf, LOT_CAT_KEYS } from '../src/lib/game/lots';
import { POLICE_LOT_IDS } from '../src/lib/game/policeLots';
import { policeOptions, shadyGate, shadyRows, stationId, stationName } from '../src/lib/game/police';
import { crimePlaces } from '../src/lib/game/location';
import { GameError, type City, type PlayerState } from '../src/lib/game/types';
import lagosReg from '../src/lib/game/lots/lagos.json';

const DAY = 24 * 60 * 60_000;
const t0 = Date.UTC(2026, 9, 7, 10);
let fails = 0;
const ok = (cond: boolean, what: string) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) fails++; };
const refused = (fn: () => unknown): string | null => { try { fn(); return null; } catch (e) { if (!(e instanceof GameError)) throw e; return (e as Error).message; } };
const CITIES = [
	{ city: 'lagos', phase: 'ng', currency: 'NGN' },
	{ city: 'abuja', phase: 'ng', currency: 'NGN' },
	{ city: 'ph', phase: 'ng', currency: 'NGN' },
	{ city: 'london', phase: 'abroad', currency: 'GBP' },
	{ city: 'toronto', phase: 'abroad', currency: 'CAD' },
	{ city: 'houston', phase: 'abroad', currency: 'USD' }
] as const;

function fresh(c: (typeof CITIES)[number] = CITIES[0], patch: Partial<PlayerState> = {}): PlayerState {
	const p = { id: 1, ...newPlayer(1, 'policebot', 'hustler', t0) } as PlayerState;
	p.cooldowns.adultAt = 0;
	p.city = c.city as City;
	p.phase = c.phase as PlayerState['phase'];
	p.currency = c.currency as PlayerState['currency'];
	p.at = POLICE_LOT_IDS[c.city];
	p.energy = 100;
	p.cash = c.phase === 'ng' ? 5_000_000 * 100 : 50_000 * 100;
	if (c.phase === 'abroad') p.status = 'worker';
	Object.assign(p, patch);
	return p;
}
const eng = (now: number, rng = () => 0.5) => ({ now, rng, timeScale: 1 }) as never;
const spotOf = (p: PlayerState, now: number) => venueSpots(p, POLICE_LOT_IDS[p.city], now).find((s) => s.id === 'widget:police');

// ---- stations ----
for (const c of CITIES) {
	const id = POLICE_LOT_IDS[c.city];
	const lot = lotById(c.city, id);
	ok(!!lot && lot.cat === 'police', `${c.city}: ${id} is a lot of category police`);
	if (!lot) continue;
	ok(/Police Station$/.test(lotName(lot)) && lotName(lot).length <= 28, `${c.city}: named "${lotName(lot)}"`);
	ok(stationId(c.city) === id && stationName(c.city) === lotName(lot), `${c.city}: stationId and stationName read it`);
	ok(lotOffer(lot).widgets.includes('police') && lotOffer(lot).jobs.length === 0, `${c.city}: offers the police desk and no job board`);
	ok([0, 3, 6, 9, 13, 20, 27, 51, 100, 150].every((h) => lotOpen(lot, t0 + h * 3_600_000)), `${c.city}: open at every hour of the week`);
	const def = interiorOf(c.city, id);
	const slots = def ? slotsOf(def.template, def.variant) : {};
	ok(!!def && def.template === 'counter' && def.variant === 'govt' && /POLICE STATION$/.test(def.sign ?? '') && (slots.counter ?? 0) >= 1 && (slots.bench ?? 0) >= 1 && (slots.board ?? 0) >= 1, `${c.city}: a counter hall signed "${def?.sign}" (front desk, benches, notice board)`);
	ok(lotsOf(c.city).filter((l) => l.cat === 'police').length === 1, `${c.city}: exactly one police station`);
	const p = fresh(c);
	const spot = spotOf(p, t0);
	ok(!!spot && spot.options.map((o) => o.label).join('|') === 'Check my case|Pay bail|Hand yourself in|Collect passport|Report a crime', `${c.city}: the desk spot has the five options`);
	const off = (l: string) => spot?.options.find((o) => o.label === l);
	ok(!!off('Pay bail')?.disabled && !!off('Hand yourself in')?.disabled && !off('Collect passport')?.disabled && !off('Report a crime')?.disabled, `${c.city}: with no case, bail and hand-in say why not; collect and report work`);
	const w = spotOf(fresh(c, { warrant: true }), t0);
	ok(!w?.options.find((o) => o.label === 'Hand yourself in')?.disabled && !!w?.options.find((o) => o.label === 'Collect passport')?.disabled, `${c.city}: on a warrant, hand yourself in works and collect does not`);
	ok(!!venueSpots(fresh(c), id, t0).length, `${c.city}: the station has spots at all`);
}
ok(new Set(CITIES.map((c) => POLICE_LOT_IDS[c.city])).size === 6, 'six different lots');

// ---- the registry is untouched ----
{
	const reg = lagosReg as unknown as { cats: string[]; lots: unknown[][] };
	const row = reg.lots.find((r) => r[0] === POLICE_LOT_IDS.lagos)!;
	ok(reg.cats[row[8] as number] === 'office', 'lagos.json still says office for the station lot (only the decoded category is police)');
	ok(!reg.cats.includes('police') && LOT_CAT_KEYS.includes('police'), 'no registry file carries the police category; the category list has it');
}

// ---- the desk ----
{
	// a warrant, hand yourself in: the way out
	const p = fresh(CITIES[0], { warrant: true, warrantCase: { crime: 'pickpocket', charge: 'pickpocketing', abroad: false, tier: 1, tookMinor: 0, cur: 'NGN', baseJailDays: 3, baseFine: 4_000_000 } });
	const cash0 = p.cash;
	const logs = act(p, { type: 'police', op: 'handIn' }, eng(t0));
	ok(!p.warrant && !p.warrantCase, 'hand yourself in clears the warrant');
	ok(p.justice?.stage === 'cell' && p.justice.charge === 'pickpocketing', 'and reopens the charge in the cell');
	ok(p.justice?.bail.offered === true && !p.justice.bail.paid, 'bail is allowed again');
	ok(!!p.justice && p.justice.courtAt > t0 && p.justice.courtAt <= t0 + 3 * DAY, 'a court date within three days');
	const fine = cash0 - p.cash;
	ok(fine > 0 && fine === Math.round(4_000_000 * JUSTICE.handInFineShare), `a small extra fine (${fine / 100} naira, ${JUSTICE.handInFineShare * 100} % of the crime's fine)`);
	ok(p.record === 0 || p.record === undefined, 'no record until a guilty verdict');
	ok(p.at === POLICE_LOT_IDS.lagos, 'held at the station');
	ok(logs.some((l) => /handed yourself in/i.test(l.text)), 'the feed says so');
	ok((p.detainedUntil ?? 0) > t0, 'a night in the cell');
	// then pay bail: on bail, passport still held
	payBail(p, t0 + 1000, []);
	ok(p.justice?.stage === 'bail', 'bail paid: out on bail');
	ok(!!refused(() => collectPassport(p, [])), 'collect passport is refused with a case open');
	// the court path to the end: the date comes, you appear, the verdict
	tickJustice(p, { now: p.justice!.courtAt + 1000, timeScale: 1 }, []);
	ok(p.justice?.stage === 'court', 'the court date arrives');
	// hand-in refused with nothing to hand in or a case open
	ok(!!refused(() => handIn(p, { now: t0, timeScale: 1 }, [])), 'a second hand-in is refused');
	ok(!!refused(() => handIn(fresh(), { now: t0, timeScale: 1 }, [])), 'no warrant: nothing to hand in');
	// an older warrant with no kept case: a generic failure-to-appear charge, still a way out
	const old = fresh(CITIES[3], { warrant: true });
	handIn(old, { now: t0, timeScale: 1 }, []);
	ok(old.justice?.stage === 'cell' && /failing to appear/.test(old.justice.charge) && old.justice.bail.offered, 'an older warrant (no kept case): a generic charge, bail allowed');
	// a broke player is never stuck
	const broke = fresh(CITIES[0], { warrant: true, cash: 100, savings: 0 });
	handIn(broke, { now: t0, timeScale: 1 }, []);
	ok(!broke.warrant && broke.cash === 0, 'a broke player still hands himself in (pays what he has)');
	// a skipped court date keeps the case for the hand-in
	const sk = fresh();
	arrest(sk, { now: t0, timeScale: 1, crime: 'shoplift', charge: 'shoplifting', abroad: false, tier: 1, baseJailDays: 4, fineMinor: 4_000_000, tookMinor: 0, cur: 'NGN' }, []);
	payBail(sk, t0 + 1000, []);
	tickJustice(sk, { now: sk.justice!.courtAt + 1000, timeScale: 1 }, []);
	tickJustice(sk, { now: sk.justice!.courtAt + 2 * DAY, timeScale: 1 }, []);
	ok(sk.warrant === true && sk.warrantCase?.charge === 'shoplifting', 'skipping court keeps the charge on the warrant');
	handIn(sk, { now: sk.justice?.courtAt ?? t0 + 3 * DAY, timeScale: 1 }, []);
	ok(sk.justice?.charge === 'shoplifting' && !sk.warrant, 'and the hand-in reopens that very charge');
}
{
	// collect passport: free with nothing open
	const p = fresh();
	const logs = act(p, { type: 'police', op: 'collect' }, eng(t0));
	ok(logs.some((l) => /passport|drawer/i.test(l.text)), 'collect passport with nothing open: a line, nothing else changes');
	ok(!!refused(() => act(fresh(CITIES[0], { warrant: true }), { type: 'police', op: 'collect' }, eng(t0))), 'collect passport refused on a warrant');
	// report a crime: flavour only, no money, an hour apart
	const q = fresh();
	const cash = q.cash;
	const v = q.vibes;
	act(q, { type: 'police', op: 'report' }, eng(t0));
	ok(q.cash === cash && q.vibes >= v && q.vibes <= v + JUSTICE.reportVibes, 'report a crime: no money, a little vibes');
	ok(!!refused(() => act(q, { type: 'police', op: 'report' }, eng(t0 + 60_000))), 'a second report in the same hour is refused');
	ok(refused(() => act(q, { type: 'police', op: 'report' }, eng(t0 + 2 * 60 * 60_000))) === null, 'and fine an hour later');
	// the desk is at the station: elsewhere the engine refuses without a trip
	const far = fresh(CITIES[0], { at: 'ojuelegba' });
	ok(!!refused(() => act(far, { type: 'police', op: 'report' }, eng(t0))), 'the desk is at the station: not from Ojuelegba');
}
{
	// pay bail from the desk uses the existing action
	const p = fresh();
	arrest(p, { now: t0, timeScale: 1, crime: 'pickpocket', charge: 'pickpocketing', abroad: false, tier: 1, baseJailDays: 3, fineMinor: 4_000_000, tookMinor: 0, cur: 'NGN' }, []);
	const o = policeOptions(p, t0).find((x) => x.key === 'bail')!;
	ok(!o.disabled && o.act?.type === 'payBail' && /₦/.test(o.cta), `the desk's Pay bail works from the cell (${o.cta})`);
	act(p, { type: 'payBail' }, eng(t0 + 1000));
	ok(p.justice?.stage === 'bail', 'and the existing payBail action takes it');
	ok(policeOptions(p, t0 + 2000).find((x) => x.key === 'bail')!.disabled === 'Already out on bail', 'then it says already out on bail');
}

// ---- arrests go to the station ----
for (const c of CITIES) {
	const p = fresh(c, { at: 'home' });
	arrest(p, { now: t0, timeScale: 1, crime: 'shoplift', charge: 'shoplifting', abroad: c.phase === 'abroad', tier: 1, baseJailDays: 4, fineMinor: 25_000, tookMinor: 0, cur: c.currency }, []);
	ok(p.at === POLICE_LOT_IDS[c.city], `${c.city}: an arrest takes you to the station`);
}

// ---- Shady ----
{
	const lagos = fresh();
	const rows = shadyRows(lagos, t0);
	const ids = rows.map((r) => r.id);
	ok(['crime:pickpocket', 'crime:posScam', 'crime:phoneSnatch'].every((i) => ids.includes(i)), `Lagos lists its crimes (${ids.join(', ')})`);
	ok(!ids.includes('crime:shoplift'), 'and none of the abroad ones');
	ok(rows.every((r) => r.spots.length > 0 && r.spots.length <= 3 && r.risk >= 5 && r.risk <= 95 && r.energy > 0 && r.max >= r.min), 'every row has places, odds, energy and a pay band');
	ok(rows.every((r) => r.spots.every((s, i, a) => i === 0 || a[i - 1].km <= s.km)), 'the nearest place first');
	const pk = rows.find((r) => r.id === 'crime:pickpocket')!;
	ok(crimePlaces(lagos, 'pickpocket', t0).includes(pk.spots[0].id), 'the first place is one the crime runs at');
	for (const c of CITIES.slice(3)) {
		const r = shadyRows(fresh(c), t0);
		ok(r.length > 0 && r.every((x) => !['crime:pickpocket', 'crime:posScam', 'crime:phoneSnatch'].includes(x.id)), `${c.city}: abroad crimes only (${r.map((x) => x.id).join(', ')})`);
	}
	ok(shadyGate({ cooldowns: {} }, t0) === 'ask' && shadyGate({ cooldowns: { adultAt: 0 } }, t0) === 'ok' && shadyGate({ cooldowns: { adultAt: t0 + DAY } }, t0) === 'minor', 'the age gate: ask, ok, minor');
}

console.log(fails === 0 ? '\npolice-rules: all checks passed' : `\npolice-rules: ${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
