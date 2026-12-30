/**
 * The justice path, shared by every crime (owner's court rule, 15 Oct): "whenever a player is caught for ANY crime
 * (pickpocket, POS scam, phone snatch, shoplift, dip the till, and any crime added later), the same
 * justice path runs: arrest and a night in the police cell, a court date, the court case and its verdict, and jail only
 * if found guilty." Built ONCE here; the engine wires every one of the CRIMES to it, replacing the old
 * instant fine-and-record outcome.
 *
 * Pure of the random source and of the engine: the caller (engine.ts) passes a `roll` for the verdict and acts on the
 * `deport` flag this module returns (deportation stays in the engine, PROP-2 salted like any other). Everything else —
 * the cell, bail, the court date, the verdict, jail, the fine, restitution, the record and the ledger rows — is done
 * here, so there is one code path and one set of tables. No glamorising: the copy is plain, a bit funny, Nigerian-true.
 *
 * Money is in minor units of the case currency (the money at arrest); sentences scale by the crime and by priors.
 * Abroad, a guilty verdict leads to deportation after the sentence (owner: now after conviction, not after two arrests).
 */
import { DAY, HOUR, M } from './config.ts';
import { convert, fmtMoney, lagosDate } from './money.ts';
import { ledgerParts } from './ledger.ts';
import { GameError, type Currency, type LogLine, type PlayerState } from './types.ts';
import { policeStationId } from './policeLots.ts';

/** a pending court case on the player (PlayerState.justice); null when free and unwanted */
export interface JusticeCase {
	/** the CRIMES key that got you here */
	crime: string;
	/** what the record and the letters say ('pickpocketing') */
	charge: string;
	abroad: boolean;
	/** severity 1-5: a shoplift is 1; scales the sentence and the bail */
	tier: number;
	/** arrests before this one (priors): raises the sentence, the fine and the bail */
	priors: number;
	/** what the crime took (restitution owed on conviction), minor units of `cur`; 0 for a street crime caught in the act */
	tookMinor: number;
	cur: Currency;
	/** the base jail days and base fine for this crime, minor units of `cur` */
	baseJailDays: number;
	baseFine: number;
	/** arrest time */
	at: number;
	stage: 'cell' | 'bail' | 'court' | 'jail' | 'done';
	/** the court date (1-3 game days after arrest) */
	courtAt: number;
	/** bail: the amount and whether it was offered and paid */
	bail: { amount: number; cur: Currency; offered: boolean; paid: boolean };
	plea?: 'guilty' | 'notGuilty';
	defence?: 'legalAid' | 'lawyer';
	/** a bribe was tried: it never works and adds a charge */
	bribed?: boolean;
	verdict?: 'guilty' | 'notGuilty';
	jailDays?: number;
	jailUntil?: number;
}

/** what a skipped case was (kept on PlayerState.warrantCase), so handing yourself in reopens the same charge */
export type WarrantCase = Pick<JusticeCase, 'crime' | 'charge' | 'abroad' | 'tier' | 'tookMinor' | 'cur' | 'baseJailDays' | 'baseFine'>;

export const JUSTICE = {
	/** the night in the cell after an arrest, before anything else, ms (÷ TIME_SCALE) */
	cellMs: 10 * HOUR,
	/** the court date is this many game days after the arrest */
	courtDaysMin: 1,
	courtDaysMax: 3,
	/** a player on bail who does not appear within this of the court date skips it (warrant, bail forfeited) */
	graceMs: 1 * DAY,
	/** bail is this multiple of the crime's fine, before priors */
	bailFineMultiple: 1,
	bailPerPrior: 0.5,
	/** a guilty plea cuts the jail term to this share (shorter sentence, certain conviction) */
	guiltyPleaFactor: 0.6,
	/** nobody sits for weeks: priors and a heavy charge still stop here */
	maxJailDays: 3,
	/** each prior adds this share to the jail term and the fine */
	sentencePerPrior: 0.5,
	/** the private lawyer costs this multiple of the fine, up front, and takes this off the odds of conviction */
	lawyerFeeMultiple: 0.6,
	lawyerHelp: 0.25,
	legalAidHelp: 0.05,
	/** a tried bribe adds this to the odds of conviction and a charge */
	bribePenalty: 0.18,
	/** handing yourself in on a warrant: this share of the crime's fine, paid at the desk (a small extra fine) */
	handInFineShare: 0.25,
	/** report-a-crime at the station: one a game hour, and the little vibes it gives */
	reportCooldownMs: 1 * HOUR,
	reportVibes: 2
} as const;

