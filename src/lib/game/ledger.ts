/**
 * The ledger: every change to a player's cash or savings, as rows for the bank statement (the Phone's bank) and the
 * proof of funds. Pure and browser-safe.
 *
 * How it works: the server opens a tape on every player it loads (players.ts rowToState: the balances as stored). The
 * money code marks what it just did: ledgerMark (everything since the last mark is this) or ledgerParts (exactly these
 * amounts; anything else since the last mark goes under the running action's label, set by ledgerAct). persist(), the one
 * save path, takes the tape's rows and writes them with one more row for whatever no mark labelled (kind 'other'), so
 * nothing can change money without a row, and the rows always add up to the saved balances. A refused action rolls the
 * tape back with the state (ledgerSnap / ledgerBack, ledgerFork for withPlayer's ticked copy).
 *
 * Without a tape (the browser, the sim) a mark only keeps the proof-of-funds statement (funds.ts) in step; a rules
 * script opens a tape on a sim bot (ledgerOpen) to check the marks: scripts/ledger-rules.ts.
 */
import { ABROAD_FOOD, ABROAD_LEISURE, BUSINESSES, CARS, CRIMES, DESTS, HUSTLES, ITEMS, JETS, NG_CITY_INFO, TRAVEL } from './config';
import { fundsNote } from './funds.ts';
import type { Action, Currency, PlayerState } from './types';

export const LEDGER_KINDS = [
	'start', 'pay', 'tip', 'tax', 'business', 'rentIn', 'rent', 'house', 'buy', 'sell', 'food', 'fare', 'leisure', 'fee',
	'transferIn', 'transferOut', 'gift', 'family', 'deposit', 'withdraw', 'loan', 'repay', 'fine', 'scam', 'crime', 'bet',
	'win', 'fix', 'refund', 'bonus', 'event', 'fx', 'upkeep', 'social', 'other'
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];
/** a plain name per kind, for filters and the statement's small print */
export const KIND_NAMES: Record<LedgerKind, string> = {
	start: 'Opening balance', pay: 'Pay', tip: 'Tips', tax: 'Tax', business: 'Business income', rentIn: 'Rent received', rent: 'Rent',
	house: 'House costs', buy: 'Purchase', sell: 'Sale', food: 'Food', fare: 'Transport', leisure: 'Going out', fee: 'Fees',
	transferIn: 'Transfer in', transferOut: 'Transfer out', gift: 'Gift', family: 'Family', deposit: 'To savings', withdraw: 'From savings',
	loan: 'Loan', repay: 'Loan repayment', fine: 'Fine', scam: 'Hustle', crime: 'Street money', bet: 'Bet', win: 'Winnings',
	fix: 'Bank correction', refund: 'Refund', bonus: 'Bonus', event: 'Life happened', fx: 'Currency change', upkeep: 'Upkeep', social: 'Social',
	other: 'Other'
};
export const isLedgerKind = (k: unknown): k is LedgerKind => typeof k === 'string' && (LEDGER_KINDS as readonly string[]).includes(k);

/** one row of the statement; amounts in minor units of `cur` */
export interface LedgerEntry {
	/** game time the money moved */
	gameAt: number;
	kind: LedgerKind;
	label: string;
	/** the other player's handle, without @, for player-to-player money */
	who: string | null;
	cur: Currency;
	dCash: number;
	dSavings: number;
	/** balances after this row */
	cash: number;
	savings: number;
}
/** one exact movement for ledgerParts: `dc` to cash and `ds` to savings (signed) */
export interface LedgerPart {
	kind: LedgerKind;
	label: string;
	dc?: number;
	ds?: number;
	who?: string | null;
}
type Money = Pick<PlayerState, 'cash' | 'savings' | 'currency'>;
interface Tape {
	cur: Currency;
	cash: number;
	savings: number;
	rows: LedgerEntry[];
	/** what an unlabelled remainder is filed under: the running action (ledgerAct) */
	ctx: { kind: LedgerKind; label: string; who: string | null } | null;
}
const tapes = new WeakMap<object, Tape>();
const OTHER = { kind: 'other' as const, label: 'Other', who: null };

/** labels are short plain words: at most 60 characters, never a handle (handles go in `who`) */
export const clipLabel = (s: string) => {
	const t = String(s ?? '').replace(/\s+/g, ' ').trim();
	return t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t || 'Other';
};
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);

/** starts a tape at the balances `p` holds now (the server, on load; a rules script, on a bot) */
export function ledgerOpen(p: Money) {
	tapes.set(p, { cur: p.currency, cash: num(p.cash), savings: num(p.savings), rows: [], ctx: null });
}
/** starts a tape at zero: the first mark is the opening balance (a new life) */
export function ledgerOpenEmpty(p: Money) {
	tapes.set(p, { cur: p.currency, cash: 0, savings: 0, rows: [], ctx: null });
}
export const ledgerOn = (p: object) => tapes.has(p);

