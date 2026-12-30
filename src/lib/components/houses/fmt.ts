/** Small formatting helpers shared by the Houses app's screens (PROPERTY-SPEC §5). Pure: no DOM. */
import { isNgCity, type City, type Currency, type PropUse, type Title } from '#lib/game/types.ts';
import { LANDLORDS, LEASE } from '#lib/game/config.ts';
import { fmtMoney, lagosDate } from '#lib/game/money.ts';

/** "2d 3h", "3h 12m", "4m 05s", "now" */
export function countdown(ms: number): string {
	if (!(ms > 0)) return 'now';
	const d = Math.floor(ms / 86_400_000), h = Math.floor((ms % 86_400_000) / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), s = Math.floor((ms % 60_000) / 1000);
	if (d > 0) return `${d}d ${h}h`;
	if (h > 0) return `${h}h ${m}m`;
	return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}
/** a gap in game time, ÷ TIME_SCALE already applied: "about 22 s", "about 12 h" */
export function about(ms: number): string {
	if (ms < 90_000) return `about ${Math.max(1, Math.round(ms / 1000))} s`;
	if (ms < 90 * 60_000) return `about ${Math.round(ms / 60_000)} min`;
	if (ms < 36 * 3_600_000) return `about ${Math.round(ms / 3_600_000)} h`;
	return `about ${Math.round(ms / 86_400_000)} days`;
}
/** a tenant's mood as a face */
export const moodFace = (m: number) => (m >= 80 ? '😄' : m >= 60 ? '🙂' : m >= 40 ? '😐' : m >= 20 ? '😟' : '😠');
export const moodWord = (m: number) => (m >= 80 ? 'happy' : m >= 60 ? 'fine' : m >= 40 ? 'grumbling' : m >= 20 ? 'unhappy' : 'furious');