/** a street crime's severity and base jail days (owner: a shoplift is days; the fine comes from CRIMES) */
export const CRIME_SENTENCE: Record<string, { tier: number; jailDays: number }> = {
	pickpocket: { tier: 1, jailDays: 1 },
	posScam: { tier: 2, jailDays: 2 },
	phoneSnatch: { tier: 2, jailDays: 2 },
	shoplift: { tier: 1, jailDays: 1 },
	tillDip: { tier: 2, jailDays: 3 }
};
export const crimeSentence = (key: string): { tier: number; jailDays: number } => CRIME_SENTENCE[key] ?? { tier: 2, jailDays: 2 };

/** bail for a case: the fine scaled by priors */
export function bailAmount(fineMinor: number, priors: number): number {
	return Math.round(fineMinor * JUSTICE.bailFineMultiple * (1 + JUSTICE.bailPerPrior * Math.max(0, priors)));
}
/** whether bail is offered: refused once a serious crime (tier ≥ 3) has a prior, or at 3+ priors for anything */
export function bailOffered(tier: number, priors: number): boolean {
	if (priors >= 3) return false;
	if (tier >= 3 && priors >= 1) return false;
	return true;
}
/** jail days on a guilty verdict: the base scaled by priors, then cut by a guilty plea */
export function sentenceDays(base: number, priors: number, plea: 'guilty' | 'notGuilty'): number {
	const scaled = base * (1 + JUSTICE.sentencePerPrior * Math.max(0, priors));
	const days = Math.max(1, Math.round(scaled * (plea === 'guilty' ? JUSTICE.guiltyPleaFactor : 1)));
	return Math.min(JUSTICE.maxJailDays, days);
}

/**
 * The odds the court finds you guilty, in [0.05, 0.97] (server rolls against it). The evidence raises it; a private
 * lawyer lowers it; free legal aid barely; a tried bribe raises it. A guilty plea is a certain conviction (caller).
 */
export function guiltProbability(c: JusticeCase, defence: 'legalAid' | 'lawyer', bribed: boolean): number {
	let p = 0.6;
	p += Math.min(0.24, Math.max(0, c.priors) * 0.08);
	p -= defence === 'lawyer' ? JUSTICE.lawyerHelp : JUSTICE.legalAidHelp;
	if (bribed) p += JUSTICE.bribePenalty;
	return Math.max(0.05, Math.min(0.97, p));
}

const inLocal = (p: PlayerState, minor: number, cur: Currency, now: number) => convert(minor, cur, p.currency, now);
/** take `amount` from cash first, then savings; returns what was actually taken */
function take(p: PlayerState, amount: number): number {
	const before = p.cash + p.savings;
	const short = Math.max(0, amount - p.cash);
	p.cash = Math.max(0, p.cash - amount);
	if (short > 0) p.savings = Math.max(0, p.savings - short);
	return before - (p.cash + p.savings);
}

/** the player is wanted (skipped court) or has a live case: the passport is held */
export function passportHeld(p: Pick<PlayerState, 'justice' | 'warrant'>): boolean {
	return !!p.justice || !!p.warrant;
}
/** a short line for the HUD / atLabel while a case runs */
export function justiceLabel(p: Pick<PlayerState, 'justice'>, now: number): string | null {
	const j = p.justice;
	if (!j) return null;
	if (j.stage === 'cell') return '🚓 Police cell';
	if (j.stage === 'bail') return '⚖️ On bail';
	if (j.stage === 'court') return '⚖️ Court';
	if (j.stage === 'jail') return `🔒 Jail until ${lagosDate(j.jailUntil ?? now)}`;
	return null;
}

/**
 * An arrest for any crime: the night in the cell, then a court date. Sets the case, the cell and the court date, and the
 * 'arrested' milestone the first time. Does not touch the record (that waits for a guilty verdict). The caller settles
 * any shift and logs the headline; this pushes the cell line.
 */