function push(t: Tape, at: number, kind: LedgerKind, label: string, who: string | null, cur: Currency, dCash: number, dSavings: number) {
	if (!dCash && !dSavings) return;
	t.cash += dCash;
	t.savings += dSavings;
	t.rows.push({ gameAt: Math.round(at), kind, label: clipLabel(label), who: who || null, cur, dCash, dSavings, cash: t.cash, savings: t.savings });
}

/** a currency change nobody marked: the old balances close, the new ones open (both 'fx') */
function fxRows(t: Tape, p: Money, at: number, label: string) {
	push(t, at, 'fx', label, null, t.cur, -t.cash, -t.savings);
	t.cur = p.currency;
	t.cash = 0;
	t.savings = 0;
	push(t, at, 'fx', label, null, p.currency, num(p.cash), num(p.savings));
}

/** the label an unlabelled remainder goes under until the next ledgerAct (the action running, or the tick's 'other') */
export function ledgerAct(p: object, kind: LedgerKind, label: string, who: string | null = null) {
	const t = tapes.get(p);
	if (t) t.ctx = { kind, label, who };
}

/** a kind and a label, for a mark whose sign decides what it was (a move: a refund or rent) */
export interface KindLabel {
	kind: LedgerKind;
	label: string;
}
/**
 * Everything that changed `p`'s money since the last mark is this. Call it right after the money moved. `alt.pos` /
 * `alt.neg`: the kind and label to use instead when the net change is money in / money out.
 */
export function ledgerMark(p: PlayerState, at: number, kind: LedgerKind, label: string, who: string | null = null, alt?: { pos?: KindLabel; neg?: KindLabel }) {
	fundsNote(p, at, kind, alt);
	const t = tapes.get(p);
	if (!t) return;
	if (t.cur !== p.currency) fxRows(t, p, at, 'Money changed');
	const dc = num(p.cash) - t.cash;
	const ds = num(p.savings) - t.savings;
	const k = (dc + ds > 0 ? alt?.pos : dc + ds < 0 ? alt?.neg : undefined) ?? { kind, label };
	push(t, at, k.kind, k.label, who, p.currency, dc, ds);
}

/**
 * Exactly these movements just happened, in this order; anything else since the last mark happened before them and goes
 * under the running action's label (ledgerAct), or 'other'. For code inside an action that moves money of its own
 * (a shift settled on the way out, the fare of a go-and-do, a blessing on the flight day).
 */
export function ledgerParts(p: PlayerState, at: number, parts: LedgerPart[]) {
	fundsNote(p, at, parts.find((x) => x.ds)?.kind ?? parts[0]?.kind ?? 'other');
	const t = tapes.get(p);
	if (!t) return;
	if (t.cur !== p.currency) fxRows(t, p, at, 'Money changed');
	const exact = parts.map((x) => ({ ...x, dc: Math.round(num(x.dc)), ds: Math.round(num(x.ds)) }));
	let dc = num(p.cash) - t.cash;
	let ds = num(p.savings) - t.savings;
	for (const x of exact) {
		dc -= x.dc;
		ds -= x.ds;
	}
	const c = t.ctx ?? OTHER;
	push(t, at, c.kind, c.label, c.who, p.currency, dc, ds);
	for (const x of exact) push(t, at, x.kind, x.label, x.who ?? null, p.currency, x.dc, x.ds);
}

/**
 * The currency just changed (a flight, a deportation, coming home for good): what was there before closes in the old
 * currency and opens converted in the new one. Mark everything before the change first: a remainder is filed as 'other'.
 */
export function ledgerFx(p: PlayerState, at: number, label: string, before: Money) {
	fundsNote(p, at, 'fx');
	const t = tapes.get(p);
	if (!t) return;
	// money that moved before the conversion and was never marked (in the old currency)
	if (t.cur === before.currency) push(t, at, 'other', 'Other', null, t.cur, num(before.cash) - t.cash, num(before.savings) - t.savings);
	fxRows(t, p, at, label);
}

