/**
 * Japa Houses rule checks (PROPERTY-SPEC §7 "scripts/property-rules.ts"): Node only, the pure engine, plain assertions.
 *   node --import tsx scripts/property-rules.ts
 * Exits 1 on any failure. Phase 0 + 1a (renting) here: leases, quotes, Agent Jide, notices, eviction, the held piece,
 * refunds, the lifecycle (move, endLease, travel ± giveUp, fly, deport, returnHome), the migration and its golden test,
 * and T1–T6 after every path. Phase 1b/1c (below): the index, value and marks, listings, buying (in person, remote, your rental),
 * moving in, selling, titles, repairs, the sign, Mummy and family, letting (applicants, tenants, notices, renewals), the agent and
 * Uncle Bayo, the 14 events, the visa part, and the §2.7/§2.8 balance and anti-farm checks (round trips, collusion, no infinite money).
 * Last, the long fuzz: 80 lives of random renting, owning, letting, events, travel, fly, deport and return over weeks, rich and
 * broke, at TIME_SCALE 1 and 2000, with every §1.3 invariant (T1-T6) and the house bookkeeping after every tick and action,
 * refused actions rolled back as the server does (and checked to have changed nothing), and piece conservation (T4).
 */
import { act, assetsNaira, deportHome, newPlayer, nextRentDue, tick, visaOdds, type Ctx } from '../src/lib/game/engine.ts';
import { ABROAD_HOUSING, DAY, EVENTS, FX_CYCLE, FX_EPOCH, HOUR, HPI, HPI_NEWS, LAGOS_UTC_OFFSET_MS, LANDLORDS, LANDLORD_RULES, LEASE, MIN, PLAYER_TENANT_SHARE, PROPERTIES, PROPERTY, PROP_METRICS, QUIRKS, TENANT_TYPES, WEEK_MS } from '../src/lib/game/config.ts';
import {
	applicantGapMs, bayoBooks, bayoHonesty, billsThisWeek, buyQuote, derivedHomes, endLeaseIn, eventEligible, eventWeight, evictLease, familyQuote, fillEvent, finishMult, homeKeyOf,
	housePressure, houseVisaPart, hpi, isHouseEvent, isResidence, leaseQuote, listingPrice, listingsFor, marketRent, newsFor, noticeAt, noticePush, pickEventTarget, pickLandlord,
	propertyDefaults, quickSale, refreshMarks, SEED_K, weekStartOf, repairCost, residenceOf, roll, syncTenure, tDay, tenantUnused, tenantsOf, tenureOf, titleQuote, unitRent, unitWord, unusedWeeks, valueOf,
	type HouseCtx, type Listing
} from '../src/lib/game/houses.ts';
import { LETTER_CAP, captionFor, grantNote, letterTitle, momentCopy, pushLetter, quitLine, refusalReasons, snapFromState, stampText } from '../src/lib/game/letters.ts';
import { fromNaira, fxRate, fxTrend, hash32, lagosDay, lagosWeek, secretRoll, toNaira } from '../src/lib/game/money.ts';
import { CITY_ORDER, finishStyle, housingKey, rankOf, syncHome } from '../src/lib/game/room.ts';
import { GameError, NG_CITIES, isNgCity, type Action, type Ask, type City, type Lease, type LogLine, type Manager, type NgCity, type PlayerState, type Property, type Rise } from '../src/lib/game/types.ts';

let passed = 0;
const failures: string[] = [];
let section = '';
function ok(cond: unknown, name: string) {
	if (cond) passed++;
	else failures.push(`[${section}] ${name}`);
}
const N = (naira: number) => naira * 100;
const SALT = 'property-rules-salt';
/** Monday 12 Oct 2026, 09:00 Lagos */
const T0 = Date.UTC(2026, 9, 12, 8);
const SAT1 = nextRentDue(T0);
// SIM-SPEC §1.6: houses are phone actions, but these checks also fly, eat and work: travel is not what they test
const ctxAt = (now: number, timeScale = 1): Ctx => ({ now, rng: () => 0.99, timeScale, betSalt: SALT, bumps: [], anywhere: true });
let nextId = 100;
function fresh(patch: Partial<PlayerState> = {}): PlayerState {
	const p = { id: nextId++, ...newPlayer(1, 'rules', 'hustler', T0 - 30 * DAY, 'lagos', 'uk') } as PlayerState;
	Object.assign(p, { loan: null, lastTickAt: T0, rentDueAt: SAT1, cash: N(1_000_000), vibes: 70, pressure: 20 }, patch);
	return p;
}
const clone = (p: PlayerState) => structuredClone(p);
function refused(fn: () => unknown): string | null {
	try {
		fn();
		return null;
	} catch (e) {
		if (e instanceof GameError) return e.message;
		throw e;
	}
}
const texts = (logs: LogLine[]) => logs.map((l) => l.text).join('\n');
/** a house you own, built by hand (phase 1b's buyHome makes these for real) */
function prop(p: PlayerState, patch: Partial<Property> = {}): Property {
	const x: Property = {
		id: p.nextPropId++, key: 'lagos.yaba', city: 'lagos', area: 'yaba', shell: 'selfcon', cur: 'NGN', boughtAt: T0, paid: N(1_700_000), from: null, title: 'deed', titleReadyAt: null,
		use: 'vacant', condition: 90, units: [{ label: 'Self-con', tenant: null }], ask: 100, rules: [], manager: 'agent', managerSince: T0, listing: null, draw: { week: 0, k: 0 },
		applicants: [], room: null, sign: false, meters: false, dues: 0, mark: 0, markAt: T0, ledger: [], ...patch
	};
	p.props.push(x);
	return x;
}

/** T1–T6 (PROPERTY-SPEC §1.3) plus bookkeeping that must never break */
function invariants(p: PlayerState, label: string) {
	ok(p.housing === homeKeyOf(p, p.city), `${label}: T1 housing ${p.housing} = homeKeyOf ${homeKeyOf(p, p.city)}`);
	for (const c of CITY_ORDER) ok(!(p.residence[c] !== undefined && p.leases[c]), `${label}: T2 ${c} has a residence and a lease`);
	for (const [c, id] of Object.entries(p.residence) as [City, number][]) {
		const x = p.props.find((y) => y.id === id);
		ok(!!x && x.city === c && x.use === 'self' && x.units[0]?.tenant === null, `${label}: T3 residence ${c} is yours, self, no tenant in unit 0`);
		if (x && p.rooms[c]) ok(x.room === null, `${label}: T3 residence ${c} keeps no finishes of its own (room null)`);
	}
	for (const c of Object.keys(p.leases) as City[]) ok(p.phase === 'abroad' ? !isNgCity(c) : isNgCity(c), `${label}: T5 lease in ${c} fits phase ${p.phase}`);
	ok(p.rooms[p.city]?.housing === housingKey(p.city, p.housing), `${label}: T6 this city's room is laid out for ${p.housing} (is ${p.rooms[p.city]?.housing})`);
	const ids = p.pieces.map((x) => x.id);
	ok(new Set(ids).size === ids.length, `${label}: piece ids unique`);
	ok(!p.held || !ids.includes(p.held.piece.id), `${label}: the held piece is not also in p.pieces`);
	ok(Number.isFinite(p.cash) && p.cash >= 0 && Number.isFinite(p.savings) && p.savings >= 0, `${label}: money is finite and not negative (cash ${p.cash}, savings ${p.savings})`);
	for (const l of Object.values(p.leases)) ok(!!l && l.arrears >= 0 && l.rent > 0 && rankOf(l === undefined ? 'lagos' : (Object.entries(p.leases).find(([, v]) => v === l)![0] as City), l.key) >= 1, `${label}: lease sane`);
}

// ---------- money.ts: moved verbatim ----------
section = 'money.ts';
{
	ok(fxRate('NGN', T0) === 1 && fxRate('GBP', T0) > 1900 && fxRate('GBP', T0) < 2300, `fxRate GBP on the day (${fxRate('GBP', T0).toFixed(1)})`);
	ok(toNaira(N(1), 'GBP', T0) === Math.round(N(1) * fxRate('GBP', T0)), 'toNaira');
	ok(hash32('abc') === hash32('abc') && hash32('abc') !== hash32('abd'), 'hash32 is public and stable');
	ok(secretRoll(SALT, 'x') === secretRoll(SALT, 'x') && secretRoll(SALT, 'x') !== secretRoll('other', 'x'), 'secretRoll keyed by salt');
	ok(lagosWeek(SAT1) === lagosWeek(SAT1 - 1) + 1, 'lagosWeek rolls over at Saturday 00:00 Lagos');
	ok(lagosDay(T0) === Math.floor((T0 + HOUR) / DAY), 'lagosDay');
	ok(roll({ betSalt: SALT }, 'a') === secretRoll(SALT, 'prop:a') && roll({}, 'a') === hash32('a') / 2 ** 32, "roll: secretRoll('prop:' + label), the public hash without a salt");
}

// ---------- quotes (§2.1 LEASE) ----------
section = 'quotes';
{
	// a player whose Lagos face-me and self-con landlords are not Chief (only rank 3 has her in Lagos)
	const p = fresh();
	const q1 = leaseQuote(p, 'lagos', 'facemeface', 'verified', T0);
	const q2 = leaseQuote(p, 'lagos', 'selfcon', 'verified', T0);
	const q3 = leaseQuote(p, 'lagos', 'miniflat', 'verified', T0);
	ok(q1.total === N(10_200) && q1.weeks === 2 && q1.agency === N(600) && q1.legal === N(600) && q1.caution === N(3_000), `face-me: ₦10,200 = 6,000 + 600 + 600 + 3,000 (got ${q1.total / 100})`);
	ok(q2.total === N(46_400) && q2.weeks === 4, `self-con: ₦46,400 (got ${q2.total / 100})`);
	ok(q3.landlord === 'chief' && q3.weeks === 12 && q3.total === N(462_000), `Lekki: Chief ×1.5 → 12 weeks, ₦462,000 (got ${q3.weeks} weeks, ${q3.total / 100})`);
	ok(q1.paidUntil === p.rentDueAt + 2 * WEEK_MS, 'the advance starts at the coming Saturday: the days before it are free');
	// Agent Jide: ₦5,000 inspection, 5 % + 5 %
	const j = leaseQuote(p, 'lagos', 'facemeface', 'street', T0);
	ok(j.inspection === N(5_000) && j.agency === N(300) && j.legal === N(300) && j.total === N(14_600), `Jide face-me: 5,000 + 6,000 + 300 + 300 + 3,000 = ₦14,600 (got ${j.total / 100})`);
	// Chief rounds up, in Abuja too
	let chief = 0, colonel = 0;
	for (let pid = 1; pid < 60; pid++) {
		const q = leaseQuote({ ...p, id: pid }, 'abuja', 'wuseFlat', 'verified', T0);
		if (q.landlord === 'chief') {
			chief++;
			ok(q.weeks === 6 && q.total === N(60_000 + 6_000 + 6_000 + 10_000), `Abuja Wuse, Chief: ceil(4 × 1.5) = 6 weeks (got ${q.weeks})`);
		} else if (q.landlord === 'colonel') {
			colonel++;
			ok(q.weeks === 4, 'Abuja Wuse, the Colonel: 4 weeks');
		} else ok(false, `Abuja Wuse landlord is Chief or the Colonel (got ${q.landlord})`);
	}
	ok(chief > 0 && colonel > 0, `pickLandlord spreads Abuja Wuse between Chief (${chief}) and the Colonel (${colonel})`);
	ok(pickLandlord(5, 'lagos', 'selfcon') === pickLandlord(5, 'lagos', 'selfcon'), 'pickLandlord is deterministic');
	for (const c of CITY_ORDER) for (const k of Object.keys(ABROAD_HOUSING[c]).slice(1)) ok(!!LANDLORDS[pickLandlord(3, c, k)], `every rentable home has a landlord card (${c}/${k})`);
	// the bad-tenant flag: +2 weeks in Nigeria, a double deposit abroad
	const flagged = fresh({ badTenantUntil: T0 + DAY });
	ok(leaseQuote(flagged, 'lagos', 'facemeface', 'verified', T0).weeks === 4, 'bad tenant: +2 advance weeks in Nigeria');
	ok(leaseQuote(flagged, 'lagos', 'miniflat', 'verified', T0).weeks === 14, 'bad tenant at Chief: 12 + 2');
	// abroad: Peckham room £210 a week
	const ab = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', status: 'worker' });
	ok(leaseQuote(ab, 'london', 'room', undefined, T0).total === N(420), 'abroad worker: 1 week + 1 week deposit = £420');
	ok(leaseQuote({ ...ab, status: 'student' }, 'london', 'room', undefined, T0).total === N(1_050), 'student: 4 weeks + deposit = £1,050');
	ok(leaseQuote({ ...ab, status: 'student' }, 'london', 'room', 'guarantor', T0).total === N(630), 'student with the guarantor: 1 + 1 + deposit = £630');
	ok(leaseQuote({ ...ab, status: 'worker' }, 'london', 'room', 'guarantor', T0).total === N(420), 'the guarantor is only for students and graduates');
	ok(leaseQuote({ ...ab, badTenantUntil: T0 + DAY }, 'london', 'room', undefined, T0).total === N(630), 'abroad bad tenant: the deposit doubles');
	ok(leaseQuote(ab, 'london', 'room', 'street', T0).inspection === 0, 'no Agent Jide abroad');
}