export function arrest(
	p: PlayerState,
	opts: { now: number; timeScale: number; crime: string; charge: string; abroad: boolean; tier: number; baseJailDays: number; fineMinor: number; tookMinor: number; cur: Currency; /** walked in on a warrant: bail is allowed again (police station) */ surrender?: boolean },
	logs: LogLine[]
): JusticeCase {
	const { now, timeScale } = opts;
	const priors = p.record ?? 0;
	const span = JUSTICE.courtDaysMax - JUSTICE.courtDaysMin;
	const courtDays = JUSTICE.courtDaysMin + (span > 0 ? Math.floor(((p.id * 2654435761) >>> 0) / 4294967296 * (span + 1)) : 0);
	const bail = bailAmount(opts.fineMinor, priors);
	// owner's BAIL rule: a wanted person (skipped a court date) is arrested with no bail; executing the warrant clears it
	const wanted = !!p.warrant && !opts.surrender;
	p.warrant = false;
	p.warrantCase = null;
	const offered = opts.surrender ? true : !wanted && bailOffered(opts.tier, priors);
	const c: JusticeCase = {
		crime: opts.crime, charge: opts.charge, abroad: opts.abroad, tier: opts.tier, priors,
		tookMinor: opts.tookMinor, cur: opts.cur,
		baseJailDays: opts.baseJailDays, baseFine: opts.fineMinor,
		at: now, stage: 'cell', courtAt: now + courtDays * DAY / timeScale,
		bail: { amount: bail, cur: opts.cur, offered, paid: false }
	};
	p.justice = c;
	p.detainedUntil = now + JUSTICE.cellMs / timeScale;
	p.pendingEvent = null;
	const bailLine = offered
		? `Bail is ${fmtMoney(inLocal(p, bail, opts.cur, now), p.currency)}. Pay it and wait for court outside, or sit here until ${lagosDate(c.courtAt)}.`
		: `No bail${wanted ? ' — you skipped court once and the warrant caught up with you' : ' this time'}. You are remanded until ${lagosDate(c.courtAt)}.`;
	// taken to the police station of the city, so the desk's actions (pay bail, check the case) are where you stand
	const station = policeStationId(p.city);
	if (station) {
		p.at = station;
		p.atSince = now;
	}
	logs.push({ kind: 'bad', text: opts.surrender
		? `🚓 You handed yourself in for ${opts.charge}. The desk sergeant sighed and wrote it down. A night in the cell, then court on ${lagosDate(c.courtAt)}. ${bailLine}`
		: `🚓 Arrested for ${opts.charge}. A night in the cell, then court on ${lagosDate(c.courtAt)}. ${bailLine} They took your belt and your laces.` });
	if (!p.milestones.includes('arrested')) {
		p.milestones.push('arrested');
		logs.push({ kind: 'bad', text: 'Milestone: first arrest. Your mother heard before you reached the station. 🫣' });
	}
	return c;
}

/** post bail: leave the cell and wait for court outside. Cash first, then savings. Returns the amount paid, your currency. */
export function payBail(p: PlayerState, now: number, logs: LogLine[]): number {
	const c = p.justice;
	if (!c) throw new JusticeError('No case to bail.');
	if (c.stage !== 'cell') throw new JusticeError(c.stage === 'bail' ? 'You are already out on bail.' : 'It is too late for bail.');
	if (!c.bail.offered) throw new JusticeError('Bail was refused for this charge. Wait for your court date.');
	if (c.bail.paid) throw new JusticeError('Bail is already paid.');
	const amount = inLocal(p, c.bail.amount, c.bail.cur, now);
	if (p.cash + p.savings < amount) throw new JusticeError(`Bail is ${fmtMoney(amount, p.currency)}. You cannot raise it. Sit tight, or a friend can bail you.`);
	const c0 = p.cash, s0 = p.savings;
	take(p, amount);
	ledgerParts(p, now, [{ kind: 'fee', label: 'Bail (held until court)', dc: p.cash - c0, ds: p.savings - s0 }]);
	c.bail.paid = true;
	c.stage = 'bail';
	p.detainedUntil = now;
	logs.push({ kind: 'money', text: `⚖️ Bail paid: ${fmtMoney(amount, p.currency)}. Free until court on ${lagosDate(c.courtAt)}. The passport stays with the court — no flights, no visa runs. Do not miss the date.` });
	return amount;
}

/**
 * The court case. Choose a plea and a defence (and, foolishly, a bribe). The verdict is decided here (the caller passes
 * the server roll). Not guilty: released, no record, bail back. Guilty: jail by tier and priors, restitution
 * and a fine, a record entry, bail back; abroad a conviction deports after the sentence (the engine acts on `deport`,
 * when jail ends in tickJustice).
 */
