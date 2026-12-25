/**
 * The police station and the Shady list (gc C, 15 Oct). Pure and browser-safe: the interior spot, the place list, the
 * Shady phone app and the e2e spec all read the same functions, so the words on a button are what the server does.
 *
 *  - the STATION: one existing lot per city, re-badged to category 'police' by lots.ts (POLICE_LOT), open round the clock.
 *    The desk's options (policeOptions): check my case, pay bail, hand yourself in, collect the passport, report a crime.
 *  - SHADY: every street crime of this phase in this city, with where, the pay band, the odds of being
 *    caught, the energy, and the nearest places to go (shadyRows). 18+ only (shadyGate).
 *
 * Money moves in justice.ts and the engine; nothing here writes state.
 */
import { CRIME, CRIMES, SKILL_MAX_LEVEL, SKILL_POINTS_PER_LEVEL } from './config.ts';
import { JUSTICE } from './justice.ts';
import { lotById, lotName } from './lots.ts';
import { crimePlaces, placeName, roadKm } from './location.ts';
import { convert, fmtMoney, lagosDate } from './money.ts';
import { policeStationId } from './policeLots.ts';
import type { City, PlayerState } from './types.ts';

// ---------------------------------------------------------------- the station

/** the plain warning every Shady screen carries */
export const SHADY_WARNING = 'Crime leads to court, and maybe jail. Get caught and it is a night in the cell, a court date, a fine and a record that visa officers read.';

/** the station's lot id in this city, or null */
export const stationId = (city: City): string | null => {
	const id = policeStationId(city);
	return id && lotById(city, id) ? id : null;
};
/** '🚓 Ikeja Police Station' */
export const stationName = (city: City): string => {
	const id = stationId(city);
	const lot = id ? lotById(city, id) : null;
	return lot ? lotName(lot) : 'The police station';
};

type CaseView = Pick<PlayerState, 'justice' | 'warrant' | 'city' | 'currency' | 'detainedUntil'>;
/** where your case stands, in one plain line (the desk's "Check my case") */
export function caseLine(p: CaseView): string {
	const c = p.justice;
	if (!c) return p.warrant ? 'Wanted: you skipped court. The passport is frozen. Hand yourself in.' : 'No case open. Nothing held. You are clean on paper.';
	const when = lagosDate(c.courtAt);
	if (c.stage === 'cell') return `In the cell for ${c.charge}. Court ${when}.${c.bail.offered && !c.bail.paid ? ' Bail possible.' : c.bail.paid ? '' : ' No bail this time.'}`;
	if (c.stage === 'bail') return `Out on bail for ${c.charge}. Court ${when}. Passport held.`;
	if (c.stage === 'court') return `Court today for ${c.charge}. Go in and enter a plea.`;
	if (c.stage === 'jail') return `Serving time for ${c.charge}${c.jailUntil ? `, out ${lagosDate(c.jailUntil)}` : ''}.`;
	return 'Your case is closed.';
}

/** one button on the desk: what the interior spot and the place list both show */
export interface PoliceOption {
	key: 'case' | 'bail' | 'handIn' | 'collect' | 'report';
	label: string;
	sub: string;
	/** the engine action it posts (absent: it opens the case screen) */
	act?: { type: string; params: Record<string, string | number> };
	cta: string;
	disabled?: string;
	confirm?: string;
}
type DeskView = Pick<PlayerState, 'justice' | 'warrant' | 'warrantCase' | 'city' | 'currency' | 'detainedUntil' | 'cooldowns' | 'cash' | 'savings'>;
/**
 * The desk's five options for this player now. `Check my case` opens the case screen (no act); bail uses the existing
 * payBail; the other three are the one new `police` action. In a cell you cannot walk, but the desk is where you are
 * held, so check and bail work from the cell; the rest say why not.
 */