/** a refusal undoes what it did: remember the tape (null: no tape) … */
export function ledgerSnap(p: object): { n: number; cur: Currency; cash: number; savings: number; ctx: Tape['ctx'] } | null {
	const t = tapes.get(p);
	return t ? { n: t.rows.length, cur: t.cur, cash: t.cash, savings: t.savings, ctx: t.ctx } : null;
}
/** … and put it back with the state */
export function ledgerBack(p: object, s: ReturnType<typeof ledgerSnap>) {
	const t = tapes.get(p);
	if (!t || !s) return;
	t.rows.length = Math.min(t.rows.length, s.n);
	t.cur = s.cur;
	t.cash = s.cash;
	t.savings = s.savings;
	t.ctx = s.ctx;
}
/** a copy of `from`'s tape on `to` (withPlayer's state after the tick, saved if the action is refused) */
export function ledgerFork(from: object, to: object) {
	const t = tapes.get(from);
	if (t) tapes.set(to, { ...t, rows: t.rows.map((r) => ({ ...r })) });
}

/**
 * The rows since the tape opened (or the last take), with a last 'other' row for anything no mark labelled; the tape
 * then starts again from the balances `p` holds. null when `p` has no tape.
 */
export function ledgerTake(p: PlayerState, at: number): LedgerEntry[] | null {
	const t = tapes.get(p);
	if (!t) return null;
	ledgerMark(p, at, 'other', 'Other');
	const rows = t.rows;
	t.rows = [];
	return rows;
}
/** the rows so far without taking them (rules scripts) */
export const ledgerPeek = (p: object): readonly LedgerEntry[] => tapes.get(p)?.rows ?? [];
/** money that moved since the last mark and has no row yet (rules scripts: 0 after every action and tick) */
export function ledgerPending(p: Money): { dc: number; ds: number; cur: boolean } | null {
	const t = tapes.get(p);
	return t ? { dc: num(p.cash) - t.cash, ds: num(p.savings) - t.savings, cur: t.cur !== p.currency } : null;
}

// ---------- what an action is called on the statement ----------