export function courtResolve(
	p: PlayerState,
	opts: { now: number; timeScale: number; roll: () => number },
	plea: 'guilty' | 'notGuilty',
	defence: 'legalAid' | 'lawyer',
	bribe: boolean,
	logs: LogLine[]
): { deport: boolean } {
	const c = p.justice;
	if (!c) throw new JusticeError('You have no court case.');
	if (opts.now < c.courtAt) throw new JusticeError(`Your court date is ${lagosDate(c.courtAt)}. Nobody is in chambers yet.`);
	if (c.verdict) throw new JusticeError('That case is already decided.');
	const { now, timeScale } = opts;
	c.plea = plea;
	c.defence = defence;
	if (bribe) c.bribed = true;
	if (defence === 'lawyer') {
		const fee = inLocal(p, Math.round(c.baseFine * JUSTICE.lawyerFeeMultiple), c.cur, now);
		if (p.cash + p.savings < fee) throw new JusticeError(`A private lawyer wants ${fmtMoney(fee, p.currency)} up front. You cannot pay. Take free legal aid instead.`);
		const c0 = p.cash, s0 = p.savings;
		take(p, fee);
		ledgerParts(p, now, [{ kind: 'fee', label: 'Private lawyer', dc: p.cash - c0, ds: p.savings - s0 }]);
		logs.push({ kind: 'money', text: `A private lawyer: ${fmtMoney(fee, p.currency)}. "Say nothing. Let me talk."` });
	} else {
		logs.push({ kind: 'info', text: 'Free legal aid. A tired lawyer meets you for ninety seconds in the corridor.' });
	}
	if (bribe) logs.push({ kind: 'bad', text: 'You slid an envelope across the table. The clerk photographed it. Bribery is on the charge sheet now. It never works.' });

	// the bail comes back after the case, whatever the verdict (owner's bail rule)
	if (c.bail.paid) {
		const back = inLocal(p, c.bail.amount, c.bail.cur, now);
		const c0 = p.cash;
		p.cash += back;
		ledgerParts(p, now, [{ kind: 'refund', label: 'Bail returned', dc: p.cash - c0 }]);
		logs.push({ kind: 'money', text: `Bail returned: ${fmtMoney(back, p.currency)}.` });
	}

	const guilty = plea === 'guilty' ? true : opts.roll() < guiltProbability(c, defence, bribe);
	c.verdict = guilty ? 'guilty' : 'notGuilty';

	if (!guilty) {
		c.stage = 'done';
		p.detainedUntil = now;
		p.justice = null;
		p.vibes = Math.max(0, Math.min(100, p.vibes + 8));
		logs.push({ kind: 'good', text: `⚖️ NOT GUILTY. ${defence === 'lawyer' ? 'The lawyer earned the fee.' : 'They could not make it stick.'} You walk free. No record — but your name is in a file now.` });
		return { deport: false };
	}

	const days = sentenceDays(c.baseJailDays, c.priors, plea);
	c.jailDays = days;
	c.jailUntil = now + days * DAY / timeScale;
	c.stage = 'jail';
	p.detainedUntil = c.jailUntil;
	p.record = (p.record ?? 0) + 1;
	if (c.abroad) p.recordAbroad = (p.recordAbroad ?? 0) + 1;
	p.lastCrime = c.crime;
	p.vibes = Math.max(0, p.vibes - 18);
	p.pressure = Math.min(100, p.pressure + 15);
	const fineMinor = Math.round(c.baseFine * (1 + JUSTICE.sentencePerPrior * c.priors));
	const fine = inLocal(p, fineMinor, c.cur, now);
	const restitution = c.tookMinor > 0 ? inLocal(p, c.tookMinor, c.cur, now) : 0;
	{
		const a = p.cash, b = p.savings;
		take(p, fine);
		ledgerParts(p, now, [{ kind: 'fine', label: `Fine: ${c.charge}`, dc: p.cash - a, ds: p.savings - b }]);
	}
	if (restitution > 0) {
		const a = p.cash, b = p.savings;
		take(p, restitution);
		ledgerParts(p, now, [{ kind: 'fine', label: 'Restitution', dc: p.cash - a, ds: p.savings - b }]);
	}
	logs.push({ kind: 'bad', text: `⚖️ GUILTY: ${c.charge}. ${days} day${days === 1 ? '' : 's'} in jail, a fine of ${fmtMoney(fine, p.currency)}${restitution > 0 ? ` and ${fmtMoney(restitution, p.currency)} restitution` : ''}, and a criminal record. Out on ${lagosDate(c.jailUntil)}. 🔒` });
	return { deport: false };
}