export function policeOptions(p: DeskView, now: number): PoliceOption[] {
	const c = p.justice;
	const cell = p.detainedUntil !== null && p.detainedUntil !== undefined && now < p.detainedUntil;
	const purse = p.cash + p.savings;
	const bailLocal = c ? convert(c.bail.amount, c.bail.cur, p.currency, now) : 0;
	const inCell = c?.stage === 'cell';
	const bailWhy = !c
		? 'No case, no bail'
		: c.stage !== 'cell'
			? c.stage === 'bail' ? 'Already out on bail' : 'Too late for bail'
			: !c.bail.offered ? 'Bail refused for this charge' : c.bail.paid ? 'Bail is paid' : purse < bailLocal ? `Need ${fmtMoney(bailLocal, p.currency)}` : undefined;
	const w = p.warrantCase;
	const handFine = w ? fmtMoney(convert(Math.max(1, Math.round(w.baseFine * JUSTICE.handInFineShare)), w.cur, p.currency, now), p.currency) : 'a small fine';
	const handWhy = c ? 'You already have a case open' : !p.warrant ? 'No warrant out for you' : cell ? 'In a cell' : undefined;
	const collectWhy = c ? 'Your case is still open' : p.warrant ? 'A warrant is out: hand yourself in first' : cell ? 'In a cell' : undefined;
	const reportLeft = Math.max(0, (p.cooldowns?.policeReport ?? 0) - now);
	const reportWhy = cell ? 'In a cell' : reportLeft > 0 ? 'You just made a report' : undefined;
	return [
		{ key: 'case', label: 'Check my case', sub: caseLine(p), cta: 'Open my case' },
		{
			key: 'bail', label: 'Pay bail', sub: inCell && c?.bail.offered && !c.bail.paid ? `${fmtMoney(bailLocal, p.currency)} · comes back after the case` : 'Only while you are in the cell, when the charge allows it',
			act: { type: 'payBail', params: {} }, cta: inCell && c?.bail.offered && !c.bail.paid ? `Pay bail · ${fmtMoney(bailLocal, p.currency)}` : 'Pay bail', ...(bailWhy ? { disabled: bailWhy } : {})
		},
		{
			key: 'handIn', label: 'Hand yourself in', sub: p.warrant ? `About ${handFine} extra, a night in the cell, then court. Bail is allowed again.` : 'Only when a warrant is out for you',
			act: { type: 'police', params: { op: 'handIn' } }, cta: 'Hand myself in', confirm: `Hand yourself in? About ${handFine}, a night in the cell, then court.`, ...(handWhy ? { disabled: handWhy } : {})
		},
		{
			key: 'collect', label: 'Collect passport', sub: 'Free · when no case is open and no warrant stands',
			act: { type: 'police', params: { op: 'collect' } }, cta: 'Collect passport', ...(collectWhy ? { disabled: collectWhy } : {})
		},
		{
			key: 'report', label: 'Report a crime', sub: `Free · no money, just paperwork · +${JUSTICE.reportVibes}✨`,
			act: { type: 'police', params: { op: 'report' } }, cta: 'Make a report', ...(reportWhy ? { disabled: reportWhy } : {})
		}
	];
}

// ---------------------------------------------------------------- Shady (the phone app)

export interface ShadySpot {
	id: string;
	name: string;
	/** road km from where you stand */
	km: number;
}
export interface ShadyRow {
	/** 'crime:pickpocket' */
	id: string;
	name: string;
	emoji: string;
	blurb: string;
	/** pay band in the player's currency, minor units */
	min: number;
	max: number;
	/** chance of being caught, whole percent, at your skills */
	risk: number;
	energy: number;
	/** nearest first, at most three */
	spots: ShadySpot[];
	/** places beyond those */
	more: number;
}
const lvl = (p: Pick<PlayerState, 'skills'>, k: 'hustle') => Math.min(SKILL_MAX_LEVEL, Math.floor(((p.skills as Record<string, number> | undefined)?.[k] ?? 0) / SKILL_POINTS_PER_LEVEL));
const spotsOf = (p: Pick<PlayerState, 'city' | 'at'>, ids: string[]): { spots: ShadySpot[]; more: number } => {
	const all = ids.map((id) => ({ id, name: placeName(p.city, id), km: roadKm(p.city, p.at, id) })).sort((a, b) => a.km - b.km || (a.id < b.id ? -1 : 1));
	return { spots: all.slice(0, 3), more: Math.max(0, all.length - 3) };
};
/**
 * Every crime of this phase that has somewhere to happen in this city now (closed lots left out), each with its nearest
 * places. The odds are the real ones the spot shows: a crime's `caught` less your hustle.
 */
export function shadyRows(p: Pick<PlayerState, 'city' | 'phase' | 'at' | 'skills'>, now: number): ShadyRow[] {
	const out: ShadyRow[] = [];
	const hustle = lvl(p, 'hustle');
	for (const [k, c] of Object.entries(CRIMES)) {
		const ids = crimePlaces(p, k, now);
		if (!ids.length) continue;
		const risk = Math.round(Math.max(0.05, c.caught - Math.min(0.15, CRIME.hustleLuckPerLevel * hustle)) * 100);
		out.push({ id: `crime:${k}`, name: c.name, emoji: c.emoji, blurb: c.blurb, min: c.min, max: c.max, risk, energy: c.energy, ...spotsOf(p, ids) });
	}
	return out;
}
/** the age gate: 'ok' (18+), 'ask' (never answered: the existing age question), 'minor' (answered, under 18) */
export function shadyGate(p: Pick<PlayerState, 'cooldowns'>, now: number): 'ok' | 'ask' | 'minor' {
	const at = p.cooldowns?.adultAt;
	if (typeof at !== 'number' || !Number.isFinite(at)) return 'ask';
	return now >= at ? 'ok' : 'minor';
}