const own = <T>(table: Record<string, T> | undefined, key: string | undefined): T | undefined => (table && key && Object.hasOwn(table, key) ? table[key] : undefined);
/** the first sentence of an event's text, short: "Police stop at Ojota." */
export function eventLabel(text: string | undefined): string {
	const t = String(text ?? '').replace(/["“”]/g, '').trim();
	const m = /^(.{6,70}?[.!?])(\s|$)/.exec(t);
	return clipLabel((m ? m[1] : t).replace(/[.!?]$/, '')) || 'Something happened';
}
type ActionLedger = KindLabel & { alt?: { pos?: KindLabel; neg?: KindLabel } };
/**
 * The kind and label of an action's money on the statement (engine act() files the action under this; anything an inner
 * step marks itself keeps its own row). Plain words, no handles, no amounts.
 */
export function actionLedger(p: Pick<PlayerState, 'city' | 'plan' | 'pendingEvent' | 'car' | 'jet'>, a: Action): ActionLedger {
	const k = (kind: LedgerKind, label: string, alt?: ActionLedger['alt']): ActionLedger => ({ kind, label, ...(alt ? { alt } : {}) });
	const key = 'key' in a && typeof a.key === 'string' ? a.key : undefined;
	const plan = p.plan && Object.hasOwn(DESTS, p.plan.dest) ? p.plan : null;
	switch (a.type) {
		case 'eat':
			return k('food', `Food: ${own(ABROAD_FOOD[p.city], key)?.name ?? 'a meal'}`);
		case 'leisure':
			return k('leisure', own(ABROAD_LEISURE[p.city], key)?.name ?? 'Going out', { pos: { kind: 'gift', label: `Sprayed at ${own(ABROAD_LEISURE[p.city], key)?.name ?? 'a party'}` } });
		case 'buy':
			return k('buy', `Bought: ${own(ITEMS, key)?.name ?? 'something'}`);
		case 'buyCloth':
			return k('buy', 'Clothes');
		case 'buyCar':
			return k('buy', `Car: ${own(CARS, key)?.name ?? 'a car'}${p.car ? ' (with trade-in)' : ''}`, { pos: { kind: 'sell', label: `Car: traded down to ${own(CARS, key)?.name ?? 'a car'}` } });
		case 'sellCar':
			return k('sell', `Sold the car${p.car ? `: ${own(CARS, p.car)?.name ?? ''}` : ''}`);
		case 'buyJet':
			return k('buy', `Aircraft: ${own(JETS, key)?.name ?? 'a jet'}`, { pos: { kind: 'sell', label: 'Aircraft trade-in' } });
		case 'buyBusiness':
			return k('buy', `Business: ${own(BUSINESSES, key)?.name ?? 'a business'}`);
		case 'buyLand':
			return k('buy', 'Land in Epe');
		case 'sellLand':
			return k('sell', 'Sold land in Epe');
		case 'buyFurniture':
		case 'homeEdit':
			return k('buy', 'Home: furniture and fittings', { pos: { kind: 'sell', label: 'Home: sold furniture' } });
		case 'homeSell':
		case 'japaSale':
			return k('sell', a.type === 'japaSale' ? 'Japa sale: your things' : 'Sold furniture');
		case 'homeTidy':
			return k('buy', 'Home');
		case 'useHome':
			return k('upkeep', 'At home');
		case 'lotUse':
			return k('buy', 'Shop and services');
		case 'study':
			return k('fee', 'IELTS prep class');
		case 'sitTest':
			return k('fee', 'IELTS test fee');
		case 'applyPassport':
			return k('fee', 'International passport (NIS)');
		case 'enrol':
			return k('fee', 'University acceptance fee');
		case 'exam':
			return k('fee', 'Exam fee');
		case 'hustle':
			return k('scam', `Hustle: ${own(HUSTLES, key)?.name ?? 'an agent'}`);
		case 'applyOffer':
			return k('fee', plan ? `Application fee: ${DESTS[plan.dest].offerName[plan.route]}` : 'Application fee');
		case 'payDeposit':
			return k('fee', 'Tuition deposit');
		case 'applyVisa':
			return k('fee', plan ? `Visa fee: ${DESTS[plan.dest].visaName[plan.route]}` : 'Visa fee');
		case 'buyTicket':
			return k('fare', plan ? `Flight to ${DESTS[plan.dest].cityName}` : 'Flight ticket');
		case 'fly':
			return k('refund', 'Moving out: rent refunds', { neg: { kind: 'rent', label: 'Moving out: what the landlord kept' } });
		case 'ijgb':
			return k('fare', 'December ticket home');
		case 'returnHome':
			return k('house', 'Home for good');
		case 'travel':
			return k('fare', `${own(TRAVEL, a.mode)?.name ?? 'Ticket'} to ${own(NG_CITY_INFO, a.to)?.name ?? 'another city'}`);
		case 'deposit':
			return k('deposit', 'Cash to savings');
		case 'withdraw':
			return k('withdraw', 'Savings to cash');
		case 'borrow':
			return k('loan', "Uncle's 'support' from Brampton");
		case 'daily':
			return k('gift', 'Daily blessing');
		case 'hunt':
			return k('gift', 'Found money (the daily hunt)');
		case 'steal':
			return k('crime', `Street hustle: ${own(CRIMES, key)?.name ?? 'a hustle'}`, { neg: { kind: 'fine', label: `Police fine: ${own(CRIMES, key)?.name ?? 'a hustle'}` } });
		case 'casino':
			return k('win', 'Casino: red', { neg: { kind: 'bet', label: 'Casino stake' } });
		case 'bet':
			return k('bet', 'JapaBet stake');
		case 'sendHome':
			return k('family', 'Sent money home');
		case 'resolveEvent': {
			const ev = p.pendingEvent;
			if (ev?.askNaira) return k('family', `Black tax: ${eventLabel(ev.text)}`);
			return k('event', eventLabel(ev?.text));
		}
		case 'applyPr':
			return k('fee', 'Permanent residence fee');
		case 'applyCitizenship':
			return k('fee', 'Naturalisation fee');
		case 'move':
			return k('rent', 'Moved house: rent and fees', { pos: { kind: 'refund', label: 'Moved house: refund' } });
		case 'endLease':
			return k('refund', 'Gave up a rented home: refund', { neg: { kind: 'rent', label: 'Gave up a rented home' } });
		case 'payArrears':
			return k('rent', a.prop !== undefined ? 'Estate dues paid' : 'Rent arrears paid');
		case 'buyHome':
			return k('buy', 'Bought a house');
		case 'buyMyRental':
			return k('buy', 'Bought the place you rent');
		case 'sellHome':
			return k('sell', 'Sold a house');
		case 'pickTenant':
			return k('rentIn', 'New tenant: the advance, less fees');
		case 'repairHome':
			return k('house', 'House repairs');
		case 'perfectTitle':
			return k('house', 'House papers (title)');
		case 'paintSign':
			return k('house', 'Painted the sign');
		case 'audit':
			return k('house', 'House audit');
		case 'tenant':
			return k('house', 'Tenants', { pos: { kind: 'rentIn', label: 'Rent from a tenant' } });
		case 'moveIn':
		case 'listHome':
		case 'unlistHome':
		case 'passApplicant':
		case 'homeUse':
		case 'setManager':
		case 'houseSettings':
			return k('house', 'Your houses', { pos: { kind: 'rentIn', label: 'Your houses' } });
		case 'payBail':
			return k('fee', 'Bail (held until court)');
		case 'court':
			return k('fee', 'Court');
		case 'jailAct':
			return k('other', 'In jail');
		case 'police':
			return k('fee', 'Police station');
		case 'clockOut':
		case 'work':
			return k('pay', 'Pay');
		default:
			return k('other', 'Other');
	}
}