/**
 * Moves the case forward on the tick: the cell rolls into remand (no bail) or stays until court, the court date arrives,
 * a skipped bail becomes a warrant, and jail ends (abroad: `deport`). The caller logs and acts on deport.
 */
export function tickJustice(p: PlayerState, opts: { now: number; timeScale: number }, logs: LogLine[]): { deport: boolean } {
	const c = p.justice;
	if (!c) return { deport: false };
	const { now } = opts;
	if (c.stage === 'cell' && now >= (p.detainedUntil ?? 0) && now < c.courtAt && !c.bail.paid) {
		p.detainedUntil = c.courtAt;
	}
	if ((c.stage === 'cell' || c.stage === 'bail') && now >= c.courtAt) {
		c.stage = 'court';
		logs.push({ kind: 'event', text: c.bail.paid ? `⚖️ Your court date is today. Go to court and enter a plea (a day's grace before you are a no-show).` : `⚖️ You are produced in court today. Enter a plea.` });
	}
	if (c.stage === 'court' && !c.verdict && c.bail.paid && now > c.courtAt + JUSTICE.graceMs / opts.timeScale) {
		p.warrant = true;
		p.warrantCase = { crime: c.crime, charge: c.charge, abroad: c.abroad, tier: c.tier, tookMinor: c.tookMinor, cur: c.cur, baseJailDays: c.baseJailDays, baseFine: c.baseFine };
		p.justice = null;
		p.detainedUntil = now;
		logs.push({ kind: 'bad', text: '⚖️ You skipped court. The bail is forfeited and a warrant is out. You can move, but the passport is frozen, and the next time the police see you there is no bail. You can still hand yourself in at the police station: a small fine, and bail is allowed again. 🚨' });
		return { deport: false };
	}
	if (c.stage === 'court' && !c.verdict && !c.bail.paid && now > c.courtAt + JUSTICE.graceMs / opts.timeScale) {
		return courtResolve(p, { ...opts, roll: () => 0 }, 'notGuilty', 'legalAid', false, logs);
	}
	// sentences used to run for weeks (and priors pushed them further). Anyone already
	// inside has the rest of the term cut to the cap the next time the game ticks.
	if (c.stage === 'jail' && c.jailUntil !== undefined && (c.jailDays ?? 0) > JUSTICE.maxJailDays) {
		const capMs = (JUSTICE.maxJailDays * DAY) / opts.timeScale;
		const left = c.jailUntil - now;
		c.jailDays = JUSTICE.maxJailDays;
		if (left > capMs) {
			c.jailUntil = now + capMs;
			p.detainedUntil = c.jailUntil;
			logs.push({ kind: 'info', text: `The court cut the sentence. ${JUSTICE.maxJailDays} days, then the gate.` });
		}
	}
	if (c.stage === 'jail' && c.jailUntil !== undefined && now >= c.jailUntil) {
		const deport = c.abroad && c.verdict === 'guilty';
		c.stage = 'done';
		p.justice = null;
		p.detainedUntil = now;
		if (!deport) logs.push({ kind: 'info', text: 'Released from jail. "Go and sin no more." The gate clanged behind you.' });
		return { deport };
	}
	return { deport: false };
}

/** a refusal from the justice path: a GameError, so the routes answer 400 like any other */
export class JusticeError extends GameError {
	constructor(message: string) {
		super(message);
		this.name = 'JusticeError';
	}
}

/**
 * Hand yourself in (the police station, gc C): the way out of a warrant. You walk in, pay a small extra fine at the desk
 * (a quarter of the crime's fine; whatever you can raise if that is short, so a broke player is never stuck), and you are
 * back on the court path: a night in the cell, a court date, and bail allowed again. The old charge is reopened from
 * `warrantCase` (a generic failure-to-appear charge when an older warrant kept none). Returns the fine paid, your currency.
 */
