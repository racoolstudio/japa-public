/**
 * Decision letters and the other share cards: the refusal-reason engine, the officer's note,
 * letter ids, captions and the words every card prints. Pure: no DOM, no Three.js, no engine import,
 * so the server, the client and the share-card kit can all load it.
 *
 * Every authority here is fictional ("of Your Dreams"). Never name a real one: scripts/share-checks.ts
 * scans everything this module can produce for the banned names.
 */
import { ABROAD_HOUSING, CRIMES, CURRENCY, DESTS, LEASE, NG_CITY_INFO, PROP_TITLES, ROUTES, VISA, degreeClass } from './config.ts';
import type { AppSnap, City, Currency, Dest, Letter, NgCity, Plan, PlayerState, Route } from './types.ts';

export const LETTER_CAP = 12;
/** captions, jokes, notes and officials stay within one old tweet */
export const MAX_LINE = 140;
const DAY = 86_400_000;

/** Printed on every card. */
export const DISCLAIMER = 'Not a travel document. Made in Japa, a game.';
export const ISSUER = {
	name: 'EMBASSY OF YOUR DREAMS',
	unit: 'Consular Section · Lagos Annex · Visa Decision Unit',
	seal: 'EMBASSY OF YOUR DREAMS • CONSULAR SECTION •',
	signer: 'Officer B. Strict',
	signerTitle: 'Entry Clearance Officer of Your Dreams',
	watermark: 'SPECIMEN · NOT A REAL DOCUMENT · JAPA'
} as const;
export const COURT = {
	title: 'AFFIDAVIT OF LOSS (of money, of hope)',
	name: 'High Court of Your Dreams, Ojuelegba Division',
	commissioner: 'Commissioner for Oaths of Your Dreams'
} as const;
export const BORDER = {
	title: 'REMOVAL DIRECTIONS · Border of Your Dreams',
	cls: 'Deportee Economy',
	seat: '34E (by the toilet)',
	escort: '2 (they did not talk)',
	bags: '1 (they kept the other)'
} as const;
/**
 * The real names no card, caption or feed line may print. Japa Houses (PROPERTY-SPEC §4.1) added the property platforms,
 * regulators, registries and developers, and the real anti-graft agency's initials: the yahoo event's raid is by "the Economic Crimes Squad of Your Dreams"
 * now (owner decision 6). Kept on one line: share-checks' source scan skips that line.
 */
export const BANNED_AUTHORITIES = ['Home Office', 'UKVI', 'IRCC', 'Department of State', 'USCIS', 'High Commission', 'VFS Global', 'EFCC', 'Airbnb', 'Booking.com', 'Rightmove', 'Zoopla', 'Zillow', 'Realtor.ca', 'PropertyPro', 'Nigeria Property Centre', 'LASBCA', 'Lagos State Building Control Agency', 'Federal Mortgage Bank', 'FMBN', 'HM Land Registry', 'Landlord and Tenant Board', 'Tenancy Deposit Scheme', 'Lekki Gardens', 'Adron Homes', 'Revolution Plus', 'LIRS'] as const;
/** The quit notice's paper (PROPERTY-SPEC §4.5): signed for the landlord, filed nowhere. */
export const QUIT = {
	title: 'NOTICE TO QUIT',
	signer: 'Barrister O. Notice, Esq.',
	chambers: 'Chambers of Your Dreams',
	court: 'High Court of Your Dreams',
	/** the legal threat, in full (the card prints it in red biro) */
	failing: 'FAILING WHICH the landlord shall proceed to the High Court of Your Dreams, which will adjourn.'
} as const;

// ---------- small pure helpers ----------

/** FNV-1a, the same as the engine's. Public and unsalted: ids and copy variants only, never odds. */
export function hash32(s: string): number {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return h >>> 0;
}
/** BLUEPRINT-GAPS §4: a player who fails twice reads a new line. hash32(`${id}:${count}`) % n */
export const variant = (playerId: number, count: number, n: number) => hash32(`${playerId}:${count}`) % Math.max(1, n);

/** the engine's fmtMoney, kept here so this module never imports the engine (share-checks asserts they agree) */
export function money(minor: number, cur: Currency): string {
	const { symbol } = CURRENCY[cur];
	const major = minor / 100;
	if (cur === 'NGN') return `${symbol}${Math.round(major).toLocaleString('en-NG')}`;
	const whole = Math.round(minor) % 100 === 0;
	return `${symbol}${major.toLocaleString('en-GB', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}
/** '9 Oct 2026', Lagos time */
export const letterDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' });
/** 'Thu 15 Oct, 10:00', Lagos time (the engine's lagosDate) */
export const lagosWhen = (t: number) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
/** cut to n characters with an ellipsis */
export const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, Math.max(1, n - 1)).trimEnd()}…`);
/** 'Okada rider' → 'okada rider'; 'POS agent' and 'CTO' stay */
export const lcFirst = (s: string) => (s.length > 1 && s[1] === s[1].toLowerCase() && s[1] !== s[1].toUpperCase() ? s[0].toLowerCase() + s.slice(1) : s);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/**
 * Typographer's quotes, so a printed letter never mixes 'straight' and ‘curly’: apostrophes inside words
 * (friend’s), an opening quote after a space or bracket, a closing one everywhere else. Idempotent, same length.
 */
