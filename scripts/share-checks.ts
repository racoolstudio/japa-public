/**
 * Share-card and fail-state checks (BLUEPRINT-GAPS §3 acceptance, §4 acceptance, §5 triggers).
 *   node --import tsx scripts/share-checks.ts
 * Exits 1 on any failure.
 *
 * §3: refusalReasons is deterministic for a fixed snapshot, never returns an empty primary, every joke, official,
 *     note and caption is ≤ 140 characters after interpolation with a 16-character handle and ₦999,999,999,
 *     and nothing letters.ts or the rewritten copy can say names a real authority.
 * §4: every bad log from resolveVisa, deportHome, the eviction branch of tick, steal and hustle contains a digit
 *     and ends with an emoji or a closing quote.
 * §5: one scenario per letter kind, driving the real engine; letters appear only once the outcome is revealed.
 * Japa Houses (PROPERTY-SPEC §4): the Keys, Quit, Bayo and fork captions, every new short line (event options, quirks,
 * signals, landlord cards, rules, headlines, the quit-notice push) ≤ 140; every bad line from a random walk through the
 * property system passes §4; the §4.1 names and EFCC are banned, and nothing the game says names EFCC.
 */
import { act, deportHome, fmtMoney, lagosWeek, newPlayer, tick, toNaira, type Ctx } from '../src/lib/game/engine';
import { noticePush } from '../src/lib/game/houses';
import { pofCheck } from '../src/lib/game/funds';
import * as CONFIG from '../src/lib/game/config';
import { ABROAD_HOUSING, CRIMES, DESTS, FAIL_COPY, HOUR, HUSTLES, MIN, NG_JOBS, ROUTES, DAY } from '../src/lib/game/config';
import fs from 'node:fs';
import path from 'node:path';
import {
	BANNED_AUTHORITIES, BORDER, COURT, DISCLAIMER, FX_HEADLINE, GRANTED_OPENING, ISSUER, LETTER_CAP, MAX_LINE, REFUSED_OPENING, REASON_KEYS, STORY_MAX,
	affidavitLines, backTo, captionFor, deportedLine, feeLine, forbesLine, fxLine, goodbyeLine, grantNote, grantedLine, homeLine, landedLine, letterId,
	letterTitle, momentCopy, money, officialFor, officialShort, officialText, pushLetter, refusalReasons, refusedLine, scammedLine, smartQuotes, stampText, stop,
	turnedBackLine, quitLine, quitNoticeText, keysLine, bayoLine, forkLine, signLine, fromPhrase, type PlanLike, type ReasonKey
} from '../src/lib/game/letters';
import type { AppSnap, City, Currency, Dest, Letter, LogLine, NgCity, Plan, PlayerState, Route } from '../src/lib/game/types';
import { GameError, type Action } from '../src/lib/game/types';

const fails: string[] = [];
let oks = 0;
const expect = (ok: boolean, what: string) => {
	if (ok) oks++;
	else {
		fails.push(what);
		console.log(`FAIL ${what}`);
	}
};
const section = (s: string) => console.log(`\n== ${s}`);

const DESTS_ALL = Object.keys(DESTS) as Dest[];
const ROUTES_ALL: Route[] = ['study', 'work'];
const HANDLE16 = 'abcdefghijklmnop';
const BIG = 99_999_999_900; // ₦999,999,999 in kobo
const t0 = Date.UTC(2026, 9, 12, 8); // a Monday morning, Lagos

/** every string anything here produced, for the banned-name scan */
const said = new Set<string>();
const hear = (s: string | undefined | null) => {
	if (s) said.add(s);
	return s ?? '';
};
const hearLetter = (l: Letter) => {
	hear(l.line);
	hear(l.note);
	hear(l.who);
	hear(l.story);
	hear(l.back);
	for (const r of l.reasons ?? []) {
		hear(r.official);
		hear(r.joke);
	}
	const m = momentCopy(l);
	hear(m.title);
	hear(m.body);
	hear(captionFor({ ...l, line: undefined }));
	hear(letterTitle(l));
	hear(stampText(l));
	if (l.kind === 'refused') hear(feeLine(l));
	if (l.kind === 'granted') hear(goodbyeLine(l));
	if (l.kind === 'scammed') for (const a of affidavitLines(l, HANDLE16)) hear(a);
	if (l.kind === 'scammed' && (l.story ?? '').length > STORY_MAX) longStories.push(`${l.who}: ${l.story}`);
};
const longStories: string[] = [];

// ---------- §3: the reason engine ----------
section('§3 refusal reasons');

let seed = 7;
const rand = () => {
	seed = (seed * 1664525 + 1013904223) % 4294967296;
	return seed / 4294967296;
};
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
const housingNames = Object.values(ABROAD_HOUSING).flatMap((t) => Object.entries(t)).filter(([, h]) => true);
const longestHousing = housingNames.reduce((a, b) => (b[1].name.length > a[1].name.length ? b : a));
const crimeKeys = [...Object.keys(CRIMES), null, 'unknownCrime'];
const randomSnap = (dest: Dest, route: Route): AppSnap => {
	const pof = pick([0, 3_000_000_00, BIG, 5_000_000_000_00]);
	const sav = pick([0, pof, Math.round(pof * 1.1), pof + BIG, BIG * 3]);
	const [hk, h] = pick(housingNames);
	return {
		at: t0,
		savingsNaira: sav,
		seasonedNaira: pick([sav, 0, Math.round(sav / 2)]),
		pofNaira: pof,
		fee: pick([ROUTES[dest][route].visaFee, BIG]),
		feeNaira: pick([BIG, 1_000_000_00]),
		english: pick([0, 55, 60, 62, 64, 65, 69, 75, 90]),
		housing: pick([hk, 'squat']),
		housingName: pick([h.name, longestHousing[1].name]),
		job: pick([null, 'okada', 'techbro', 'abjContract']),
		jobLevel: pick([1, 2, 5]),
		land: pick([0, 0, 3]),
		businesses: pick([0, 0, 1]),
		married: rand() < 0.2,
		vibes: pick([5, 29, 30, 80]),
		pressure: pick([0, 79, 80, 100]),
		record: pick([0, 0, 1, 7, 120]),
		lastCrime: pick(crimeKeys),
		borrowed: rand() < 0.3,
		start: pick(['uncle', 'hustler', 'trustfund'] as const),
		dream: pick([null, 'stay', 'uk', 'ca', 'us'] as const),
		prophecy: rand() < 0.3,
		lumpSum: pick([null, null, { naira: BIG, at: t0 - 3 * DAY }, { naira: BIG, at: t0 - 400 * DAY }, { naira: BIG, at: t0 - 2 * HOUR, explained: true }]),
		parts: [],
		odds: 0.5
	};
};
const randomPlan = (dest: Dest, route: Route): PlanLike => ({
	dest,
	route,
	fakeOffer: rand() < 0.15,
	pofFlagged: rand() < 0.15,
	ghostSponsor: rand() < 0.1,
	refusals: pick([0, 1, 2, 9, 998]),
	offerBy: pick([undefined, 'agentEmeka', 'cosSeller']),
	interview: rand() < 0.15 ? { log: [{ q: 'Who is paying?', a: 'My savings. It has been there for months and months and months, sir, I promise.', check: pick(['ok', 'lie', 'weak']), fact: '48-hour POF loan, Mr Bayo POF Services, eleven other applicants this month' }] } : null
});