export function handIn(p: PlayerState, opts: { now: number; timeScale: number }, logs: LogLine[]): number {
	if (!p.warrant) throw new JusticeError('There is no warrant out for you. Nothing to hand yourself in for.');
	if (p.justice) throw new JusticeError('You already have a case open.');
	const { now, timeScale } = opts;
	const w: WarrantCase = p.warrantCase ?? { crime: 'warrant', charge: 'failing to appear in court', abroad: p.phase === 'abroad', tier: 1, tookMinor: 0, cur: p.currency, baseJailDays: 3, baseFine: p.phase === 'abroad' ? 250 * 100 : M(40_000) };
	const extra = Math.max(1, Math.round(w.baseFine * JUSTICE.handInFineShare));
	const owed = inLocal(p, extra, w.cur, now);
	const c0 = p.cash, s0 = p.savings;
	take(p, owed);
	ledgerParts(p, now, [{ kind: 'fine', label: 'Fine: handed myself in', dc: p.cash - c0, ds: p.savings - s0 }]);
	const paid = (c0 + s0) - (p.cash + p.savings);
	logs.push({ kind: 'money', text: `The desk sergeant took ${fmtMoney(paid, p.currency)} for the trouble you caused the court. "Next time, come on the date."` });
	arrest(p, { now, timeScale, crime: w.crime, charge: w.charge, abroad: w.abroad, tier: w.tier, baseJailDays: w.baseJailDays, fineMinor: w.baseFine, tookMinor: w.tookMinor, cur: w.cur, surrender: true }, logs);
	return paid;
}

/** collect the passport (the police station): only when no case is open and no warrant stands; nothing else changes */
export function collectPassport(p: PlayerState, logs: LogLine[]): void {
	if (p.justice) throw new JusticeError('Your case is still open. The court keeps the passport until it is decided.');
	if (p.warrant) throw new JusticeError('There is a warrant out for you. Hand yourself in first; then the court decides.');
	logs.push({ kind: 'good', text: p.passport === 'none' ? '🛂 The sergeant checked the drawer. No case on you, and nothing of yours held here. (You have not ordered a passport yet.)' : '🛂 The sergeant checked the drawer. No case on you, and nothing of yours held here. Your passport is yours to carry. Do not lose it.' });
}

/** report a crime (the police station): flavour only, no money; a little vibes, once an hour */
export function reportCrime(p: PlayerState, opts: { now: number; timeScale: number }, logs: LogLine[]): void {
	const key = 'policeReport';
	const until = p.cooldowns[key] ?? 0;
	if (until > opts.now) throw new JusticeError('You made a report a moment ago. The desk has not found the first one yet.');
	p.cooldowns[key] = opts.now + JUSTICE.reportCooldownMs / opts.timeScale;
	p.vibes = Math.max(0, Math.min(100, p.vibes + JUSTICE.reportVibes));
	const lines = [
		'You reported a missing goat. The sergeant wrote it in a book with a missing page. A crime number: 0000. +2✨',
		'You reported a suspicious man. He was the sergeant\'s cousin. Everybody agreed it was a misunderstanding. +2✨',
		'You reported a noisy generator. The desk said they would "look into it", in the voice of someone who will not. +2✨',
		'You reported a stolen phone. They took your number to ring you when it turns up. It will not. +2✨'
	];
	logs.push({ kind: 'info', text: `📝 ${lines[Math.floor(opts.now / 60_000) % lines.length]}` });
}

/** jail actions: the few things you can do inside (owner: exercise, read, talk to cellmates, write home). Pure effects. */
export const JAIL_ACTIONS = {
	exercise: { label: 'Exercise in the yard', emoji: '🏋🏾', vibes: 4, pressure: -3, cooldownMs: 3 * HOUR, line: 'Push-ups in the yard. The body, at least, is yours.' },
	read: { label: 'Read in the library', emoji: '📖', vibes: 3, pressure: -5, cooldownMs: 3 * HOUR, line: 'You read a swollen paperback with the last page missing.' },
	talk: { label: 'Talk to the cellmates', emoji: '🗣️', vibes: 5, pressure: -2, cooldownMs: 4 * HOUR, line: 'The man in the next bunk was an accountant once. Everyone has a story.' },
	writeHome: { label: 'Write home', emoji: '✉️', vibes: 2, pressure: -8, cooldownMs: 6 * HOUR, line: 'You write home. You do not say where you are.' }
} as const;
export type JailActionKey = keyof typeof JAIL_ACTIONS;
export const isJailAction = (k: string): k is JailActionKey => Object.hasOwn(JAIL_ACTIONS, k);