// ---------- move, the advance, covered Saturdays (§2.1, §7.3) ----------
section = 'advance';
{
	const p = fresh({ cash: N(50_000) });
	const logs = act(p, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	ok(texts(logs).startsWith('Moved to Face-me-I-face-you'), `the toast prefix is unchanged: ${logs[0]?.text.slice(0, 60)}`);
	ok(p.cash === N(50_000 - 10_200), `the move costs ₦10,200 (cash ${p.cash / 100})`);
	const lease = p.leases.lagos!;
	ok(lease && lease.paid === N(9_000) && lease.caution === N(3_000) && lease.paidUntil === SAT1 + 2 * WEEK_MS, 'lease: paid = advance + caution, two Saturdays covered');
	ok(p.rentPaidNaira === N(6_000), `rentPaidNaira counts the advance (${p.rentPaidNaira / 100})`);
	invariants(p, 'after move');
	const s1 = tick(p, ctxAt(SAT1 + MIN));
	ok(p.cash === N(39_800) && /Rent: covered till/.test(texts(s1)), 'Saturday 1 is covered by the advance');
	tick(p, ctxAt(SAT1 + WEEK_MS + MIN));
	ok(p.cash === N(39_800), 'Saturday 2 is covered too');
	const s3 = tick(p, ctxAt(SAT1 + 2 * WEEK_MS + MIN));
	ok(p.cash === N(36_800) && /Rent paid: ₦3,000 for Face-me/.test(texts(s3)), `the first uncovered Saturday is charged (cash ${p.cash / 100})`);
	invariants(p, 'after three Saturdays');
	// cash only: savings do not pay the quote
	const poor = fresh({ cash: N(10_000), savings: N(1_000_000) });
	const why = refused(() => act(poor, { type: 'move', key: 'facemeface' }, ctxAt(T0)));
	ok(why !== null && /needs ₦10,200 today: 2 weeks upfront, agency, legal and caution/.test(why), `cash ≥ the quote: ${why}`);
	ok(poor.cash === N(10_000) && !poor.leases.lagos, 'a refused move changes nothing');
	// moving within the city ends the old lease with refunds
	const up = fresh({ cash: N(500_000) });
	act(up, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	const before = up.cash;
	const l2 = act(up, { type: 'move', key: 'selfcon' }, ctxAt(T0 + HOUR));
	ok(up.leases.lagos?.key === 'selfcon' && up.housing === 'selfcon', 'moved up to the self-con');
	ok(up.cash > before - N(46_400) && /Caution refund|unexpired/.test(texts(l2)), `the face-me lease ended with refunds (net ${(up.cash - before) / 100})`);
	invariants(up, 'move within the city');
	// a squat move ends the lease and pays nothing
	const down = fresh({ cash: N(500_000) });
	act(down, { type: 'move', key: 'selfcon' }, ctxAt(T0));
	act(down, { type: 'move', key: 'squat' }, ctxAt(T0 + HOUR));
	ok(!down.leases.lagos && down.housing === 'squat', 'moving to a friend\'s floor ends the lease');
	invariants(down, 'move to rank 0');
}

// ---------- shortfall, notice, pay, autoPay (§2.1, §7.4, §7.5) ----------
section = 'notice';
{
	const p = fresh({ cash: N(50_000) });
	act(p, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	p.leases.lagos!.paidUntil = SAT1; // the coming Saturday is due
	p.cash = 0;
	const c = ctxAt(SAT1 + MIN);
	const logs = tick(p, c);
	const lease = p.leases.lagos!;
	ok(p.housing === 'facemeface' && !!lease, 'a shortfall is a notice, not an eviction');
	ok(lease.arrears === N(3_000 + 5_000) && lease.notice?.why === 'arrears' && lease.notice.until === SAT1 + 3 * DAY, `arrears = rent + the ₦5,000 notice fee; 3 days' grace (arrears ${lease.arrears / 100})`);
	ok(/quit notice/i.test(texts(logs)) && /Barrister O\. Notice/.test(texts(logs)), 'the feed says quit notice, signed by the barrister');
	ok(p.letters?.[0]?.kind === 'quit' && p.letters[0].notice?.arrears === N(8_000) && lease.quitLetter === true, 'the Quit card is pushed');
	ok((c.bumps ?? []).includes('prop:quitReceived'), 'bump prop:quitReceived');
	ok(noticeAt(p, 1) === SAT1 + 3 * DAY - LEASE.pushBeforeMs, 'notice_at is 24 h before the locks');
	ok(/Pay ₦8,000/.test(noticePush(p)?.body ?? ''), `the push says what to pay: ${noticePush(p)?.body}`);
	ok(billsThisWeek(p, SAT1 + MIN) >= N(8_000), 'refuel keeps the arrears back');
	invariants(p, 'notice');
	// pay
	p.cash = N(20_000);
	const paid = act(p, { type: 'payArrears', city: 'lagos' }, ctxAt(SAT1 + HOUR));
	ok(p.leases.lagos!.arrears === 0 && p.leases.lagos!.notice === null && p.cash === N(12_000), 'payArrears clears the arrears and the notice');
	ok(/₦3,000 rent and ₦5,000 for the barrister who wrote the notice\. .* took the notice down and kept the drawing pin/.test(texts(paid)), `the paid line: ${texts(paid)}`);
	ok(refused(() => act(p, { type: 'payArrears', city: 'lagos' }, ctxAt(SAT1 + 2 * HOUR))) !== null, 'nothing owed: refused');
	// the Quit card once per lease
	p.cash = 0;
	tick(p, ctxAt(SAT1 + WEEK_MS + MIN));
	ok(p.letters!.filter((l) => l.kind === 'quit').length === 1, 'a second notice on the same lease pushes no second Quit card');
	// autoPay: income that lands the same Saturday pays the notice off
	const q = fresh({ cash: N(50_000), businesses: ['posKiosk'] });
	act(q, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	q.leases.lagos!.paidUntil = SAT1;
	q.cash = 0;
	const ql = tick(q, ctxAt(SAT1 + MIN));
	ok(q.leases.lagos!.arrears === 0 && q.leases.lagos!.notice === null && /Paid ₦8,000/.test(texts(ql)), 'autoPay clears the notice once the business income lands');
	invariants(q, 'autoPay');
}

// ---------- eviction, the held piece (§2.1, §7.6, §7.7) ----------
section = 'eviction';
function tenantWithThings(cash = N(2_000_000)) {
	const p = fresh({ cash });
	act(p, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	act(p, { type: 'homeEdit', rev: p.rooms.lagos!.rev, ops: [{ op: 'buy', tmp: -1, key: 'mattress' }, { op: 'buy', tmp: -2, key: 'tv' }] }, ctxAt(T0 + MIN));
	p.leases.lagos!.paidUntil = SAT1;
	p.cash = 0;
	p.savings = 0;
	return p;
}
{
	const p = tenantWithThings();
	const mattress = p.pieces.find((x) => x.key === 'mattress')!;
	const tv = p.pieces.find((x) => x.key === 'tv')!;
	ok(!!mattress?.at && !!tv?.at, 'mattress and TV are placed');
	tick(p, ctxAt(SAT1 + MIN));
	// the eviction's own vibes and pressure, measured on a twin evicted on the spot (the tick also decays them over 3 days)
	const twin = clone(p);
	twin.vibes = 50;
	twin.pressure = 50;
	evictLease(twin, 'lagos', SAT1 + HOUR, ctxAt(SAT1 + HOUR), []);
	ok(twin.vibes === 50 + LEASE.evicted.vibes && twin.pressure === 50 + LEASE.evicted.pressure, `eviction: vibes −15, pressure +10 (${twin.vibes}, ${twin.pressure})`);
	const c = ctxAt(SAT1 + 3 * DAY + MIN);
	const logs = tick(p, c);
	const t = texts(logs);
	ok(!p.leases.lagos && p.housing === 'squat' && p.rooms.lagos!.housing === 'squat', 'the notice ran out: the landlord took it back, rank 0, the room re-laid');
	ok(/You are now squatting/.test(t) && /Ghana-must-go bags/.test(t), 'eviction lines: where you are now, and the bags');
	// owed = ₦8,000 − ₦3,000 caution = ₦5,000; the cheapest placed sellable piece worth ≥ that is held
	ok(p.held?.piece.id === mattress.id && p.held.owed === N(5_000) && p.held.city === 'lagos', `the mattress is held for ₦5,000 (held ${p.held?.piece.key} for ${(p.held?.owed ?? 0) / 100})`);
	ok(p.held?.until === SAT1 + 3 * DAY + LEASE.heldMs, 'held for 14 days ÷ TS from the true eviction time');
	ok(!p.pieces.some((x) => x.id === mattress.id) && p.pieces.some((x) => x.id === tv.id), 'exactly one piece left p.pieces');
	ok(p.badTenantUntil === SAT1 + 3 * DAY + 2 * WEEK_MS, 'the "Tenants of Concern" flag for 2 weeks');
	ok(p.milestones.includes('evicted'), 'milestone evicted');
	ok((c.bumps ?? []).includes('prop:evicted'), 'bump prop:evicted');
	invariants(p, 'evicted');
	// redeem: boxed, same id
	p.cash = N(10_000);
	const r = act(p, { type: 'payArrears', city: 'lagos' }, ctxAt(SAT1 + 4 * DAY));
	const back = p.pieces.find((x) => x.id === mattress.id);
	ok(!!back && back.at === null && back.city === 'lagos' && !p.held && p.cash === N(5_000), 'redeemed: back boxed in Lagos with its original id');
	ok(/back, in a box\. He had been sleeping on it/.test(texts(r)), `"back" line: ${texts(r)}`);
	invariants(p, 'redeemed');
	// unredeemed: gone after 14 days, nothing owed
	const q = tenantWithThings();
	tick(q, ctxAt(SAT1 + MIN));
	tick(q, ctxAt(SAT1 + 3 * DAY + MIN));
	const heldId = q.held!.piece.id;
	const gone = tick(q, ctxAt(SAT1 + 3 * DAY + LEASE.heldMs + MIN));
	ok(!q.held && !q.pieces.some((x) => x.id === heldId) && /mechanic at the junction/.test(texts(gone)), 'after 14 days the piece lives with the mechanic and the debt is written off');
	ok(refused(() => act(q, { type: 'payArrears', city: 'lagos' }, ctxAt(SAT1 + 20 * DAY))) !== null, 'nothing left to pay');
	invariants(q, 'held expired');
	// most valuable when none covers: owed above every piece's resale
	const big = tenantWithThings();
	big.leases.lagos!.rent = N(500_000);
	big.leases.lagos!.caution = 0;
	tick(big, ctxAt(SAT1 + MIN));
	tick(big, ctxAt(SAT1 + 3 * DAY + MIN));
	ok(big.held?.piece.key === 'tv', `none covers ₦505,000: the most valuable piece (the TV) is held (got ${big.held?.piece.key})`);
	// a second eviction with a piece already held: forgiven, nothing more taken
	const twice = tenantWithThings();
	twice.held = { piece: { id: 9999, key: 'fan', city: 'lagos', at: null, paid: N(10_000), cur: 'NGN', boughtAt: T0 }, city: 'lagos', owed: N(1), cur: 'NGN', until: T0 + 30 * DAY, landlord: 'alhaji' };
	const before = twice.pieces.length;
	tick(twice, ctxAt(SAT1 + MIN));
	const tl = tick(twice, ctxAt(SAT1 + 3 * DAY + MIN));
	ok(twice.pieces.length === before && twice.held.piece.id === 9999 && /balance is forgiven/.test(texts(tl)), 'at most one held piece: the next debt is forgiven');
	// caution covers it all: nothing held
	const covered = tenantWithThings();
	covered.leases.lagos!.caution = N(8_000);
	tick(covered, ctxAt(SAT1 + MIN));
	tick(covered, ctxAt(SAT1 + 3 * DAY + MIN));
	ok(!covered.held && !covered.leases.lagos, 'the caution covers the arrears: evicted, nothing held');
	// abroad: nothing held, owed forgiven, 7 days' grace
	const ab = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', status: 'worker', housing: 'room', cash: 0, savings: 0 });
	tick(ab, ctxAt(SAT1 + MIN));
	ok(ab.leases.london?.notice?.until === SAT1 + 7 * DAY && ab.leases.london.arrears === N(210 + 50), 'abroad: £50 admin fee, 7 days');
	const al = tick(ab, ctxAt(SAT1 + 7 * DAY + MIN));
	ok(!ab.leases.london && ab.housing === 'couch' && !ab.held && /bin bags/.test(texts(al)) && /You are now on the couch/.test(texts(al)), 'abroad: evicted to the couch, nothing held');
	invariants(ab, 'evicted abroad');
	// replay: away for three weeks, everything happens at its true time
	const away = tenantWithThings();
	const replay = tick(away, ctxAt(SAT1 + 2 * WEEK_MS + MIN));
	ok(!away.leases.lagos && away.housing === 'squat' && away.held?.until === SAT1 + 3 * DAY + LEASE.heldMs, 'replayed: notice, locks and the held piece at their true times');
	ok(!/Rent paid/.test(texts(replay)), 'an evicted tenant pays no more Saturdays');
	invariants(away, 'replayed eviction');
	// T6: evicted from another city's room while away
	const other = fresh({ cash: N(200_000) });
	act(other, { type: 'travel', to: 'abuja', mode: 'bus' }, ctxAt(T0));
	act(other, { type: 'move', key: 'kubwa' }, ctxAt(T0 + MIN));
	act(other, { type: 'travel', to: 'lagos', mode: 'bus' }, ctxAt(T0 + 2 * MIN));
	other.leases.abuja!.paidUntil = SAT1;
	other.cash = 0;
	tick(other, ctxAt(SAT1 + MIN));
	const ol = tick(other, ctxAt(SAT1 + 3 * DAY + MIN));
	ok(!other.leases.abuja && other.housing === 'squat' && /not even there/.test(texts(ol)), 'evicted in Abuja while in Lagos');
	invariants(other, 'evicted elsewhere');
	other.cash = N(100_000);
	other.energy = 100;
	act(other, { type: 'travel', to: 'abuja', mode: 'bus' }, ctxAt(SAT1 + 4 * DAY));
	ok(other.housing === 'squat' && other.rooms.abuja!.housing === 'squat', 'T6: Abuja is re-laid as a corner on arrival');
	invariants(other, 'back in Abuja');
}

// ---------- your own empty house catches you (§2.1 step 6, §7.12) ----------
section = 'own house';
{
	const p = fresh({ cash: N(2_000_000) });
	// you live in your own Yaba self-con, paint it, then rent a face-me (the house stands vacant with its finishes)
	const yaba = prop(p, { use: 'self' });
	p.residence.lagos = yaba.id;
	p.housing = 'selfcon';
	syncHome(p, T0);
	p.rooms.lagos!.paint = 'skyBlue';
	p.rooms.lagos!.owned = ['skyBlue'];
	invariants(p, 'living in your own house');
	ok(tenureOf(p, 'lagos') === 'owned' && homeKeyOf(p, 'lagos') === 'selfcon', 'tenure: owned');
	act(p, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	ok(yaba.use === 'vacant' && yaba.room?.paint === 'skyBlue' && !p.residence.lagos, 'moving out stores the finishes; the house stands vacant');
	ok(tenureOf(p, 'lagos') === 'rented', 'tenure: rented');
	invariants(p, 'moved out of your own house');
	// broke on rent day: the landlord takes the face-me, your own house was empty
	p.leases.lagos!.paidUntil = SAT1;
	p.cash = 0;
	tick(p, ctxAt(SAT1 + MIN));
	const l = tick(p, ctxAt(SAT1 + 3 * DAY + MIN));
	ok(residenceOf(p, 'lagos') === yaba && p.housing === 'selfcon' && /Your own house was empty\. You moved in\. Landlord who\?/.test(texts(l)), 'evicted into your own empty house');
	ok(p.rooms.lagos!.paint === 'skyBlue' && p.rooms.lagos!.owned.includes('skyBlue') && yaba.room === null, 'moving in restores the finishes');
	invariants(p, 'evicted home');
	ok(housePressure({ props: [] }) === 1 && housePressure({ props: [{ ...yaba, use: 'mummy' }] }) === 0.9, 'Mummy ×0.9');
	ok(housePressure({ props: [{ ...yaba, use: 'mummy' }, { ...yaba, use: 'let', manager: 'family' }, { ...yaba, use: 'let', manager: 'family' }, { ...yaba, use: 'let', manager: 'family' }] }) >= 0.8, 'the pressure floor is ×0.8');
}

// ---------- refunds (§2.1 "Leaving voluntarily", §7.8) ----------
section = 'refunds';
{
	let checked = 0, colonelFull = 0, relet = 0, noRelet = 0;
	for (let pid = 1; pid <= 120; pid++)
		for (const [city, key] of [['lagos', 'facemeface'], ['lagos', 'selfcon'], ['abuja', 'kubwa'], ['ph', 'oldGra'], ['lagos', 'miniflat']] as const) {
			const p = fresh({ id: pid, city, cash: N(5_000_000) });
			p.housing = 'squat';
			syncHome(p, T0);
			act(p, { type: 'move', key }, ctxAt(T0));
			const lease = p.leases[city]!;
			const weeks = (pid % 9);
			for (let w = 0; w < weeks; w++) tick(p, ctxAt(SAT1 + w * WEEK_MS + MIN));
			const consumed = Math.min(weeks, Math.round((lease.paidUntil - SAT1) / WEEK_MS));
			const cashBefore = p.cash;
			const twin = clone(p);
			const logs: LogLine[] = [];
			const now = SAT1 + Math.max(0, weeks - 1) * WEEK_MS + HOUR;
			act(p, { type: 'endLease', city }, ctxAt(now));
			const back = p.cash - cashBefore;
			ok(back >= 0 && back <= lease.paid - consumed * lease.rent, `refund ${back / 100} ≤ paid − used (${(lease.paid - consumed * lease.rent) / 100}) ${city}/${key} pid ${pid} after ${weeks} Saturdays`);
			endLeaseIn(twin, city, 'leave', ctxAt(now), logs);
			ok(twin.cash - cashBefore === back, 'the caution and relet rolls are stable (same refund twice)');
			if (lease.landlord === 'colonel' && weeks === 0) {
				colonelFull++;
				ok(back >= lease.caution, 'the Colonel gives the caution back in full');
			}
			if (unusedWeeks(lease, SAT1) > 0 && weeks === 0) (back > lease.caution ? relet++ : noRelet++);
			checked++;
		}
	ok(checked === 600 && colonelFull > 0, `${checked} leases left, ${colonelFull} with the Colonel`);
	ok(relet > 0 && noRelet > 0, `the relet roll goes both ways (${relet} sold, ${noRelet} not)`);
	// a sale or your own purchase refunds everything
	const s = fresh({ cash: N(500_000) });
	act(s, { type: 'move', key: 'selfcon' }, ctxAt(T0));
	const c0 = s.cash;
	endLeaseIn(s, 'lagos', 'sale', ctxAt(T0 + HOUR), []);
	ok(s.cash - c0 === N(32_000 + 8_000), 'buildingSold refunds the advance and the caution');
	// abroad: unused weeks in full, the deposit minus half a week of cleaning
	const ab = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', status: 'student', housing: 'couch', cash: N(5_000) });
	syncHome(ab, T0);
	act(ab, { type: 'move', key: 'room' }, ctxAt(T0));
	const a0 = ab.cash;
	act(ab, { type: 'endLease', city: 'london' }, ctxAt(T0 + HOUR));
	ok(ab.cash - a0 === N(4 * 210 + 210 - 105), `abroad: 4 weeks back in full + £210 − £105 cleaning (got ${(ab.cash - a0) / 100})`);
	// deport refunds nothing
	const d = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', status: 'worker', housing: 'couch', cash: N(5_000) });
	syncHome(d, T0);
	act(d, { type: 'move', key: 'studio' }, ctxAt(T0));
	const d0 = d.cash;
	const dl: LogLine[] = [];
	deportHome(d, T0 + HOUR, dl, 'Test.', 1);
	ok(d.cash <= Math.round(d0 * fxRate('GBP', T0 + HOUR)) + N(1) && /kept your .* deposit and your duvet/.test(texts(dl)), 'deport: the landlord kept the deposit and the duvet');
	ok(!d.leases.london && d.housing === 'squat', 'deported to the squat (no house in Lagos)');
	invariants(d, 'deported');
	// arrears block leaving
	const owe = fresh({ cash: N(50_000) });
	act(owe, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	owe.leases.lagos!.arrears = N(8_000);
	ok(/boys are at the gate\. Clear ₦8,000 first/.test(refused(() => act(owe, { type: 'endLease', city: 'lagos' }, ctxAt(T0 + HOUR))) ?? ''), 'endLease: arrears first');
	ok(/boys are at the gate/.test(refused(() => act(owe, { type: 'move', key: 'selfcon' }, ctxAt(T0 + HOUR))) ?? ''), 'move: arrears first');
	ok(/boys are at the gate/.test(refused(() => act(owe, { type: 'travel', to: 'abuja', mode: 'bus', giveUp: true }, ctxAt(T0 + HOUR))) ?? '') && owe.city === 'lagos', 'travel giveUp: arrears first, before the ticket is paid');
	// lease cycling: 20 moves, cash only goes down cycle on cycle (sim checks §7.5); downsizing alone may pay back
	for (const [a, b] of [['facemeface', 'selfcon'], ['selfcon', 'miniflat'], ['facemeface', 'miniflat']] as const) {
		const cyc = fresh({ cash: N(5_000_000) });
		let last = cyc.cash, down = true;
		for (let i = 0; i < 20; i++) {
			act(cyc, { type: 'move', key: i % 2 ? b : a }, ctxAt(T0 + i * MIN));
			if (i % 2) {
				down &&= cyc.cash < last;
				last = cyc.cash;
			}
		}
		ok(down, `lease cycling ${a} ⇄ ${b}, 20 moves: cash only goes down`);
	}
}

// ---------- Agent Jide (§2.1, §7.9) ----------
section = 'jide';
{
	let notForRent = 0, rented = 0;
	for (let pid = 1; pid <= 80 && (notForRent < 3 || rented < 3); pid++) {
		const p = fresh({ id: pid, cash: N(100_000) });
		const day = lagosDay(T0);
		const r = roll({ betSalt: SALT }, `jide:${pid}:${day}:facemeface`);
		const logs = act(p, { type: 'move', key: 'facemeface', agent: 'street' }, ctxAt(T0));
		if (r < LEASE.street.notForRent) {
			notForRent++;
			ok(p.cash === N(95_000) && p.housing === 'squat' && !p.leases.lagos && p.cooldowns['jide:facemeface'] === day, 'not for rent: the ₦5,000 fee is gone and nothing else happened');
			ok(/not for rent/.test(texts(logs)), 'the Jide line');
			const why = refused(() => act(p, { type: 'move', key: 'facemeface', agent: 'street' }, ctxAt(T0 + MIN)));
			ok(why === 'Jide has no other flats today. Try the verified agent.' && p.cash === N(95_000), 'a same-day retry is refused with no fee');
			ok(refused(() => act(p, { type: 'move', key: 'facemeface' }, ctxAt(T0 + 2 * MIN))) === null && p.leases.lagos, 'the verified agent still works');
			const q = fresh({ id: pid, cash: N(100_000) });
			act(q, { type: 'move', key: 'facemeface', agent: 'street' }, ctxAt(T0 + 5 * MIN));
			ok(q.cash === N(95_000), 'Jide is stable per day: the same flat is "not for rent" all day');
			const tomorrow = tick(p, ctxAt(T0 + DAY));
			ok(tomorrow !== undefined && p.cooldowns['jide:facemeface'] === undefined, 'the Jide cooldown is pruned the next day');
		} else {
			rented++;
			ok(p.cash === N(100_000 - 14_600) && p.leases.lagos?.key === 'facemeface' && /Agent Jide got you the keys/.test(texts(logs)), 'Jide came through: ₦14,600 with his fees');
		}
	}
	ok(notForRent >= 1 && rented >= 1, `Jide both ways (${notForRent} not for rent, ${rented} rented)`);
}

// ---------- the lifecycle: travel, fly, deport, return (§3.4, §7.10) ----------
section = 'lifecycle';
{
	// travel keeps the lease ("empty rooms still pay"); giveUp ends it
	const p = fresh({ cash: N(1_000_000) });
	act(p, { type: 'move', key: 'selfcon' }, ctxAt(T0));
	act(p, { type: 'travel', to: 'abuja', mode: 'bus' }, ctxAt(T0 + MIN));
	ok(p.city === 'abuja' && p.housing === 'squat' && p.leases.lagos?.key === 'selfcon', 'travel: the Lagos lease stays, Abuja is a borrowed corner');
	invariants(p, 'travel');
	act(p, { type: 'move', key: 'kubwa' }, ctxAt(T0 + 2 * MIN));
	p.leases.lagos!.paidUntil = SAT1;
	p.leases.abuja!.paidUntil = SAT1;
	const both = tick(p, ctxAt(SAT1 + MIN));
	ok(/Rent paid: ₦4,000 for Room in Kubwa/.test(texts(both)) && /Rent paid on your place in Lagos: ₦8,000 for Self-con, Yaba\. Empty rooms still pay\./.test(texts(both)), 'two leases, two rents; this city first');
	act(p, { type: 'travel', to: 'lagos', mode: 'bus', giveUp: true }, ctxAt(SAT1 + HOUR));
	ok(!p.leases.abuja && p.leases.lagos && p.housing === 'selfcon' && p.city === 'lagos', 'travel giveUp ended the Abuja lease; home to the Lagos self-con');
	ok(derivedHomes(p).lagos === 'selfcon' && derivedHomes(p).abuja === undefined, 'homes is derived: leases and houses');
	invariants(p, 'travel giveUp');
	// fly: Nigerian leases end with refunds in naira, rooms re-laid as corners; the first abroad room is free
	const f = fresh({ cash: N(5_000_000), passport: 'ok' });
	act(f, { type: 'move', key: 'selfcon' }, ctxAt(T0));
	const yaba = prop(f, { city: 'abuja', key: 'abuja.wuse', area: 'wuse', shell: 'wuseFlat', use: 'vacant' });
	f.plan = { dest: 'uk', route: 'study', hasOffer: true, offerApps: 1, depositPaid: true, visa: 'granted', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0.9, inPool: false, nextDrawAt: null, draws: 0, ticket: true, interviewQ: null };
	const fl = act(f, { type: 'fly' }, ctxAt(T0 + HOUR));
	ok(f.phase === 'abroad' && !f.leases.lagos && f.leases.london?.key === f.housing && f.leases.london.paid === 0 && f.leases.london.paidUntil === f.rentDueAt, 'fly: Lagos lease gone, a free London lease with the coming Saturday due');
	ok(f.rooms.lagos!.housing === 'squat' && /boxed at Mummy's/.test(texts(fl)), 'fly: the Lagos room is boxed up at Mummy\'s');
	ok(!/Your family is keeping your room/.test(texts(fl)), 'fly: no "family is keeping your room" when the landlord re-let it');
	ok(yaba.use === 'vacant' && f.props.length === 1 && /locked up|Mummy has the spare key/.test(texts(fl)) === false, 'fly: a vacant house you own stays yours');
	invariants(f, 'fly');
	// fly with arrears: the eviction rules, and you board anyway
	const g = fresh({ cash: N(5_000_000), passport: 'ok' });
	act(g, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	act(g, { type: 'homeEdit', rev: g.rooms.lagos!.rev, ops: [{ op: 'buy', tmp: -1, key: 'tv' }] }, ctxAt(T0 + MIN));
	g.leases.lagos!.arrears = N(20_000);
	g.leases.lagos!.notice = { at: T0, until: T0 + 3 * DAY, why: 'arrears' };
	g.plan = { ...f.plan!, visa: 'granted', ticket: true };
	act(g, { type: 'fly' }, ctxAt(T0 + HOUR));
	ok(g.phase === 'abroad' && !g.leases.lagos && g.held?.piece.key === 'tv' && g.milestones.includes('evicted'), 'fly with arrears: evicted, the TV held, boarded anyway');
	invariants(g, 'fly with arrears');
	// deport with a house in Lagos: "The goats did not move in."
	const d = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', status: 'worker', housing: 'room', cash: N(500) });
	syncHome(d, T0);
	syncTenure(d, T0);
	const home = prop(d, { use: 'vacant', room: { paint: 'skyBlue', feature: null, floor: 'ceramic', owned: ['skyBlue'], flavourClean: false } });
	const dl: LogLine[] = [];
	deportHome(d, T0 + HOUR, dl, 'Test.', 1);
	ok(d.city === 'lagos' && residenceOf(d, 'lagos') === home && d.housing === 'selfcon' && /The goats did not move in/.test(texts(dl)), 'deported into your own house');
	ok(d.rooms.lagos!.paint === 'skyBlue' && home.room === null, 'its finishes are back');
	invariants(d, 'deported home');
	// deport to Mummy's house
	const m = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', status: 'worker', housing: 'room', cash: N(500) });
	syncHome(m, T0);
	syncTenure(m, T0);
	prop(m, { use: 'mummy' });
	const ml: LogLine[] = [];
	deportHome(m, T0 + HOUR, ml, 'Test.', 1);
	ok(/moved in with Mummy\. In your own house\. Her rules/.test(texts(ml)) && m.housing === 'selfcon', 'deported to Mummy\'s (your) house');
	invariants(m, 'deported to Mummy');
	// returnHome: no house, a friend's floor (owner decision 2); with a house, your own house
	const r = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', status: 'citizen', housing: 'room', cash: N(40_000), landedAt: T0 - 60 * WEEK_MS });
	syncHome(r, T0);
	syncTenure(r, T0);
	const rl = act(r, { type: 'returnHome' }, ctxAt(T0 + HOUR));
	ok(r.phase === 'done' && r.housing === 'squat' && !r.leases.london && /slept on Tunde's floor/.test(texts(rl)) && /let your room to a corper/.test(texts(rl)), 'returnee without a house: a friend\'s floor');
	invariants(r, 'returned to the floor');
	const r2 = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', status: 'citizen', housing: 'room', cash: N(40_000), landedAt: T0 - 60 * WEEK_MS });
	syncHome(r2, T0);
	syncTenure(r2, T0);
	prop(r2, { use: 'vacant' });
	const rl2 = act(r2, { type: 'returnHome' }, ctxAt(T0 + HOUR));
	ok(r2.housing === 'selfcon' && /Came back to my own house/.test(texts(rl2)), 'returnee with a house: your own house');
	invariants(r2, 'returned home');
	// in the cell: your phone works
	const cell = fresh({ cash: N(50_000), detainedUntil: T0 + DAY });
	cell.leases.lagos = { key: 'facemeface', rent: N(3_000), cur: 'NGN', since: T0, paidUntil: SAT1, paid: 0, caution: 0, arrears: N(8_000), notice: { at: T0, until: T0 + 3 * DAY, why: 'arrears' }, landlord: 'alhaji' };
	cell.housing = 'facemeface';
	syncHome(cell, T0);
	ok(refused(() => act(cell, { type: 'payArrears', city: 'lagos' }, ctxAt(T0 + MIN))) === null, 'payArrears from a cell');
	ok(refused(() => act(cell, { type: 'move', key: 'selfcon' }, ctxAt(T0 + MIN))) !== null, 'but no moving house from a cell');
}

// ---------- migration (§1.6) and the dev-set safety net ----------
section = 'migration';
{
	// the golden test: an old save (Lagos self-con plus homes.abuja = kubwa) charges ₦8,000 + ₦4,000 on its first Saturday
	const old = fresh({ cash: N(100_000) }) as unknown as Record<string, unknown>;
	for (const k of ['leases', 'props', 'residence', 'nextPropId', 'nextTenantId', 'held', 'rentPaidNaira', 'badTenantUntil']) delete old[k];
	const s = old as unknown as PlayerState;
	s.housing = 'selfcon';
	s.homes = { abuja: 'kubwa' };
	syncHome(s, T0);
	const twin = clone(s);
	ok(propertyDefaults(s) === true && propertyDefaults(s) === false, 'propertyDefaults runs once');
	propertyDefaults(twin);
	ok(JSON.stringify(s.leases) === JSON.stringify(twin.leases), 'the migration is deterministic');
	ok(s.leases.lagos?.key === 'selfcon' && s.leases.abuja?.key === 'kubwa' && s.leases.lagos.paid === 0 && s.leases.lagos.caution === 0 && s.leases.lagos.paidUntil === s.rentDueAt, 'leases: this Saturday due, nothing prepaid, no caution');
	ok(s.cash === N(100_000) && s.props.length === 0 && s.held === null && s.cooldowns.tenureNew === 1, 'no money moves');
	const logs = tick(s, ctxAt(SAT1 + MIN));
	ok(s.cash === N(100_000 - 8_000 - 4_000), `golden: the first Saturday charges exactly ₦8,000 + ₦4,000 (cash ${s.cash / 100})`);
	ok(/New: landlords now give notice\. They still do not give change\./.test(texts(logs)), 'the one-time line');
	invariants(s, 'migrated');
	// abroad saves get a lease for where they live; Nigerian homes are not leases while abroad (T5)
	const ab = fresh({ phase: 'abroad', city: 'toronto', currency: 'CAD', status: 'worker', housing: 'basement' }) as unknown as Record<string, unknown>;
	delete ab.leases;
	(ab as unknown as PlayerState).homes = { lagos: 'selfcon' };
	propertyDefaults(ab as unknown as PlayerState);
	ok(Object.keys((ab as unknown as PlayerState).leases).join() === 'toronto', 'abroad migration: only the abroad lease');
	// dev-set housing keeps working: housing wins (T1)
	const dv = fresh({ cash: N(100_000) });
	dv.housing = 'selfcon';
	ok(syncTenure(dv, T0) && dv.leases.lagos?.key === 'selfcon' && dv.leases.lagos.paidUntil === dv.rentDueAt, 'a rank ≥ 1 housing with no lease gets one, this Saturday due');
	dv.housing = 'facemeface';
	syncTenure(dv, T0);
	ok(dv.leases.lagos?.key === 'facemeface' && dv.leases.lagos.rent === N(3_000), 'a mismatched lease is re-keyed at the table rent');
	dv.housing = 'squat';
	syncTenure(dv, T0);
	ok(!dv.leases.lagos, 'rank 0 drops the lease');
	ok(syncTenure(dv, T0) === false, 'a no-op when the state agrees with itself');
	const own = fresh();
	const x = prop(own, { use: 'self' });
	own.residence.lagos = x.id;
	own.housing = 'selfcon';
	syncHome(own, T0);
	own.housing = 'facemeface';
	syncTenure(own, T0);
	ok(x.use === 'vacant' && !own.residence.lagos && own.leases.lagos?.key === 'facemeface', 'a residence that does not match becomes vacant');
	// T5: a dev-set to abroad drops the Nigerian leases (repair only)
	const t5 = fresh({ cash: N(100_000) });
	act(t5, { type: 'move', key: 'selfcon' }, ctxAt(T0));
	Object.assign(t5, { phase: 'abroad', city: 'london', currency: 'GBP', housing: 'shared' });
	syncTenure(t5, T0);
	ok(!t5.leases.lagos && t5.leases.london?.key === 'shared', 'T5: leases follow the phase');
}

// ---------- letters (§4.5) ----------
section = 'letters';
{
	const q = { id: 'QTN/NG/26/000001', kind: 'quit' as const, at: T0, city: 'lagos' as City, amount: N(13_000), cur: 'NGN' as const, notice: { arrears: N(13_000), until: T0 + 3 * DAY, landlord: 'Alhaji Lukmon', unit: 'ROOM AND PARLOUR' }, line: quitLine(N(13_000), 'NGN') };
	ok(letterTitle(q) === 'NOTICE TO QUIT' && stampText(q) === 'QUIT', 'title and stamp');
	ok(captionFor(q).length <= 140 && /Quit notice on my door\. ₦13,000 owed\. The whole compound has read it\. Twice\./.test(captionFor(q)), `caption: ${captionFor(q)}`);
	ok(/High Court of Your Dreams, which will adjourn/.test(momentCopy(q).body), 'the Moment threatens the High Court of Your Dreams');
	// visa letters are never pushed out by rent drama
	const p = fresh();
	p.letters = [];
	for (let i = 0; i < 8; i++) pushLetter(p, { kind: 'refused', at: T0 + i, dest: 'uk' });
	for (let i = 0; i < 8; i++) pushLetter(p, { kind: 'quit', at: T0 + 100 + i, cur: 'NGN', amount: N(1) });
	ok(p.letters.length === LETTER_CAP && p.letters.filter((l) => l.kind === 'refused').length === 8, `over the cap, house letters go first (${p.letters.map((l) => l.kind[0]).join('')})`);
	ok(p.letters[0].kind === 'quit' && p.letters[0].at === T0 + 107, 'the newest is first');
}

// ---------- metrics keys ----------
section = 'metrics';
{
	ok(PROP_METRICS.includes('evicted') && PROP_METRICS.includes('quitReceived') && PROP_METRICS.length === 11, 'PROP_METRICS (§1.5)');
}


// =====================================================================================================
// ---------- phase 1b owning and 1c letting (PROPERTY-SPEC §2.2-§2.8, §7 items 1, 10-17, the sim checks) ----------

/** Saturday 00:00 Lagos that starts Lagos week w */
const weekStart = (w: number) => w * WEEK_MS - LAGOS_UTC_OFFSET_MS - 5 * DAY;
/** a Monday 09:00 Lagos in week w */
const monday = (w: number) => weekStart(w) + 2 * DAY + 9 * HOUR;
const W1 = lagosWeek(T0);
/** a fresh player living at time t */
function freshAt(t: number, patch: Partial<PlayerState> = {}): PlayerState {
	const p = fresh(patch);
	Object.assign(p, { lastTickAt: t, rentDueAt: nextRentDue(t) }, patch);
	// an abroad player built by hand: the safety net gives the housing its lease and lays the room (as withDefaults does)
	if (syncTenure(p, t)) syncHome(p, t);
	return p;
}
const ctxTs = (now: number, ts: number, rng = () => 0.99): Ctx => ({ now, rng, timeScale: ts, betSalt: SALT, bumps: [], anywhere: true });
/** the first listing from week `from` on in `city` that matches */
function findListing(city: NgCity, pred: (l: Listing) => boolean, from = W1): { week: number; i: number; t: number; l: Listing } {
	for (let w = from; w < from + 600; w++) {
		const l = listingsFor(city, w).find(pred);
		if (l) return { week: w, i: l.i, t: monday(w), l };
	}
	throw new Error(`no listing in ${city}`);
}
/** a house built by hand for any PROPERTIES key (units from the catalog) */
function own_(p: PlayerState, key: string, patch: Partial<Property> = {}): Property {
	const d = PROPERTIES[key];
	return prop(p, { key, city: d.city, area: d.area, shell: d.shell, units: Array.from({ length: d.units }, (_, i) => ({ label: d.units > 1 ? `Room ${i + 1}` : 'The self-con', tenant: null })), ...patch });
}
const nw = (p: PlayerState, t: number) => toNaira(p.cash + p.savings, p.currency, t) + p.props.reduce((a, x) => a + toNaira(x.mark, x.cur, t), 0);
/** property bookkeeping that must never break (on top of T1-T6) */
function houseInvariants(p: PlayerState, label: string, ts = 1) {
	invariants(p, label);
	ok(p.props.length <= PROPERTY.maxHomes, `${label}: at most 8 homes`);
	for (const c of CITY_ORDER) ok(p.props.filter((x) => x.city === c).length <= PROPERTY.maxPerCity, `${label}: at most 4 in ${c}`);
	const ids = p.props.map((x) => x.id);
	ok(new Set(ids).size === ids.length && ids.every((id) => id < p.nextPropId), `${label}: property ids unique and below nextPropId`);
	const tids = p.props.flatMap((x) => tenantsOf(x).map((t) => t.id));
	ok(new Set(tids).size === tids.length && tids.every((id) => id < p.nextTenantId), `${label}: tenant ids unique`);
	for (const x of p.props) {
		const res = isResidence(p, x);
		ok(isNgCity(x.city) && x.cur === 'NGN', `${label}: phase 1 houses are Nigerian, in naira`);
		ok(res === (x.use === 'self'), `${label}: use 'self' iff it is your residence (${x.use}, residence ${res})`);
		// the mark can only go below 0 by what is owed to old tenants (PROP-1: the debt shows in net worth in full)
		ok(x.condition >= 0 && x.condition <= 100 && Number.isFinite(x.mark) && x.mark >= -(x.owedTenants ?? 0) && x.dues >= 0 && (x.owedTenants ?? 0) >= 0, `${label}: condition, mark, dues and tenant debt sane`);
		ok((x.applicants ?? []).length <= PROPERTY.letting.maxApplicants && x.rules.length <= PROPERTY.letting.maxRules, `${label}: ≤ 3 applicants, ≤ 3 rules`);
		ok(x.ledger.length <= PROPERTY.ledgerWeeks, `${label}: the ledger keeps 8 Saturdays`);
		ok(!(x.use === 'mummy' || x.use === 'family') || (!tenantsOf(x).length && !x.listing), `${label}: no tenants while Mummy or Uncle Dayo lives there`);
		ok(x.use !== 'vacant' || (!tenantsOf(x).length && !x.listing), `${label}: a vacant house has no tenants and no listing`);
		ok(!res || x.room === null || !p.rooms[x.city], `${label}: T3 a residence keeps no stored finishes`);
		for (const t of tenantsOf(x)) ok(t.rent > 0 && t.rent <= marketRent(x) * PROPERTY.letting.rentCap && t.mood >= 0 && t.mood <= 100 && t.arrears >= 0, `${label}: tenant ${t.name} rent ≤ market × 1.75, mood 0-100`);
	}
	ok(p.props.filter((x) => x.use === 'mummy').length <= 1, `${label}: one Mummy house`);
	for (const k of Object.keys(p.cooldowns)) if (/bayo|skim/.test(k) && !/^(bayo|mummy)/.test(k)) ok(k.startsWith('secret:'), `${label}: Uncle Bayo's numbers are secret: cooldowns (${k})`);
	void ts;
}

// ---------- the index (§2.2, §7.1) ----------
section = 'index';
{
	const W0 = lagosWeek(FX_EPOCH);
	ok(lagosWeek(weekStart(W1)) === W1 && lagosWeek(weekStart(W1) - 1) === W1 - 1, 'weekStart is the Saturday 00:00 Lagos');
	ok(hpi('lagos', T0) === Math.pow(fxTrend(tDay(T0)), HPI.beta.lagos), 'no salt, no news: hpi = fxTrend(start of the Lagos day)^β');
	ok(hpi('lagos', T0, SALT) === hpi('lagos', T0, SALT) && hpi('lagos', T0, SALT) > 0, 'deterministic per salt, positive');
	ok(hpi('london', T0, SALT) === 1, 'outside Nigeria the index is 1');
	const d0 = tDay(T0 + 3 * HOUR);
	ok([0, 1, 7, 13, 19, 23.9].every((h) => hpi('abuja', d0 + h * HOUR, SALT) === hpi('abuja', d0, SALT)), 'constant within a Lagos day');
	let shocks = 0, weeks = 0, maxStep = 0, differs = 0, stepOk = true;
	for (const c of NG_CITIES) {
		for (let w = W0; w < W0 + 520; w++) {
			weeks++;
			const n = newsFor(c, w, SALT);
			if (n) {
				shocks++;
				maxStep = Math.max(maxStep, Math.abs(n.size));
				if (!HPI_NEWS[c].some((h) => h.text === n.text && h.size === n.size)) stepOk = false;
			}
			if (newsFor(c, w) !== null) stepOk = false;
			if (newsFor(c, w, 'another-salt')?.text !== n?.text) differs++;
		}
		// the news is a permanent step at the Saturday, exactly the shock; nothing moves the trend part between days
		for (let w = W0 + 1; w < W0 + 80; w++) {
			const t1 = weekStart(w), t0 = t1 - 1;
			const ratio = hpi(c, t1, SALT) / hpi(c, t1) / (hpi(c, t0, SALT) / hpi(c, t0));
			if (Math.abs(ratio - (1 + (newsFor(c, w, SALT)?.size ?? 0))) > 1e-9) stepOk = false;
		}
	}
	ok(stepOk, 'news: headlines from the city lists, none without a salt, a permanent step at the Saturday');
	ok(maxStep <= 0.03 && maxStep >= 0.01, `weekly news steps ≤ 3 % (largest ${maxStep * 100} %)`);
	ok(shocks / weeks > 0.08 && shocks / weeks < 0.16, `about 12 % of weeks have news (${((100 * shocks) / weeks).toFixed(1)} %)`);
	ok(differs > weeks * 0.1, 'another salt, other news (nothing about the news is public before its week)');
	// +1.50 % a week in naira while the naira weakens (Lagos β .85), and about flat in pounds over a full FX cycle (decision 7)
	const wk = hpi('lagos', FX_EPOCH + 14 * DAY) / hpi('lagos', FX_EPOCH + 7 * DAY);
	ok(Math.abs(wk - 1.015) < 0.0006, `Lagos +1.5 %/wk in naira while the naira weakens (${((wk - 1) * 100).toFixed(2)} %)`);
	ok(Math.abs(hpi('ph', FX_EPOCH + 21 * DAY) / hpi('ph', FX_EPOCH + 14 * DAY) - 1.0133) < 0.0006, 'PH +1.32 %/wk (β .75)');
	const cyc = FX_CYCLE.days * DAY;
	ok(Math.abs(hpi('lagos', FX_EPOCH + DAY + 3 * cyc) - hpi('lagos', FX_EPOCH + DAY)) < 1e-9, 'whole FX cycles later the trend part is back where it was: no drift over the life of the server');
	let worstPounds = 1;
	for (let d = 0; d < FX_CYCLE.days * 2; d++) worstPounds = Math.min(worstPounds, hpi('lagos', FX_EPOCH + d * DAY) / fxTrend(FX_EPOCH + d * DAY));
	ok(worstPounds > 0.985, `in pounds (FX trend) a house never falls more than 1.5 % over a cycle, news aside (worst ${worstPounds.toFixed(4)})`);
}

// ---------- value, quick sale, marks, net worth (§2.2, §7.17) ----------
section = 'value';
{
	const p = fresh();
	const x = own_(p, 'lagos.yaba', { condition: 90 });
	const v = valueOf(x, T0, SALT);
	ok(v === Math.round(N(1_600_000) * hpi('lagos', T0, SALT) * (0.85 + 0.15 * 0.9)), 'value = base × hpi × (0.85 + 0.15 × condition)');
	ok(valueOf({ ...x, condition: 90 }, T0, SALT) === valueOf({ ...x, condition: 90 }, T0, SALT) && valueOf(x, T0, SALT) === valueOf({ ...x }, T0, SALT), 'stable');
	const cofo = { ...x, title: 'cofo' as const };
	ok(valueOf(cofo, T0, SALT) === v, 'title does not change value (no "perfect, then flip")');
	x.dues = N(1_000);
	x.units[0].tenant = { id: p.nextTenantId++, type: 'banker', name: 'Tolu', look: 1, src: [W1, 0], rent: N(8_000), since: T0, paidUntil: p.rentDueAt + 3 * WEEK_MS, paid: N(32_000), ends: p.rentDueAt + 11 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
	ok(quickSale(x, T0, SALT, p.rentDueAt) === Math.round(v * 0.95) - N(1_000) - 3 * N(8_000), 'quick sale = value × 0.95 − dues − the tenant\'s unused advance');
	refreshMarks(p, ctxAt(T0));
	ok(x.mark === quickSale(x, T0, SALT, p.rentDueAt) && x.markAt === T0, 'refreshMarks: mark = quick sale now');
	const without = { ...p, props: [] };
	ok(assetsNaira(p, T0) - assetsNaira(without as PlayerState, T0) === toNaira(x.mark, 'NGN', T0), '§7.17 assetsNaira adds Σ toNaira(mark)');
	const t = tick(p, ctxAt(T0 + MIN));
	ok(x.markAt === T0 + MIN && Array.isArray(t), 'every tick refreshes the marks');
}

// ---------- listings, quotes (§2.3) ----------
section = 'listings';
{
	const counts: Record<string, number> = {};
	let n = 0, bad = 0;
	for (const c of NG_CITIES)
		for (let w = W1; w < W1 + 400; w++) {
			const ls = listingsFor(c, w);
			if (ls.length !== 5) bad++;
			for (const l of ls) {
				n++;
				counts[l.quirk] = (counts[l.quirk] ?? 0) + 1;
				const q = QUIRKS[l.quirk];
				if (PROPERTIES[l.key].city !== c || l.cond < q.cond[0] || l.cond > q.cond[1] || l.title !== q.title || l.week !== w) bad++;
			}
		}
	ok(bad === 0, 'five listings a city a week, keys of that city, condition and title as the quirk says');
	ok(JSON.stringify(listingsFor('ph', W1 + 3)) === JSON.stringify(listingsFor('ph', W1 + 3)), 'public and the same for everyone');
	for (const [k, q] of Object.entries(QUIRKS)) ok(Math.abs((counts[k] ?? 0) / n - q.weight / 100) < 0.025, `quirk ${k} ≈ ${q.weight} % (${(((counts[k] ?? 0) / n) * 100).toFixed(1)} %)`);
	const l = listingsFor('lagos', W1)[0];
	ok(listingPrice(l, T0, SALT) === Math.round(PROPERTIES[l.key].base * hpi('lagos', T0, SALT) * (0.85 + (0.15 * l.cond) / 100) * (1 + QUIRKS[l.quirk].adj)), 'listing price = base × hpi × condition × (1 + quirk)');
	const here = fresh();
	const q = buyQuote(here, l, T0, SALT);
	ok(q.here && q.premium === 0 && q.total === q.price + Math.round(q.price * 0.05) + Math.round(q.price * 0.02), 'here: 5 % agency + 2 % lawyer');
	const far = freshAt(T0, { phase: 'abroad', city: 'london', currency: 'GBP', housing: 'shared', status: 'worker' });
	const r = buyQuote(far, l, T0, SALT);
	ok(!r.here && r.premium === Math.round(r.price * 0.05) && r.totalLocal === fromNaira(r.total, 'GBP', T0), 'remote: +5 % "the agent heard your accent", at today\'s rate');
	const ijgb = { ...far, vacationUntil: T0 + DAY };
	ok(buyQuote(ijgb, l, T0, SALT).here, 'home for December: "You are in Lagos anyway" (no premium in Lagos)');
	ok(!buyQuote(ijgb, listingsFor('abuja', W1)[0], T0, SALT).here, '... but Abuja from Lagos is still remote');
}

// ---------- buyHome (§2.3, §3.2, the Keys card, net worth) ----------
section = 'buy';
{
	const f = findListing('lagos', (l) => l.quirk === 'standard');
	const p = freshAt(f.t, { cash: N(30_000_000) });
	const before = nw(p, f.t);
	const q = buyQuote(p, f.l, f.t, SALT);
	const logs = act(p, { type: 'buyHome', city: 'lagos', week: f.week, listing: f.i }, ctxAt(f.t));
	const x = p.props[0];
	ok(!!x && x.key === f.l.key && x.paid === q.total && x.title === 'deed' && x.condition === f.l.cond && x.use === 'vacant' && x.from?.quirk === 'standard', 'the house: key, paid all in, deed, condition, vacant');
	ok(p.cash === N(30_000_000) - q.totalLocal, 'cash pays the whole quote');
	ok(/Keys collected: .+Deed of Assignment stamped by the Deeds Office of Your Dreams/.test(texts(logs)) && p.letters?.[0]?.kind === 'keys' && p.letters[0].house?.how === 'bought', 'the Keys line and card');
	ok(p.milestones.includes('firstHome'), 'milestone firstHome');
	const after = nw(p, f.t);
	const exp = Math.round(q.price * 0.07) + Math.round(q.price * 0.05);
	ok(Math.abs(before - after - exp) <= 2, `§7 sim 6: net worth after a buy = before − (7 % + 5 % of price) ± rounding (Δ ${(before - after) / 100}, expected ${exp / 100})`);
	houseInvariants(p, 'after buyHome');
	// refusals
	const c = ctxAt(f.t);
	ok(/You already bought that one this week/.test(refused(() => act(p, { type: 'buyHome', city: 'lagos', week: f.week, listing: f.i }, c)) ?? ''), 'one purchase per listing per player per week');
	ok(/listings changed/.test(refused(() => act(p, { type: 'buyHome', city: 'lagos', week: f.week - 1, listing: 0 }, c)) ?? ''), "last week's listing is refused");
	ok(/No such listing/.test(refused(() => act(p, { type: 'buyHome', city: 'lagos', week: f.week, listing: 7 }, c)) ?? ''), 'listing 0-4 only');
	const broke = freshAt(f.t, { cash: N(100_000), savings: N(50_000_000) });
	ok(/Banks of Your Dreams do not do mortgages/.test(refused(() => act(broke, { type: 'buyHome', city: 'lagos', week: f.week, listing: f.i }, c)) ?? '') && broke.props.length === 0, 'cash only: savings do not buy houses');
	const cell = freshAt(f.t, { cash: N(30_000_000), detainedUntil: f.t + HOUR });
	ok(refused(() => act(cell, { type: 'buyHome', city: 'lagos', week: f.week, listing: f.i }, c)) === 'You cannot sign a deed from a cell.', 'a deed is not signed from a cell');
	const many = freshAt(f.t, { cash: N(30_000_000) });
	for (let i = 0; i < 4; i++) own_(many, 'lagos.yaba');
	ok(/Four houses in Lagos/.test(refused(() => act(many, { type: 'buyHome', city: 'lagos', week: f.week, listing: f.i }, c)) ?? ''), 'four per city');
	for (let i = 0; i < 4; i++) own_(many, 'abuja.wuse');
	ok(/Eight houses/.test(refused(() => act(many, { type: 'buyHome', city: 'ph', week: f.week, listing: 0 }, c)) ?? ''), 'eight in all');
	// remote: the premium, today's rate, and the condition revealed on arrival (≤ 20 worse)
	const ab = freshAt(f.t, { phase: 'abroad', city: 'london', currency: 'GBP', housing: 'shared', status: 'worker', cash: N(20_000) });
	const rq = buyQuote(ab, f.l, f.t, SALT);
	const rl = act(ab, { type: 'buyHome', city: 'lagos', week: f.week, listing: f.i }, ctxAt(f.t));
	const rx = ab.props[0];
	const worse = Math.floor(roll({ betSalt: SALT }, `remote:${ab.id}:lagos:${f.week}:${f.i}`) * 21);
	ok(!!rx && ab.cash === N(20_000) - rq.totalLocal && rx.condition === f.l.cond - worse && worse <= 20, `remote buy: ${rq.totalLocal / 100} GBP, condition ${rx?.condition} (video ${f.l.cond})`);
	ok(/from London by video call.+The video said/.test(texts(rl)) && ab.letters?.[0]?.house?.how === 'remote', 'the remote line and card');
	houseInvariants(ab, 'remote buy, abroad');
	// sitting tenants come with the listing: half the units (at least 1), 70 % of market, 6 Saturdays, sitting
	const s = findListing('lagos', (l) => l.quirk === 'sittingTenant' && l.key === 'lagos.mushin');
	const sp = freshAt(s.t, { cash: N(30_000_000) });
	act(sp, { type: 'buyHome', city: 'lagos', week: s.week, listing: s.i }, ctxAt(s.t));
	const sx = sp.props[0];
	const st = tenantsOf(sx);
	ok(st.length === 4 && st.every((t) => t.sitting && t.rent === N(2_100) && t.ends === sp.rentDueAt + 5 * WEEK_MS) && !sx.units[0].tenant && sx.use === 'let', `sitting tenants: 4 of 8 rooms at ₦2,100 (got ${st.length})`);
	houseInvariants(sp, 'sitting tenants');
	// receipt only: cannot be sold until perfected
	const r2 = findListing('abuja', (l) => l.quirk === 'receiptOnly');
	const rp = freshAt(r2.t, { cash: N(30_000_000) });
	act(rp, { type: 'buyHome', city: 'abuja', week: r2.week, listing: r2.i }, ctxAt(r2.t));
	ok(rp.props[0].title === 'receipt' && /No buyer touches a receipt/.test(refused(() => act(rp, { type: 'sellHome', prop: rp.props[0].id }, ctxAt(r2.t + 5 * DAY))) ?? ''), '§2.8.3 receipt-only cannot be sold');
	ok(ctx_bumps(), 'metrics: buy, buyRemote');
}
function ctx_bumps() {
	const p = freshAt(monday(W1), { cash: N(30_000_000) });
	const c = ctxAt(monday(W1));
	act(p, { type: 'buyHome', city: 'lagos', week: W1, listing: 0 }, c);
	const ab = freshAt(monday(W1), { phase: 'abroad', city: 'toronto', currency: 'CAD', housing: 'basement', status: 'worker', cash: N(50_000) });
	const c2 = ctxAt(monday(W1));
	act(ab, { type: 'buyHome', city: 'abuja', week: W1, listing: 0 }, c2);
	return c.bumps?.includes('prop:buy') && c2.bumps?.includes('prop:buyRemote');
}

// ---------- buyMyRental (§2.3, §7.11) ----------
section = 'buyMyRental';
{
	const p = fresh({ cash: N(10_000_000) });
	act(p, { type: 'move', key: 'selfcon' }, ctxAt(T0));
	const lease = { ...p.leases.lagos! };
	const room = JSON.stringify(p.rooms.lagos);
	const pieces = JSON.stringify(p.pieces);
	const fq = familyQuote(p, T0 + HOUR, SALT)!;
	ok(fq.price === Math.round(valueOf({ key: 'lagos.yaba', city: 'lagos', condition: 85 }, T0 + HOUR, SALT) * 1.15) && fq.total === fq.price + Math.round(fq.price * 0.05) + Math.round(fq.price * 0.02), 'family price: value at condition 85 × 1.15, then the 7 %');
	const cash = p.cash;
	const logs = act(p, { type: 'buyMyRental' }, ctxAt(T0 + HOUR));
	const x = p.props[0];
	ok(!!x && x.key === 'lagos.yaba' && x.condition === 85 && x.title === 'deed' && x.use === 'self' && p.residence.lagos === x.id && !p.leases.lagos, 'your rental is now your house, and you live in it');
	ok(p.cash === cash - fq.totalLocal + Math.min(lease.paid, lease.caution + unusedWeeks(lease, p.rentDueAt) * lease.rent), 'the unused advance and the caution come back in full');
	ok(JSON.stringify(p.rooms.lagos) === room && JSON.stringify(p.pieces) === pieces && p.housing === 'selfcon', '§7.11 the room and its pieces are identical');
	ok(/sold you the self-con you rent, at "family price".+hand shook/.test(texts(logs)) && p.letters?.[0]?.house?.how === 'fromLandlord', 'the line and the Keys card (fromLandlord)');
	houseInvariants(p, 'after buyMyRental');
	const m = fresh({ cash: N(10_000_000) });
	act(m, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	act(m, { type: 'buyMyRental' }, ctxAt(T0 + HOUR));
	const mx = m.props[0];
	ok(mx.key === 'lagos.mushin' && tenantsOf(mx).length === 7 && !mx.units[0].tenant && tenantsOf(mx).every((t) => t.rent === N(3_000) && t.sitting), '§7.11 a compound gets 7 sitting tenants at market rent');
	houseInvariants(m, 'bought the compound');
	ok(/do not rent here/.test(refused(() => act(fresh(), { type: 'buyMyRental' }, ctxAt(T0))) ?? ''), 'no lease, nothing to buy');
	const owe = fresh({ cash: N(10_000_000) });
	act(owe, { type: 'move', key: 'selfcon' }, ctxAt(T0));
	owe.leases.lagos!.arrears = N(13_000);
	ok(/Clear ₦13,000 first/.test(refused(() => act(owe, { type: 'buyMyRental' }, ctxAt(T0))) ?? ''), 'arrears first');
}

// ---------- moveIn, finishes, sell (§2.4, §7.12, §3.2) ----------
section = 'owning';
{
	const p = fresh({ cash: N(10_000_000) });
	act(p, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	const x = own_(p, 'lagos.yaba', { use: 'vacant', room: { paint: 'skyBlue', feature: null, floor: p.rooms.lagos!.floor, owned: ['skyBlue'], flavourClean: false } });
	const logs = act(p, { type: 'moveIn', prop: x.id }, ctxAt(T0 + HOUR));
	ok(p.residence.lagos === x.id && x.use === 'self' && x.room === null && p.housing === 'selfcon' && !p.leases.lagos, 'moveIn: lease ended, you live in your own house');
	ok(p.rooms.lagos!.paint === 'skyBlue' && p.rooms.lagos!.housing === housingKey('lagos', 'selfcon'), '§7.12 the stored finishes come back');
	ok(/Moved into your own Self-con, Yaba\. No rent\. The finishes you left/.test(texts(logs)) && /Caution refund|unexpired|re-let/.test(texts(logs)), 'the line; the old lease ended with its refunds');
	houseInvariants(p, 'after moveIn');
	act(p, { type: 'move', key: 'miniflat' }, ctxAt(T0 + 2 * HOUR));
	ok(x.use === 'vacant' && x.room?.paint === 'skyBlue' && !p.residence.lagos, '§7.12 moving out stores the finishes');
	houseInvariants(p, 'moved out again');
	// refusals
	const c = ctxAt(T0 + 3 * HOUR);
	const ab = own_(p, 'abuja.wuse');
	ok(/is in Abuja\. Travel there first/.test(refused(() => act(p, { type: 'moveIn', prop: ab.id }, c)) ?? ''), 'moveIn: only here');
	x.use = 'mummy';
	ok(refused(() => act(p, { type: 'moveIn', prop: x.id }, c)) === 'Mummy lives there. Find your own house.', 'moveIn: not into Mummy\'s house');
	x.use = 'let';
	x.units[0].tenant = { id: p.nextTenantId++, type: 'corper', name: 'Tolu', look: 1, src: [W1, 0], rent: N(8_000), since: T0, paidUntil: SAT1, paid: 0, ends: SAT1 + 7 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
	ok(/Tolu's lease ends Sat .+ Serve notice or wait/.test(refused(() => act(p, { type: 'moveIn', prop: x.id }, c)) ?? ''), 'moveIn: not over a tenant');
	ok(/That is not yours/.test(refused(() => act(p, { type: 'moveIn', prop: 999 }, c)) ?? ''), 'property ids must be yours');
	// family: Uncle Dayo leaves, +10 pressure
	const q = fresh({ cash: N(1_000_000), pressure: 20 });
	const fx = own_(q, 'lagos.yaba', { use: 'family' });
	act(q, { type: 'moveIn', prop: fx.id }, ctxAt(T0));
	ok(q.pressure === 30 && fx.use === 'self', 'moveIn on Uncle Dayo: +10 pressure');
	// sell: the ink is wet for 3 days ÷ TS; then the quick sale; a residence moves you to rank 0 first
	const s = fresh({ cash: N(5_000_000) });
	const f = findListing('lagos', (l) => l.key === 'lagos.yaba' && l.quirk === 'standard');
	Object.assign(s, { lastTickAt: f.t, rentDueAt: nextRentDue(f.t) });
	act(s, { type: 'buyHome', city: 'lagos', week: f.week, listing: f.i }, ctxAt(f.t, 2000));
	const sx = s.props[0];
	act(s, { type: 'moveIn', prop: sx.id }, ctxAt(f.t + MIN, 2000));
	ok(/ink on the deed is still wet/.test(refused(() => act(s, { type: 'sellHome', prop: sx.id }, ctxAt(f.t + 100_000, 2000))) ?? ''), 'sell: not before 3 days ÷ TS (130 s at 2000)');
	const t2 = f.t + 140_000;
	const proceeds = quickSale(sx, t2, SALT, s.rentDueAt);
	const cash0 = s.cash;
	const sl = act(s, { type: 'sellHome', prop: sx.id }, ctxAt(t2, 2000));
	ok(s.cash === cash0 + proceeds && !s.props.length && !s.residence.lagos && s.housing === 'squat', `sold at the quick sale (₦${proceeds / 100}); you are on a friend's floor`);
	ok(/Sold Self-con, Yaba for .+ after the agent and the "omo onile release fee"\. −\d+ % since you bought/.test(texts(sl)), 'the sold line, with the loss since you bought');
	houseInvariants(s, 'sold your residence');
	// Mummy's house sold: "You have done what?"
	const mm = fresh({ cash: N(1_000_000), pressure: 10 });
	const mx = own_(mm, 'abuja.wuse', { use: 'mummy', boughtAt: T0 - 10 * DAY });
	act(mm, { type: 'sellHome', prop: mx.id }, ctxAt(T0));
	ok(mm.pressure === 50, 'selling with Mummy in it: +40 pressure');
}

// ---------- §7.10 the lifecycle with a house: list it while away, travel, fly, deport, return ----------
section = 'house lifecycle';
{
	const p = fresh({ cash: N(5_000_000) });
	const x = own_(p, 'lagos.yaba', { use: 'self', boughtAt: T0 - 10 * DAY });
	p.residence.lagos = x.id;
	p.housing = 'selfcon';
	syncHome(p, T0);
	p.rooms.lagos!.paint = 'skyBlue';
	p.rooms.lagos!.owned = ['skyBlue'];
	houseInvariants(p, 'living in Yaba');
	act(p, { type: 'travel', to: 'abuja', mode: 'bus' }, ctxAt(T0));
	ok(p.residence.lagos === x.id && x.use === 'self', 'travel: your house in Lagos stays your residence (locked up)');
	houseInvariants(p, 'in Abuja, house in Lagos');
	const ll = act(p, { type: 'listHome', prop: x.id, ask: 100, rules: [], manager: 'agent' }, ctxAt(T0 + HOUR));
	ok(!p.residence.lagos && x.use === 'let' && x.room?.paint === 'skyBlue' && /showing it bare/.test(texts(ll)), 'listHome while away: the residence ends, the finishes are stored, it is let bare');
	houseInvariants(p, 'listed while away');
	act(p, { type: 'travel', to: 'lagos', mode: 'bus' }, ctxAt(T0 + 2 * HOUR));
	ok(p.housing === 'squat' && p.rooms.lagos!.housing === housingKey('lagos', 'squat'), 'back in Lagos: a friend\'s floor (T6: the room is re-laid on arrival)');
	houseInvariants(p, 'back in Lagos, house let');
	act(p, { type: 'unlistHome', prop: x.id }, ctxAt(T0 + 3 * HOUR));
	act(p, { type: 'moveIn', prop: x.id }, ctxAt(T0 + 3 * HOUR));
	ok(p.rooms.lagos!.paint === 'skyBlue' && p.housing === 'selfcon', 'moving back in brings the paint back');
	houseInvariants(p, 'moved back in');
	// fly: the house stays, locked up; deport: home to your own house ("The goats did not move in")
	p.passport = 'ok';
	p.plan = { dest: 'uk', route: 'study', hasOffer: true, offerApps: 1, depositPaid: true, visa: 'granted', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0.9, inPool: false, nextDrawAt: null, draws: 0, ticket: true, interviewQ: null };
	const fl = act(p, { type: 'fly' }, ctxAt(T0 + 4 * HOUR));
	ok(p.phase === 'abroad' && p.residence.lagos === x.id && /locked up\. Mummy has the spare key/.test(texts(fl)), 'fly: the house stays yours, locked up');
	houseInvariants(p, 'abroad, house at home');
	const dl: LogLine[] = [];
	deportHome(p, T0 + 5 * HOUR, dl, 'Test.', 1);
	ok(p.housing === 'selfcon' && p.residence.lagos === x.id && /The goats did not move in/.test(texts(dl)), 'deported, but the house is yours');
	houseInvariants(p, 'deported home');
}

// ---------- titles, repairs, the sign, Mummy and family (§2.3, §2.4) ----------
section = 'house work';
{
	const p = fresh({ cash: N(10_000_000) });
	const x = own_(p, 'lagos.yaba', { title: 'receipt', condition: 60, boughtAt: T0 - 10 * DAY });
	const tq = titleQuote(x, T0, SALT)!;
	ok(tq.to === 'deed' && tq.cost === Math.round(valueOf(x, T0, SALT) * 0.05), 'receipt → deed: 5 % of value');
	const cash = p.cash;
	act(p, { type: 'perfectTitle', prop: x.id }, ctxAt(T0));
	ok(p.cash === cash - tq.cost && x.titleReadyAt === T0 + 2 * DAY && x.title === 'receipt', 'two days at the Deeds Office');
	ok(/already at the Deeds Office/.test(refused(() => act(p, { type: 'perfectTitle', prop: x.id }, ctxAt(T0 + HOUR))) ?? ''), 'one application at a time');
	ok(/No buyer touches a receipt/.test(refused(() => act(p, { type: 'sellHome', prop: x.id }, ctxAt(T0 + HOUR))) ?? ''), 'a receipt being perfected is still a receipt');
	const l = tick(p, ctxAt(T0 + 2 * DAY + MIN));
	ok(x.title === 'deed' && x.titleReadyAt === null && /Deed of Assignment registered/.test(texts(l)), 'the title lands at its time');
	const cq = titleQuote(x, T0 + 3 * DAY, SALT)!;
	ok(cq.to === 'cofo' && cq.cost === Math.round(valueOf(x, T0 + 3 * DAY, SALT) * 0.03), 'deed → C of O: 3 %');
	ok(titleQuote({ ...x, from: { week: W1, i: 0, quirk: 'newBuild' } }, T0 + 3 * DAY, SALT)!.cost === Math.round(valueOf(x, T0 + 3 * DAY, SALT) * 0.015), 'a new build halves the C of O fee');
	act(p, { type: 'perfectTitle', prop: x.id }, ctxAt(T0 + 3 * DAY));
	ok(/still at the Deeds Office/.test(refused(() => act(p, { type: 'sellHome', prop: x.id }, ctxAt(T0 + 3 * DAY + HOUR))) ?? ''), 'no sale while perfecting');
	const g = tick(p, ctxAt(T0 + 6 * DAY + MIN));
	ok(x.title === 'cofo' && /Governor's consent on .+GRANTED/.test(texts(g)), 'Governor\'s consent: GRANTED');
	ok(/Already a C of O/.test(refused(() => act(p, { type: 'perfectTitle', prop: x.id }, ctxAt(T0 + 7 * DAY))) ?? ''), 'nothing past a C of O');
	// repair: 0.16 % of full value a point; mood +10 for tenants; never profits on value alone
	const y = own_(p, 'abuja.wuse', { condition: 40, boughtAt: T0 - 10 * DAY });
	const rc = repairCost(y, T0, SALT);
	ok(rc === Math.round(valueOf({ ...y, condition: 100 }, T0, SALT) * 0.0016 * 60), 'repair cost = 60 points × 0.16 % of full value');
	const before = quickSale(y, T0, SALT, p.rentDueAt);
	const c0 = p.cash;
	act(p, { type: 'repairHome', prop: y.id }, ctxAt(T0));
	const gain = quickSale(y, T0, SALT, p.rentDueAt) - before;
	ok(y.condition === 100 && c0 - p.cash === rc && gain < rc, `§2.8.3 a repair never pays for itself on value (cost ₦${rc / 100}, sale +₦${gain / 100})`);
	ok(/Nothing to repair/.test(refused(() => act(p, { type: 'repairHome', prop: y.id }, ctxAt(T0))) ?? ''), 'nothing to repair at 100');
	// the sign: ₦5,000, once
	const c1 = p.cash;
	act(p, { type: 'paintSign', prop: y.id }, ctxAt(T0));
	ok(y.sign && c1 - p.cash === N(5_000) && /Already stencilled/.test(refused(() => act(p, { type: 'paintSign', prop: y.id }, ctxAt(T0))) ?? ''), 'THIS HOUSE IS NOT FOR SALE: ₦5,000, once');
	// Mummy and Uncle Dayo
	const m = fresh({ cash: N(1_000_000), pressure: 50 });
	const a = own_(m, 'lagos.yaba');
	const b = own_(m, 'abuja.wuse');
	const ml = act(m, { type: 'homeUse', prop: a.id, use: 'mummy' }, ctxAt(T0));
	ok(a.use === 'mummy' && housePressure(m) === 0.9 && m.letters?.[0]?.house?.how === 'mummy' && /I MOVED MY MOTHER INTO MY OWN HOUSE/.test(m.letters[0].line ?? '') && /Mummy moved into your Yaba self-con/.test(texts(ml)), 'Mummy moves in: ×0.9 pressure, the Keys card variant');
	ok(/Mummy already has a house/.test(refused(() => act(m, { type: 'homeUse', prop: b.id, use: 'mummy' }, ctxAt(T0))) ?? ''), 'one Mummy house');
	ok(!eventEligible(m, EVENTS.find((e) => e.key === 'landlord')!, { now: T0 }), 'the black-tax "landlord increased rent" ask can never fire again');
	act(m, { type: 'homeUse', prop: b.id, use: 'family' }, ctxAt(T0));
	ok(b.use === 'family' && m.pressure === 35, 'Uncle Dayo moves in: −15');
	act(m, { type: 'homeUse', prop: b.id, use: 'vacant' }, ctxAt(T0));
	ok(m.pressure === 55, 'sending him out: +20');
	act(m, { type: 'homeUse', prop: a.id, use: 'vacant' }, ctxAt(T0));
	ok(m.pressure === 95 && housePressure(m) === 1, 'sending Mummy out: +40 ("You have done what?")');
	const lettersBefore = m.letters!.length;
	act(m, { type: 'homeUse', prop: a.id, use: 'mummy' }, ctxAt(T0 + HOUR));
	ok(m.letters!.length === lettersBefore, 'the Mummy card is pushed once a life');
	const live = fresh({ cash: N(1_000_000) });
	const lx = own_(live, 'lagos.yaba', { use: 'self' });
	live.residence.lagos = lx.id;
	live.housing = 'selfcon';
	syncHome(live, T0);
	ok(/You live there/.test(refused(() => act(live, { type: 'homeUse', prop: lx.id, use: 'mummy' }, ctxAt(T0))) ?? ''), 'not your residence while you are here');
	houseInvariants(m, 'Mummy and Dayo');
	// §7 sim 8: a Mummy and Bayo stack never multiplies pressure below 0.8
	const stack = fresh();
	own_(stack, 'lagos.yaba', { use: 'mummy' });
	for (let i = 0; i < 6; i++) {
		const z = own_(stack, 'abuja.wuse', { use: 'let', manager: 'family' });
		z.units[0].tenant = { id: stack.nextTenantId++, type: 'corper', name: 'Ada', look: 1, src: [W1, 20 + i], rent: N(10_000), since: T0, paidUntil: SAT1, paid: 0, ends: SAT1 + 11 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
	}
	ok(housePressure(stack) >= 0.8 && Math.abs(housePressure(stack) - 0.9 * 0.95 * 0.95) < 1e-12, `Mummy ×0.9 and at most two Bayo lets ×0.95 each: ${housePressure(stack).toFixed(4)} ≥ 0.8`);
	// exploits review finding 6: an empty listing is no job for Uncle Bayo, so no perk
	const empty = fresh();
	for (let i = 0; i < 2; i++) own_(empty, 'abuja.wuse', { use: 'let', manager: 'family', listing: { since: T0, nextAt: T0 + DAY } });
	ok(housePressure(empty) === 1, `Uncle Bayo's perk needs a tenant: two empty Bayo listings give × ${housePressure(empty)}`);
}

// ---------- letting: listing, applicants (§2.5, §7.13) ----------
section = 'applicants';
{
	const TS = 2000;
	const p = fresh({ cash: N(5_000_000) });
	const x = own_(p, 'lagos.yaba', { boughtAt: T0 - 10 * DAY });
	ok(/Ask 85, 100, 115 or 130/.test(refused(() => act(p, { type: 'listHome', prop: x.id, ask: 90 as Ask, rules: [], manager: 'agent' }, ctxTs(T0, TS))) ?? ''), 'ask chips only');
	ok(/Up to 3 rules/.test(refused(() => act(p, { type: 'listHome', prop: x.id, ask: 100, rules: ['noPets', 'gate10', 'noNoise', 'greet'], manager: 'agent' }, ctxTs(T0, TS))) ?? ''), 'three rules at most');
	ok(/Up to 3 rules/.test(refused(() => act(p, { type: 'listHome', prop: x.id, ask: 100, rules: ['noTribe'], manager: 'agent' }, ctxTs(T0, TS))) ?? ''), 'only rules on the board');
	for (const ask of [85, 100, 115, 130] as Ask[]) {
		const gap = applicantGapMs({ ask, rules: [], manager: 'agent' });
		ok(gap === 12 * HOUR * PROPERTY.letting.askGap[ask], `gap at ${ask} % = 12 h × ${PROPERTY.letting.askGap[ask]}`);
	}
	ok(Math.abs(applicantGapMs({ ask: 100, rules: ['noPets', 'twoYears'], manager: 'family' }) - 12 * HOUR * 1.05 * 2 * 1.5) < 1, 'rules and Uncle Bayo stretch the gap');
	act(p, { type: 'listHome', prop: x.id, ask: 100, rules: [], manager: 'agent' }, ctxTs(T0, TS));
	ok(x.listing?.nextAt === Math.round(T0 + (12 * HOUR) / TS) && x.use === 'let', 'listed: the first applicant one gap ÷ TS away');
	const gap = (12 * HOUR) / TS;
	const tickAt = (q: PlayerState, t: number) => tick(q, ctxTs(t, TS));
	const twin = clone(p);
	tickAt(p, T0 + 4 * gap + 1);
	ok(x.applicants.length === 3, `at most 3 waiting (${x.applicants.length})`);
	ok(x.draw.k === 3, `arrivals pause while 3 wait (k ${x.draw.k})`);
	const seq = (q: PlayerState) => q.props[0].applicants.map((a) => `${a.seed}:${a.type}:${a.name}`);
	const first = seq(p);
	// unlist and relist: the sequence continues; the twin never unlisted: the same applicant for the same k
	act(p, { type: 'unlistHome', prop: x.id }, ctxTs(T0 + 4 * gap + 2, TS));
	ok(x.listing === null && x.applicants.length === 0 && x.use === 'vacant', 'unlisted: the applicants go, the house stands vacant');
	act(p, { type: 'listHome', prop: x.id, ask: 100, rules: [], manager: 'agent' }, ctxTs(T0 + 4 * gap + 3, TS));
	tickAt(p, T0 + 7 * gap + 10);
	tickAt(twin, T0 + 3 * gap + 1);
	const t3 = seq(twin);
	ok(JSON.stringify(t3) === JSON.stringify(first), 'the same draw for the same (week, k) on both paths');
	ok(p.props[0].applicants.every((a) => a.seed % SEED_K >= 3), `§7.13 relisting continues the sequence: k ${p.props[0].applicants.map((a) => a.seed % SEED_K).join(',')}`);
	act(twin, { type: 'passApplicant', prop: twin.props[0].id, seed: twin.props[0].applicants[0].seed }, ctxTs(T0 + 3 * gap + 2, TS));
	tickAt(twin, T0 + 4 * gap + 2);
	const k3 = twin.props[0].applicants.find((a) => a.seed % SEED_K === 3);
	const p3 = p.props[0].applicants.find((a) => a.seed % SEED_K === 3);
	ok(!!k3 && !!p3 && k3.type === p3.type && k3.name === p3.name, 'passing does not reroll: arrival k = 3 is the same person either way');
	// expiry: 48 h ÷ TS after arrival
	const old = p.props[0].applicants[0];
	tickAt(p, old.expires + 1);
	ok(!p.props[0].applicants.some((a) => a.seed === old.seed), 'an applicant goes 48 h ÷ TS after arriving');
	houseInvariants(p, 'after arrivals', TS);
	// a listing nobody looked at for a long time (or a dev-set nextAt=0): the unseen arrivals are skipped in one step and
	// still use up their k; whoever arrives within 48 h ÷ TS of now is there, the same whenever the tick lands that moment
	{
		const q = fresh({ cash: N(5_000_000) });
		const y = own_(q, 'lagos.yaba', { boughtAt: T0 - 10 * DAY });
		act(q, { type: 'listHome', prop: y.id, ask: 100, rules: [], manager: 'agent' }, ctxTs(T0, TS));
		y.listing!.nextAt = 0;
		const q2 = clone(q);
		const later = T0 + 3 * DAY;
		tickAt(q, later);
		tickAt(q2, later);
		const k0 = y.applicants.map((a) => a.seed);
		ok(y.applicants.length >= 1 && y.applicants.every((a) => a.expires > later && Math.floor(a.seed / SEED_K) === lagosWeek(later)), `an old listing gets this week's arrivals at once (${y.applicants.length}, k ${k0.map((s0) => s0 % SEED_K).join(',')})`);
		ok(JSON.stringify(k0) === JSON.stringify(q2.props[0].applicants.map((a) => a.seed)), 'the same skip, the same k, on both copies');
		const gapK = Math.floor((later - (12 * HOUR) / TS * 0 - weekStartOf(lagosWeek(later))) / ((12 * HOUR) / TS));
		ok(Math.abs((k0[0] % SEED_K) - (gapK - 4)) <= 2, `the skipped arrivals used up their k (first k ${k0[0] % SEED_K}, about ${gapK - 4})`);
	}
	// rules filter types: "No travelling people" turns techies and nurses away (no-shows that still use a k)
	const r = fresh({ cash: N(5_000_000) });
	const rx = own_(r, 'lagos.yaba', { boughtAt: T0 - 10 * DAY });
	act(r, { type: 'listHome', prop: rx.id, ask: 85, rules: ['noTravel'], manager: 'agent' }, ctxTs(T0, TS));
	let seen = 0, noShow = 0;
	for (let i = 1; i <= 60; i++) {
		const l = tickAt(r, T0 + i * DAY / TS * 2);
		noShow += (texts(l).match(/read your rules board and left/g) ?? []).length;
		for (const a of rx.applicants) seen += a.type === 'techie' || a.type === 'nurse' ? 1000 : 0;
		rx.applicants = [];
	}
	ok(seen === 0 && noShow > 0, `§7.13 no techie or nurse gets past "No travelling people" (${noShow} no-shows)`);
}

// ---------- tenants: accept, Saturdays, mood, renewals, notices (§2.5, §7.14) ----------
section = 'tenants';
{
	const TS = 2000;
	const setup = (rules: string[] = [], manager: Manager = 'agent', key = 'lagos.yaba') => {
		const p = fresh({ cash: N(5_000_000) });
		const x = own_(p, key, { boughtAt: T0 - 10 * DAY, condition: 90 });
		act(p, { type: 'listHome', prop: x.id, ask: 100, rules, manager }, ctxTs(T0, TS));
		tick(p, ctxTs(T0 + (40 * HOUR) / TS, TS));
		return { p, x };
	};
	const { p, x } = setup();
	const a = x.applicants[0];
	const rent = unitRent(p, x, a.type);
	ok(rent === Math.min(Math.floor((N(8_000) * 1.75) / N(100)) * N(100), Math.round((N(8_000) * 1 * (0.8 + 0.2 * 0.9) * finishMult(p, x) * TENANT_TYPES[a.type].rentMult) / N(100)) * N(100)), 'unit rent = market × ask × condition × finishes × type, to ₦100');
	const cash = p.cash;
	const logs = act(p, { type: 'pickTenant', prop: x.id, seed: a.seed }, ctxTs(T0 + (41 * HOUR) / TS, TS));
	const t = x.units[0].tenant!;
	const adv = rent * a.offerWeeks;
	ok(a.offerWeeks === 4 && t.paid === adv && t.paidUntil === p.rentDueAt + 4 * WEEK_MS && t.ends === p.rentDueAt + 11 * WEEK_MS && t.mood === 60, 'a self-con tenant: 4 weeks upfront, a 12-Saturday term, mood 60');
	ok(p.cash - cash === adv - Math.round(adv * 0.1), 'you get the advance less the agent\'s 10 % finder fee');
	ok(/moved into Self-con, Yaba\..+Advance ₦[\d,]+; agent ₦[\d,]+\. You are now somebody's landlord\. Behave\./.test(texts(logs)) && p.milestones.includes('landlord'), 'the accept line; milestone landlord');
	ok(x.applicants.length === 0, 'a full house sends the other applicants away');
	houseInvariants(p, 'after pickTenant', TS);
	// the Saturdays: covered, then rolled; the same week gives the same rolls whenever the tick lands
	const sats = (q: PlayerState, n: number, extra = MIN) => {
		const out: LogLine[] = [];
		for (let i = 0; i < n; i++) out.push(...tick(q, ctxTs(q.rentDueAt + extra, TS)));
		return out;
	};
	const c2 = clone(p);
	sats(p, 6);
	sats(c2, 6, 2 * DAY);
	ok(JSON.stringify(p.props[0].units[0].tenant) === JSON.stringify(c2.props[0].units[0].tenant) && p.cash === c2.cash, '§7.14 tenant rolls are identical however late in the week the tick lands');
	const tn = p.props[0].units[0].tenant;
	if (tn) ok(tn.mood !== 60, `mood moved with the Saturdays (${tn.mood})`);
	houseInvariants(p, 'six Saturdays let', TS);
	// mood formula, one Saturday: (cond − 60)/10 + finishStyle/25 − rules − (ask − 100)/5 − on site 3
	{
		const q = fresh({ cash: N(1_000_000) });
		const y = own_(q, 'lagos.yaba', { condition: 80, ask: 115, rules: ['gate10'], use: 'let' });
		y.units[0].tenant = { id: q.nextTenantId++, type: 'corper', name: 'Ada', look: 1, src: [W1, 9], rent: N(8_000), since: T0, paidUntil: SAT1 + 4 * WEEK_MS, paid: N(32_000), ends: SAT1 + 11 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
		const fs = finishStyle('lagos', 'selfcon', null);
		const cond = 80 - Math.max(0.3, 0.1 * 1.0);
		const expect = Math.round((60 + (cond - 60) / 10 + fs / 25 - 4 - 3) * 100) / 100;
		tick(q, ctxAt(SAT1 + MIN));
		ok(Math.abs(y.units[0].tenant!.mood - expect) < 0.011, `§7.14 the mood formula (${y.units[0].tenant!.mood} vs ${expect})`);
	}
	// renewals: roll('renew:pid:tid:ends') < mood/100 × (1 − rise/40); holding over without an offer; release
	{
		const mk = (rise: Rise | null, release = false, mood = 80) => {
			const q = fresh({ cash: N(1_000_000) });
			const y = own_(q, 'lagos.yaba', { use: 'let' });
			y.units[0].tenant = { id: q.nextTenantId++, type: 'corper', name: 'Ada', look: 1, src: [W1, 9], rent: N(9_000), since: T0, paidUntil: SAT1, paid: 0, ends: SAT1, arrears: 0, mood, notice: null, rise, ...(release ? { release: true as const } : {}), signals: [] };
			return { q, y };
		};
		const held = mk(null);
		tick(held.q, ctxAt(SAT1 + MIN));
		ok(!!held.y.units[0].tenant, 'no offer, no release: holding over, week to week');
		const rel = mk(null, true);
		const rl = tick(rel.q, ctxAt(SAT1 + MIN));
		ok(!rel.y.units[0].tenant && /left/.test(texts(rl)), 'released: they leave at the end of the term');
		let agree = 0, n = 0;
		for (const rise of [0, 5, 10, 20] as Rise[]) {
			const r = mk(rise);
			const tid = r.y.units[0].tenant!.id;
			const ends = r.y.units[0].tenant!.ends;
			tick(r.q, ctxAt(SAT1 + MIN));
			const moodAt = (() => {
				const cond = 90 - Math.max(0.3, 0.1);
				return Math.min(100, Math.round((80 + (cond - 60) / 10 + finishStyle('lagos', 'selfcon', null) / 25) * 100) / 100);
			})();
			const want = roll({ betSalt: SALT }, `renew:${r.q.id}:${tid}:${ends}`) < (moodAt / 100) * (1 - rise / 40);
			const got = !!r.y.units[0].tenant && r.y.units[0].tenant.ends > ends;
			n++;
			if (want === got) agree++;
			if (got) ok(r.y.units[0].tenant!.rent === Math.round((N(9_000) * (1 + rise / 100)) / N(100)) * N(100) && r.y.units[0].tenant!.paidUntil === SAT1 + WEEK_MS + 4 * WEEK_MS, `renewed at +${rise} %: a new advance from next Saturday`);
		}
		ok(agree === n, `§7.14 renewal odds follow the formula (${agree}/${n})`);
	}
	// notices: own use (7 days, the unused advance back at serving) and arrears (3 days, pay or go)
	{
		const q = fresh({ cash: N(1_000_000) });
		const y = own_(q, 'lagos.yaba', { use: 'let' });
		y.units[0].tenant = { id: q.nextTenantId++, type: 'corper', name: 'Ada', look: 1, src: [W1, 9], rent: N(9_000), since: T0, paidUntil: SAT1 + 3 * WEEK_MS, paid: N(36_000), ends: SAT1 + 11 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
		const c0 = q.cash;
		const nl = act(q, { type: 'tenant', prop: y.id, unit: 0, do: 'notice' }, ctxAt(T0));
		const tn2 = y.units[0].tenant!;
		ok(tn2.notice?.why === 'ownUse' && tn2.notice.until === T0 + 7 * DAY && c0 - q.cash === N(15_000) + 3 * N(9_000) && tn2.paidUntil === q.rentDueAt, '§7.14 own use: 7 days, the lawyer ₦15,000, the 3 unused weeks refunded at serving');
		ok(/You are now the one with the red biro/.test(texts(nl)), 'the red-biro line');
		ok(/already has your notice/.test(refused(() => act(q, { type: 'tenant', prop: y.id, unit: 0, do: 'notice' }, ctxAt(T0))) ?? ''), 'one notice at a time');
		tick(q, ctxAt(T0 + 7 * DAY + MIN));
		ok(!y.units[0].tenant && y.use === 'vacant', 'own use: they leave at the notice\'s end');
		// arrears: 3 days; pay everything and stay iff roll < 0.5 rel + mood/200
		let agree = 0;
		for (let i = 0; i < 12; i++) {
			const r = fresh({ cash: N(1_000_000) });
			const z = own_(r, 'lagos.yaba', { use: 'let' });
			z.units[0].tenant = { id: r.nextTenantId++, type: 'civilServant', name: 'Musa', look: 1, src: [W1, 10 + i], rent: N(9_000), since: T0, paidUntil: SAT1, paid: 0, ends: SAT1 + 11 * WEEK_MS, arrears: N(18_000), mood: 40, notice: null, rise: null, signals: [] };
			act(r, { type: 'tenant', prop: z.id, unit: 0, do: 'notice' }, ctxAt(T0));
			const tz = z.units[0].tenant!;
			const at = tz.notice!.at;
			const rel = Math.max(0.05, Math.min(1, TENANT_TYPES.civilServant.rel + (roll({ betSalt: SALT }, `rel:${r.id}:${z.id}:${W1}:${10 + i}`) - 0.5) * 0.16));
			const stays = roll({ betSalt: SALT }, `notice:${r.id}:${tz.id}:${at}`) < 0.5 * rel + 40 / 200;
			ok(tz.notice?.why === 'arrears' && tz.notice.until === T0 + 3 * DAY, 'arrears: 3 days');
			tick(r, ctxAt(T0 + 3 * DAY + MIN));
			if (stays === (!!z.units[0].tenant && z.units[0].tenant.arrears === 0)) agree++;
		}
		ok(agree === 12, `§7.14 notice outcomes follow the roll (${agree}/12)`);
	}
	// sitting tenants: no notice for two Saturdays
	{
		const q = fresh({ cash: N(10_000_000) });
		act(q, { type: 'move', key: 'facemeface' }, ctxAt(T0));
		act(q, { type: 'buyMyRental' }, ctxAt(T0 + HOUR));
		const y = q.props[0];
		ok(/"has an arrangement" with the old owner/.test(refused(() => act(q, { type: 'tenant', prop: y.id, unit: 1, do: 'notice' }, ctxAt(T0 + 2 * HOUR))) ?? ''), 'sitting tenants: no notice for two Saturdays');
		ok(refused(() => act(q, { type: 'tenant', prop: y.id, unit: 1, do: 'notice' }, ctxAt(SAT1 + WEEK_MS + HOUR))) === null, 'after the second Saturday the lawyer will serve it');
	}
	// remind once a day, forgive
	{
		const q = fresh({ cash: N(1_000_000) });
		const y = own_(q, 'lagos.yaba', { use: 'let' });
		y.units[0].tenant = { id: q.nextTenantId++, type: 'corper', name: 'Ada', look: 1, src: [W1, 9], rent: N(9_000), since: T0, paidUntil: SAT1, paid: 0, ends: SAT1 + 11 * WEEK_MS, arrears: N(9_000), mood: 60, notice: null, rise: null, signals: [] };
		act(q, { type: 'tenant', prop: y.id, unit: 0, do: 'remind' }, ctxAt(T0));
		ok(/today already/.test(refused(() => act(q, { type: 'tenant', prop: y.id, unit: 0, do: 'remind' }, ctxAt(T0 + HOUR))) ?? '') || y.units[0].tenant!.arrears === 0, 'remind: once a Lagos day');
		y.units[0].tenant!.arrears = N(9_000);
		const m0 = y.units[0].tenant!.mood;
		act(q, { type: 'tenant', prop: y.id, unit: 0, do: 'forgive' }, ctxAt(T0 + HOUR));
		ok(y.units[0].tenant!.arrears === 0 && y.units[0].tenant!.mood === Math.min(100, m0 + 15), 'forgive: arrears to 0, mood +15');
		ok(/owes nothing/.test(refused(() => act(q, { type: 'tenant', prop: y.id, unit: 0, do: 'forgive' }, ctxAt(T0 + HOUR))) ?? ''), 'nothing to forgive');
		act(q, { type: 'tenant', prop: y.id, unit: 0, do: 'renew', rise: 10 }, ctxAt(T0 + HOUR));
		ok(y.units[0].tenant!.rise === 10 && !y.units[0].tenant!.release, 'renew: sets the offer');
		act(q, { type: 'tenant', prop: y.id, unit: 0, do: 'release' }, ctxAt(T0 + HOUR));
		ok(y.units[0].tenant!.release === true && y.units[0].tenant!.rise === null, 'release: no renewal');
	}
	// uninhabitable: below 20 the tenants leave
	{
		const q = fresh({ cash: N(1_000_000) });
		const y = own_(q, 'lagos.yaba', { use: 'let', condition: 20 });
		y.units[0].tenant = { id: q.nextTenantId++, type: 'corper', name: 'Ada', look: 1, src: [W1, 9], rent: N(9_000), since: T0, paidUntil: SAT1, paid: 0, ends: SAT1 + 11 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
		const l = tick(q, ctxAt(SAT1 + MIN));
		ok(!y.units[0].tenant && /roof .+ finally came in/.test(texts(l)), 'below 20: the tenants leave');
	}
}

// ---------- managers and Uncle Bayo (§2.6, §7.15) ----------
section = 'Uncle Bayo';
{
	const mk = (manager: Manager, mummy = false) => {
		const p = fresh({ cash: N(5_000_000) });
		const x = own_(p, 'abuja.wuse', { use: 'let', manager, managerSince: T0 });
		if (mummy) own_(p, 'abuja.wuse', { use: 'mummy' });
		x.units[0].tenant = { id: p.nextTenantId++, type: 'corper', name: 'Ada', look: 1, src: [W1, 9], rent: N(10_000), since: T0, paidUntil: SAT1, paid: 0, ends: SAT1 + 20 * WEEK_MS, arrears: 0, mood: 90, notice: null, rise: null, signals: [] };
		return { p, x };
	};
	// the agent: 10 % of rent collected
	const ag = mk('agent');
	const c0 = ag.p.cash;
	const dues = Math.round(valueOf(ag.x, SAT1, SALT) * 0.0005);
	tick(ag.p, ctxAt(SAT1 + MIN));
	const collected = ag.x.ledger.find((l) => l.week === lagosWeek(SAT1))?.inn ?? 0;
	ok(collected === 0 || ag.p.cash - c0 === collected - Math.round(collected * 0.1) - dues, `the agent takes 10 % of rent collected (cash Δ ${(ag.p.cash - c0) / 100})`);
	// Uncle Bayo: hidden honesty in [0.2, 1], skim in [0, 0.5], halved with Mummy in the same city; a sink
	let inRange = true, halved = true;
	for (let i = 0; i < 40; i++) {
		const b = mk('family');
		b.x.id = 50 + i;
		b.p.residence = {};
		const h = bayoHonesty(b.p, b.x, { betSalt: SALT });
		if (!(h >= 0.2 && h <= 1) || b.p.cooldowns[`secret:bayo:${b.x.id}`] !== h) inRange = false;
		const m = mk('family', true);
		m.p.id = b.p.id;
		m.x.id = 50 + i;
		m.p.cooldowns[`secret:bayo:${m.x.id}`] = h;
		tick(b.p, ctxAt(SAT1 + MIN));
		tick(m.p, ctxAt(SAT1 + MIN));
		const W = lagosWeek(SAT1);
		const sk = b.p.cooldowns[`secret:skim:${b.x.id}:${W}`] ?? 0;
		const sm = m.p.cooldowns[`secret:skim:${m.x.id}:${W}`] ?? 0;
		const gross = (b.p.cooldowns[`secret:said:${b.x.id}:${W}`] ?? 0) + sk;
		if (gross > 0 && (sk / gross < 0 || sk / gross > 0.5)) inRange = false;
		if (gross > 0 && sk > 0 && Math.abs(sm - Math.round(gross * (sk / gross) * 0.5)) > 2) halved = false;
	}
	ok(inRange, '§7.15 honesty in [0.2, 1], kept as secret:bayo; the skim within [0, 0.5]');
	ok(halved, '§7.15 the skim is halved while Mummy lives in a house in the same city ("Mummy is watching")');
	// audits: the call, the lawyer, the visit; exact sums; weekly cooldowns; the reveal
	const b = mk('family');
	b.p.cooldowns[`secret:bayo:${b.x.id}`] = 0.2;
	for (let i = 0; i < 4; i++) {
		b.x.units[0].tenant!.paidUntil = 0;
		tick(b.p, ctxAt(SAT1 + i * WEEK_MS + MIN));
	}
	const now = SAT1 + 3 * WEEK_MS + HOUR;
	const books = bayoBooks(b.p, b.x, now);
	let skims = 0;
	for (let w = lagosWeek(now) - 3; w <= lagosWeek(now); w++) skims += b.p.cooldowns[`secret:skim:${b.x.id}:${w}`] ?? 0;
	let saids = 0;
	for (let w = lagosWeek(now) - 3; w <= lagosWeek(now); w++) saids += b.p.cooldowns[`secret:said:${b.x.id}:${w}`] ?? 0;
	ok(books.found === books.said + skims && books.said === saids, `audits reveal exact sums (said ₦${books.said / 100}, found ₦${books.found / 100})`);
	// exploits review finding 4: the ledger shows only what reached you; the skim cannot be read off it, but the lawyer can
	const sent = b.x.ledger.filter((l) => l.week > lagosWeek(now) - 4).reduce((a, l) => a + l.inn, 0);
	ok(sent < books.said && books.said - sent >= Math.round(books.said * 0.02 * 0.9), `the ledger shows what Uncle Bayo sent (₦${sent / 100}), after his "transport", not what he says came in (₦${books.said / 100})`);
	b.p.pendingEvent = null;
	const cash = b.p.cash;
	const al = act(b.p, { type: 'audit', prop: b.x.id, how: 'lawyer' }, ctxAt(now));
	ok(cash - b.p.cash === N(50_000) && b.p.letters?.[0]?.kind === 'bayo' && b.p.letters[0].bayo?.said === books.said && b.p.letters[0].bayo?.found === books.found, 'the lawyer: ₦50,000, the Bayo card with exact sums');
	ok(/UNCLE BAYO SAYS .+ THE LAWYER FOUND/.test(texts(al)) && (books.found === books.said || b.p.pendingEvent?.key === 'bayoReveal'), 'the reveal line; bayoReveal is on the phone');
	ok(/already audited Uncle Bayo by lawyer this week/.test(refused(() => act(b.p, { type: 'audit', prop: b.x.id, how: 'lawyer' }, ctxAt(now + HOUR))) ?? ''), 'once a week per method');
	ok(/A visit means a visit/.test(refused(() => act(b.p, { type: 'audit', prop: b.x.id, how: 'visit' }, ctxAt(now))) ?? ''), 'a visit needs you there (Abuja)');
	ok(/Audit Uncle Bayo/.test(refused(() => act(ag.p, { type: 'audit', prop: ag.x.id, how: 'call' }, ctxAt(now))) ?? ''), 'only Uncle Bayo is audited');
	const callCash = b.p.cash;
	act(b.p, { type: 'audit', prop: b.x.id, how: 'call' }, ctxAt(now));
	ok(callCash - b.p.cash === N(5_000), 'the call: ₦5,000');
	// the choice after the reveal
	if (b.p.pendingEvent?.key === 'bayoReveal') {
		const v0 = b.p.vibes;
		act(b.p, { type: 'resolveEvent', choice: 'keep' }, ctxAt(now + MIN));
		ok(b.p.vibes === Math.min(100, v0 + 2) && b.x.manager === 'family' && b.p.pendingEvent === null, 'keep: +2 vibes, he stays');
	}
	const f2 = mk('family');
	f2.p.pendingEvent = { key: 'bayoReveal', text: 'x', askNaira: 0, options: [{ key: 'fire', label: 'Fire him' }], at: T0, prop: f2.x.id };
	const pr = f2.p.pressure;
	const h2 = bayoHonesty(f2.p, f2.x, { betSalt: SALT });
	ok(/waiting by the phone about this house/.test(refused(() => act(f2.p, { type: 'setManager', prop: f2.x.id, manager: 'agent' }, ctxAt(T0))) ?? ''), 'exploits finding 4: no firing him through setManager while his reveal rings');
	act(f2.p, { type: 'resolveEvent', choice: 'fire' }, ctxAt(T0));
	ok(f2.x.manager === 'agent' && f2.p.pressure === Math.min(100, pr + 15) && f2.p.cooldowns[`secret:bayo:${f2.x.id}`] === h2, 'fire: +15 pressure, the agent takes over; he stays the same uncle (no new honesty)');
	// re-appointing him draws no new honesty, and taking the keys back through setManager costs what "Fire" costs
	act(f2.p, { type: 'setManager', prop: f2.x.id, manager: 'family' }, ctxAt(T0 + 8 * DAY));
	ok(bayoHonesty(f2.p, f2.x, { betSalt: SALT }) === h2, 'exploits finding 4: the same uncle when re-appointed (honesty keyed on player and house)');
	const fresh2 = mk('family');
	fresh2.p.cooldowns = {};
	const hA = bayoHonesty(fresh2.p, fresh2.x, { betSalt: SALT });
	delete fresh2.p.cooldowns[`secret:bayo:${fresh2.x.id}`];
	fresh2.x.managerSince = T0 + 99 * DAY;
	ok(bayoHonesty(fresh2.p, fresh2.x, { betSalt: SALT }) === hA, 'honesty does not depend on managerSince (no reroll by re-appointment)');
	const pr2 = f2.p.pressure;
	act(f2.p, { type: 'setManager', prop: f2.x.id, manager: 'agent' }, ctxAt(T0 + 16 * DAY));
	ok(f2.p.pressure === Math.min(100, pr2 + 15), `exploits finding 4: firing him through setManager costs +15 pressure too (${pr2} → ${f2.p.pressure})`);
	// manager changes: once a week ÷ TS
	const sm = mk('agent');
	act(sm.p, { type: 'setManager', prop: sm.x.id, manager: 'family' }, ctxAt(T0));
	ok(/changed managers this week/.test(refused(() => act(sm.p, { type: 'setManager', prop: sm.x.id, manager: 'agent' }, ctxAt(T0 + DAY))) ?? ''), 'a manager change once a week');
	ok(refused(() => act(sm.p, { type: 'setManager', prop: sm.x.id, manager: 'agent' }, ctxAt(T0 + 8 * DAY))) === null, '... and again a week later');
}

// ---------- events (§4.2, §4.3, §7.16) ----------
section = 'events';
{
	const ev = (k: string) => EVENTS.find((e) => e.key === k)!;
	ok(EVENTS.filter((e) => isHouseEvent(e) && e.weight > 0).length === 14 && ev('bayoReveal').weight === 0, '14 house events are rolled; bayoReveal is generated only');
	const r = fresh({ cash: N(100_000) });
	act(r, { type: 'move', key: 'selfcon' }, ctxAt(T0));
	const c = { now: T0, betSalt: SALT };
	const ll = r.leases.lagos!.landlord;
	ok(eventEligible(r, ev('borehole'), c) && eventEligible(r, ev('gateTen'), c) === ['alhaji', 'pastorLL', 'colonel'].includes(ll), `renter events need a lease here, and the landlord they name (${ll})`);
	ok(eventEligible(r, ev('rentReview'), c), 'rentReview: rank ≥ 2');
	const r1 = fresh({ cash: N(100_000) });
	act(r1, { type: 'move', key: 'facemeface' }, ctxAt(T0));
	ok(!eventEligible(r1, ev('rentReview'), c), '... not a face-me room');
	ok(!eventEligible(fresh(), ev('borehole'), c) && !eventEligible(fresh(), ev('omoOnileHouse'), c), 'no lease, no house: no house events');
	const o = fresh({ cash: N(5_000_000) });
	const x = own_(o, 'lagos.yaba', { title: 'receipt' });
	ok(eventEligible(o, ev('omoOnileHouse'), c) && eventWeight(o, ev('omoOnileHouse')) === 4.5, 'omo onile: ×3 with a receipt');
	x.title = 'cofo';
	ok(!eventEligible(o, ev('omoOnileHouse'), c) && !eventEligible(o, ev('notForSale'), c), 'a C of O ends omo onile and the fake listings');
	x.title = 'deed';
	x.sign = true;
	ok(!eventEligible(o, ev('notForSale'), c) && eventEligible(o, ev('omoOnileHouse'), c), 'THIS HOUSE IS NOT FOR SALE ends the fake listings');
	ok(eventEligible(o, ev('familySquat'), c) && !eventEligible(o, ev('tenantChurch'), c), 'a vacant house; no tenant yet');
	// the weekly cap
	const tgt = pickEventTarget(o, ev('familySquat'), 0.3, { ...c, timeScale: 1 });
	ok(tgt?.prop === x.id && fillEvent(ev('familySquat').text, tgt.vars).includes('your empty Yaba house') && o.cooldowns.propEventAt === T0 + 7 * DAY, 'the target, its area, and the weekly cap starts');
	ok(!eventEligible(o, ev('omoOnileHouse'), c) && eventEligible(o, ev('omoOnileHouse'), { ...c, now: T0 + 7 * DAY }), 'one house event a week');
	// the share: house events at most a quarter of the pool (statistically, over many rolls)
	{
		const q = fresh({ cash: N(50_000_000) });
		act(q, { type: 'move', key: 'selfcon' }, ctxAt(T0));
		for (const k of ['lagos.yaba', 'abuja.wuse', 'ph.dline']) {
			const y = own_(q, k, { use: 'let', manager: 'family', condition: 50, title: 'receipt' });
			y.units[0].tenant = { id: q.nextTenantId++, type: 'banker', name: 'Ada', look: 1, src: [W1, 9], rent: N(9_000), since: T0, paidUntil: SAT1 + 9 * WEEK_MS, paid: 0, ends: SAT1 + 11 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
		}
		let s = 7;
		const rng = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
		let house = 0, all = 0;
		for (let i = 0; i < 4000; i++) {
			const z = clone(q);
			z.lastTickAt = T0;
			const l = tick(z, { now: T0 + 24 * HOUR, rng, timeScale: 1, betSalt: SALT, bumps: [] });
			if (z.pendingEvent) {
				all++;
				if (isHouseEvent(ev(z.pendingEvent.key))) house++;
			}
			void l;
		}
		ok(all > 1000 && house / all <= 0.25 + 0.03, `house events ≤ 25 % of what rings (${((100 * house) / Math.max(1, all)).toFixed(1)} % of ${all})`);
	}
	// effects
	{
		const q = fresh({ cash: N(1_000_000) });
		act(q, { type: 'move', key: 'selfcon' }, ctxAt(T0));
		const lease = q.leases.lagos!;
		q.pendingEvent = { key: 'rentReview', text: 'x', askNaira: 0, options: [], at: T0 };
		act(q, { type: 'resolveEvent', choice: 'accept' }, ctxAt(T0));
		ok(lease.rent === N(10_000), 'rentReview accept: +25 %, to ₦100');
		q.pendingEvent = { key: 'buildingSold', text: 'x', askNaira: 0, options: [], at: T0 };
		const before = q.cash;
		act(q, { type: 'resolveEvent', choice: 'pack' }, ctxAt(T0));
		ok(lease.notice?.why === 'sale' && lease.notice.until === T0 + 7 * DAY, 'buildingSold: a sale notice, seven days');
		tick(q, ctxAt(T0 + 7 * DAY + MIN));
		ok(!q.leases.lagos && q.housing === 'squat' && q.cash > before, 'at the end of a sale notice the lease ends with full refunds');
		houseInvariants(q, 'after buildingSold');
	}
	{
		const q = fresh({ cash: N(1_000_000), pressure: 50 });
		const y = own_(q, 'abuja.wuse');
		q.pendingEvent = { key: 'familySquat', text: 'x', askNaira: 0, options: [], at: T0, prop: y.id };
		act(q, { type: 'resolveEvent', choice: 'stay' }, ctxAt(T0));
		ok(y.use === 'family' && q.pressure === 35, 'familySquat stay: Uncle Dayo moves in, −15');
		const z = own_(q, 'lagos.yaba');
		q.pendingEvent = { key: 'omoOnileHouse', text: 'x', askNaira: 0, options: [], at: T0, prop: z.id };
		const c1 = q.cash;
		act(q, { type: 'resolveEvent', choice: 'settle' }, ctxAt(T0));
		ok(c1 - q.cash === Math.round(valueOf(z, T0, SALT) * 0.02), 'omo onile settle: 2 % of the value');
		q.pendingEvent = { key: 'notForSale', text: 'x', askNaira: 0, options: [], at: T0, prop: z.id };
		act(q, { type: 'resolveEvent', choice: 'paint' }, ctxAt(T0));
		ok(z.sign, 'notForSale paint: the sign');
		q.pendingEvent = { key: 'omoOnileHouse', text: 'x', askNaira: 0, options: [], at: T0, prop: z.id };
		act(q, { type: 'resolveEvent', choice: 'perfect' }, ctxAt(T0));
		ok(z.titleReadyAt === T0 + 3 * DAY, 'omo onile perfect: the C of O application starts');
		const ab = freshAt(T0, { phase: 'abroad', city: 'london', currency: 'GBP', housing: 'shared', status: 'worker', cash: N(5_000) });
		const m = own_(ab, 'lagos.yaba');
		ab.pendingEvent = { key: 'mummyMoveIn', text: 'x', askNaira: 0, options: [], at: T0, prop: m.id };
		act(ab, { type: 'resolveEvent', choice: 'move' }, ctxAt(T0));
		ok(m.use === 'mummy' && housePressure(ab) === 0.9, 'mummyMoveIn: Mummy moves in');
		const ab2 = freshAt(T0, { phase: 'abroad', city: 'london', currency: 'GBP', housing: 'shared', status: 'worker', cash: N(5_000) });
		const m2 = own_(ab2, 'lagos.yaba');
		ab2.pendingEvent = { key: 'mummyMoveIn', text: 'x', askNaira: 0, options: [], at: T0, prop: m2.id };
		const sent = ab2.sentHomeNaira;
		act(ab2, { type: 'resolveEvent', choice: 'send' }, ctxAt(T0));
		ok(ab2.sentHomeNaira === sent + 300_000, 'mummyMoveIn send: ₦300,000 counts as sent home (the Generous board)');
	}
	{
		const q = fresh({ cash: N(1_000_000) });
		const y = own_(q, 'lagos.mushin', { use: 'let' });
		y.units[3].tenant = { id: q.nextTenantId++, type: 'trader', name: 'Femi', look: 1, src: [W1, 9], rent: N(3_000), since: T0, paidUntil: SAT1, paid: 0, ends: SAT1 + 7 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
		q.pendingEvent = { key: 'tenantCousin', text: 'x', askNaira: 0, options: [], at: T0, prop: y.id, unit: 3 };
		act(q, { type: 'resolveEvent', choice: 'perHead' }, ctxAt(T0));
		ok(y.units[3].tenant!.rent === N(3_500) && y.units[3].tenant!.mood === 50, 'tenantCousin per head: rent ×1.15 to ₦100, mood −10');
		ok(eventEligible(q, ev('nepaSplit'), { now: T0 + 8 * DAY, betSalt: SALT }), 'nepaSplit: a compound with tenants, no meters');
		q.pendingEvent = { key: 'nepaSplit', text: 'x', askNaira: 0, options: [], at: T0, prop: y.id };
		act(q, { type: 'resolveEvent', choice: 'meters' }, ctxAt(T0));
		ok(y.meters && !eventEligible(q, ev('nepaSplit'), { now: T0 + 8 * DAY, betSalt: SALT }), 'prepaid meters end the estimated bill');
		q.pendingEvent = { key: 'tenantChurch', text: 'x', askNaira: 0, options: [], at: T0, prop: y.id, unit: 3 };
		act(q, { type: 'resolveEvent', choice: 'notice' }, ctxAt(T0));
		ok(!!y.units[3].tenant?.notice, 'tenantChurch notice: your quit notice is served');
	}
	{
		const q = fresh({ cash: N(1_000_000) });
		const y = own_(q, 'abuja.wuse', { use: 'let', manager: 'family', condition: 50 });
		y.units[0].tenant = { id: q.nextTenantId++, type: 'corper', name: 'Ada', look: 1, src: [W1, 9], rent: N(10_000), since: T0, paidUntil: SAT1, paid: 0, ends: SAT1 + 7 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
		q.cooldowns[`secret:bayo:${y.id}`] = 0.3;
		ok(eventEligible(q, ev('bayoCamry'), { now: T0, betSalt: SALT }) && eventEligible(q, ev('bayoRoof'), { now: T0, betSalt: SALT }), 'Bayo events: h < 0.6 (Camry), condition < 70 (roof)');
		const tg = pickEventTarget(q, ev('bayoRoof'), 0, { now: T0, betSalt: SALT, timeScale: 1 })!;
		const ratio = tg.amount! / (repairCost(y, T0, SALT) * (2 - 0.3));
		ok(ratio >= 0.88 && ratio <= 1.12 && tg.amount! % N(1_000) === 0, `bayoRoof: he asks for the true repair × (2 − h), ±10 % secret, to ₦1,000 (×${ratio.toFixed(3)})`);
		q.pendingEvent = { key: 'bayoRoof', text: 'x', askNaira: 0, options: [], at: T0, prop: y.id, amount: tg.amount };
		const c1 = q.cash;
		const l = act(q, { type: 'resolveEvent', choice: 'send' }, ctxAt(T0));
		ok(c1 - q.cash === tg.amount && Math.abs(y.condition - (50 + 50 * 0.3)) < 0.01 && /same goat/.test(texts(l)), 'bayoRoof send: you pay it all, he fixes h of it, and the goat');
		q.cooldowns[`secret:bayo:${y.id}`] = 0.9;
		ok(!eventEligible(q, ev('bayoCamry'), { now: T0 + 8 * DAY, betSalt: SALT }), 'an honest uncle buys no Camry');
	}
}

// ---------- the visa part (§3.4, §7.17) ----------
section = 'visa';
{
	const p = fresh({ cash: N(5_000_000) });
	const x = own_(p, 'lagos.yaba', { boughtAt: T0 });
	ok(houseVisaPart(p, T0 + 6 * DAY) === null, 'not before 7 days');
	ok(houseVisaPart(p, T0 + 7 * DAY)?.delta === 3 && houseVisaPart(p, T0 + 7 * DAY)?.label === 'A house in your name', '+3 for a deed held 7 days');
	ok(houseVisaPart(p, T0 + (7 * DAY) / 2000 + 1, 2000)?.delta === 3, '7 days ÷ TIME_SCALE');
	x.title = 'cofo';
	ok(houseVisaPart(p, T0 + 7 * DAY)?.delta === 5 && /C of O/.test(houseVisaPart(p, T0 + 7 * DAY)!.label), '+5 with a C of O');
	x.title = 'receipt';
	ok(houseVisaPart(p, T0 + 30 * DAY) === null, 'a receipt is not a house in your name');
	x.title = 'deed';
	const plan = { dest: 'uk' as const, route: 'study' as const, hasOffer: true, offerApps: 1, depositPaid: true, visa: 'none' as const, visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0, inPool: false, nextDrawAt: null, draws: 0, ticket: false, interviewQ: null };
	const odds = visaOdds(p, plan, T0 + 8 * DAY);
	ok(odds.parts.some((pt) => pt.key === 'house' && pt.delta === 3), 'visaOdds shows "A house in your name"');
	ok(grantNote([{ key: 'house', label: 'A house in your name', delta: 3 }]) === 'Strong point: a house in your name. Landlords always come back for rent.', 'the officer\'s note');
	const snap = { ...snapFromState(p, plan, T0), houses: 1 };
	const reasons = refusalReasons(p, plan, snap, T0);
	ok(![reasons.primary, ...reasons.extra].some((r) => r.key === 'weakTies'), 'weak ties is never the reason when a house is in your name');
}

// ---------- §2.7 / §2.8 balance and anti-farm ----------
section = 'balance';
{
	// 2. a short round trip never profits: news off, every quirk, every start over 104 weeks, holds from 3 days to 2 weeks
	let worst = 0, n = 0, loss = true;
	const quirks = Object.keys(QUIRKS);
	for (let d = 0; d < 104 * 7; d++) {
		const t0 = FX_EPOCH + d * DAY + 10 * HOUR;
		for (const quirk of quirks) {
			for (const key of ['lagos.yaba', 'abuja.maitama', 'ph.dline']) {
				const q = QUIRKS[quirk];
				const cond = q.cond[1];
				const price = Math.round(PROPERTIES[key].base * hpi(PROPERTIES[key].city, t0) * (0.85 + (0.15 * cond) / 100) * (1 + q.adj));
				const cost = price + Math.round(price * 0.05) + Math.round(price * 0.02);
				for (let h = 3; h <= 14; h++) {
					const t1 = t0 + h * DAY;
					const sale = Math.round(Math.round(PROPERTIES[key].base * hpi(PROPERTIES[key].city, t1) * (0.85 + (0.15 * cond) / 100)) * 0.95);
					n++;
					worst = Math.max(worst, sale / cost);
					if (sale >= cost) loss = false;
				}
			}
		}
	}
	ok(loss, `§2.8.2 every short round trip loses (${n} trips; best sale/cost ${worst.toFixed(4)})`);
	// ... and through the engine, with a salt: buy, hold the minimum, sell
	{
		let all = true;
		for (const quirk of ['standard', 'distress', 'newBuild', 'sittingTenant', 'needsWork']) {
			const f = findListing('lagos', (l) => l.quirk === quirk);
			const p = freshAt(f.t, { cash: N(30_000_000) });
			const c0 = p.cash;
			act(p, { type: 'buyHome', city: 'lagos', week: f.week, listing: f.i }, ctxTs(f.t, 2000));
			act(p, { type: 'sellHome', prop: p.props[0].id }, ctxTs(f.t + 140_000, 2000));
			if (!(p.cash < c0)) all = false;
		}
		ok(all, 'buy then sell at the minimum hold: cash goes down for every quirk');
	}
	// 3. repair then sell loses; perfect then sell loses
	{
		const p = fresh({ cash: N(30_000_000) });
		const x = own_(p, 'lagos.lekki', { condition: 40, boughtAt: T0 - 10 * DAY });
		const c0 = p.cash + quickSale(x, T0, SALT, p.rentDueAt);
		act(p, { type: 'repairHome', prop: x.id }, ctxAt(T0));
		act(p, { type: 'sellHome', prop: x.id }, ctxAt(T0));
		ok(p.cash < c0, '§7 sim 2: repair then sell loses');
		const q = fresh({ cash: N(30_000_000) });
		const y = own_(q, 'lagos.yaba', { title: 'receipt', boughtAt: T0 - 10 * DAY });
		const v0 = q.cash + quickSale(y, T0, SALT, q.rentDueAt);
		act(q, { type: 'perfectTitle', prop: y.id }, ctxAt(T0));
		tick(q, ctxAt(T0 + 2 * DAY + MIN));
		act(q, { type: 'sellHome', prop: y.id }, ctxAt(T0 + 2 * DAY + MIN));
		ok(q.cash < v0, `§7 sim 2: perfect then sell loses: the 5 % fee buys no value (${(q.cash - v0) / 100})`);
	}
	// 4. advance then sell: the proceeds fall by the unused prepaid; advance then own-use notice: net ≤ −finder fee
	{
		const p = fresh({ cash: N(5_000_000) });
		const x = own_(p, 'lagos.yaba', { boughtAt: T0 - 10 * DAY, condition: 90 });
		act(p, { type: 'listHome', prop: x.id, ask: 130, rules: ['twoYears'], manager: 'agent' }, ctxTs(T0, 2000));
		// at 130 % with two years upfront the gap (60 h ÷ TS) is longer than an applicant waits (48 h ÷ TS): tick in between
		tick(p, ctxTs(T0 + 150_000, 2000));
		const a = x.applicants[0];
		const qs0 = quickSale(x, T0 + 150_000, SALT, p.rentDueAt);
		const c0 = p.cash;
		act(p, { type: 'pickTenant', prop: x.id, seed: a.seed }, ctxTs(T0 + 150_000, 2000));
		const t = x.units[0].tenant!;
		const adv = t.paid;
		const fee = Math.round(adv * 0.1);
		ok(qs0 - quickSale(x, T0 + 150_000, SALT, p.rentDueAt) === tenantUnused(t, p.rentDueAt) && tenantUnused(t, p.rentDueAt) === adv, '§7 sim 3: the quick sale falls by the whole unused advance');
		ok(p.cash - c0 + quickSale(x, T0 + 150_000, SALT, p.rentDueAt) - qs0 === -fee, '"take the advance, then sell" nets −finder fee');
		act(p, { type: 'tenant', prop: x.id, unit: 0, do: 'notice' }, ctxTs(T0 + 150_001, 2000));
		ok(p.cash - c0 <= -fee - N(15_000), `§7 sim 3: advance then own-use notice: net ≤ −finder fee − the lawyer (${(p.cash - c0) / 100})`);
	}
	// 5. tenant rent ≤ market × 1.75 whatever the chips, condition and finishes
	{
		const p = fresh();
		let max = 0, okCap = true;
		for (const key of Object.keys(PROPERTIES)) {
			const x = own_(p, key, { condition: 100, ask: 130, room: { paint: 'skyBlue', feature: null, floor: 'tile', owned: [], flavourClean: true } });
			for (const type of Object.keys(TENANT_TYPES)) {
				const r = unitRent(p, x, type);
				max = Math.max(max, r / marketRent(x));
				if (r > marketRent(x) * 1.75) okCap = false;
			}
			p.props = [];
		}
		ok(okCap, `§2.8.1 tenant rent ≤ market × 1.75 (highest ${max.toFixed(3)} × market)`);
	}
	// the NPC tenant's expected net (≈ 0.73-0.79 of market): a colluding pair at 70 % (§3.6) is strictly worse
	{
		let market = 0, net = 0;
		for (let i = 0; i < 24; i++) {
			const p = fresh({ cash: N(5_000_000), id: 900 + i });
			const x = own_(p, 'lagos.yaba', { condition: 90, boughtAt: T0 - 10 * DAY });
			act(p, { type: 'listHome', prop: x.id, ask: 100, rules: [], manager: 'agent' }, ctxTs(T0, 2000));
			for (let w = 0; w < 26; w++) {
				const due = p.rentDueAt;
				// estate dues are the owner's whether or not the house is let: count only what tenants paid in, net of the agent
				const dues = Math.round(valueOf(x, due, SALT) * 0.0005);
				const c0 = p.cash;
				tick(p, ctxTs(due + MIN, 2000));
				const a = x.applicants[0];
				if (a && !x.units[0].tenant) act(p, { type: 'pickTenant', prop: x.id, seed: a.seed }, ctxTs(due + MIN, 2000));
				net += p.cash - c0 + dues;
				market += marketRent(x);
				x.condition = 90;
			}
		}
		const share = net / market;
		ok(share > PLAYER_TENANT_SHARE && share < 1, `§3.6 an NPC tenant nets ${share.toFixed(3)} of market through the agent > ${PLAYER_TENANT_SHARE}: collusion is strictly worse`);
	}
	// no infinite money: any sequence of house actions inside one Lagos day (the index frozen) never raises cash + savings + Σ mark
	{
		let s = 11;
		const rng = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
		const TS = 2000;
		let worstGain = -Infinity, fine = true, steps = 0, firstBad = '';
		for (let run = 0; run < 30; run++) {
			const day0 = tDay(monday(W1 + run)) + 2 * HOUR;
			const p = freshAt(day0, { cash: N(40_000_000), id: 2000 + run });
			// net worth leaves out rent paid ahead: count from before the first lease, so its refunds are not "income"
			const start = nw(p, day0);
			act(p, { type: 'move', key: 'selfcon' }, ctxTs(day0, TS));
			let t = day0;
			for (let i = 0; i < 160; i++) {
				t += Math.floor(rng() * 40_000);
				if (lagosDay(t) !== lagosDay(day0)) break;
				const c = ctxTs(t, TS, rng);
				tick(p, c);
				const x = p.props[Math.floor(rng() * Math.max(1, p.props.length))];
				const pickA = x?.applicants?.[0];
				const tenantUnit = x ? x.units.findIndex((u) => !!u.tenant) : -1;
				const choices: Action[] = [
					{ type: 'buyHome', city: NG_CITIES[Math.floor(rng() * 3)], week: lagosWeek(t), listing: Math.floor(rng() * 5) },
					{ type: 'buyMyRental' },
					{ type: 'move', key: rng() < 0.5 ? 'selfcon' : 'facemeface' },
					...(x ? ([
						{ type: 'sellHome', prop: x.id },
						{ type: 'moveIn', prop: x.id },
						{ type: 'listHome', prop: x.id, ask: ([85, 100, 115, 130] as Ask[])[Math.floor(rng() * 4)], rules: rng() < 0.5 ? [] : ['twoYears'], manager: rng() < 0.5 ? 'agent' : 'family' },
						{ type: 'unlistHome', prop: x.id },
						{ type: 'repairHome', prop: x.id },
						{ type: 'perfectTitle', prop: x.id },
						{ type: 'paintSign', prop: x.id },
						{ type: 'homeUse', prop: x.id, use: (['vacant', 'family', 'mummy'] as const)[Math.floor(rng() * 3)] },
						{ type: 'setManager', prop: x.id, manager: rng() < 0.5 ? 'agent' : 'family' },
						...(pickA ? [{ type: 'pickTenant', prop: x.id, seed: pickA.seed } as Action, { type: 'passApplicant', prop: x.id, seed: pickA.seed } as Action] : []),
						...(tenantUnit >= 0 ? (['notice', 'forgive', 'remind', 'renew', 'release'] as const).map((d) => ({ type: 'tenant', prop: x.id, unit: tenantUnit, do: d, rise: 10 }) as Action) : []),
						{ type: 'audit', prop: x.id, how: 'call' }
					] as Action[]) : [])
				];
				const a = choices[Math.floor(rng() * choices.length)];
				const was = nw(p, t);
				let said = '';
				try {
					said = texts(act(p, a, c));
					steps++;
				} catch (e) {
					if (!(e instanceof GameError)) throw e;
				}
				const gain = nw(p, t) - start;
				worstGain = Math.max(worstGain, gain);
				if (gain > 0 && fine) {
					fine = false;
					firstBad = `${JSON.stringify(a)} Δ ₦${(nw(p, t) - was) / 100}: ${said.slice(0, 300)}`;
				}
				houseInvariants(p, `fuzz run ${run} step ${i} (${a.type})`, TS);
			}
		}
		ok(fine, `no infinite money: ${steps} random house actions inside a Lagos day never raised cash + savings + Σ mark (best Δ ₦${worstGain / 100})${firstBad ? `; first: ${firstBad}` : ''}`);
	}
}

// ---------- the phase 0-1 review fixes (exploits, culture, UX; .qa/property/*) ----------
section = 'review fixes';
{
	// exploits finding 1: an abroad lease cycled over the weekend (notice on Friday night, the same flat again on Saturday
	// morning) paid half rent, because unused weeks come back in full abroad. The days till Saturday are now charged pro rata
	// to anyone who gave up a lease in that city within LEASE.resignMs: cycling costs more than staying, every cadence
	const abroad = (status: 'worker' | 'student') => {
		const p = { id: nextId++, ...newPlayer(1, 'rules', 'hustler', SAT1 - 3 * DAY, 'lagos', 'uk') } as PlayerState;
		tick(p, ctxAt(SAT1 - HOUR));
		Object.assign(p, { phase: 'abroad', city: 'london', homeCity: 'lagos', currency: 'GBP', housing: 'couch', status, cash: N(20_000), savings: 0, loan: null, landedAt: SAT1 - DAY, japaAt: SAT1 - DAY, rooms: {}, leases: {}, vibes: 80, pressure: 0, rentDueAt: nextRentDue(SAT1) });
		tick(p, ctxAt(SAT1));
		return p;
	};
	for (const status of ['worker', 'student'] as const)
		for (const every of [1, 2, 3]) {
			const stay = abroad(status);
			const cyc = clone(stay);
			const start = stay.cash;
			const S = SAT1 + HOUR;
			const WEEKS = 6;
			act(stay, { type: 'move', key: 'studio' }, ctxAt(S));
			act(cyc, { type: 'move', key: 'studio' }, ctxAt(S));
			for (let w = 0; w < WEEKS; w++) {
				const fri = S + w * WEEK_MS + 6 * DAY + 10 * HOUR;
				const sat = S + (w + 1) * WEEK_MS;
				tick(stay, ctxAt(fri));
				tick(stay, ctxAt(sat));
				tick(cyc, ctxAt(fri));
				const cycle = (w + 1) % every === 0;
				if (cycle) act(cyc, { type: 'endLease', city: 'london' }, ctxAt(fri));
				tick(cyc, ctxAt(sat));
				if (cycle) act(cyc, { type: 'move', key: 'studio' }, ctxAt(sat + MIN));
			}
			const end = S + WEEKS * WEEK_MS + 6 * DAY + 10 * HOUR;
			for (const q of [stay, cyc]) {
				tick(q, ctxAt(end));
				act(q, { type: 'endLease', city: 'london' }, ctxAt(end));
			}
			ok(start - cyc.cash > start - stay.cash, `exploits finding 1: ${status}, a new studio lease every ${every} week${every > 1 ? 's' : ''} costs more than staying (£${(start - cyc.cash) / 100} vs £${(start - stay.cash) / 100} over ${WEEKS + 1} weeks)`);
		}
	{
		const p = abroad('worker');
		const q0 = leaseQuote(p, 'london', 'studio', undefined, SAT1 + HOUR);
		ok(q0.prorata === 0 && q0.paidUntil === p.rentDueAt + WEEK_MS, 'moving day is still free on a first lease (no pro rata, the coming Saturday covered)');
		act(p, { type: 'move', key: 'studio' }, ctxAt(SAT1 + HOUR));
		act(p, { type: 'endLease', city: 'london' }, ctxAt(SAT1 + 2 * HOUR));
		const q1 = leaseQuote(p, 'london', 'studio', undefined, SAT1 + 3 * HOUR);
		const days = (p.rentDueAt - (SAT1 + 3 * HOUR)) / WEEK_MS;
		ok(q1.prorata === Math.round((N(320) * days) / 100) * 100 && q1.total === q0.total + q1.prorata, `signing again within ${LEASE.resignMs / WEEK_MS} weeks pays the days till Saturday (£${q1.prorata / 100})`);
		const logs = act(p, { type: 'move', key: 'room' }, ctxAt(SAT1 + 3 * HOUR));
		ok(/The days till Saturday cost £[\d,.]+: you gave up a place in London this month/.test(texts(logs)), 'the move line says why');
		ok(leaseQuote(p, 'london', 'studio', undefined, SAT1 + 2 * HOUR + LEASE.resignMs + MIN).prorata === 0, 'after the window, moving day is free again');
		tick(p, ctxAt(SAT1 + 2 * HOUR + LEASE.resignMs + MIN));
		ok(p.cooldowns['leftLease:london'] === undefined, 'the window is pruned once it has passed');
	}
	// UX P1 #4: Pay uses cash, then savings; at the deadline, cash and savings that cover the arrears pay at the gate
	{
		const p = fresh({ cash: N(50_000) });
		act(p, { type: 'move', key: 'facemeface' }, ctxAt(T0));
		Object.assign(p, { cash: 0, savings: N(20_000) });
		p.leases.lagos!.arrears = N(8_000);
		p.leases.lagos!.notice = { at: T0, until: T0 + 3 * DAY, why: 'arrears' };
		const logs = act(p, { type: 'payArrears', city: 'lagos' }, ctxAt(T0 + HOUR));
		ok(p.leases.lagos!.arrears === 0 && p.leases.lagos!.notice === null && p.savings === N(12_000) && /Paid ₦8,000/.test(texts(logs)), 'Pay takes savings when cash is short');
		Object.assign(p, { cash: N(1_000), savings: 0 });
		p.leases.lagos!.arrears = N(8_000);
		p.leases.lagos!.notice = { at: T0, until: T0 + 3 * DAY, why: 'arrears' };
		ok(/You have ₦1,000 in cash\. Work a shift or sell something\./.test(refused(() => act(p, { type: 'payArrears', city: 'lagos' }, ctxAt(T0 + HOUR))) ?? ''), 'short: the refusal says what you have and what to do');
		const saved = clone(p);
		saved.savings = N(10_000);
		const l2 = tick(saved, ctxAt(T0 + 3 * DAY + MIN));
		ok(!!saved.leases.lagos && saved.leases.lagos.arrears === 0 && saved.leases.lagos.notice === null && saved.cash + saved.savings === N(3_000) && /Deadline\..+came to the gate/.test(texts(l2)), 'at the deadline, savings that cover the arrears pay them: no eviction');
		tick(p, ctxAt(T0 + 3 * DAY + MIN));
		ok(!p.leases.lagos && p.housing === 'squat', 'at the deadline, not enough: the landlord takes it back');
		houseInvariants(saved, 'paid at the deadline');
	}
	// exploits finding 2: Uncle Dayo's −15 is once per house
	{
		const p = fresh({ cash: N(500_000), pressure: 50 });
		const x = own_(p, 'lagos.yaba', { boughtAt: T0 - 10 * DAY });
		act(p, { type: 'homeUse', prop: x.id, use: 'family' }, ctxAt(T0));
		ok(p.pressure === 35, `Uncle Dayo moves in: −15 (pressure ${p.pressure})`);
		act(p, { type: 'moveIn', prop: x.id }, ctxAt(T0 + MIN));
		ok(p.pressure === 45, `you move in on him: +10 (pressure ${p.pressure})`);
		act(p, { type: 'move', key: 'facemeface' }, ctxAt(T0 + 2 * MIN));
		const l = act(p, { type: 'homeUse', prop: x.id, use: 'family' }, ctxAt(T0 + 3 * MIN));
		ok(p.pressure === 45 && /will not thank you twice/.test(texts(l)), `the second time: no thank-you (pressure ${p.pressure})`);
		act(p, { type: 'homeUse', prop: x.id, use: 'vacant' }, ctxAt(T0 + 4 * MIN));
		const fam = EVENTS.find((e) => e.key === 'familySquat')!;
		ok(!eventEligible(p, fam, { now: T0 + 5 * MIN, betSalt: SALT }), 'and the familySquat event does not bring him back to that house');
	}
	// exploits finding 3: the rent and the ask are fixed when the applicant arrives; mood reads the tenant's own ask; new
	// terms on the board keep the time already waited
	{
		const TS = 2000;
		const p = fresh({ cash: N(5_000_000) });
		const x = own_(p, 'lagos.yaba', { boughtAt: T0 - 10 * DAY, condition: 90 });
		act(p, { type: 'listHome', prop: x.id, ask: 85, rules: [], manager: 'agent' }, ctxTs(T0, TS));
		const g85 = applicantGapMs({ ask: 85, rules: [], manager: 'agent' }) / TS;
		const g130 = applicantGapMs({ ask: 130, rules: [], manager: 'agent' }) / TS;
		tick(p, ctxTs(T0 + g85 + 1, TS));
		const a = x.applicants[0];
		const at85 = unitRent(p, x, a.type);
		ok(!!a && a.rent === at85 && a.ask === 85, `the applicant arrives with the rent at 85 % (₦${(a?.rent ?? 0) / 100})`);
		const last = x.listing!.nextAt - g85;
		act(p, { type: 'listHome', prop: x.id, ask: 130, rules: [], manager: 'agent' }, ctxTs(T0 + g85 + 2, TS));
		ok(x.listing!.nextAt === Math.round(Math.max(T0 + g85 + 2, last + g130)), 'new terms: the next applicant one 130 % gap after the last, not the old pace');
		act(p, { type: 'pickTenant', prop: x.id, seed: a.seed }, ctxTs(T0 + g85 + 3, TS));
		const tn = x.units[0].tenant!;
		ok(tn.rent === at85 && tn.ask === 85, `accepting after the relist: the rent they came for (₦${tn.rent / 100}, not ₦${unitRent(p, x, a.type) / 100}) and their ask`);
		const hi = clone(p);
		hi.props[0].units[0].tenant!.ask = 130;
		hi.props[0].ask = 85;
		p.props[0].ask = 130;
		hi.props[0].units[0].tenant!.paidUntil = p.props[0].units[0].tenant!.paidUntil = 0;
		tick(p, ctxTs(p.rentDueAt + MIN, TS));
		tick(hi, ctxTs(hi.rentDueAt + MIN, TS));
		const m85 = p.props[0].units[0].tenant?.mood, m130 = hi.props[0].units[0].tenant?.mood;
		ok(m85 !== undefined && m130 !== undefined && Math.abs(m85 - m130 - 9) < 0.02, `mood reads the tenant's ask, not the board's: 85 vs 130 is 9 points a Saturday (${m85} vs ${m130})`);
	}
	// exploits finding 5: a tenant who leaves at the end of an arrears notice takes back the unused advance, less the arrears
	{
		let seen = 0;
		for (let i = 0; i < 40 && !seen; i++) {
			const p = fresh({ cash: N(1_000_000) });
			const x = own_(p, 'lagos.yaba', { use: 'let', boughtAt: T0 - 10 * DAY });
			x.units[0].tenant = { id: 500 + i, type: 'student', name: 'Ada', look: 1, src: [W1, 30 + i], rent: N(9_000), since: T0 - 20 * DAY, paidUntil: SAT1 + 3 * WEEK_MS, paid: N(36_000), ends: SAT1 + 11 * WEEK_MS, arrears: N(9_000), mood: 0, notice: null, rise: null, signals: [] };
			act(p, { type: 'tenant', prop: x.id, unit: 0, do: 'notice' }, ctxAt(T0));
			const c0 = p.cash;
			const l = tick(p, ctxAt(T0 + 3 * DAY + MIN));
			if (x.units[0].tenant) continue;
			seen++;
			ok(c0 - p.cash === N(3 * 9_000 - 9_000) && /took back ₦18,000 of unused advance, after the arrears/.test(texts(l)), `the leaver gets 3 unused weeks less ₦9,000 of arrears (paid ₦${(c0 - p.cash) / 100})`);
		}
		ok(seen > 0, 'a tenant left at the end of an arrears notice (some roll)');
	}
	// culture: what the notice says you must deliver up; the landlord's pronoun
	ok(unitWord('lagos', 'selfcon') === 'SELF-CONTAINED ROOM' && unitWord('lagos', 'miniflat') === 'ROOM AND PARLOUR SELF-CONTAINED' && unitWord('abuja', 'maitama') === 'FLAT' && unitWord('lagos', 'facemeface') === 'ROOM', 'a self-con is a self-contained room, not a room and parlour');
	ok(LANDLORDS.chief.pron === 'she' && LANDLORDS.tamuno.pron === 'she' && LANDLORDS.ukAgent.pron === 'they' && LANDLORDS.alhaji.pron === 'he', 'Chief and Madam Tamuno are "she"');
}

// ---------- security review PROP-1: no rent farm on a house that is falling down ----------
section = 'PROP-1 uninhabitable';
{
	const cx = (t: number) => ctxAt(t);
	// listing and taking a tenant are refused for a house that is (or by Saturday would be) below PROPERTY.uninhabitable
	{
		const p = fresh({ cash: N(10_000) });
		const x = own_(p, 'lagos.yaba', { boughtAt: T0 - 10 * DAY, condition: 15 });
		ok(/Repair it first/.test(refused(() => act(p, { type: 'listHome', prop: x.id, ask: 100, rules: ['twoYears'], manager: 'agent' }, cx(T0))) ?? ''), 'listHome refused at condition 15');
		x.condition = PROPERTY.uninhabitable + 0.5;
		ok(/Repair it first/.test(refused(() => act(p, { type: 'listHome', prop: x.id, ask: 100, rules: [], manager: 'agent' }, cx(T0))) ?? ''), 'listHome refused at 20.5: by Saturday nobody could live there');
		x.condition = 30;
		ok(refused(() => act(p, { type: 'listHome', prop: x.id, ask: 100, rules: ['twoYears'], manager: 'agent' }, cx(T0))) === null && !!x.listing, 'listHome at condition 30 is fine');
		tick(p, cx(T0 + 30 * HOUR));
		const a = x.applicants[0];
		ok(!!a, 'an applicant came to the condition-30 house');
		x.condition = 20.4; // a storm between the arrival and the pick
		ok(/Repair it first/.test(refused(() => act(p, { type: 'pickTenant', prop: x.id, seed: a.seed }, cx(T0 + 31 * HOUR))) ?? ''), 'pickTenant refused once the house is falling down');
		x.condition = 18;
		tick(p, cx(T0 + 80 * HOUR));
		ok(x.applicants.length === 0, 'nobody applies to live in a ruin');
		houseInvariants(p, 'PROP-1 refusals');
	}
	// the farm cycle: an 8-week advance, a collapse on Saturday, a landlord holding N1,000. The advance is owed, not kept.
	const cycle = (broke: boolean) => {
		const p = fresh({ cash: N(broke ? 1_000 : 101_000) });
		const x = own_(p, 'lagos.yaba', { boughtAt: T0 - 10 * DAY, condition: 40 });
		tick(p, cx(T0 + MIN));
		const nw0 = nw(p, T0 + MIN);
		act(p, { type: 'listHome', prop: x.id, ask: 100, rules: ['twoYears'], manager: 'agent' }, cx(T0 + 2 * MIN));
		tick(p, cx(T0 + 30 * HOUR));
		act(p, { type: 'pickTenant', prop: x.id, seed: x.applicants[0].seed }, cx(T0 + 31 * HOUR));
		const tn = x.units[0].tenant!;
		const advance = tn.paid;
		const parked = broke ? p.cash - N(1_000) : 0;
		if (broke) p.cash = N(1_000);
		x.condition = PROPERTY.uninhabitable + 0.1;
		const logs = tick(p, cx(p.rentDueAt + MIN));
		return { p, x, logs, advance, rent: tn.rent, gain: nw(p, p.rentDueAt) + parked - nw0 };
	};
	const b = cycle(true);
	const c = cycle(false);
	ok(!b.x.units[0].tenant && !b.x.listing && b.x.applicants.length === 0, 'the collapse puts the tenant out and takes the board down');
	ok((b.x.owedTenants ?? 0) > 0 && (b.x.owedTenants ?? 0) <= b.advance && /so you owe it/.test(texts(b.logs)), `the unpaid refund is a debt on the house (${(b.x.owedTenants ?? 0) / 100} of ${b.advance / 100})`);
	ok(b.gain - c.gain <= b.rent, `PROP-1: a broke landlord gains no more than a week's rent over one who refunds (${(b.gain - c.gain) / 100} vs rent ${b.rent / 100})`);
	{
		const t = b.p.rentDueAt + HOUR;
		const clean = quickSale({ ...b.x, owedTenants: 0 }, t, SALT, b.p.rentDueAt);
		ok(quickSale(b.x, t, SALT, b.p.rentDueAt) === clean - (b.x.owedTenants ?? 0), `the debt comes off the quick-sale value (the mark, net worth) in full (${clean / 100} - ${(b.x.owedTenants ?? 0) / 100})`);
		const deep = quickSale({ ...b.x, owedTenants: clean + N(1_000) }, t, SALT, b.p.rentDueAt);
		ok(deep === -N(1_000), `a debt larger than the house takes the mark below 0 (${deep / 100})`);
	}
	ok(!c.x.owedTenants && !c.x.listing, 'a landlord with the cash refunds and owes nothing');
	// while the debt stands: no listing, no tenant, no sale of that house (anywhere: the debt follows the landlord)
	const y = own_(b.p, 'lagos.yaba', { boughtAt: T0 - 10 * DAY, condition: 90 });
	ok(/owe old tenants/.test(refused(() => act(b.p, { type: 'listHome', prop: y.id, ask: 100, rules: [], manager: 'agent' }, cx(b.p.rentDueAt + HOUR))) ?? ''), 'another house cannot be listed while old tenants are owed');
	ok(/old tenants/.test(refused(() => act(b.p, { type: 'sellHome', prop: b.x.id }, cx(b.p.rentDueAt + HOUR))) ?? ''), 'the indebted house cannot be sold');
	// cash lands: Saturday's autoPay takes it, payArrears clears the rest, then the other house lists
	b.p.cash += N(30_000);
	const sat2 = tick(b.p, cx(b.p.rentDueAt + MIN));
	ok(/old tenants/.test(texts(sat2)) && (b.x.owedTenants ?? 0) > 0 && (b.x.owedTenants ?? 0) < b.advance - N(25_000), `Saturday's autoPay paid part of the debt (${(b.x.owedTenants ?? 0) / 100} left)`);
	b.p.cash += N(100_000);
	const paid = act(b.p, { type: 'payArrears', prop: b.x.id }, cx(b.p.rentDueAt + HOUR));
	ok(!b.x.owedTenants && /old tenants/.test(texts(paid)), 'payArrears clears the rest');
	ok(refused(() => act(b.p, { type: 'listHome', prop: y.id, ask: 100, rules: [], manager: 'agent' }, cx(b.p.rentDueAt + 2 * HOUR))) === null, 'debt paid: the other house lists again');
	houseInvariants(b.p, 'PROP-1 debt paid');
	// a notice that runs out on a broke landlord (leaveRefund) is a debt too
	{
		const p = fresh({ cash: N(20_000) });
		const x = own_(p, 'lagos.yaba', { use: 'let', condition: 80 });
		x.units[0].tenant = { id: p.nextTenantId++, type: 'corper', name: 'Ada', look: 1, src: [W1, 9], rent: N(9_000), since: T0, paidUntil: SAT1 + 6 * WEEK_MS, paid: N(54_000), ends: SAT1 + 11 * WEEK_MS, arrears: N(1_000), mood: 0, notice: { at: T0, until: T0 + HOUR, why: 'arrears' }, rise: null, signals: [] };
		p.cash = 0;
		let left = false;
		// the stay-or-go roll is secret per tenant: try fresh tenants until one goes
		for (let i = 0; i < 40 && !left; i++) {
			const q = clone(p);
			q.props[0].units[0].tenant!.src = [W1, 100 + i];
			q.props[0].units[0].tenant!.id = 500 + i;
			const l = tick(q, cx(T0 + 2 * HOUR));
			if (q.props[0].units[0].tenant) continue;
			left = true;
			ok((q.props[0].owedTenants ?? 0) > 0 && /so you owe it/.test(texts(l)), `a notice tenant who leaves a broke landlord is owed their advance (${(q.props[0].owedTenants ?? 0) / 100})`);
		}
		ok(left, 'some notice tenant left (the roll found one)');
	}
}

// ---------- §1.3 + §7.10: the long fuzz. Renting, owning, letting, events and every lifecycle path, over weeks ----------
// Random actions at random times (1 s to 3 days apart, so both the scaled waits and the unscaled Saturdays fire), on players
// rich and broke, at TIME_SCALE 1 and 2000. A refused action rolls back as the server does (withPlayer's transaction).
// After every tick and every action: T1–T6, the house bookkeeping, and
//   · T4: a house you do not live in keeps only its five finishes; phase 1 never moves a piece into or out of a house
//     (house actions keep the ids in p.pieces ∪ held exactly; ticks never mint a piece);
//   · every property matches its catalog entry; 'let' iff tenants or a listing (when it is not your residence);
//   · every lease is a rentable home in that city's money, with finite, non-negative books; an arrears notice has arrears;
//   · ending a lease never returns more than was paid for it; no number is NaN.
section = 'long fuzz';
{
	const FINISH_KEYS = 'feature,flavourClean,floor,owned,paint';
	let sd = 2026;
	const rnd = () => ((sd = (sd * 1664525 + 1013904223) % 4294967296) / 4294967296);
	const pickOf = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
	const HOUSE = new Set<string>(['move', 'endLease', 'payArrears', 'buyHome', 'buyMyRental', 'moveIn', 'sellHome', 'listHome', 'unlistHome', 'pickTenant', 'passApplicant', 'tenant', 'repairHome', 'perfectTitle', 'paintSign', 'homeUse', 'setManager', 'audit', 'houseSettings']);
	const done: Record<string, number> = {};
	const no: Record<string, number> = {};
	let steps = 0, mutated = 0, firstMut = '';
	/** the story beats the fuzz reached, counted from the feed */
	const BEATS: [string, RegExp][] = [['quit notice', /pasted a quit notice|sent a quit notice/], ['notice to quit abroad', /emailed a notice to quit/], ['evicted', /Quit notice expired/], ['locks changed abroad', /changed the locks/], ['piece held', /is holding your/], ['piece redeemed', /back, in a box\. He had been/], ['piece lost', /lives with the mechanic/], ['own house caught you', /Landlord who\?/], ['deported home', /goats did not move in|moved in with Mummy/], ['rent landed', /^Alert don land/], ['tenant japa', /japa'd at 3 am/], ['tenant renewed', / renewed /], ['notice served', /one with the red biro/]];
	const beats: Record<string, number> = {};
	const hearBeats = (logs: LogLine[]) => {
		for (const l of logs) for (const [k, re] of BEATS) if (re.test(l.text)) beats[k] = (beats[k] ?? 0) + 1;
	};
	const pieceIds = (p: PlayerState) => [...p.pieces.map((y) => y.id), ...(p.held ? [p.held.piece.id] : [])].sort((a, b) => a - b).join();
	const grantedPlan = (): NonNullable<PlayerState['plan']> => ({ dest: pickOf(['uk', 'ca', 'us'] as const), route: 'study', hasOffer: true, offerApps: 1, depositPaid: true, visa: 'granted', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0.9, inPool: false, nextDrawAt: null, draws: 0, ticket: true, interviewQ: null });
	function deep(p: PlayerState, label: string) {
		houseInvariants(p, label);
		for (const x of p.props) {
			const d = PROPERTIES[x.key];
			const res = isResidence(p, x);
			ok(!!d && d.city === x.city && d.shell === x.shell && x.units.length === d.units, `${label}: property ${x.id} matches its catalog entry (${x.key})`);
			if (!res) ok(x.room === null || Object.keys(x.room).sort().join() === FINISH_KEYS, `${label}: T4 house ${x.id} keeps only its five finishes (${x.room ? Object.keys(x.room).sort().join() : 'null'})`);
			if (!res) ok((x.use === 'let') === (tenantsOf(x).length > 0 || !!x.listing), `${label}: house ${x.id} is 'let' iff it has tenants or a listing (use ${x.use}, ${tenantsOf(x).length} tenants, listed ${!!x.listing})`);
			ok([x.mark, x.condition, x.dues, x.paid, x.markAt, ...x.ledger.flatMap((l) => [l.inn, l.out])].every(Number.isFinite), `${label}: house ${x.id} numbers are finite`);
			for (const tn of tenantsOf(x)) ok([tn.rent, tn.paid, tn.paidUntil, tn.ends, tn.arrears, tn.mood].every(Number.isFinite) && tn.paid >= 0, `${label}: tenant ${tn.id} numbers are finite`);
		}
		for (const [c, l] of Object.entries(p.leases) as [City, Lease][]) {
			ok(!!ABROAD_HOUSING[c]?.[l.key] && rankOf(c, l.key) >= 1 && l.cur === (isNgCity(c) ? 'NGN' : l.cur) && (isNgCity(c) || l.cur !== 'NGN'), `${label}: the ${c} lease is a rentable home there, in its money (${l.key}, ${l.cur})`);
			ok([l.rent, l.paid, l.caution, l.arrears, l.paidUntil, l.since].every(Number.isFinite) && l.paid >= 0 && l.caution >= 0 && l.arrears >= 0, `${label}: the ${c} lease's books are finite and not negative`);
			ok(!l.notice || l.notice.why !== 'arrears' || l.arrears > 0, `${label}: an arrears notice in ${c} has arrears`);
		}
		if (p.held) ok(p.held.owed >= 0 && Number.isFinite(p.held.until), `${label}: the held piece's debt is sane`);
		ok(Number.isFinite(p.rentPaidNaira) && p.rentPaidNaira >= 0, `${label}: rentPaidNaira is sane`);
	}
	// 80 lives: the rarest story beat ("Landlord who?", evicted into your own empty house) comes about once in 70-145 runs.
	// The PROP-1 refusals (no letting a ruin, no new tenants while old ones are owed) changed the explorer's path: on this
	// seed it now first comes in run 73 (it came once in 72 before; .qa/secfix/players-money-housing/pr-fuzz-144.txt).
	for (let run = 0; run < 80; run++) {
		const TS = run % 3 === 0 ? 1 : 2000;
		let t = monday(W1 + run) + Math.floor(rnd() * 3 * DAY);
		let p = freshAt(t, { id: 5000 + run, cash: N(rnd() < 0.35 ? 400_000 : 40_000_000), savings: N(Math.floor(rnd() * 1_000_000)), passport: 'ok' });
		act(p, { type: 'move', key: 'facemeface' }, ctxTs(t, TS));
		act(p, { type: 'homeEdit', rev: p.rooms[p.city]!.rev, ops: ['tv', 'fanStanding', 'mattress'].map((key, i) => ({ op: 'buy' as const, tmp: -(i + 1), key })) }, ctxTs(t, TS));
		for (let i = 0; i < 400 && p.phase !== 'done'; i++) {
			// 1 s to 3 days, log-uniform
			t += Math.round(Math.exp(Math.log(1_000) + rnd() * (Math.log(3 * DAY) - Math.log(1_000))));
			const c = ctxTs(t, TS, rnd);
			const ids0 = pieceIds(p);
			try {
				hearBeats(tick(p, c));
			} catch (e) {
				ok(false, `long fuzz run ${run} step ${i}: tick threw ${(e as Error).message}`);
				break;
			}
			const ids1 = pieceIds(p);
			ok(ids1.split(',').every((id) => id === '' || ids0.split(',').includes(id)), `long fuzz run ${run} step ${i}: a tick minted no piece`);
			deep(p, `long fuzz run ${run} tick ${i}`);
			// what to try: weighted toward what the player can actually do now
			const x = p.props.length ? pickOf(p.props) : undefined;
			const ng = p.phase === 'ng';
			const tu = x ? x.units.map((u, k) => (u.tenant ? k : -1)).filter((k) => k >= 0) : [];
			const app = x?.applicants?.[0];
			const opts: (() => Action | 'fly' | 'deport' | 'broke' | 'skip' | 'sleep' | 'payday')[] = [
				() => ({ type: 'move', key: pickOf(Object.keys(ABROAD_HOUSING[p.city])), agent: pickOf(['verified', 'street', 'guarantor', undefined] as const) }) as Action,
				() => ({ type: 'move', key: pickOf(Object.keys(ABROAD_HOUSING[p.city]).slice(1)) }) as Action,
				() => ({ type: 'endLease', city: pickOf(Object.keys(p.leases).length ? (Object.keys(p.leases) as City[]) : CITY_ORDER) }),
				() => ({ type: 'payArrears', city: pickOf(CITY_ORDER) }),
				() => 'broke',
				// weeks go by: advances run out, terms end, notices expire, held pieces go to the mechanic
				() => 'sleep',
				() => 'payday',
				...(p.held ? [() => ({ type: 'payArrears', city: p.held!.city }) as Action, () => ({ type: 'payArrears', city: p.held!.city }) as Action] : []),
				() => ({ type: 'buyHome', city: pickOf(NG_CITIES), week: lagosWeek(t), listing: Math.floor(rnd() * 5) }),
				() => ({ type: 'buyHome', city: isNgCity(p.city) ? p.city : 'lagos', week: lagosWeek(t), listing: Math.floor(rnd() * 5) }),
				() => ({ type: 'buyMyRental' }),
				// the one-way doors are rare: a run should live a while on each side
				...(ng ? [() => ({ type: 'travel', to: pickOf(NG_CITIES), mode: 'bus', giveUp: rnd() < 0.5 }) as Action, () => (rnd() < 0.3 ? 'fly' : 'skip')] : [() => (rnd() < 0.3 ? 'deport' : 'skip'), () => (rnd() < 0.08 ? ({ type: 'returnHome' } as Action) : 'skip')]),
				...(p.pendingEvent ? [() => ({ type: 'resolveEvent', choice: pickOf(p.pendingEvent!.options).key }) as Action, () => ({ type: 'resolveEvent', choice: pickOf(p.pendingEvent!.options).key }) as Action] : []),
				...(x
					? [
							() => ({ type: 'moveIn', prop: x.id }) as Action,
							() => ({ type: 'sellHome', prop: x.id }) as Action,
							() => ({ type: 'listHome', prop: x.id, ask: pickOf([85, 100, 115, 130] as Ask[]), rules: Object.keys(LANDLORD_RULES).filter(() => rnd() < 0.25).slice(0, 3), manager: pickOf(['agent', 'family'] as Manager[]) }) as Action,
							() => ({ type: 'unlistHome', prop: x.id }) as Action,
							() => ({ type: 'repairHome', prop: x.id }) as Action,
							() => ({ type: 'perfectTitle', prop: x.id }) as Action,
							() => ({ type: 'paintSign', prop: x.id }) as Action,
							() => ({ type: 'homeUse', prop: x.id, use: pickOf(['vacant', 'family', 'mummy'] as const) }) as Action,
							() => ({ type: 'setManager', prop: x.id, manager: pickOf(['agent', 'family'] as Manager[]) }) as Action,
							() => ({ type: 'audit', prop: x.id, how: pickOf(['call', 'lawyer', 'visit'] as const) }) as Action,
							() => ({ type: 'payArrears', prop: x.id }) as Action,
							() => ({ type: 'houseSettings', hide: rnd() < 0.5 }) as Action,
							...(app ? [1, 2, 3, 4].map(() => () => ({ type: 'pickTenant', prop: x.id, seed: app.seed }) as Action).concat([() => ({ type: 'passApplicant', prop: x.id, seed: app.seed }) as Action]) : []),
							...(tu.length ? [1, 2, 3].map(() => () => ({ type: 'tenant', prop: x.id, unit: pickOf(tu), do: pickOf(['remind', 'notice', 'forgive', 'renew', 'release'] as const), rise: pickOf([0, 5, 10, 20] as Rise[]) }) as Action) : []),
							...(x.listing ? [] : [() => ({ type: 'listHome', prop: x.id, ask: 100, rules: [], manager: 'agent' }) as Action])
						]
					: [])
			];
			const a = pickOf(opts)();
			if (a === 'skip') continue;
			if (a === 'payday') {
				p.cash += p.currency === 'NGN' ? N(500_000) : N(800);
				continue;
			}
			if (a === 'sleep') {
				t += Math.round((1 + rnd() * 3) * WEEK_MS);
				continue;
			}
			if (a === 'broke') {
				p.cash = 0;
				p.savings = 0;
				continue;
			}
			const label = `long fuzz run ${run} step ${i} (${typeof a === 'string' ? a : a.type})`;
			const snap = structuredClone(p);
			const key = typeof a === 'string' ? a : a.type;
			const lease0 = typeof a !== 'string' && a.type === 'endLease' ? p.leases[a.city] : undefined;
			const cash0 = p.cash;
			try {
				if (a === 'fly') {
					p.plan = grantedPlan();
					p.shift = null;
					act(p, { type: 'fly' }, c);
				} else if (a === 'deport') {
					const dl: LogLine[] = [];
					deportHome(p, t, dl, 'Fuzz.', TS);
					hearBeats(dl);
				} else hearBeats(act(p, a, c));
				done[key] = (done[key] ?? 0) + 1;
				steps++;
			} catch (e) {
				if (!(e instanceof GameError)) {
					ok(false, `${label}: threw ${(e as Error).stack?.split('\n').slice(0, 3).join(' ')}`);
					break;
				}
				no[key] = (no[key] ?? 0) + 1;
				if (HOUSE.has(key) && JSON.stringify(p) !== JSON.stringify(snap)) {
					mutated++;
					firstMut ||= `${JSON.stringify(a)}: "${e.message}"`;
				}
				p = snap;
				continue;
			}
			if (HOUSE.has(key)) ok(pieceIds(p) === ids1, `${label}: a house action neither makes nor loses a piece (T4)`);
			if (lease0) ok(p.cash - cash0 <= lease0.paid, `${label}: ending a lease returned ${p.cash - cash0} ≤ the ${lease0.paid} paid`);
			deep(p, label);
		}
	}
	const cover = Object.keys({ ...done, ...no }).sort().map((k) => `${k} ${done[k] ?? 0}/${(done[k] ?? 0) + (no[k] ?? 0)}`).join(', ');
	console.log(`  long fuzz: ${steps} actions done (done/tried: ${cover})`);
	console.log(`  long fuzz story beats: ${BEATS.map(([k]) => `${k} ${beats[k] ?? 0}`).join(', ')}`);
	for (const [k] of BEATS) ok((beats[k] ?? 0) > 0, `the long fuzz reached "${k}" at least once (${beats[k] ?? 0})`);
	ok(mutated === 0, `a refused house action changes nothing before it refuses (${mutated} did; first: ${firstMut})`);
	for (const k of ['move', 'endLease', 'payArrears', 'buyHome', 'buyMyRental', 'moveIn', 'sellHome', 'listHome', 'pickTenant', 'tenant', 'repairHome', 'perfectTitle', 'paintSign', 'homeUse', 'setManager', 'audit', 'travel', 'fly', 'deport', 'returnHome', 'resolveEvent'])
		ok((done[k] ?? 0) > 0, `the long fuzz exercised ${k} at least once (${done[k] ?? 0})`);
}

console.log(`property-rules: ${passed} passed, ${failures.length} failed`);
for (const f of failures.slice(0, 80)) console.log(`  FAIL ${f}`);
if (failures.length > 80) console.log(`  ... and ${failures.length - 80} more`);
process.exit(failures.length ? 1 : 0);