const seenKeys = new Set<string>();
const payoffLost: string[] = [];
const badOpener: string[] = [];
const doubleStop: string[] = [];
const straightQuotes: string[] = [];
const sameGround: string[] = [];
let deterministic = true;
let nonEmpty = true;
let longest = { len: 0, s: '' };
const tooLong: string[] = [];
const checkLen = (s: string, what: string) => {
	hear(s);
	if (s.length > longest.len) longest = { len: s.length, s };
	if (s.length > MAX_LINE) tooLong.push(`${what} (${s.length}): ${s}`);
};
for (let i = 0; i < 6000; i++) {
	const dest = pick(DESTS_ALL);
	const route = pick(ROUTES_ALL);
	const snap = randomSnap(dest, route);
	const plan = randomPlan(dest, route);
	const p = { id: 1 + Math.floor(rand() * 1e6) };
	const a = refusalReasons(p, plan, snap, t0);
	const b = refusalReasons(p, JSON.parse(JSON.stringify(plan)), JSON.parse(JSON.stringify(snap)), t0 + 5 * DAY);
	if (JSON.stringify(a) !== JSON.stringify(b)) deterministic = false;
	if (!a.primary || !a.primary.joke || !a.primary.official || !a.primary.mine || !a.primary.key) nonEmpty = false;
	if (a.extra.length > 2 || a.extra.some((r) => r.key === 'fallback')) nonEmpty = false;
	for (const r of [a.primary, ...a.extra]) {
		seenKeys.add(r.key);
		checkLen(r.joke, `joke ${r.key}`);
		checkLen(r.official, `official ${r.key}`);
		hear(r.mine);
		for (const fee of [snap.fee, BIG]) {
			const cap = refusedLine(dest, route, r, fee, 97);
			checkLen(cap, `refused caption ${r.key}${fee === BIG ? ' (big fee)' : ''}`);
			// the punchline is in the text people post, not only on the card
			if (!cap.includes(stop(r.mine))) payoffLost.push(`${r.key}: ${cap}`);
			if (!cap.startsWith('REFUSED')) badOpener.push(cap);
			if (/\.\.|\. \./.test(cap.replace(/…/g, ''))) doubleStop.push(cap);
		}
		if (/['"]/.test(r.joke + r.official + r.mine)) straightQuotes.push(`${r.key}: ${r.joke}`);
	}
	// reasons 2 and 3 carry their own grounds: two different reasons never print one ground (the demeanour and sponsor pairs share by design)
	const all = [a.primary, ...a.extra];
	const SHARED = new Set(['lowVibes+pressure', 'trustfund+uncleLoan']);
	for (let k = 1; k < all.length; k++)
		if (all[k].official === all[k - 1].official && !SHARED.has(`${all[k - 1].key}+${all[k].key}`)) sameGround.push(`${dest} ${all[k - 1].key}/${all[k].key}: ${all[k].official}`);
}
expect(payoffLost.length === 0, `every refused caption carries the whole first-person joke, payoff included (${payoffLost.length} lost, e.g. ${payoffLost[0] ?? 'none'})`);
expect(badOpener.length === 0, `every refused caption opens with REFUSED (${badOpener[0] ?? 'ok'})`);
expect(doubleStop.length === 0, `no caption has a double full stop (${doubleStop[0] ?? 'ok'})`);
expect(straightQuotes.length === 0, `jokes, grounds and captions use typographer's quotes (${straightQuotes[0] ?? 'ok'})`);
expect(sameGround.length === 0, `consecutive reasons print different grounds (${sameGround[0] ?? 'ok'})`);
// every ground, every destination: fictional, numbered per reason
{
	const uk = new Set<string>();
	let ukOk = true;
	for (const k of REASON_KEYS as ReasonKey[]) {
		for (const d of DESTS_ALL) for (const r of ROUTES_ALL) for (const prim of [true, false]) {
			const o = officialFor(k, d, r, prim, 'the Certificate of Sponsorship');
			checkLen(o, `official ${k}/${d}/${r}/${prim}`);
			if (!o || !/[.]$/.test(o)) ukOk = false;
			if (d === 'uk' && !/^Rule 7\([a-z]\) of the Rules of Your Dreams: /.test(o)) ukOk = false;
			if (d === 'us' && !/214\(b\)|^Misrepresentation/.test(o)) ukOk = false;
		}
		uk.add(officialFor(k, 'uk', 'study', false));
	}
	expect(ukOk, 'every ground ends with a full stop; UK grounds are lettered Rules of Your Dreams; US grounds cite 214(b)');
	expect(uk.size >= 15, `the UK letter has a ground per reason, not one for all (${uk.size} distinct of ${REASON_KEYS.length})`);
	const thin = refusedLine('uk', 'study', { mine: 'I cleared the funds requirement by ₦521,329. A danfo conductor holds more' }, 126_600, 97);
	expect(thin.startsWith('REFUSED 🇬🇧 I cleared') && thin.includes('danfo') && thin.includes('£1,266'), `the thin-funds caption keeps the danfo line and the fee: ${thin}`);
	console.log(`   e.g. ${thin}`);
}
expect(deterministic, 'refusalReasons is deterministic for a fixed snapshot (6,000 snapshots, also across `now`)');
expect(nonEmpty, 'refusalReasons never returns an empty primary; at most 2 extras; the fallback is only ever primary');
// priority order: the table's first match wins
{
	const s = randomSnap('us', 'study');
	Object.assign(s, { pofNaira: 1_000_00, savingsNaira: 1_100_00, seasonedNaira: 1_100_00, record: 2, lastCrime: 'phoneSnatch', land: 0, businesses: 0, married: false, job: null, housing: 'squat', lumpSum: null });
	const r = refusalReasons({ id: 1 }, { dest: 'us', route: 'study', fakeOffer: true, pofFlagged: true }, s, t0);
	expect(r.primary.key === 'fakeOffer' && r.extra[0].key === 'pofFlagged', `fake offer outranks a flagged statement (${r.primary.key}, ${r.extra.map((x) => x.key)})`);
	const r2 = refusalReasons({ id: 1 }, { dest: 'us', route: 'study' }, s, t0);
	expect(r2.primary.key === 'record' && r2.extra.map((x) => x.key).join() === 'thinFunds,weakTies', `record, then thin funds, then weak ties (${r2.primary.key}, ${r2.extra.map((x) => x.key)})`);
	expect(r2.primary.joke.includes('‘phone snatching’'), `the record joke names the charge: ${r2.primary.joke}`);
	expect(r.primary.official.length > 0 && r.primary.deception === true && r2.primary.deception === undefined, 'deception reasons carry the deception official');
	const clean = Object.assign(randomSnap('uk', 'work'), { pofNaira: 1_000_00, savingsNaira: 9_000_00, seasonedNaira: 9_000_00, record: 0, land: 2, businesses: 1, married: true, job: 'nurse', jobLevel: 3, housing: 'miniflat', english: 90, vibes: 80, pressure: 10, start: 'hustler' as const, borrowed: false, prophecy: false, dream: 'uk' as const, lumpSum: null });
	const r3 = refusalReasons({ id: 1 }, { dest: 'uk', route: 'work', refusals: 0 }, clean, t0);
	expect(r3.primary.key === 'fallback' && r3.extra.length === 0, `a spotless file gets the bad-day fallback (${r3.primary.key})`);
	seenKeys.add(r3.primary.key);
	const missing = REASON_KEYS.filter((k) => !seenKeys.has(k));
	expect(missing.length === 0, `every §3.A rule fires (missing: ${missing.join(', ') || 'none'})`);
	const r4 = refusalReasons({ id: 1 }, { dest: 'uk', route: 'work', refusals: 2 }, clean, t0);
	expect(r4.primary.key === 'repeat' && r4.primary.joke.startsWith('Application number 3.'), `third application: ${r4.primary.joke}`);
}
// grant notes
const parts = [
	{ key: 'uncle', label: 'Uncle "knows someone"', delta: 15 },
	{ key: 'english', label: 'English above the minimum', delta: 15 },
	{ key: 'savings', label: 'Savings well above proof of funds', delta: 10 },
	{ key: 'prophecy', label: 'Prophecy', delta: 2 },
	{ key: 'sweetMouth', label: 'Sweet mouth', delta: 3 },
	...['First class', 'Second class upper', 'Second class lower', 'Third class', 'Pass'].map((c) => ({ key: 'degree', label: `Degree (${c})`, delta: 10 })),
	{ key: 'dream', label: 'You always said this one', delta: 3 },
	{ key: 'newThing', label: 'Something item 6 adds that is quite long, to test the clip of the officer note', delta: 4 }
];
for (const pt of parts) for (const d of DESTS_ALL) checkLen(grantNote([{ key: 'base', label: 'Base', delta: 85 }, pt, { key: 'record', label: 'Police record (1 arrest)', delta: -5 }], d), `note ${pt.label}`);
expect(grantNote([{ key: 'base', label: 'Base', delta: 85 }]) === 'Strong point: pure grace.', 'no extra parts: "pure grace"');
expect(grantNote([{ key: 'base', label: 'Base', delta: 85 }, { key: 'degree', label: 'Degree (Second class upper)', delta: 10 }, { key: 'dream', label: 'You always said this one', delta: 3 }]).includes('2:1'), 'a 2:1 degree is the strong point over the dream');
expect(grantNote([{ key: 'base', label: 'Base', delta: 85 }, { key: 'uncle', label: 'Uncle "knows someone"', delta: 15 }]) === 'Strong point: your uncle. Do not tell him.', 'the uncle note');
// captions of every kind, worst case
const homes: NgCity[] = ['lagos', 'abuja', 'ph'];
const cities: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
for (const d of DESTS_ALL) for (const h of homes) for (const att of [1, 2, 999]) checkLen(grantedLine(d, h, 97, att), `granted caption ${d}/${h}/${att}`);
const longestTitle = Object.values(NG_JOBS).flatMap((j) => j.levels.map((l) => l.title)).reduce((a, b) => (b.length > a.length ? b : a));
for (const [key, h] of Object.entries(HUSTLES)) {
	for (const o of h.outcomes) {
		for (const back of [backTo(longestTitle), backTo(null)]) {
			checkLen(scammedLine(key, BIG, { back, story: o.text, who: h.name }), `scammed caption ${key}/${o.kind}`);
			checkLen(scammedLine(key, BIG, { back, story: o.text, who: h.name, revealed: 'fakeOffer' }), `scammed caption ${key} revealed fake`);
			checkLen(scammedLine(key, BIG, { back, who: h.name, revealed: 'pofCaught', pofNaira: BIG }), `scammed caption ${key} revealed pof`);
		}
	}
}
checkLen(scammedLine('somethingNew', BIG, { who: 'A'.repeat(200), story: 'B'.repeat(300) }), 'scammed caption, unknown hustle, huge strings');
for (const c of cities) {
	for (const w of [0, 1, 52, 9999]) checkLen(deportedLine(c, w), `deported caption ${c}/${w}`);
	for (const r of ROUTES_ALL) checkLen(turnedBackLine(c, r), `turned-back caption ${c}/${r}`);
	for (const w of [true, false]) checkLen(landedLine(c, w), `landed caption ${c}/${w}`);
}
for (const cur of ['NGN', 'GBP', 'CAD', 'USD'] as Currency[]) checkLen(fxLine(BIG, cur), `fx caption ${cur}`);
// Japa Houses (PROPERTY-SPEC §4.5): the Quit Notice card's caption and the notice body, at ₦999,999,999 and a 16-character handle
for (const cur of ['NGN', 'GBP', 'CAD', 'USD'] as Currency[]) {
	checkLen(quitLine(BIG, cur), `quit caption ${cur}`);
	hear(quitNoticeText({ at: t0, notice: { arrears: BIG, until: t0 + 3 * DAY, landlord: 'Brother Kunle, upstairs (also Nigerian)', unit: 'ROOM AND PARLOUR' } }, HANDLE16));
}
// Japa Houses (PROPERTY-SPEC §4.5): the Keys card (every house, every way you got it, from every home you could be leaving),
// the Uncle Bayo card and the Japa-or-Landlord fork, at ₦999,999,999
{
	const froms = Object.values(ABROAD_HOUSING).flatMap((t) => Object.values(t).map((h) => fromPhrase(h.name)));
	for (const d of Object.values(CONFIG.PROPERTIES))
		for (const how of ['bought', 'remote', 'fromLandlord', 'mummy'] as const) {
			for (const from of [undefined, ...froms]) checkLen(keysLine({ how, name: d.name, rentPaid: BIG, from, abroad: 'Houston' }), `keys caption ${d.name}/${how}`);
			const l: Letter = { id: 'DOO/NG/26/000001', kind: 'keys', at: t0, amount: BIG, cur: 'NGN', rentPaid: BIG, house: { name: d.name, area: d.short, city: d.city, key: 'k', title: 'cofo', how } };
			hearLetter(l);
			checkLen(captionFor(l), `keys caption from fields ${d.name}/${how}`);
		}
	for (const camry of [true, false]) {
		checkLen(bayoLine(BIG, BIG, camry), `bayo caption ${camry}`);
		hearLetter({ id: 'AUD/NG/26/000001', kind: 'bayo', at: t0, amount: BIG, cur: 'NGN', bayo: { said: BIG, found: BIG, weeks: 4, camry } });
	}
	for (const d of Object.values(CONFIG.PROPERTIES)) for (const car of [null, ...Object.values(CONFIG.CARS).map((c) => c.name)]) checkLen(forkLine(BIG, 'a Canadian student visa', d.name, car), `fork caption ${d.name}/${car}`);
	checkLen(forkLine(BIG, 'a UK work visa', null, null), 'fork caption, nothing affordable');
	// the THIS HOUSE IS NOT FOR SALE card, on every house
	for (const d of Object.values(CONFIG.PROPERTIES)) checkLen(signLine(d.name), `sign caption ${d.name}`);
	// every house event: its text with the longest names filled in, and its option lines, heard for the banned scan
	for (const e of CONFIG.HOUSE_EVENTS) {
		hear(e.text.replace(/\{(\w+)\}/g, 'Lekki Phase 1'));
		for (const o of e.options) {
			hear(o.label);
			hear(o.log);
		}
	}
	// new short copy (PROPERTY-SPEC §4, the property system): every house event option label and log (each chance branch, the
	// longest names filled in), quirk, tenant signal, landlord card line, rule name, headline and the rules-board line ≤ 140;
	// the quit-notice push for every landlord at ₦999,999,999 in every currency; a house event's text no longer than the
	// longest event text the game already shows (the event card holds it)
	{
		const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => (k === 'amount' ? '999,999,999' : 'Face-me-I-face-you compound, Mushin'));
		const oldTexts = CONFIG.EVENTS.filter((e) => !CONFIG.HOUSE_EVENTS.includes(e)).map((e) => e.text.length);
		const cardMax = Math.max(...oldTexts);
		for (const e of CONFIG.HOUSE_EVENTS) {
			expect(fill(e.text).length <= cardMax, `house event ${e.key}: its text fits the event card (${fill(e.text).length} ≤ ${cardMax}, the longest event text today)`);
			for (const o of e.options) {
				checkLen(o.label, `house event ${e.key} option ${o.key}: label`);
				for (const l of [o.log, o.effect.log, o.effect.chance?.then.log, o.effect.chance?.else.log]) if (l) checkLen(fill(l), `house event ${e.key} option ${o.key}: log`);
			}
		}
		for (const [k, q] of Object.entries(CONFIG.QUIRKS)) {
			checkLen(q.name, `quirk ${k} name`);
			checkLen(q.copy, `quirk ${k} copy`);
		}
		for (const [k, t] of Object.entries(CONFIG.TENANT_TYPES)) for (const s of t.signals) checkLen(s, `tenant ${k} signal`);
		for (const [k, l] of Object.entries(CONFIG.LANDLORDS)) for (const f of ['name', 'short', 'where', 'board', 'covered'] as const) checkLen(l[f], `landlord ${k} ${f}`);
		for (const [k, r] of Object.entries(CONFIG.LANDLORD_RULES)) checkLen(r.name, `rule ${k}`);
		for (const n of Object.values(CONFIG.HPI_NEWS).flat()) checkLen(n.text, 'house price headline');
		checkLen(CONFIG.RULES_LINE, 'the rules-board line');
		for (const [k, d] of Object.entries(CONFIG.PROPERTIES)) {
			checkLen(d.name, `property ${k} name`);
			if (d.real) checkLen(d.real, `property ${k} real-price chip`);
		}
		for (const [city, key, cur] of [['lagos', 'facemeface', 'NGN'], ['london', 'room', 'GBP'], ['toronto', 'room', 'CAD'], ['houston', 'room', 'USD']] as const)
			for (const landlord of Object.keys(CONFIG.LANDLORDS)) {
				const p = Object.assign({ id: 1, ...newPlayer(1, HANDLE16, 'hustler', t0, 'lagos', 'uk') } as PlayerState, { city, housing: key, currency: cur, phase: city === 'lagos' ? 'ng' : 'abroad' });
				p.leases = { [city]: { key, rent: 1_00, cur, since: t0, paidUntil: t0, paid: 0, caution: 0, arrears: BIG, notice: { at: t0, until: t0 + DAY, why: 'arrears' }, landlord } };
				const push = noticePush(p);
				expect(!!push, `the quit-notice push is ready for ${landlord} (${cur})`);
				if (push) {
					checkLen(push.body, `quit-notice push ${landlord} ${cur}`);
					checkLen(push.title, `quit-notice push title ${landlord}`);
				}
			}
	}
}
checkLen(forbesLine(99999, BIG, BIG), 'forbes caption');
for (const d of DESTS_ALL) for (const r of ROUTES_ALL) for (const dec of [false, true]) {
	checkLen(officialText(d, r, dec), `official ${d}/${r}/${dec}`);
	checkLen(officialShort(d, r, dec), `official short ${d}/${r}/${dec}`);
}
checkLen(affidavitLines({ amount: BIG, who: 'x', story: 'y', back: 'z' }, HANDLE16)[0], 'affidavit oath with a 16-character handle');
expect(tooLong.length === 0, `every joke, official, note and caption ≤ ${MAX_LINE} chars (longest ${longest.len}: ${longest.s})`);
for (const t of tooLong.slice(0, 10)) console.log(`   too long: ${t}`);
// money agrees with the engine
let moneyOk = true;
for (const cur of ['NGN', 'GBP', 'CAD', 'USD'] as Currency[]) for (const v of [0, 1, 99, 100, 12_345, 1_000_000_00, BIG, 53_550]) if (money(v, cur) !== fmtMoney(v, cur)) moneyOk = false;
expect(moneyOk, "letters.money matches the engine's fmtMoney");
// ids
const id = letterId('refused', 42, t0, 'uk');
expect(/^EYD\/UK\/26\/\d{6}$/.test(id) && id === letterId('refused', 42, t0, 'uk') && id !== letterId('refused', 43, t0, 'uk'), `letter ids: hash-based and stable (${id})`);
expect(/^AFF\/NG\/26\/\d{6}$/.test(letterId('scammed', 42, t0)), 'scammed letters carry the NG code');
{
	const holder = { id: 9, letters: [] as Letter[] };
	for (let i = 0; i < 20; i++) pushLetter(holder, { kind: i % 2 ? 'refused' : 'scammed', at: t0, dest: i % 2 ? 'ca' : undefined });
	const ids = new Set(holder.letters.map((l) => l.id));
	expect(holder.letters.length === LETTER_CAP && ids.size === LETTER_CAP, `letters cap at ${LETTER_CAP} with unique ids even within one millisecond (${holder.letters.length}, ${ids.size} ids)`);
	expect(holder.letters.every((l) => l.at === t0), 'a letter pushed in the same millisecond keeps its `at` (the id is salted instead)');
	const typed = pushLetter({ id: 11, letters: [] }, { kind: 'scammed', at: t0, who: 'Proof-of-funds "loan"', story: "Agent Emeka's page now sells 'wigs'.", back: 'POS', line: "Lost it. 'Data capture failed.' 🥲" });
	expect([typed.who, typed.story, typed.line].every((x) => !!x && !/['"]/.test(x)) && typed.story === 'Agent Emeka’s page now sells ‘wigs’.', `letters are stored in typographer's quotes (${typed.who} / ${typed.story} / ${typed.line})`);
	expect(smartQuotes(smartQuotes("'a' \"b\" c's")) === '‘a’ “b” c’s', 'smartQuotes is idempotent and gets apostrophes right');
	const order = { id: 10, letters: [] as Letter[] };
	for (let i = 0; i < 15; i++) pushLetter(order, { kind: 'landed', at: t0 + i * HOUR, line: String(i) });
	expect(order.letters.map((l) => l.line).join() === '14,13,12,11,10,9,8,7,6,5,4,3', `newest first, oldest dropped (${order.letters.map((l) => l.line).join()})`);
}

// ---------- engine harness ----------
type Q = number[];
// SIM-SPEC §1.6: the letters and moments are what these check, not where you stand: no place check
const ctxOf = (now: number, queue: Q = [], placeIds: string[] = [], timeScale = 1): Ctx => ({ now, rng: () => (queue.length ? queue.shift()! : 0.99), timeScale, betSalt: 'share-checks', placeIds, anywhere: true });
let nextId = 1000;
const fresh = (patch: Partial<PlayerState> = {}): PlayerState => {
	const p = Object.assign({ id: nextId++, ...newPlayer(1, HANDLE16, 'hustler', t0 - 30 * DAY, 'lagos', 'uk') } as PlayerState, { letters: [], refusalsTotal: 0, japaSpent: 0, lastTickAt: t0, rentDueAt: t0 + 3 * DAY, loan: null }, patch);
	return p;
};
const planFor = (dest: Dest, route: Route, patch: Partial<Plan> = {}): Plan => ({
	dest, route, hasOffer: true, offerApps: 3, depositPaid: true, visa: 'none', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0,
	inPool: false, nextDrawAt: null, draws: 0, ticket: false, interviewQ: null, ...patch
});
/**
 * a Lagos applicant who can afford anything; `poor` savings sit just over the POF. Their savings have sat there all along: the
 * proof-of-funds statement (src/lib/game/funds.ts) is backdated, so the UK hold is met (these checks are about the letters)
 */
const applicant = (dest: Dest, route: Route, patch: Partial<PlayerState> = {}) => {
	const p = fresh({ passport: 'ok', english: 70, cash: 50_000_000_00, savings: 50_000_000_00, energy: 100, vibes: 80, job: 'techbro', jobLevel: 4, plan: planFor(dest, route), ...patch });
	p.funds = { cur: p.currency, since: 0, rows: [{ at: 0, bal: p.savings }], loose: [], lumps: [] };
	return p;
};
const bad = (logs: LogLine[]) => logs.filter((l) => l.kind === 'bad').map((l) => l.text);
const endsRight = (s: string) => /(\p{Extended_Pictographic}|\p{Regional_Indicator})\p{Emoji_Modifier}?️?$/u.test(s.trim()) || /["”'’]$/.test(s.trim());
const badLines: { src: string; text: string }[] = [];
const collect = (src: string, logs: LogLine[]) => {
	for (const t of bad(logs)) badLines.push({ src, text: t });
	for (const l of logs) hear(l.text);
};
/** apply, then tick to the decision */
function decide(p: PlayerState, applyQueue: Q, tickQueue: Q = []) {
	const logs = act(p, { type: 'applyVisa' }, ctxOf(t0, applyQueue));
	const at = p.plan!.visaReadyAt!;
	const before = (p.letters ?? []).length;
	const lettersAfterApply = JSON.stringify(p.letters);
	const tl = tick(p, ctxOf(at + MIN, tickQueue));
	return { logs, tl, at, before, lettersAfterApply };
}
const hustle = (p: PlayerState, key: string, kind: string, now = t0) => {
	const h = HUSTLES[key];
	const total = h.outcomes.reduce((a, o) => a + o.w, 0);
	let acc = 0;
	let x = 0.5;
	for (const o of h.outcomes) {
		if (o.kind === kind) {
			x = (acc + o.w / 2) / total;
			break;
		}
		acc += o.w;
	}
	p.energy = 100;
	p.cash = Math.max(p.cash, h.price + 1);
	return act(p, { type: 'hustle', key }, ctxOf(now, [x]));
};

// ---------- §5: a scenario per letter kind ----------
section('§5 letters from the real engine');

// refused, ordinary, through tick
{
	const p = applicant('uk', 'study', { savings: toNaira(1_600_00, 'GBP', t0), job: null, housing: 'squat', english: 62 });
	const { tl, lettersAfterApply } = decide(p, [0.99, 0.99]);
	collect('resolveVisa refused', tl);
	const l = p.letters![0];
	expect(lettersAfterApply === '[]', 'no letter exists while the decision is pending (nothing pre-revealed)');
	expect(!!l && l.kind === 'refused' && l.dest === 'uk' && (l.reasons?.length ?? 0) >= 1, `refusal pushes a refused letter (${l?.kind})`);
	const feed = bad(tl).find((t) => t.includes('REFUSED')) ?? '';
	expect(!!l && feed.includes(l.reasons![0].joke), 'the feed line and the card show the same primary reason');
	expect(!!l && l.amount === ROUTES.uk.study.visaFee && l.cur === 'GBP' && (l.naira ?? 0) > 0 && l.odds !== undefined && l.attempt === 1 && !!l.line, 'refused letter carries fee (GBP + naira), odds, attempt and caption');
	expect(p.plan?.refusals === 1 && p.refusalsTotal === 1 && p.plan.visa === 'refused', 'refusals counted on the plan and all-time');
	expect(!!p.plan?.appSnap && p.plan.appSnap.parts.every((x) => !!x.key), 'applyVisa takes the application snapshot with keyed odds parts');
	console.log(`   refused: ${l?.line}`);
	hearLetter(l);
	// apply again twice more: the third letter is attempt 3 and says so
	for (let i = 0; i < 2; i++) {
		p.energy = 100;
		const r = decide(p, [0.99, 0.99]);
		collect('resolveVisa refused again', r.tl);
	}
	expect(p.letters![0].attempt === 3 && p.refusalsTotal === 3, `attempt 3 after three refusals (${p.letters![0].attempt})`);
}
// refused for a fake offer: the plan dies, the letter must still appear (the no-card bug)
{
	const p = applicant('uk', 'study', { plan: planFor('uk', 'study', { hasOffer: false, depositPaid: false }) });
	collect('hustle fakeOffer', hustle(p, 'agentEmeka', 'fakeOffer'));
	expect((p.letters ?? []).length === 0 && p.plan?.offerBy === 'agentEmeka', 'a fake offer leaves no letter before the embassy reveals it');
	p.plan!.depositPaid = true;
	const { tl, lettersAfterApply } = decide(p, [0.99, 0.99]);
	collect('resolveVisa fakeOffer', tl);
	expect(!lettersAfterApply.includes('template') && lettersAfterApply === '[]', 'no letter mentions the fake before the decision');
	expect(p.plan === null, 'the deception refusal kills the plan');
	const [r, s] = p.letters!;
	expect(r?.kind === 'refused' && r.deception === true && r.reasons?.[0].key === 'fakeOffer' && !!r.until, `the deception refusal still pushes a refused letter (${r?.kind}, ${r?.reasons?.[0].key})`);
	expect(s?.kind === 'scammed' && s.who === smartQuotes(HUSTLES.agentEmeka.name) && s.amount === HUSTLES.agentEmeka.price, `the fake offer is revealed as a scammed letter (${s?.kind}, ${s?.who})`);
	expect(bad(tl).some((t) => t.includes('REFUSED for deception') && t.includes('free-template') || t.includes('the template')), 'the deception feed line uses the rewritten copy');
	console.log(`   deception: ${r?.line}\n   affidavit: ${s?.line}`);
	hearLetter(r);
	hearLetter(s);
}
// refused for a flagged statement, via the CoS seller on the UK work route, both lies at once
{
	const p = applicant('uk', 'work', { savings: 0, job: 'nurse', jobLevel: 3, plan: planFor('uk', 'work', { hasOffer: false }) });
	collect('hustle cos fakeOffer', hustle(p, 'cosSeller', 'fakeOffer'));
	collect('hustle pofCaught', hustle(p, 'pofLoan', 'pofCaught'));
	expect((p.letters ?? []).length === 0, 'a flagged statement leaves no letter before the embassy reveals it');
	const { tl } = decide(p, [0.99, 0.99]);
	collect('resolveVisa pof+fake', tl);
	const kinds = p.letters!.map((l) => l.kind).join();
	expect(kinds === 'refused,scammed,scammed', `both scams revealed with the refusal (${kinds})`);
	const ats = new Set(p.letters!.map((l) => l.at));
	const ids = new Set(p.letters!.map((l) => l.id));
	const byAt = [...p.letters!].sort((x, y) => y.at - x.at).map((l) => l.kind).join();
	expect(ats.size === 1 && ids.size === 3 && byAt === kinds, `letters pushed together share one \`at\`, unique ids, and sorting by \`at\` keeps the refusal first (${byAt})`);
	const nest = (x: string) => smartQuotes(x).replace(/“/g, '‘').replace(/”/g, '’');
	expect(p.letters!.some((l) => l.kind === 'scammed' && l.who === nest(HUSTLES.cosSeller.name)) && p.letters!.some((l) => l.kind === 'scammed' && l.who === nest(HUSTLES.pofLoan.name)), `CoS seller and POF loan affidavits, names quoted inside quotes (${p.letters!.map((l) => l.who).join(' / ')})`);
	const oath = affidavitLines(p.letters!.find((l) => l.who?.startsWith('Proof'))!, HANDLE16)[1];
	expect(oath === 'That I paid ₦150,000 to “Proof-of-funds ‘loan’ for 48 hours”.', `the oath nests the hustle's quotes: ${oath}`);
	// a story is sworn (first person) and read on the Moment (second person): it must not say "your" or "you"
	const personal = p.letters!.filter((l) => l.kind === 'scammed' && /\b(you|your|yours)\b/i.test(l.story ?? ''));
	expect(personal.length === 0, `revealed scam stories read in either person (${personal.map((l) => l.story).join(' / ') || 'ok'})`);
	for (const l of p.letters!) hearLetter(l);
	console.log(`   cos: ${p.letters![1].line}\n   pof: ${p.letters![2].line}`);
	const q = applicant('ca', 'study', { savings: 0 });
	collect('hustle pofCaught ca', hustle(q, 'pofLoan', 'pofCaught'));
	const r = decide(q, [0.99, 0.99]);
	collect('resolveVisa pof', r.tl);
	expect(q.letters![0].reasons?.[0].key === 'pofFlagged' && q.letters![1].kind === 'scammed', 'flagged statement alone: refused + scammed');
}
// granted
{
	const p = applicant('ca', 'study', { savings: toNaira(10_000_00, 'CAD', t0), uni: { dept: 'cs', semester: 9, lectures: 0, grades: [3.8, 3.9], done: true }, homeCity: 'abuja', city: 'abuja' });
	const { tl } = decide(p, [0.01, 0.99]);
	collect('resolveVisa granted', tl);
	const l = p.letters![0];
	expect(l?.kind === 'granted' && !!l.note && l.home === 'abuja' && l.attempt === 1 && l.city === 'toronto', `grant pushes a granted letter (${l?.kind}: ${l?.note})`);
	expect(!!l?.line && l.line.includes('Goodbye, Wuse Market!') && l.line.includes('🇨🇦'), `granted caption: ${l?.line}`);
	expect(homeLine('ph') === 'Port Harcourt soot' && grantedLine('uk', 'ph', 50, 1).includes('Goodbye, Port Harcourt soot!') && goodbyeLine({ dest: 'uk', home: 'ph' }) === 'Next stop: London. Goodbye, Port Harcourt soot!', 'Port Harcourt says goodbye to its soot, with a comma');
	hearLetter(l);
	// then the ticket and the flight
	p.energy = 100;
	act(p, { type: 'buyTicket' }, ctxOf(t0 + DAY));
	const fl = act(p, { type: 'fly' }, ctxOf(t0 + DAY + HOUR));
	for (const x of fl) hear(x.text);
	const ld = p.letters![0];
	expect(ld?.kind === 'landed' && ld.city === 'toronto' && ld.status === 'student' && !!ld.stats && ld.stats.spent > 0 && ld.stats.apps === 3, `fly pushes a landed letter (${ld?.kind}, spent ${ld?.stats?.spent})`);
	expect(ld?.stats?.spent === p.japaSpent && p.japaSpent === toNaira(ROUTES.ca.study.visaFee, 'CAD', t0) + toNaira(ROUTES.ca.study.ticket, 'CAD', t0 + DAY), `japaSpent counts the visa fee and the ticket in naira on the day (${p.japaSpent})`);
	console.log(`   granted: ${l?.line}\n   landed: ${ld?.line}`);
	hearLetter(ld);
}
// the US interview: refused at the window, with the odds on the day
{
	const p = applicant('us', 'study', { savings: toNaira(3_000_00, 'USD', t0) });
	act(p, { type: 'applyVisa' }, ctxOf(t0));
	tick(p, ctxOf(p.plan!.visaReadyAt! + MIN, [0.99, 0.0]));
	expect(p.plan?.visa === 'interview', 'US study goes to interview');
	const q = p.plan!.interviewQ!;
	const logs = act(p, { type: 'answerInterview', choice: q === 'why' ? 'stay' : q === 'funds' ? 'gofundme' : 'none' }, ctxOf(t0 + DAY, [0.99]));
	collect('resolveVisa interview', logs);
	const l = p.letters![0];
	expect(l?.kind === 'refused' && l.odds === Math.round(Math.max(3, p.plan!.visaOdds * 100 - 20)), `interview refusal letter carries the odds on the day (${l?.odds})`);
	hearLetter(l);
}
// scammed: every hustle outcome that takes your money in plain sight
{
	const cases: [string, string, boolean][] = [
		['agentEmeka', 'vanish', true],
		['ieltsCentre', 'testBan', true],
		['passportExpress', 'nothing', true],
		['slotAgent', 'nothing', false],
		['prophetSeed', 'vanish', true],
		['prophetSeed', 'nothing', false],
		['babaCharm', 'vanish', true],
		['madamRonkeConnect', 'vanish', true],
		['madamRonkeConnect', 'nothing', false],
		['agentEmeka', 'offer', false],
		['pofLoan', 'pofPass', false]
	];
	for (const [key, kind, letter] of cases) {
		const p = applicant('uk', 'study', { plan: planFor('uk', 'study', { hasOffer: false }), passport: key === 'passportExpress' ? 'none' : 'ok', english: key === 'ieltsCentre' ? 60 : 70, job: 'okada', jobLevel: 2 });
		const logs = hustle(p, key, kind);
		collect(`hustle ${key}/${kind}`, logs);
		const got = (p.letters ?? []).filter((l) => l.kind === 'scammed');
		expect(got.length === (letter ? 1 : 0), `${key} ${kind}: ${letter ? 'an affidavit' : 'no letter'} (${got.length})`);
		if (got[0]) {
			expect(got[0].back === 'keke driver life' && got[0].amount === HUSTLES[key].price && got[0].story === smartQuotes(HUSTLES[key].outcomes.find((o) => o.kind === kind)!.text), `${key}: affidavit fields (back "${got[0].back}")`);
			hearLetter(got[0]);
			console.log(`   ${key}: ${got[0].line}`);
		}
		expect((p.japaSpent ?? 0) === HUSTLES[key].price, `${key}: japaSpent counts the hustle`);
	}
}
// §2: a hidden roll reads exactly like its honest twin, and cannot be rerolled
section('§2 hidden hustle rolls');
{
	for (const [key, h] of Object.entries(HUSTLES)) {
		const text = (k: string) => h.outcomes.find((o) => o.kind === k)?.text;
		if (text('fakeOffer') !== undefined) expect(text('fakeOffer') === text('offer'), `${key}: a fake offer and a real one print the same text ("${text('offer')}")`);
		if (text('pofCaught') !== undefined) expect(text('pofCaught') === text('pofPass'), `${key}: a flagged statement and a clean one print the same text`);
	}
	const strip = (p: PlayerState) => {
		const c = structuredClone(p) as PlayerState & { plan: Record<string, unknown> | null };
		if (c.plan) for (const k of ['fakeOffer', 'pofFlagged', 'visaOutcome']) delete c.plan[k];
		return JSON.stringify({ ...c, id: 0 });
	};
	for (const [key, twin] of [['agentEmeka', ['offer', 'fakeOffer']], ['cosSeller', ['offer', 'fakeOffer']], ['pofLoan', ['pofPass', 'pofCaught']]] as const) {
		const route: Route = key === 'cosSeller' ? 'work' : 'study';
		const mk = () => applicant('uk', route, { id: 4242, job: 'nurse', jobLevel: 3, plan: planFor('uk', route, { hasOffer: key === 'pofLoan' }) });
		const a = mk();
		const b = mk();
		const la = hustle(a, key, twin[0]);
		const lb = hustle(b, key, twin[1]);
		expect(JSON.stringify(la) === JSON.stringify(lb), `${key}: ${twin[0]} and ${twin[1]} give the same feed (${la.map((x) => x.text).join(' | ')})`);
		expect(strip(a) === strip(b), `${key}: ${twin[0]} and ${twin[1]} leave the same visible state (score ${a.score}/${b.score}, milestones ${a.milestones.join()}/${b.milestones.join()})`);
	}
	// no second statement while one stands: a "pass" can no longer wash a flag off
	const p = applicant('uk', 'study', { savings: 0 });
	hustle(p, 'pofLoan', 'pofCaught');
	let threw = '';
	try {
		hustle(p, 'pofLoan', 'pofPass');
	} catch (e) {
		threw = (e as Error).message;
	}
	expect(!!threw && p.plan!.pofFlagged === true, `the POF loan cannot be bought again while a statement stands ("${threw}")`);
}

// deported: a second arrest abroad, and a report
{
	const p = fresh({ phase: 'abroad', city: 'london', currency: 'GBP', status: 'student', housing: 'room', cash: 500_00, savings: 1_200_00, landedAt: t0 - 9 * 7 * DAY, recordAbroad: 1, record: 1, energy: 100, homeCity: 'ph' });
	const logs = act(p, { type: 'steal', key: 'shoplift' }, ctxOf(t0, [0.0], ['tesco']));
	collect('steal deported', logs);
	const l = p.letters![0];
	expect(p.phase === 'ng' && l?.kind === 'deported' && l.city === 'london' && l.dest === 'uk' && l.weeks === 9 && !!l.until && (l.who ?? '').includes('‘shoplifting’'), `steal → deportHome pushes a deported letter (${l?.kind}, ${l?.weeks} weeks, ${l?.who})`);
	console.log(`   deported: ${l?.line}`);
	hearLetter(l);
	for (const city of ['toronto', 'houston'] as City[]) {
		const q = fresh({ phase: 'abroad', city, currency: city === 'toronto' ? 'CAD' : 'USD', status: 'worker', housing: 'room', cash: 5_000_00, savings: 9_000_00, landedAt: t0 - 2 * 7 * DAY });
		const dl: LogLine[] = [];
		deportHome(q, t0, dl, 'Somebody reported your 48-hour bank statement. Immigration looked again. It was not a long look.', 1);
		collect(`deportHome ${city}`, dl);
		expect(q.letters![0]?.kind === 'deported' && q.letters![0].city === city, `deportHome from ${city} pushes a letter`);
		hearLetter(q.letters![0]);
	}
}
// fx and turned back are items 8 and 10: their captions and cards are ready; the engine pushes them when those ship
{
	const fx: Letter = { id: letterId('fx', 1, t0, 'uk'), kind: 'fx', at: t0, dest: 'uk', amount: 346_00, cur: 'GBP' };
	const tb: Letter = { id: letterId('turnedBack', 1, t0, 'uk'), kind: 'turnedBack', at: t0, dest: 'uk', route: 'study', city: 'london' };
	for (const l of [fx, tb]) {
		hearLetter(l);
		expect(captionFor(l).length <= MAX_LINE && momentCopy(l).title.length > 0, `${l.kind}: caption and moment copy ready`);
	}
}

// ---------- §4: the fail-state copy ----------
section('§4 fail-state copy');
{
	// eviction, at home and abroad (PROPERTY-SPEC §2.1): a shortfall serves a quit notice; the locks change when it runs out
	for (const [city, housing, cur, phase] of [['lagos', 'selfcon', 'NGN', 'ng'], ['abuja', 'maitama', 'NGN', 'ng'], ['london', 'room', 'GBP', 'abroad'], ['toronto', 'bachelor', 'CAD', 'abroad'], ['houston', 'apt', 'USD', 'abroad']] as const) {
		const p = fresh({ city, housing, currency: cur, phase, cash: 0, savings: 1_00, rentDueAt: t0, lastTickAt: t0 - MIN });
		const logs = tick(p, ctxOf(t0 + MIN));
		collect(`eviction ${city} notice`, logs);
		expect(p.housing === housing && bad(logs).some((t) => /quit notice|notice to quit/i.test(t)), `a shortfall in ${city} serves a notice, not an eviction: ${bad(logs)[0]}`);
		const later = tick(p, ctxOf(t0 + 7 * DAY + MIN));
		collect(`eviction ${city}`, later);
		expect(bad(later).some((t) => /You are now (squatting|on the couch)/.test(t)), `eviction in ${city} when the notice runs out: ${bad(later)[0]}`);
	}
	// a room you kept in another city
	{
		const p = fresh({ city: 'lagos', housing: 'squat', cash: 0, savings: 0, rentDueAt: t0, lastTickAt: t0 - MIN });
		p.leases.abuja = { key: 'maitama', rent: ABROAD_HOUSING.abuja.maitama.rent, cur: 'NGN', since: t0 - 7 * DAY, paidUntil: t0, paid: 0, caution: 0, arrears: 0, notice: null, landlord: 'chief' };
		collect('eviction other home notice', tick(p, ctxOf(t0 + MIN)));
		collect('eviction other home', tick(p, ctxOf(t0 + 7 * DAY + MIN)));
		expect(!p.leases.abuja && p.housing === 'squat', 'the other city\'s landlord changes the locks, you stay where you are');
	}
	// steal: caught at home, caught abroad (first time), caught abroad as a citizen
	{
		const p = fresh({ energy: 100, cash: 1_000_00 });
		collect('steal ng', act(p, { type: 'steal', key: 'phoneSnatch' }, ctxOf(t0, [0.0], ['ojuelegba'])));
		expect(p.lastCrime === 'phoneSnatch', 'an arrest records the charge for the next refusal letter');
		const q = fresh({ phase: 'abroad', city: 'houston', currency: 'USD', status: 'worker', housing: 'room', cash: 50_00, landedAt: t0 - 3 * 7 * DAY, energy: 100 });
		collect('steal abroad', act(q, { type: 'steal', key: 'tillDip' }, ctxOf(t0, [0.0], ['heb'])));
		const c = fresh({ phase: 'abroad', city: 'toronto', currency: 'CAD', status: 'citizen', housing: 'room', cash: 50_00, landedAt: t0 - 90 * 7 * DAY, energy: 100, recordAbroad: 5 });
		collect('steal citizen', act(c, { type: 'steal', key: 'shoplift' }, ctxOf(t0, [0.0], ['eaton'])));
		expect(c.phase === 'abroad', 'citizens are not deported');
	}
	// hustles: every bad outcome of every hustle
	for (const [key, h] of Object.entries(HUSTLES)) {
		for (const o of h.outcomes) {
			if (!['vanish', 'nothing', 'testBan'].includes(o.kind)) continue;
			const p = applicant('uk', 'study', { plan: planFor('uk', 'study', { hasOffer: false }), passport: h.stage === 'passport' ? 'none' : 'ok', english: 60 });
			collect(`hustle ${key}/${o.kind}`, hustle(p, key, o.kind));
		}
	}
	// pool draws and offer rejections: variants by hash32(`${id}:${count}`)
	{
		const seenDraw = new Set<string>();
		for (const dest of ['ca', 'us'] as Dest[]) {
			const p = applicant(dest, 'work', { plan: planFor(dest, 'work', { hasOffer: false, inPool: true, nextDrawAt: t0 }) });
			for (let i = 0; i < 6; i++) {
				const logs = tick(p, ctxOf(p.plan!.nextDrawAt! + MIN));
				for (const t of bad(logs)) {
					seenDraw.add(t.replace(/#\d+/, '#n'));
					hear(t);
					expect(/\d/.test(t) && endsRight(t), `draw lost line: ${t}`);
				}
			}
		}
		expect(seenDraw.size === FAIL_COPY.drawLost.ca!.length + FAIL_COPY.drawLost.us!.length, `every draw-lost variant shows up across draws (${seenDraw.size})`);
		const seenOffer = new Set<string>();
		for (const route of ROUTES_ALL) {
			const p = applicant('uk', route, { job: 'nurse', jobLevel: 3, plan: planFor('uk', route, { hasOffer: false, offerApps: 0 }) });
			for (let i = 0; i < 8; i++) {
				p.energy = 100;
				const logs = act(p, { type: 'applyOffer' }, ctxOf(t0, [0.999]));
				for (const t of bad(logs)) {
					seenOffer.add(t.replace(/#\d+/, '#n'));
					hear(t);
					expect(/\d/.test(t) && endsRight(t), `offer rejected line: ${t}`);
				}
			}
		}
		expect(seenOffer.size === 4, `both study and both work rejection variants show up (${seenOffer.size})`);
	}
	// the property system's fail states (PROPERTY-SPEC §4.1): 24 random lives of renting, owning and letting (broke and flush,
	// weeks skipped, fly, deport with things abroad, return), every bad line from the house actions and the property tick:
	// quit notices, evictions, held pieces, tenants who japa, notices ran out, deported with things abroad
	{
		const PROPISH = /rent|landlord|notice|tenant|caution|advance|house|compound|self-con|flat|estate|Alert don land|Uncle Bayo|Mummy|applicant|locks|keys|deed|title|mechanic|holding your|Jide|agent|kept your things/i;
		let sd = 99;
		const rnd = () => ((sd = (sd * 1664525 + 1013904223) % 4294967296) / 4294967296);
		const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
		const ACTS = new Set<string>(['move', 'endLease', 'payArrears', 'buyHome', 'buyMyRental', 'moveIn', 'sellHome', 'listHome', 'unlistHome', 'pickTenant', 'passApplicant', 'tenant', 'repairHome', 'perfectTitle', 'paintSign', 'homeUse', 'setManager', 'audit', 'houseSettings']);
		let lines = 0;
		const take = (src: string, logs: LogLine[], all: boolean) => {
			const mine = logs.filter((l) => all || PROPISH.test(l.text));
			lines += mine.length;
			collect(`property ${src}`, mine);
		};
		for (let run = 0; run < 24; run++) {
			const TS = run % 2 ? 2000 : 1;
			let t = t0 + run * 3 * DAY;
			let p = fresh({ cash: 40_000_000 * 100, savings: 0, passport: 'ok', lastTickAt: t, rentDueAt: t + 3 * DAY });
			const c = (now: number): Ctx => ({ now, rng: rnd, timeScale: TS, betSalt: 'share-checks', anywhere: true });
			act(p, { type: 'move', key: 'facemeface' }, c(t));
			act(p, { type: 'homeEdit', rev: p.rooms.lagos!.rev, ops: ['tv', 'mattress'].map((key, i) => ({ op: 'buy' as const, tmp: -(i + 1), key })) }, c(t));
			for (let i = 0; i < 300 && p.phase !== 'done'; i++) {
				t += rnd() < 0.08 ? Math.round((1 + rnd() * 3) * 7 * DAY) : Math.round(Math.exp(Math.log(1_000) + rnd() * (Math.log(3 * DAY) - Math.log(1_000))));
				take('tick', tick(p, c(t)), false);
				const x = p.props.length ? pick(p.props) : undefined;
				const tu = x ? x.units.map((u, k) => (u.tenant ? k : -1)).filter((k) => k >= 0) : [];
				const opts: (Action | 'broke' | 'payday' | 'fly' | 'deport')[] = [
					{ type: 'move', key: pick(Object.keys(ABROAD_HOUSING[p.city])), agent: pick(['verified', 'street', undefined] as const) },
					{ type: 'endLease', city: p.city },
					{ type: 'payArrears', city: p.city },
					{ type: 'buyHome', city: pick(['lagos', 'abuja', 'ph'] as const), week: lagosWeek(t), listing: Math.floor(rnd() * 5) },
					{ type: 'buyMyRental' },
					'broke', 'broke', 'payday',
					...(p.phase === 'ng' ? [{ type: 'travel', to: pick(['lagos', 'abuja', 'ph'] as const), mode: 'bus', giveUp: rnd() < 0.5 } as Action, rnd() < 0.3 ? ('fly' as const) : ('payday' as const)] : [rnd() < 0.3 ? ('deport' as const) : ('payday' as const), rnd() < 0.05 ? ({ type: 'returnHome' } as Action) : ('payday' as const)]),
					...(p.pendingEvent ? [{ type: 'resolveEvent', choice: pick(p.pendingEvent.options).key } as Action] : []),
					...(p.held ? [{ type: 'payArrears', city: p.held.city } as Action] : []),
					...(x
						? ([
								{ type: 'moveIn', prop: x.id }, { type: 'sellHome', prop: x.id }, { type: 'unlistHome', prop: x.id }, { type: 'repairHome', prop: x.id }, { type: 'perfectTitle', prop: x.id },
								{ type: 'paintSign', prop: x.id }, { type: 'homeUse', prop: x.id, use: pick(['vacant', 'family', 'mummy'] as const) }, { type: 'setManager', prop: x.id, manager: pick(['agent', 'family'] as const) },
								{ type: 'audit', prop: x.id, how: pick(['call', 'lawyer', 'visit'] as const) },
								{ type: 'listHome', prop: x.id, ask: pick([85, 100, 115, 130] as const), rules: Object.keys(CONFIG.LANDLORD_RULES).filter(() => rnd() < 0.25).slice(0, 3), manager: pick(['agent', 'family'] as const) },
								...(x.applicants?.[0] ? [{ type: 'pickTenant', prop: x.id, seed: x.applicants[0].seed }, { type: 'pickTenant', prop: x.id, seed: x.applicants[0].seed }] : []),
								...(tu.length ? [1, 2].map(() => ({ type: 'tenant', prop: x.id, unit: pick(tu), do: pick(['remind', 'notice', 'forgive', 'renew', 'release'] as const), rise: pick([0, 5, 10, 20] as const) })) : [])
							] as Action[])
						: [])
				];
				const a = pick(opts);
				if (a === 'broke') {
					p.cash = 0;
					p.savings = 0;
					continue;
				}
				if (a === 'payday') {
					p.cash += p.currency === 'NGN' ? 500_000 * 100 : 800 * 100;
					continue;
				}
				const snap = structuredClone(p);
				try {
					if (a === 'fly') {
						p.plan = planFor(pick(['uk', 'ca', 'us'] as const), 'study', { visa: 'granted', ticket: true });
						take('fly', act(p, { type: 'fly' }, c(t)), false);
					} else if (a === 'deport') {
						const dl: LogLine[] = [];
						deportHome(p, t, dl, 'Share checks.', TS);
						take('deportHome', dl, false);
					} else if (a.type === 'resolveEvent') {
						// only the house events' outcomes are the property system's copy
						const house = CONFIG.HOUSE_EVENTS.some((e) => e.key === p.pendingEvent?.key);
						const logs = act(p, a, c(t));
						if (house) take('house event', logs, true);
					} else take(a.type, act(p, a, c(t)), ACTS.has(a.type));
				} catch (e) {
					if (!(e instanceof GameError)) throw e;
					p = snap;
				}
			}
		}
		expect(lines > 1_000, `the property fail-state walk heard ${lines} property lines`);
		console.log(`   property walk: ${lines} property lines heard`);
	}
	// the §4 acceptance
	const srcs = ['resolveVisa', 'deportHome', 'eviction', 'steal', 'hustle', 'property'];
	for (const s of srcs) expect(badLines.some((b) => b.src.startsWith(s)), `§4 check covered ${s}`);
	const offenders = badLines.filter((b) => !/\d/.test(b.text) || !endsRight(b.text));
	expect(offenders.length === 0, `every bad log from ${srcs.join(', ')} (${badLines.length} lines) has a digit and ends with an emoji or a closing quote`);
	for (const o of offenders.slice(0, 20)) console.log(`   ${o.src}: ${o.text}`);
	console.log(`   ${badLines.length} bad lines checked, e.g.\n   ${[...new Set(badLines.map((b) => b.src.split(' ')[0]))].map((s) => badLines.find((b) => b.src.startsWith(s))!.text).join('\n   ')}`);
}

expect(longStories.length === 0, `every engine scam story fits the affidavit whole (≤ ${STORY_MAX} chars; ${longStories[0] ?? 'ok'})`);
{
	// every hustle outcome that becomes an affidavit: whole on the card, and true in either person
	const off: string[] = [];
	for (const [key, h] of Object.entries(HUSTLES))
		for (const o of h.outcomes)
			if (o.kind === 'vanish' || o.kind === 'testBan' || (o.kind === 'nothing' && h.price >= 100_000 * 100))
				if (o.text.length > STORY_MAX || /\b(you|your|yours)\b/i.test(o.text)) off.push(`${key}/${o.kind} (${o.text.length}): ${o.text}`);
	expect(off.length === 0, `every affidavit-making hustle story is ≤ ${STORY_MAX} chars and says no "you" (${off[0] ?? 'ok'})`);
}
{
	const fx = momentCopy({ id: 'x', kind: 'fx', at: t0, amount: 346_00, cur: 'GBP' });
	expect(fx.title.includes(FX_HEADLINE) && FX_HEADLINE.includes('of Your Dreams'), `the FX moment names a fictional bank: ${fx.title}`);
	const dp = momentCopy({ id: 'x', kind: 'deported', at: t0, city: 'london', until: t0 + 9 * DAY });
	expect(dp.body.includes('one middle seat') && BORDER.seat.startsWith('34E'), `the deported moment agrees with seat 34E: ${dp.body}`);
	const rf = momentCopy({ id: 'x', kind: 'refused', at: t0, dest: 'uk', reasons: [{ official: 'x', joke: "Address on file: 'Squatting at a friend's'. The officer has one question: which friend?" }] });
	expect(!/\.\./.test(rf.body) && !/['"]/.test(rf.body), `moment bodies: one full stop, typographer's quotes (${rf.body})`);
}

// ---------- banned authority names in anything said ----------
section('banned authority names');
// every string the game config can print (blurbs, events, hustles, jobs), not only what letters say
{
	const seen = new WeakSet<object>();
	const walk = (v: unknown) => {
		if (typeof v === 'string') hear(v);
		else if (v && typeof v === 'object' && !seen.has(v)) {
			seen.add(v);
			for (const x of Object.values(v)) walk(x);
		}
	};
	walk(CONFIG);
}
/** real bodies that are not on the blueprint's list but break "all authorities fictional" just the same */
const REAL_TOO = ['CBN', 'Central Bank of Nigeria', 'Lunar House'];
for (const s of [DISCLAIMER, REFUSED_OPENING, GRANTED_OPENING, ...Object.values(ISSUER), ...Object.values(COURT), ...Object.values(BORDER)]) hear(s);
for (const lines of [...Object.values(FAIL_COPY.drawLost), ...Object.values(FAIL_COPY.offerRejected)]) for (const t of lines ?? []) hear(t);
for (const h of Object.values(HUSTLES)) {
	hear(h.name);
	hear(h.blurb);
	for (const o of h.outcomes) hear(o.text);
}
const hits: string[] = [];
for (const s of said) for (const b of [...BANNED_AUTHORITIES, ...REAL_TOO]) if (s.toLowerCase().includes(b.toLowerCase())) hits.push(`${b}: ${s}`);
expect(hits.length === 0, `no generated or config string names a real authority (${said.size} strings scanned, config included)`);
for (const h of hits.slice(0, 10)) console.log(`   ${h}`);
// the rest of the source tree: reported, not failed (other roles own those files)
{
	const ROOT = path.resolve(import.meta.dirname, '..');
	const OWN = new Set(['src/lib/game/letters.ts', 'src/lib/game/engine.ts', 'src/lib/game/config.ts', 'src/lib/game/types.ts', 'src/lib/server/players.ts', 'src/lib/game/houses.ts', 'src/lib/game/property.ts', 'src/lib/game/money.ts']);
	const found: string[] = [];
	const scan = (dir: string) => {
		for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
			const f = path.join(dir, e.name);
			if (e.isDirectory()) scan(f);
			else if (/\.(ts|svelte|html|json)$/.test(e.name)) {
				const rel = path.relative(ROOT, f);
				const lines = fs.readFileSync(f, 'utf8').split('\n');
				lines.forEach((ln, i) => {
					if (rel === 'src/lib/game/letters.ts' && ln.includes('BANNED_AUTHORITIES =')) return;
					for (const b of [...BANNED_AUTHORITIES, ...REAL_TOO]) if (new RegExp(`\\b${b}\\b`).test(ln)) found.push(`${OWN.has(rel) ? 'OWN ' : ''}${rel}:${i + 1} ${b}`);
				});
			}
		}
	};
	scan(path.join(ROOT, 'src'));
	expect(!found.some((f) => f.startsWith('OWN ')), `no real authority named in letters.ts, engine.ts, config.ts, types.ts, players.ts, houses.ts, property.ts or money.ts (${found.filter((f) => f.startsWith('OWN ')).join(', ') || 'clean'})`);
	if (found.length) console.log(`   note, files owned elsewhere still name real authorities:\n   ${found.join('\n   ')}`);
}
// PROPERTY-SPEC §4.1 and owner decision 6: the property system's real names are banned, and so is EFCC, now that the yahoo
// event's 5 am raid is by "the Economic Crimes Squad of Your Dreams"
{
	const SPEC_41 = ['Airbnb', 'Booking.com', 'Rightmove', 'Zoopla', 'Zillow', 'Realtor.ca', 'PropertyPro', 'Nigeria Property Centre', 'LASBCA', 'Lagos State Building Control Agency', 'Federal Mortgage Bank', 'FMBN', 'HM Land Registry', 'Landlord and Tenant Board', 'Tenancy Deposit Scheme', 'Lekki Gardens', 'Adron Homes', 'Revolution Plus', 'LIRS', 'EFCC'];
	const banned = new Set<string>(BANNED_AUTHORITIES);
	expect(SPEC_41.every((b) => banned.has(b)), `every §4.1 name and EFCC is banned (${SPEC_41.filter((b) => !banned.has(b)).join(', ') || 'all'})`);
	const yahoo = JSON.stringify(CONFIG.EVENTS.find((e) => e.key === 'yahoo') ?? null);
	expect(/Economic Crimes Squad of Your Dreams/.test(yahoo) && !/EFCC/.test(yahoo), 'the yahoo raid is by "the Economic Crimes Squad of Your Dreams", not EFCC');
	expect(![...said].some((s) => /\bEFCC\b/.test(s)), 'nothing the game says names EFCC');
}
// proof of funds (funds.ts): the letters read the savings you applied with, not a lowest balance, for the rules that only ask
// for the funds to be there (Canada, the US). The statement is NOT backdated here: the savings arrived 10 days ago, from pay.
{
	for (const dest of ['ca', 'us'] as const) {
		const p = applicant(dest, 'study', { savings: 0, cash: 50_000_000_00 });
		const need = pofCheck(p, p.plan, t0, 1)!.need;
		p.savings = Math.round(need * 1.3);
		p.funds = { cur: p.currency, since: t0 - 60 * DAY, rows: [{ at: t0 - 60 * DAY, bal: 0, end: t0 - 10 * DAY }, { at: t0 - 10 * DAY, bal: p.savings }], loose: [], lumps: [] };
		const v = pofCheck(p, p.plan, t0, 1)!;
		decide(p, []);
		const snap = p.plan?.appSnap ?? null;
		expect(v.rule === 'available' && v.ok && !v.lump, `${dest}: savings of 10 days ago, from pay, pass the funds check (ok ${v.ok}, lump ${!!v.lump})`);
		const seasoned = (snap ?? null)?.seasonedNaira;
		const reasons = (p.letters ?? []).flatMap((l) => (l.kind === 'refused' ? (l.reasons ?? []).map((r) => r.key) : []));
		expect(!reasons.includes('unseasoned') && (seasoned === undefined || seasoned >= (snap?.pofNaira ?? 0)), `${dest}: the letters never say the money was unaged (seasoned ${seasoned}, reasons ${reasons.join(',') || 'none'})`);
	}
}
// the scanner itself works
expect(BANNED_AUTHORITIES.every((b) => `Refused by the ${b} today`.toLowerCase().includes(b.toLowerCase())), 'the banned-name scanner matches each banned name');

console.log(`\n${oks} ok, ${fails.length} failed`);
if (fails.length) {
	console.log(fails.map((f) => ` - ${f}`).join('\n'));
	process.exit(1);
}
console.log('share checks passed');