export function smartQuotes(s: string): string {
	return s
		.replace(/(^|[\s([{—–-])"/g, '$1“')
		.replace(/"/g, '”')
		.replace(/([\p{L}\p{N}])'(?=\p{L})/gu, '$1’')
		.replace(/(^|[\s([{—–-])'/g, '$1‘')
		.replace(/'/g, '’');
}
/** the first candidate that fits, else the last one clipped; in typographer's quotes */
export function fitLine(candidates: string[], max = MAX_LINE): string {
	for (const c of candidates) if (c.length <= max) return smartQuotes(c);
	return smartQuotes(clip(candidates[candidates.length - 1], max));
}

// ---------- places and names ----------

/** "Goodbye, {homeLine}!" */
export function homeLine(city: NgCity | null | undefined): string {
	return city === 'abuja' ? 'Wuse Market' : city === 'ph' ? 'Port Harcourt soot' : 'Third Mainland Bridge';
}
const AIRPORT: Record<City, string> = { lagos: 'LOS', abuja: 'ABV', ph: 'PHC', london: 'LHR', toronto: 'YYZ', houston: 'IAH' };
export const airportCode = (city: City | null | undefined) => AIRPORT[city ?? 'lagos'] ?? 'LOS';
export function cityName(city: City | null | undefined): string {
	if (!city) return 'Lagos';
	if (city === 'lagos' || city === 'abuja' || city === 'ph') return NG_CITY_INFO[city].name;
	return Object.values(DESTS).find((d) => d.city === city)?.cityName ?? city;
}
const SHORT: Record<Dest, { a: string; the: string }> = { uk: { a: 'UK', the: 'The UK' }, ca: { a: 'Canada', the: 'Canada' }, us: { a: 'US', the: 'The US' } };
const destOfCity = (city: City | null | undefined): Dest | undefined => (Object.keys(DESTS) as Dest[]).find((d) => DESTS[d].city === city);

export const letterFlag = (l: Pick<Letter, 'dest' | 'kind' | 'city'>) => (l.dest ? DESTS[l.dest].flag : l.kind === 'deported' && destOfCity(l.city) ? DESTS[destOfCity(l.city)!].flag : '🇳🇬');
export const visaNameOf = (l: Pick<Letter, 'dest' | 'route'>) => (l.dest && l.route ? DESTS[l.dest].visaName[l.route] : '');

const TITLES: Record<Letter['kind'], string> = {
	granted: 'VISA GRANTED',
	refused: 'REFUSED',
	scammed: 'AFFIDAVIT OF LOSS',
	deported: 'REMOVAL DIRECTIONS',
	turnedBack: 'REFUSED ENTRY',
	landed: 'ARRIVED',
	fx: 'BREAKING',
	quit: 'NOTICE TO QUIT',
	keys: 'DEED OF ASSIGNMENT',
	bayo: 'AUDIT OF UNCLE'
};
/** the Keys card's title follows the paper on the deed: RECEIPT, DEED OF ASSIGNMENT or CERTIFICATE OF OCCUPANCY */
export const letterTitle = (l: Pick<Letter, 'kind'> & Partial<Pick<Letter, 'house'>>) => (l.kind === 'keys' && l.house ? PROP_TITLES[l.house.title]?.doc ?? TITLES.keys : TITLES[l.kind]);
/** the word in the rubber stamp */
export function stampText(l: Pick<Letter, 'kind' | 'quote'>): string {
	if (l.kind === 'refused') return l.quote?.fact === 'timeout' ? 'NEXT!' : 'REFUSED';
	return { granted: 'GRANTED', scammed: 'SWORN', deported: 'REMOVED', turnedBack: 'REFUSED ENTRY', landed: 'ARRIVED', fx: 'BREAKING', quit: 'QUIT', keys: 'REGISTERED', bayo: 'AUDITED' }[l.kind] ?? 'REFUSED';
}
/** the card's call to action, with the share-metrics ref (§13) */
export const shareUrl = (host: string, kind: Letter['kind'] | string) => `${host.replace(/\/$/, '')}/score?r=c-${kind}`;
export const shareFilename = (kind: Letter['kind'] | string, handle: string) => `japa-${kind}-${handle}.png`;

// ---------- letter ids ----------

const PREFIX: Record<Letter['kind'], string> = { granted: 'EYD', refused: 'EYD', scammed: 'AFF', deported: 'RMV', turnedBack: 'RMV', landed: 'ARR', fx: 'FX', quit: 'QTN', keys: 'DOO', bayo: 'AUD' };
/**
 * 'EYD/UK/26/048213': issuer, dest code (NG with none), Lagos yy, 6 digits of hash32(`${playerId}:${at}`).
 * `salt` (1, 2, …) re-rolls the digits for a second letter of one issuer in the same millisecond.
 */
export function letterId(kind: Letter['kind'], playerId: number, at: number, dest?: Dest | null, salt = 0): string {
	const yy = String(new Date(at + 3_600_000).getUTCFullYear() % 100).padStart(2, '0');
	const n = String(hash32(salt ? `${playerId}:${at}:${salt}` : `${playerId}:${at}`) % 1_000_000).padStart(6, '0');
	return `${PREFIX[kind]}/${(dest ?? 'ng').toUpperCase()}/${yy}/${n}`;
}

/** typographer's quotes, with double quotes turned single, for text that will sit inside quotes */
const nested = (s: string) => smartQuotes(s).replace(/“/g, '‘').replace(/”/g, '’');
/** the words a letter prints, in typographer's quotes (cards and captions read these fields as they are) */
function typeset(l: Omit<Letter, 'id'>): Omit<Letter, 'id'> {
	const q = (s: string | undefined) => (s === undefined ? s : smartQuotes(s));
	return {
		...l,
		line: q(l.line),
		note: q(l.note),
		// a hustle's name is quoted on the affidavit: its own quotes nest as single ones (“Proof-of-funds ‘loan’”)
		who: l.kind === 'scammed' && l.who !== undefined ? nested(l.who) : q(l.who),
		story: q(l.story),
		back: q(l.back),
		...(l.reasons ? { reasons: l.reasons.map((r) => ({ ...r, official: smartQuotes(r.official), joke: smartQuotes(r.joke) })) } : {}),
		...(l.quote ? { quote: { ...l.quote, q: smartQuotes(l.quote.q), a: smartQuotes(l.quote.a) } } : {})
	};
}

/**
 * Adds a letter, newest first, capped at LETTER_CAP. The id comes from (player, at); a second letter of
 * one issuer in the same millisecond gets a salted id. `at` is never moved, so the list order (the order
 * the engine pushed in) and the order by `at` agree: letters pushed together share one `at`.
 */
export function pushLetter(p: Pick<PlayerState, 'id' | 'letters'>, l: Omit<Letter, 'id'>): Letter {
	const list = p.letters ?? [];
	let id = letterId(l.kind, p.id, l.at, l.dest);
	for (let g = 1; list.some((x) => x.id === id) && g < 50; g++) id = letterId(l.kind, p.id, l.at, l.dest, g);
	const letter: Letter = { id, ...typeset(l) };
	const next = [letter, ...list];
	// PROPERTY-SPEC §4.5: rent drama never pushes a visa letter out. Over the cap with at least 4 house letters, the
	// oldest house letter goes instead of the oldest letter.
	while (next.length > LETTER_CAP) {
		const house = next.filter((x) => PROPERTY_LETTERS.has(x.kind));
		const drop = house.length >= 4 ? next.lastIndexOf(house[house.length - 1]) : next.length - 1;
		next.splice(drop, 1);
	}
	p.letters = next;
	return letter;
}
/** Letter kinds that are about houses (keys, quit, bayo): the first to go when the list is full of them */
export const PROPERTY_LETTERS: ReadonlySet<string> = new Set(['keys', 'quit', 'bayo']);

// ---------- the refusal-reason engine ----------

export type ReasonKey =
	| 'contradiction' | 'fakeOffer' | 'pofFlagged' | 'ghostSponsor' | 'lumpSum' | 'unseasoned' | 'record' | 'thinFunds' | 'weakTies' | 'squatting'
	| 'englishMin' | 'noJob' | 'trustfund' | 'uncleLoan' | 'lowVibes' | 'pressure' | 'prophecy' | 'dreamOther' | 'dreamStay' | 'repeat' | 'fallback';
export interface Reason {
	key: ReasonKey;
	/** the letter's numbered line, per destination */
	official: string;
	/** the screenshot line, second person */
	joke: string;
	/** the same joke, setup and payoff, first person, for captions, no closing full stop: "My ties to Nigeria: a taxi app and a group chat" */
	mine: string;
	/** a lie the embassy caught: offer, statement or sponsor */
	deception?: boolean;
}
/** one interview answer (item 6); a `lie` is a contradiction with your file */
export interface InterviewLine { q: string; a: string; check: string; fact?: string }
/** a Plan, plus the fields later items add (interview log, ghost sponsor) */
export type PlanLike = Pick<Plan, 'dest' | 'route'> & {
	fakeOffer?: boolean;
	pofFlagged?: boolean;
	/** a 48-hour "loan" statement was used: a flag is Mr Bayo's (otherwise it is the statement's own lump sum, funds.ts) */
	pofWaived?: boolean;
	refusals?: number;
	offerBy?: string;
	ghostSponsor?: boolean;
	interview?: { log?: InterviewLine[] } | null;
};
export interface RefusalExtras {
	/** the interview transcript, when item 6 runs one */
	interviewLog?: InterviewLine[];
	/** what the ghost sponsor cost (item 11) */
	ghostPaid?: number;
}

/** the general refusal ground for a destination: the weak-ties and fallback reasons print this */
export function officialText(dest: Dest, route: Route, deception = false): string {
	if (dest === 'us') return deception ? 'Refused for misrepresentation. Section 214(b) also applies, for good measure.' : 'Refused under Section 214(b).';
	if (dest === 'uk') return deception ? 'Rule 7(d) of the Rules of Your Dreams: false documents.' : `Rule 7(b) of the Rules of Your Dreams: not satisfied you are a genuine ${route === 'study' ? 'student' : 'skilled worker'}.`;
	if (deception) return 'Refused for misrepresentation. Your file now has a red sticker.';
	return route === 'study' ? 'Not satisfied you will leave at the end of your stay.' : 'Not satisfied your work experience is genuine.';
}
/** the refusal ground, short enough for a caption */
export function officialShort(dest: Dest, route: Route, deception = false): string {
	if (deception) return dest === 'uk' ? 'Refused for deception' : 'Refused for misrepresentation';
	if (dest === 'us') return 'Refused under Section 214(b)';
	if (dest === 'uk') return 'Refused under Rule 7(b) of Your Dreams';
	return `${DESTS[dest].visaName[route]} refused`;
}

/**
 * Each reason's own numbered ground, so reasons 2 and 3 read as grounds of their own, not as the first
 * one repeated. UK: a lettered rule "of the Rules of Your Dreams" (never a real rule number). US: Section
 * 214(b), the blueprint's joke. Canada: an officer who is "not satisfied". A lie: the document named.
 */
const GROUND: Record<Exclude<ReasonKey, 'weakTies' | 'fallback'>, { uk: string; ground: string; ca: string }> = {
	contradiction: { uk: 'e', ground: 'your answers do not match your file', ca: 'Not satisfied your answers match your file.' },
	fakeOffer: { uk: 'd', ground: 'the offer', ca: '' },
	pofFlagged: { uk: 'd', ground: 'the bank statement', ca: '' },
	ghostSponsor: { uk: 'd', ground: "the sponsor's letter", ca: '' },
	lumpSum: { uk: 'f', ground: 'source of funds not shown', ca: 'Not satisfied the source of your funds is genuine.' },
	unseasoned: { uk: 'f', ground: 'funds not held for long enough', ca: 'Not satisfied the funds have been yours for long.' },
	record: { uk: 'g', ground: 'character and conduct', ca: 'Not satisfied with your police record.' },
	thinFunds: { uk: 'f', ground: 'funds only just sufficient', ca: 'Not satisfied your funds are sufficient.' },
	squatting: { uk: 'h', ground: 'address not established', ca: 'Not satisfied with your address in Nigeria.' },
	englishMin: { uk: 'c', ground: 'English at the minimum', ca: 'Not satisfied with your language test results.' },
	noJob: { uk: 'j', ground: 'employment not established', ca: 'Not satisfied with your employment in Nigeria.' },
	trustfund: { uk: 'k', ground: "sponsor's intentions unclear", ca: "Not satisfied with your sponsor's intentions." },
	uncleLoan: { uk: 'k', ground: 'funds belong to a third party', ca: 'Not satisfied the funds are yours.' },
	lowVibes: { uk: 'm', ground: 'demeanour at the counter', ca: 'Not satisfied with your demeanour at the counter.' },
	pressure: { uk: 'm', ground: 'demeanour at the counter', ca: 'Not satisfied with your demeanour at the counter.' },
	prophecy: { uk: 'n', ground: 'documents not in a fit condition', ca: 'Not satisfied with the condition of your documents.' },
	dreamOther: { uk: 'p', ground: 'intentions unclear', ca: 'Not satisfied this is your first choice.' },
	dreamStay: { uk: 'p', ground: 'intention to stay in Nigeria established', ca: 'Satisfied you will stay in Nigeria. That is the problem.' },
	repeat: { uk: 'r', ground: 'previous refusals', ca: 'Not satisfied anything has changed since your last refusal.' }
};
const OFFER_DOC = { school: 'the admission letter', cos: 'the Certificate of Sponsorship', job: 'the job offer' } as const;
/** the numbered ground for one reason; `primary` is reason 1 (the US letter opens with the section) */
export function officialFor(key: ReasonKey, dest: Dest, route: Route, primary: boolean, offerDoc?: string): string {
	if (key === 'weakTies' || key === 'fallback') return officialText(dest, route);
	const g = GROUND[key];
	const doc = key === 'fakeOffer' ? (offerDoc ?? 'the offer') : g.ground;
	if (key === 'fakeOffer' || key === 'pofFlagged' || key === 'ghostSponsor') {
		if (dest === 'uk') return `Rule 7(d) of the Rules of Your Dreams: false documents (${doc}).`;
		if (dest === 'us') return primary ? `Refused for misrepresentation: ${doc}. Section 214(b) also applies, for good measure.` : `Misrepresentation: ${doc}.`;
		return primary ? `Refused for misrepresentation (${doc}). Your file now has a red sticker.` : `Misrepresentation: ${doc}.`;
	}
	if (dest === 'uk') return `Rule 7(${g.uk}) of the Rules of Your Dreams: ${g.ground}.`;
	if (dest === 'us') return `${primary ? 'Refused under Section 214(b)' : 'Section 214(b)'}: ${g.ground}.`;
	return g.ca;
}

interface Ctx { dest: Dest; route: Route; plan: PlanLike; snap: AppSnap; x: RefusalExtras; attempt: number; lie?: InterviewLine }
interface Rule { key: ReasonKey; deception?: boolean; when: (c: Ctx) => boolean; joke: (c: Ctx) => string; mine: (c: Ctx) => string }

const naira = (minor: number) => money(minor, 'NGN');
const band = (english: number) => (english / 10).toFixed(1);
/** the charge on a record ('phone snatching'), from the crime key or name */
export function chargeOf(crime: string | null | undefined): string {
	if (!crime) return 'loitering with intent';
	const def = Object.hasOwn(CRIMES, crime) ? CRIMES[crime] : undefined;
	return def?.charge ?? def?.name.toLowerCase() ?? crime;
}
const fakeKind = (c: Ctx) => (c.plan.offerBy === 'cosSeller' ? 'cos' : c.route === 'study' ? 'school' : 'job');
const days = (ms: number) => Math.max(1, Math.round(ms / DAY));
/** a quoted answer without its full stop: 'My savings' */
const said = (s: string) => s.trim().replace(/[.!]+$/, '');

const WEAK_TIES: Record<Dest, { joke: string; mine: string }> = {
	us: { joke: 'The officer said your ties to home are weaker than your wifi.', mine: 'The officer said my ties to home are weaker than my wifi' },
	uk: { joke: 'Your ties to Nigeria: a taxi app and a group chat.', mine: 'My ties to Nigeria: a taxi app and a group chat' },
	ca: { joke: 'Your only property in Nigeria is a phone charger.', mine: 'My only property in Nigeria is a phone charger' }
};

/** BLUEPRINT-GAPS §3.A, in priority order: the first match is the primary reason */
const RULES: Rule[] = [
	{
		key: 'contradiction',
		when: (c) => !!c.lie,
		joke: (c) => `You told the officer '${clip(said(c.lie!.a), 40)}'. Your file says ${clip(said(c.lie!.fact || 'otherwise'), 40)}.`,
		mine: (c) => `I told the officer '${clip(said(c.lie!.a), 30)}'. My file said ${clip(said(c.lie!.fact || 'otherwise'), 30)}`
	},
	{
		key: 'fakeOffer',
		deception: true,
		when: (c) => !!c.plan.fakeOffer,
		joke: (c) =>
			({
				school: 'Your admission letter came from a university whose website is a free template. The officer knows the template.',
				cos: 'Your Certificate of Sponsorship came from a care home in Luton. The care home is a pin in a field.',
				job: 'Your job offer came from a company whose website is a free template. The officer knows the template.'
			})[fakeKind(c)],
		mine: (c) =>
			({
				school: 'My admission came from a university with a free-template website. The officer knows the template',
				cos: 'My CoS came from a care home in Luton. The care home is a pin in a field',
				job: 'My job offer came from a company with a free-template website. The officer knows the template'
			})[fakeKind(c)]
	},
	{
		key: 'pofFlagged',
		deception: true,
		// the 48-hour loan's flag; a statement flagged for a lump sum reads as lumpSum below
		when: (c) => !!c.plan.pofFlagged && (!!c.plan.pofWaived || !c.snap.lumpSum || !!c.snap.lumpSum.explained),
		joke: (c) => `This bank statement has been seen before. Same bank, same ${naira(c.snap.pofNaira)}, same 48 hours, eleven other applicants.`,
		mine: () => 'The embassy had seen my bank statement before. Eleven times. This month'
	},
	{
		key: 'ghostSponsor',
		deception: true,
		when: (c) => !!c.plan.ghostSponsor,
		joke: (c) => `Your sponsor, 'Chief Okonkwo', does not exist. His bank statement does not exist either. Only your ${naira(c.x.ghostPaid ?? 25_000_000)} existed.`,
		mine: (c) => `My sponsor, 'Chief Okonkwo', does not exist. Only my ${naira(c.x.ghostPaid ?? 25_000_000)} existed`
	},
	{
		key: 'lumpSum',
		// funds.ts: a deposit inside the statement window that your pay and sales do not explain; the statement is flagged
		deception: true,
		when: (c) => !!c.snap.lumpSum && !c.snap.lumpSum.explained,
		joke: (c) => `${naira(c.snap.lumpSum!.naira)} landed in your account ${plural(days(c.snap.at - c.snap.lumpSum!.at), 'day')} before you applied. 'Gift from uncle' is not a source of funds. It is a story.`,
		mine: (c) => `${naira(c.snap.lumpSum!.naira)} landed in my account ${plural(days(c.snap.at - c.snap.lumpSum!.at), 'day')} before I applied. 'Gift from uncle' is a story`
	},
	{
		key: 'unseasoned',
		when: (c) => c.snap.pofNaira > 0 && c.snap.seasonedNaira < c.snap.pofNaira,
		joke: () => 'Your money arrived on Tuesday. Your application arrived on Wednesday. The officer can count.',
		mine: () => 'My money arrived on Tuesday, my application on Wednesday. The officer can count'
	},
	{
		key: 'record',
		when: (c) => c.snap.record >= 1,
		joke: (c) => `Police record: ${c.snap.record}. The officer read '${chargeOf(c.snap.lastCrime)}' and laughed, then stopped laughing.`,
		mine: (c) => `The officer read '${chargeOf(c.snap.lastCrime)}' on my record and laughed, then stopped laughing`
	},
	{
		key: 'thinFunds',
		when: (c) => c.snap.pofNaira > 0 && c.snap.savingsNaira < 1.2 * c.snap.pofNaira,
		joke: (c) => `You cleared the funds requirement by ${naira(Math.max(0, c.snap.savingsNaira - c.snap.pofNaira))}. The officer has seen more money in a danfo conductor's hand.`,
		mine: (c) => `I cleared the funds requirement by ${naira(Math.max(0, c.snap.savingsNaira - c.snap.pofNaira))}. A danfo conductor holds more`
	},
	{
		key: 'weakTies',
		// a house in your name is a tie (PROPERTY-SPEC §6): "Landlords always come back for rent."
		when: (c) => c.snap.land === 0 && c.snap.businesses === 0 && !c.snap.married && (c.snap.job === null || c.snap.jobLevel <= 1) && !((c.snap.houses ?? 0) > 0),
		joke: (c) => WEAK_TIES[c.dest].joke,
		mine: (c) => WEAK_TIES[c.dest].mine
	},
	{
		key: 'squatting',
		when: (c) => c.snap.housing === 'squat',
		joke: (c) => `Address on file: '${c.snap.housingName}'. The officer has one question: which friend?`,
		mine: (c) => `My address was '${lcFirst(c.snap.housingName)}' and the officer asked which friend`
	},
	{
		key: 'englishMin',
		when: (c) => ROUTES[c.dest][c.route].minEnglish > 0 && c.snap.english <= ROUTES[c.dest][c.route].minEnglish + 4,
		joke: (c) =>
			`IELTS ${band(c.snap.english)}. ${c.snap.english <= ROUTES[c.dest][c.route].minEnglish ? 'Exactly' : 'Barely'} the minimum. Your statement of purpose says 'I am coming to further my studies furthermore.'`,
		mine: (c) => `IELTS ${band(c.snap.english)}, ${c.snap.english <= ROUTES[c.dest][c.route].minEnglish ? 'exactly' : 'barely'} the minimum, and my statement of purpose said 'furthermore' twice`
	},
	{
		key: 'noJob',
		when: (c) => c.snap.job === null,
		joke: () => "Occupation: 'CEO, self-employed'. Company: your social page. Staff: you.",
		mine: () => 'Occupation: CEO. Company: my social page. Staff: me'
	},
	{
		key: 'trustfund',
		when: (c) => c.snap.start === 'trustfund',
		joke: () => "Sponsor: Daddy. Daddy's last transfer note says 'Come and run the business, I am tired.'",
		mine: () => "My sponsor is Daddy. His last transfer note said 'Come and run the business, I am tired'"
	},
	{
		key: 'uncleLoan',
		when: (c) => c.snap.borrowed,
		joke: () => `Funds include ${naira(VISA.borrowAmount)} of 'support' from an uncle in Brampton. He sent the embassy a voice note. Four minutes.`,
		mine: () => 'My uncle in Brampton sent the embassy a voice note about my funds. Four minutes'
	},
	{
		key: 'lowVibes',
		when: (c) => c.snap.vibes < 30,
		joke: () => 'You looked like you had not slept since the last election.',
		mine: () => 'I looked like I had not slept since the last election'
	},
	{
		key: 'pressure',
		when: (c) => c.snap.pressure >= 80,
		joke: () => "You answered three questions with 'Sir, please'. Twice you said 'my mother is waiting outside'.",
		mine: () => "I answered three questions with 'Sir, please' and said 'my mother is waiting outside' twice"
	},
	{
		key: 'prophecy',
		when: (c) => c.snap.prophecy,
		joke: () => 'Your passport smelled of anointing oil. The officer is allergic.',
		mine: () => 'My passport smelled of anointing oil. The officer is allergic'
	},
	{
		key: 'dreamOther',
		when: (c) => !!c.snap.dream && c.snap.dream !== 'stay' && c.snap.dream !== c.dest,
		joke: (c) => `Your signup says you always wanted ${DESTS[c.snap.dream as Dest].cityName}. This is a ${SHORT[c.dest].a} application. ${SHORT[c.dest].the} noticed.`,
		mine: (c) => `I always said ${DESTS[c.snap.dream as Dest].cityName}. This was a ${SHORT[c.dest].a} application. ${SHORT[c.dest].the} noticed`
	},
	{
		key: 'dreamStay',
		when: (c) => c.snap.dream === 'stay',
		joke: () => "You once told everybody you would 'stay and build'. The officer believed you.",
		mine: () => "I once told everybody I would 'stay and build'. The officer believed me"
	},
	{
		key: 'repeat',
		when: (c) => (c.plan.refusals ?? 0) >= 2,
		joke: (c) => `Application number ${c.attempt}. The officer now knows your mother's name and your chat status.`,
		mine: (c) => `Application number ${c.attempt}. The officer now knows my mother's name and my chat status`
	},
	{
		key: 'fallback',
		when: () => true,
		joke: () => 'The officer was having a bad day. Now you are too.',
		mine: () => 'The officer was having a bad day. Now I am too'
	}
];
export const REASON_KEYS = RULES.map((r) => r.key);

/**
 * Why the officer said no, from what the officer saw (the application snapshot).
 * Deterministic for a fixed snapshot; the primary is never empty (the fallback always matches).
 * Call it before the plan's hidden flags are cleared and before plan.refusals counts this refusal.
 */
export function refusalReasons(_p: Pick<PlayerState, 'id'>, plan: PlanLike, snap: AppSnap, _now: number, x: RefusalExtras = {}): { primary: Reason; extra: Reason[] } {
	const log = x.interviewLog ?? plan.interview?.log ?? [];
	const c: Ctx = { dest: plan.dest, route: plan.route, plan, snap, x, attempt: (plan.refusals ?? 0) + 1, lie: log.find((l) => l.check === 'lie') };
	const hits: Reason[] = [];
	for (const r of RULES) {
		if (hits.length >= 3) break;
		if (r.key === 'fallback' && hits.length) break;
		if (!r.when(c)) continue;
		const official = officialFor(r.key, c.dest, c.route, hits.length === 0, OFFER_DOC[fakeKind(c)]);
		hits.push({ key: r.key, official: smartQuotes(official), joke: smartQuotes(clip(r.joke(c), MAX_LINE)), mine: smartQuotes(r.mine(c)), ...(r.deception ? { deception: true } : {}) });
	}
	return { primary: hits[0], extra: hits.slice(1) };
}

/** A snapshot built from the player as they are now: for applications made before snapshots existed. */
export function snapFromState(p: PlayerState, plan: Pick<Plan, 'dest' | 'route' | 'visaOdds'>, now: number, pofNaira = 0, fee = 0, feeNaira = 0): AppSnap {
	return {
		at: now, savingsNaira: p.currency === 'NGN' ? p.savings : 0, seasonedNaira: p.currency === 'NGN' ? p.savings : 0, pofNaira, fee, feeNaira,
		english: p.english, housing: p.housing, housingName: (Object.hasOwn(ABROAD_HOUSING[p.city] ?? {}, p.housing) ? ABROAD_HOUSING[p.city][p.housing].name : null) ?? (p.housing === 'squat' ? "Squatting at a friend's" : p.housing),
		job: p.job, jobLevel: p.jobLevel, land: p.land ?? 0, businesses: (p.businesses ?? []).length, married: p.partner?.status === 'married',
		vibes: p.vibes, pressure: p.pressure, record: p.record ?? 0, lastCrime: p.lastCrime ?? null, borrowed: !!p.borrowed, start: p.start,
		dream: p.dream ?? null, prophecy: false, lumpSum: null, parts: [], odds: plan.visaOdds
	};
}

// ---------- the grant letter's officer's note ----------

const DEGREE_NOTE: Record<string, string> = {
	'First class': 'Strong point: a First the officer could not argue with.',
	'Second class upper': 'Strong point: a 2:1 the officer could not argue with.',
	'Second class lower': 'Strong point: a 2:2, framed and laminated.',
	'Third class': 'Strong point: a Third, delivered with the confidence of a First.',
	Pass: 'Strong point: a degree. The officer did not ask which one.'
};
/** "Strong point: …", from the largest positive part of visaOdds other than Base */
export function grantNote(parts: { key?: string; label: string; delta: number }[], dest?: Dest): string {
	let best: { key?: string; label: string; delta: number } | null = null;
	for (const pt of parts) {
		if (pt.key === 'base' || pt.label === 'Base' || pt.delta <= 0) continue;
		if (!best || pt.delta > best.delta) best = pt;
	}
	if (!best) return 'Strong point: pure grace.';
	const key = best.key ?? '';
	if (key === 'house' || best.label.startsWith('A house in your name')) return 'Strong point: a house in your name. Landlords always come back for rent.';
	if (key === 'uncle' || best.label.startsWith('Uncle')) return 'Strong point: your uncle. Do not tell him.';
	if (key === 'savings' || best.label.startsWith('Savings')) return 'Strong point: money that has clearly been there a while.';
	if (key === 'english' || best.label.startsWith('English')) return 'Strong point: English so clean the officer checked his own grammar.';
	if (key === 'prophecy' || best.label === 'Prophecy') return 'Strong point: the anointing oil. Your pastor will hear of this.';
	if (key === 'sweetMouth' || best.label === 'Sweet mouth') return 'Strong point: your mouth. The officer laughed at a joke you did not make.';
	if (key === 'dream' || best.label.startsWith('You always said')) return `Strong point: you always said ${dest ? DESTS[dest].cityName : 'this one'}. The officer believed you.`;
	if (key === 'degree' || best.label.startsWith('Degree')) {
		const cls = /\(([^)]+)\)/.exec(best.label)?.[1] ?? '';
		return DEGREE_NOTE[cls] ?? DEGREE_NOTE[degreeClass(0)];
	}
	return clip(`Strong point: ${lcFirst(best.label)}.`, MAX_LINE);
}

// ---------- captions (letter.line, the share text) ----------

const pct = (odds: number | undefined) => (odds === undefined ? '' : `${Math.round(odds)} %`);

/** a full stop unless the sentence already ends in one (no "Emeka.." when joining) */
export const stop = (s: string) => {
	const t = s.trim();
	return /[.!?…]$/.test(t) ? t : `${t}.`;
};
/** the caption's first words: "REFUSED 🇬🇧", "REFUSED under 214(b) 🇺🇸", "REFUSED for deception 🇨🇦" */
export const refusedOpener = (dest: Dest, deception = false) =>
	deception ? `REFUSED for deception ${DESTS[dest].flag}` : dest === 'us' ? `REFUSED under 214(b) ${DESTS[dest].flag}` : `REFUSED ${DESTS[dest].flag}`;
/**
 * §3.F, tightened after review: a short opener, then the joke with its payoff, then the fee and the odds.
 * "REFUSED 🇬🇧 I cleared the funds requirement by ₦521,329. A danfo conductor holds more. Fee: £1,266. 🥲"
 */
export function refusedLine(dest: Dest, route: Route, primary: Pick<Reason, 'mine' | 'deception'>, fee: number, odds?: number, deception = !!primary.deception): string {
	const open = refusedOpener(dest, deception);
	const end = deception ? '🚫' : '🥲';
	const head = `${open} ${stop(primary.mine)}`;
	const f = `Fee: ${money(fee, DESTS[dest].currency)}.`;
	const o = odds === undefined ? '' : ` Odds were ${pct(odds)}.`;
	return fitLine([
		`${head} ${f}${o} ${end}`,
		`${head} ${f} ${end}`,
		...(o ? [`${head}${o} ${end}`] : []),
		`${head} ${end}`,
		`${open} ${clip(primary.mine, MAX_LINE - open.length - 4)} ${end}`
	]);
}
/** §3.F: "VISA GRANTED 🇨🇦 Next stop: Toronto. Goodbye, Third Mainland Bridge! Odds were 62 %, attempt 2." (no ticket is bought yet, so never "Flight booked") */
export function grantedLine(dest: Dest, home: NgCity | null | undefined, odds: number | undefined, attempt: number): string {
	const d = DESTS[dest];
	const tail = attempt > 1 ? `attempt ${attempt}` : 'first try';
	return fitLine([
		`VISA GRANTED ${d.flag} Next stop: ${d.cityName}. Goodbye, ${homeLine(home)}! Odds were ${pct(odds)}, ${tail}.`,
		`VISA GRANTED ${d.flag} Next stop: ${d.cityName}. Goodbye, ${homeLine(home)}!`
	]);
}

/** what the affidavit and caption say for each hustle that took your money */
export function scammedLine(hustle: string, price: number, opts: { back?: string; story?: string; who?: string; pofNaira?: number; revealed?: 'fakeOffer' | 'pofCaught' } = {}): string {
	const pr = naira(price);
	const back = opts.back ?? 'selling chin-chin';
	const generic = [`Lost ${pr} to ${opts.who ?? 'an agent'}. ${opts.story ?? ''} 🥲`.replace(/\s+🥲$/, ' 🥲'), `Lost ${pr} to ${clip(opts.who ?? 'an agent', 60)}. 🥲`];
	if (opts.revealed === 'pofCaught' || hustle === 'pofLoan')
		return fitLine([`Rented ${naira(opts.pofNaira ?? price)} for 48 hours. The embassy had seen that statement eleven times. 🥲`, ...generic]);
	if (hustle === 'cosSeller') return fitLine([`Paid ${pr} for a CoS from a care home in Luton. The care home is a pin in a field. 🥲`, ...generic]);
	if (hustle === 'agentEmeka')
		return fitLine(
			opts.revealed === 'fakeOffer'
				? [`Paid ${pr} to Agent Emeka for an admission. The university's website was a free template. 🥲`, ...generic]
				: [`Lost ${pr} to Agent Emeka. His page now sells wigs. Back to ${back}. 🥲`, `Lost ${pr} to Agent Emeka. His page now sells wigs. 🥲`, ...generic]
		);
	const fixed: Record<string, string> = {
		ieltsCentre: `Paid ${pr} for a guaranteed 7.5. Got 'results withheld'. 🥲`,
		slotAgent: `Paid ${pr} for an embassy slot. It belonged to someone else's passport. 🥲`,
		prophetSeed: `Sowed ${pr}. The church is now a pure water depot. 🥲`,
		babaCharm: `${pr} and a white fowl. The shrine is now a POS stand. 🥲`,
		madamRonkeConnect: `${pr} for 'a friend at the embassy'. He was a security guard. Then he was nobody. 🥲`,
		passportExpress: `Paid ${pr} for an express passport. 'Data capture failed. Come back tomorrow.' 🥲`
	};
	return fitLine(fixed[hustle] ? [fixed[hustle], ...generic] : generic);
}
/** "Deported from {city} after {weeks} weeks. The only thing I brought back is an accent. ✈️🇳🇬" */
export function deportedLine(from: City | null | undefined, weeks: number): string {
	return fitLine([`Deported from ${cityName(from)} after ${plural(Math.max(0, weeks), 'week')}. The only thing I brought back is an accent. ✈️🇳🇬`]);
}
/** item 10: the desk exchange */
export function turnedBackLine(at: City | null | undefined, route: Route = 'study'): string {
	const code = airportCode(at);
	return fitLine([
		route === 'study'
			? `Turned back at ${code}. 'Purpose of visit?' 'Study.' 'Study what?' 'Business… management… and… vibes.' Same plane. Same seat. Same jollof. 🛬`
			: `Turned back at ${code}. 'Purpose of visit?' 'Work.' 'Where?' 'Wherever… they… sponsor.' Same plane. Same seat. Same jollof. 🛬`,
		`Turned back at ${code}. 'Purpose of visit?' Wrong answer. Same plane. Same seat. Same jollof. 🛬`
	]);
}
const SUMMER: Record<string, string> = { london: '19 °C', toronto: '24 °C', houston: '34 °C' };
/** §5 landed: summer, winter and Houston */
export function landedLine(city: City | null | undefined, winter: boolean): string {
	const name = cityName(city);
	if (winter) return fitLine([`Landed in ${name}. −4 °C. Cold is a place, not a temperature. 🥶`]);
	if (city === 'houston') return fitLine([`Landed in ${name}. Day 1, ${SUMMER.houston}. Naija heat was only the warm-up. 🥵`]);
	return fitLine([`Landed in ${name}. Day 1, ${SUMMER[city ?? ''] ?? '18 °C'}. I have already bought a coat I cannot afford. 🧥`]);
}
/** item 8: "My proof of funds lost £346 before lunch and I did nothing. 📉" */
export const fxLine = (lost: number, cur: Currency) => fitLine([`My proof of funds lost ${money(lost, cur)} before lunch and I did nothing. 📉`]);
/** the Rich List card (not a letter): "#{rank} on the Japa Rich List. Net worth {nw}. Sent home {sent}. Mummy, I have made it (in a game). 👑" */
export const forbesLine = (rank: number, netWorthNaira: number, sentNaira: number) =>
	fitLine([`#${rank} on the Japa Rich List. Net worth ${naira(netWorthNaira)}. Sent home ${naira(sentNaira)}. Mummy, I have made it (in a game). 👑`, `#${rank} on the Japa Rich List. Net worth ${naira(netWorthNaira)}. Mummy, I have made it (in a game). 👑`]);

/** §4.5 the Quit Notice card: "Quit notice on my door. ₦13,000 owed. The whole compound has read it. Twice. 📜" */
export const quitLine = (arrears: number, cur: Currency, ng = cur === 'NGN') =>
	ng
		? fitLine([`Quit notice on my door. ${money(arrears, cur)} owed. The whole compound has read it. Twice. 📜`, `Quit notice on my door. ${money(arrears, cur)} owed. 📜`])
		: fitLine([`Notice to quit in my inbox. ${money(arrears, cur)} owed, ${money(LEASE.noticeFee[cur], cur)} of it an "admin fee". The letting agent has "escalated". 📜`, `Notice to quit in my inbox. ${money(arrears, cur)} owed. 📜`]);
/** the quit notice's body: "TAKE NOTICE that you, @handle, are required to QUIT and DELIVER UP possession of …" */
export function quitNoticeText(l: Pick<Letter, 'notice' | 'until' | 'at'>, handle: string): string {
	const unit = l.notice?.unit ?? 'ROOM AND PARLOUR';
	const by = letterDate(l.notice?.until ?? l.until ?? l.at);
	return smartQuotes(`TAKE NOTICE that you, @${handle}, are required to QUIT and DELIVER UP possession of the ${unit} on or before ${by}, ${QUIT.failing}`);
}

/** "self-con in Yaba" from "Self-con, Yaba"; "a face-me-I-face-you in Mushin" from the housing you leave (articles for nouns) */
export const placePhrase = (name: string) => lcFirst(name.replace(/, /, ' in '));
export function fromPhrase(housingName: string): string {
	const x = placePhrase(housingName);
	return /^(squatting|couch)/i.test(x) ? (/^couch/i.test(x) ? `the ${x}` : x) : `a ${x}`;
}
/**
 * §4.5 the Keys card: "From face-me in Mushin to my own self-con in Yaba. Paid landlords ₦412,000 to get here. Landlord, I greet you."
 * fromLandlord: "Bought the self-con I rent from my own landlord." mummy: "I MOVED MY MOTHER INTO MY OWN HOUSE."
 */
export function keysLine(o: { how: 'bought' | 'remote' | 'fromLandlord' | 'mummy'; name: string; rentPaid: number; from?: string; abroad?: string }): string {
	const to = placePhrase(o.name);
	if (o.how === 'mummy') return fitLine(['I MOVED MY MOTHER INTO MY OWN HOUSE. She has already changed the curtains. 🔑']);
	if (o.how === 'fromLandlord') return fitLine([`Bought the ${to.split(' in ')[0]} I rent from my own landlord. "Family price." Witnesses say the pen shook. 🔑`, 'Bought the place I rent from my own landlord. "Family price." The pen shook. 🔑']);
	// "Paid landlords ₦0 to get here" is no joke: the rent clause only when there was rent
	const paid = o.rentPaid > 0 ? ` Paid landlords ${naira(o.rentPaid)} to get here.` : '';
	if (o.how === 'remote') return fitLine([`Bought my own ${to} from ${o.abroad ?? 'abroad'} by video call.${paid} The agent says "na filter". 🔑`, `Bought my own ${to} by video call. The agent says "na filter". 🔑`]);
	return fitLine([
		...(o.from ? [`From ${o.from} to my own ${to}.${paid} Landlord, I greet you. 🔑`] : []),
		`My own ${to}.${paid} Landlord, I greet you. 🔑`,
		`My own ${to}. Landlord, I greet you. 🔑`
	]);
}
/** §4.5 the Uncle Bayo card: "Uncle Bayo reported ₦210,000. The lawyer found ₦480,000 and a new saloon." */
export const bayoLine = (said: number, found: number, camry: boolean) =>
	fitLine([`Uncle Bayo reported ${naira(said)}. The lawyer found ${naira(found)}${camry ? ' and a new saloon' : ''}. Family business. 🧾`, `Uncle Bayo reported ${naira(said)}. The lawyer found ${naira(found)}. 🧾`]);
/** §4.5 the Japa-or-Landlord card: "₦9.2M: a UK student visa, or a mini flat in Lekki and a Corolla. Same money. Choose." */
export function forkLine(totalNaira: number, visa: string, home: string | null, car: string | null): string {
	const m = totalNaira / 100 / 1_000_000;
	const amount = m >= 1 ? `₦${m >= 10 ? Math.round(m) : m.toFixed(1)}M` : naira(totalNaira);
	const other = home ? `${/^[aeiou]/i.test(home) ? 'an' : 'a'} ${placePhrase(home)}${car ? ` and a ${car}` : ''}` : car ? `a ${car}` : 'a plot of land and a long story';
	return fitLine([`${amount}: ${visa}, or ${other}. Same money. Choose. ✈️🔑`, `${amount}: ${visa}, or ${other}. Choose. ✈️🔑`]);
}
/** §0.2 surprise 9, the sign card: "THIS HOUSE IS NOT FOR SALE. Stencilled in red on my own self-con in Yaba. The fake listings can try." */
export const signLine = (name: string) =>
	fitLine([`THIS HOUSE IS NOT FOR SALE. Stencilled in red on my own ${placePhrase(name)}. The fake listings can try. 🖌️`, `THIS HOUSE IS NOT FOR SALE. Stencilled in red on my own house. 🖌️`]);

/** the caption for any letter, from its own fields (the engine stores it as `line`) */
export function captionFor(l: Letter): string {
	if (l.line) return l.line;
	switch (l.kind) {
		case 'granted':
			return l.dest ? grantedLine(l.dest, l.home, l.odds, l.attempt ?? 1) : 'VISA GRANTED ✈️';
		case 'refused':
			return l.dest ? fitLine([`${refusedOpener(l.dest, !!l.deception)} ${stop(l.reasons?.[0]?.joke ?? 'The officer was having a bad day. Now you are too.')} ${l.deception ? '🚫' : '🥲'}`]) : 'REFUSED 🥲';
		case 'scammed':
			return scammedLine('', l.amount ?? 0, { who: l.who, story: l.story, back: l.back });
		case 'deported':
			return deportedLine(l.city, l.weeks ?? 0);
		case 'turnedBack':
			return turnedBackLine(l.city, l.route);
		case 'landed':
			return landedLine(l.city, !!l.winter);
		case 'fx':
			return fxLine(l.amount ?? 0, l.cur ?? 'GBP');
		case 'quit':
			return quitLine(l.notice?.arrears ?? l.amount ?? 0, l.cur ?? 'NGN');
		case 'keys':
			return keysLine({ how: l.house?.how ?? 'bought', name: l.house?.name ?? 'a house', rentPaid: l.rentPaid ?? 0 });
		case 'bayo':
			return bayoLine(l.bayo?.said ?? 0, l.bayo?.found ?? 0, !!l.bayo?.camry);
	}
}

// ---------- the words on the cards ----------

/** refused body: the fee paragraph */
export function feeLine(l: Pick<Letter, 'amount' | 'cur' | 'naira'> & Partial<Pick<Letter, 'deception' | 'until'>>): string {
	const fee = money(l.amount ?? 0, l.cur ?? 'NGN');
	const inNaira = l.cur && l.cur !== 'NGN' && l.naira !== undefined ? ` (${naira(l.naira)})` : '';
	// deception: the ban and the voided plan, not a cheerful "reapply" (the plan, offer and deposit are gone)
	const again = l.deception && l.until ? `Your application, offer and any deposit are void. You may reapply after ${lagosWhen(l.until)}.` : 'You may reapply.';
	return `Your fee of ${fee}${inNaira} will not be refunded. It has been used to buy the officer's lunch. ${again} We look forward to it.`;
}
export const REFUSED_OPENING = 'Dear Applicant, I have refused your application because:';
export const GRANTED_OPENING = 'Dear Applicant, I am pleased to tell you that your application has been granted.';
/** granted body: "Next stop: {city}. Goodbye, {homeLine}!" (the ticket is still to buy: the Moment says so) */
export const goodbyeLine = (l: Pick<Letter, 'dest' | 'home'>) => `Next stop: ${l.dest ? DESTS[l.dest].cityName : 'your dreams'}. Goodbye, ${homeLine(l.home)}!`;

const LOWER_OK = new Set(['The', 'A', 'An', 'Your', 'You', 'It', 'He', 'She', 'They', 'His', 'Her', 'Their', 'Somewhere', 'Statement', 'Lunch', 'Tie']);
/** the affidavit's oath lines: "I, @handle, of no fixed visa, do solemnly swear:" and three "That …" lines */
export function affidavitLines(l: Pick<Letter, 'amount' | 'who' | 'story' | 'back'>, handle: string): string[] {
	const story = (l.story ?? 'the money is gone.').trim();
	const first = story.split(/\s/)[0];
	const that = LOWER_OK.has(first) ? story[0].toLowerCase() + story.slice(1) : story;
	return [
		`I, @${handle}, of no fixed visa, do solemnly swear:`,
		`That I paid ${naira(l.amount ?? 0)} to "${nested(l.who ?? 'an agent')}".`,
		`That ${that}`,
		`That I am back to ${l.back ?? 'selling chin-chin'}.`
	].map(smartQuotes);
}

/** the FX card's headline: a fictional bank, like every other authority here */
export const FX_HEADLINE = 'Central Bank of Your Dreams floats the naira';
/** a scam story on the affidavit and the Moment: the whole joke, never cut (share-checks holds every engine story to it) */
export const STORY_MAX = 110;

/** The Moment card for a new letter (Moments.svelte): §4's titles and bodies. */
export function momentCopy(l: Letter): { title: string; body: string } {
	const c = momentRaw(l);
	return { title: smartQuotes(c.title), body: smartQuotes(c.body) };
}
function momentRaw(l: Letter): { title: string; body: string } {
	const d = l.dest ? DESTS[l.dest] : null;
	switch (l.kind) {
		case 'refused':
			// a deception refusal also ends the plan and bans the country: the Moment says so (the feed line does too)
			if (l.deception) return { title: 'REFUSED', body: `${stop(l.reasons?.[0]?.joke ?? 'The officer was having a bad day.')} The plan died with the lie.${l.until ? ` Banned until ${lagosWhen(l.until)}.` : ''} 🚫` };
			return { title: 'REFUSED', body: `${stop(l.reasons?.[0]?.joke ?? 'The officer was having a bad day.')} Everybody has one of these letters. Share yours.` };
		case 'granted':
			return { title: `${d?.flag ?? ''} ${visaNameOf(l)} GRANTED`.trim(), body: `${l.note ?? 'Strong point: pure grace.'} Buy the ticket before the naira moves again. ✈️` };
		case 'scammed':
			return { title: `Lost ${naira(l.amount ?? 0)}`, body: `${l.story ?? ''} Back to ${l.back ?? 'selling chin-chin'}. 🕴️`.trim() };
		case 'deported':
			return { title: `REMOVED: ${cityName(l.city)} → Lagos`, body: `Two escorts, one middle seat, zero explanations.${l.until ? ` Banned until ${lagosWhen(l.until)}.` : ''} Your mother has already told the church. 🫠` };
		case 'turnedBack':
			return { title: `TURNED BACK at ${airportCode(l.city)}`, body: l.line ?? turnedBackLine(l.city, l.route) };
		case 'landed':
			return { title: `${d?.flag ?? ''} ARRIVED: ${cityName(l.city)}`.trim(), body: l.line ?? landedLine(l.city, !!l.winter) };
		case 'fx':
			return { title: `BREAKING · ${FX_HEADLINE}`, body: l.line ?? fxLine(l.amount ?? 0, l.cur ?? 'GBP') };
		case 'quit': {
			const owed = money(l.notice?.arrears ?? l.amount ?? 0, l.cur ?? 'NGN');
			const by = lagosWhen(l.notice?.until ?? l.until ?? l.at);
			return { title: 'NOTICE TO QUIT', body: `Pay ${owed} to ${l.notice?.landlord ?? 'your landlord'} by ${by}, or the room goes back. Signed: ${QUIT.signer} ${QUIT.failing.replace(/^FAILING WHICH/, 'Failing which,')} 📜` };
		}
		case 'keys': {
			const h = l.house;
			if (h?.how === 'mummy') return { title: 'MUMMY MOVED IN', body: `${h.name}: your house, her rules. The black-tax "landlord" call can never come again. 🔑` };
			const paper = PROP_TITLES[h?.title ?? 'deed']?.name ?? 'Deed of Assignment';
			const how = h?.how === 'fromLandlord' ? 'Bought from your own landlord at "family price". Witnesses say the pen shook.' : h?.how === 'remote' ? 'Bought by video call. The condition was a surprise.' : 'Stamped by the Deeds Office of Your Dreams.';
			return { title: `KEYS: ${h?.name ?? 'your house'}`, body: `${paper}. ${how}${(l.rentPaid ?? 0) > 0 ? ` Paid landlords ${naira(l.rentPaid ?? 0)} to get here.` : ''} Landlord, I greet you. 🔑` };
		}
		case 'bayo': {
			const b = l.bayo;
			return { title: 'AUDIT OF UNCLE', body: `Uncle Bayo said ${naira(b?.said ?? 0)} in ${plural(b?.weeks ?? 4, 'week')}. The lawyer found ${naira(b?.found ?? 0)}.${b?.camry ? ' And a new saloon. "God did."' : ''} 🧾` };
		}
	}
}

/** what "you are back to" on the affidavit: your job title, or chin-chin */
export const backTo = (title: string | null | undefined) => (title ? `${lcFirst(title)} life` : 'selling chin-chin');