export const USE_LABEL: Record<PropUse, string> = { self: 'You live here', vacant: 'Locked up', let: 'Let', family: 'Uncle Dayo', mummy: 'Mummy lives here' };
export const USE_EMOJI: Record<PropUse, string> = { self: '🏠', vacant: '🔒', let: '🔑', family: '👴🏾', mummy: '👩🏾‍🦳' };
export const TITLE_TONE: Record<Title, string> = { receipt: 'bad', deed: '', cofo: 'good' };
/** quirk badge colours */
export const QUIRK_TONE: Record<string, string> = { standard: '', distress: 'bad', needsWork: 'bad', receiptOnly: 'bad', newBuild: 'good', sittingTenant: 'warn' };
export const pct = (x: number, digits = 0) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(digits)} %`;

/** a house pin on the city map (PROPERTY-SPEC §5.2): `key` unique per pin, `area` an AREAS key */
export interface HomePin {
	key: string;
	area: string;
	name: string;
	mine: boolean;
	sign?: boolean;
	toLet?: boolean;
	/** other players' houses in this area */
	count?: number;
}

/** a deadline the player must beat, with the time (a 3-day notice served at Saturday 00:00 ends Tue 00:00, not "Tue"): "Tue 13 Oct, 00:00 Lagos" */
export const deadline = (t: number) => `${lagosDate(t)} Lagos`;
/** "TV" stays "TV": only the first letter changes case (the engine's lc1/cap1) */
export const lc1 = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
export const cap1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** a quit notice's sum, explained: the rent missed plus the notice fee ("₦3,000 rent + ₦5,000 for the barrister") */
export function noticeParts(arrears: number, cur: Currency): string {
	const fee = Math.min(arrears, LEASE.noticeFee[cur] ?? 0);
	const rent = arrears - fee;
	const ng = cur === 'NGN';
	return rent > 0 && fee > 0 ? `${fmtMoney(rent, cur)} rent + ${fmtMoney(fee, cur)} ${ng ? 'for the barrister' : '"admin fee"'}` : '';
}

/**
 * The estate dues line, a different one each Saturday (a compound has a landlords' association, not an estate). Keyed by the
 * Lagos week, so every screen shows the same line all week.
 */
const ESTATE_DUES = ['Security, diesel, and "something for the weekend" for the gateman.', 'The security levy now has its own security levy.', 'Diesel went up. So did the dues.'];
const COMPOUND_DUES = ["Landlords' association dues: the vigilante, the gutter, and a meeting nobody attends.", 'The gutter was "desilted". The receipt was not.', 'The vigilante came round with a torch and a receipt book.'];
export const duesLine = (compound: boolean, week: number) => {
	const a = compound ? COMPOUND_DUES : ESTATE_DUES;
	return a[((week % a.length) + a.length) % a.length];
};

/**
 * Tenant and applicant names are one mixed pool (PROPERTY-SPEC §2.5); the face should match the name. Names that read as one
 * gender get that body; the unisex ones (Tolu, Seun, Bola, Temi, Uche, Ini, Gift, Tari, Damilola, Ebere, Ese) stay random.
 */
export const NAME_BODY: Readonly<Record<string, 'f' | 'm'>> = {
	Amaka: 'f', Aisha: 'f', Ngozi: 'f', Funmi: 'f', Halima: 'f', Blessing: 'f', Chioma: 'f', Zainab: 'f', Hauwa: 'f', Sade: 'f', Nneka: 'f', Fatima: 'f',
	Ada: 'f', Precious: 'f', Rukayat: 'f', Kemi: 'f', Salamatu: 'f', Nkechi: 'f', Ronke: 'f',
	Kelvin: 'm', Chidi: 'm', Musa: 'm', Ibrahim: 'm', Emeka: 'm', Tunde: 'm', Yusuf: 'm', Femi: 'm', Ifeanyi: 'm', Obinna: 'm', Efosa: 'm', Abdul: 'm',
	Segun: 'm', Godwin: 'm', Ikenna: 'm', Victor: 'm', Babajide: 'm', Suleiman: 'm'
};

/** "Last Saturday", "Last 4 Saturdays" */
export const lastSaturdays = (n: number) => (n === 1 ? 'Last Saturday' : `Last ${n} Saturdays`);
/** "Self-con, Yaba" → "the self-con in Yaba"; "Room in Kubwa" → "the room in Kubwa" (a home's name in the middle of a sentence) */
export const placePhrase = (name: string) => {
	const m = /^(.*?), (.*)$/.exec(name);
	return `the ${lc1(m ? `${m[1]} in ${m[2]}` : name)}`;
};

/** what leaving a lease gives back (houses.server.ts LeaveView; the Home sheet builds the same from the player's lease) */
export interface LeaveLike {
	weeks: number;
	/** the most the prepaid weeks bring back */
	back: number;
	/** the chance they come back at all (Nigeria: the landlord must re-let) */
	chance: number;
	caution: number;
	cautionCut: boolean;
	cleaning: number;
}
/** the client's copy of LeaveView for a lease in `city` (PROPERTY-SPEC §2.1 "Leaving voluntarily") */
export function leaveOf(l: { city: City; rent: number; caution: number; paidUntil: number; landlord: string }, rentDueAt: number): LeaveLike {
	const ng = isNgCity(l.city);
	const weeks = Math.max(0, Math.floor((l.paidUntil - rentDueAt) / (7 * 86_400_000)));
	return {
		weeks,
		back: ng ? Math.round(weeks * l.rent * LEASE.relet.share) : weeks * l.rent,
		chance: ng ? LEASE.relet.chance : 1,
		caution: l.caution,
		cautionCut: ng && !LANDLORDS[l.landlord]?.cautionFull,
		cleaning: ng ? 0 : Math.min(l.caution, Math.round(l.rent * LEASE.abroad.cleaningWeeks))
	};
}
/**
 * What giving up a lease puts at stake, in words and money: the prepaid Saturdays still ahead (Nigeria: back only if the
 * landlord re-lets, 3 times in 5, and then three quarters of them; abroad: back), the caution after its "deductions", and
 * the re-signing rule (sign again in that city within 4 weeks and the days till Saturday are charged).
 */
export function leaveStakes(l: { city: City; rent: number; cur: Currency; caution: number; paidUntil: number; landlord: string }, rentDueAt: number, v: LeaveLike = leaveOf(l, rentDueAt)): { weeks: number; atRisk: number; text: string } {
	const m = (x: number) => fmtMoney(x, l.cur);
	const L = LANDLORDS[l.landlord];
	const short = L?.short ?? 'the landlord';
	const weeks = v.weeks ? `${v.weeks} prepaid week${v.weeks === 1 ? '' : 's'} (${m(v.weeks * l.rent)})` : '';
	const again = ` Sign again in this city within ${Math.round(LEASE.resignMs / (7 * 86_400_000))} weeks and the days till Saturday are not free.`;
	if (v.chance < 1) {
		const caution = v.caution ? (v.cautionCut ? `Caution ${m(v.caution)}: back minus "repainting" and "general wear and tear of the landlord's mood".` : `Caution ${m(v.caution)}: back in full, ${short} ${L?.pron === 'she' ? 'is a woman of her word' : L?.pron === 'they' ? 'keep their word' : 'is a man of his word'}.`) : '';
		return { weeks: v.weeks, atRisk: v.weeks * l.rent, text: `${weeks ? `${weeks}: back only if ${short} re-lets, about ${Math.round(v.chance * 5)} times in 5, and then ${m(v.back)}. ` : ''}${caution}${again}`.trim() };
	}
	return { weeks: v.weeks, atRisk: Math.max(0, v.weeks * l.rent - v.back), text: `${v.caution ? `Deposit ${m(v.caution)} back${v.cleaning ? `, minus ${m(v.cleaning)} of "professional cleaning"` : ''}.` : ''}${weeks ? ` ${weeks}: ${m(v.back)} back.` : ''}${again}`.trim() };
}

/** Pay (rent arrears, the held piece, estate dues) takes cash, then savings (houses.ts takeMoney) */
export const payable = (p: { cash: number; savings: number }) => p.cash + p.savings;
/** what to do when Pay cannot cover it: said where the button is, not in a tooltip */
export const shortHint = (p: { cash: number; savings: number; currency: Currency }) => `You have ${fmtMoney(p.cash + p.savings, p.currency)} in cash and savings. Work a shift or sell something before the deadline.`;
