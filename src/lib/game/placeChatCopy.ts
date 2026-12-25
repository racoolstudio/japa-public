/**
 * Place-chat copy (docs/PLACE-CHAT-SPEC.md §3.3, §3.5, §3.11): the words of the place-chat UI, the keeper's daily line
 * (which carries the safety rules in the place's own voice), the "💡 Japa tip" narrator for venues that stand for a real
 * organisation, and the neutral "Overheard" pool for empty venue rooms. Pure, no DOM, safe on the server and the client.
 *
 * Rules for every line here: fictional names only (keeper names come from the server's `room.keeper`, never from here),
 * no real person, brand or organisation, Pidgin only in Nigerian keeper lines, plain English everywhere else. Server
 * refusal text lives in PLACE_TEXT (src/lib/sim/placeChat.ts), not here.
 */
import { hash32, lagosDay } from './money';
import { PLACES } from './places';
import { LOT_CATS, LOT_ID_RE, lotById, lotLines, lotName, lotOpen, lotOpensText } from './lots';
import { isNgCity, type City } from './types';
import type { LotCat } from './lotTypes';
import { CHIP, talkWords, type TalkLevel } from './placeChatChip';

export { talkWords, type TalkLevel };

/** the UI words of §3.11 (the copy deck); {x} parts are filled by the helpers below or the component */
export const PC = {
	...CHIP,
	inboxGroup: 'Where you are',
	inboxHome: '🏠 Home: no group chat here. Message people you know, or go out.',
	inboxResidential: '🏠 Homes have no group chat.',
	ruleLine: "Anyone who comes here in the next 24 hours can read this. Then it's deleted.",
	placeholder: 'Message people here',
	empty: 'Nobody has said anything here today. Say something, or hold 🎙️ to leave a voice note for whoever comes in next.',
	emptyNoMic: 'Nobody has said anything here today. Say something for whoever comes in next.',
	emptyQuiet: 'Nobody has said anything here today.',
	locked: "There's no group chat here.",
	lockedHome: 'Homes have no group chat.',
	ageAsk: 'Answer one question to join place chats.',
	ageAnswer: 'Answer it',
	verifyRead: 'Check your email first: place chats need a checked email.',
	resend: 'Resend email',
	ruleTitle: 'Chat rules',
	rules: [
		'Place chats are for players 18 and over.',
		'Be kind. No sexual content. No bullying, threats or hate. Nothing that encourages self-harm, suicide or eating disorders. No scams.',
		"No phone numbers, links or other apps' handles. Don't share your own or anyone's real name, school or address.",
		"Don't record other people without their say, and don't send music.",
		'Everything here is gone after 24 hours unless someone reports it.',
		'Think a decision was wrong? Email support@japa.example with the code from your feed.'
	],
	rulesNoHttps: 'Voice notes need an https address. Typing and listening work here.',
	help: 'Where to get help',
	menuVoiceOn: '🎙️ Voice notes: On',
	menuVoiceOff: '🎙️ Voice notes: Off',
	menuMuted: '🙊 Muted people',
	menuForget: '🗑 Delete everything I said in place chats',
	menuRules: '📜 Chat rules',
	voiceOffAsk: 'Your voice notes from the last 24 hours will be deleted too.',
	voiceOffSmall: 'Copies kept for a report stay until a moderator is done.',
	voiceOffYes: 'Turn off',
	forgetAsk: "Delete all your place-chat messages and voice notes now? This can't be undone.",
	forgetYes: 'Delete',
	forgetDone: 'Deleted everything you said in place chats.',
	cancel: 'Cancel',
	mutedNone: "You haven't muted anyone.",
	unmute: 'Unmute',
	reportIt: 'Report it',
	reasons: [
		{ key: 'child', label: 'A child may be at risk' },
		{ key: 'selfharm', label: 'Someone may hurt themselves' },
		{ key: 'sexual', label: 'Sexual' },
		{ key: 'abuse', label: 'Bullying, threats or hate' },
		{ key: 'scam', label: 'Scam: money, numbers or links' },
		{ key: 'spam', label: 'Spam' },
		{ key: 'underage', label: 'They seem under 18' },
		{ key: 'other', label: 'Something else' }
	] as const,
	reported: "Reported. It's hidden for you. A moderator will check it. It's kept for that, then deleted.",
	reportedHelp: "If you're struggling too, talk to someone you trust.",
	reportSlow: "You've sent a lot of reports this hour. Block them for now, and we'll look at what you've sent.",
	reportGone: 'This has already gone.',
	alsoBlock: 'Also block',
	done: 'Done',
	copyText: 'Copy text',
	copied: 'Copied',
	deleteForAll: '🗑 Delete for everyone',
	deleted: 'Deleted',
	youReported: "You reported this. It's hidden for you.",
	hiddenMine: 'Hidden while a moderator checks it.',
	hiddenAll: 'Hidden after reports.',
	removed: 'Removed by a moderator.',
	unsent: 'Message deleted',
	expired: 'Message expired',
	awayBar: 'You left {place}. Its chat stays with the people there.',
	awayBack: 'Back to the map',
	awayReport: 'Something wrong there?',
	awayReportBtn: 'Report',
	awayPick: 'Which message?',
	awayNone: 'Nothing to report from there.',
	shutBar: '🔒 {place} is shut. {opens}',
	keeperHome: '🔒 {name} has gone home. {opens}',
	unsentLeave: "1 voice note isn't sent. Leave anyway?",
	unsentLeaveN: "{n} voice notes aren't sent. Leave anyway?",
	leave: 'Leave',
	stay: 'Stay',
	busier: 'Busier now: {emoji} {name}, {km} km · {n} here',
	aroundTalk: 'people are talking there'
} as const;


/** "You + 3 here · gone after 24 h" / "Just you here · gone after 24 h" (§3.2, §3.4) */
export const hereLine = (n: number) => (n > 0 ? `You + ${n} here · gone after 24 h` : 'Just you here · gone after 24 h');

export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => (Object.hasOwn(v, k) ? String(v[k]) : ''));

// ------------------------------------------------------------------ venues that stand for a real organisation (§3.3)

/** how a real-organisation venue's tip is worded */
export type TipKind = 'airport' | 'visa' | 'hospital' | 'school' | 'gov' | 'company';

/**
 * Venues that stand for a real organisation: a government office, an embassy or visa office, an airport, a public
 * hospital or university, a real company, shop, hotel, club, station or transport operator. No character speaks for
 * them: the card is "💡 Japa tip" with a narrator line. Checked against places.ts by `realOrgMissing()` (every id here
 * must exist in its city). The server reads `isRealOrg` to set `room.keeper.tip`.
 */
export const REAL_ORG: Record<City, Readonly<Record<string, TipKind>>> = {
	lagos: { airport: 'airport', hospital: 'hospital', unilag: 'school', highCourt: 'gov', stateHouse: 'gov', ekoHotel: 'company', golf: 'company', palms: 'company', gym: 'company', shrine: 'company', freedomPark: 'company', lcc: 'company', elegushi: 'company' },
	abuja: { abjAirport: 'airport', abjHospital: 'hospital', nile: 'school', secretariat: 'gov', transcorp: 'company', jabi: 'company', asoRadio: 'company', ventures: 'company' },
	ph: { phAirport: 'airport', upth: 'hospital', uniport: 'school', phMall: 'company' },
	london: { homeOffice: 'visa', nhs: 'hospital', tesco: 'company', warehouse: 'company', tube: 'company' },
	toronto: { ircc: 'visa', hospital: 'hospital', timmies: 'company', eaton: 'company', ttc: 'company' },
	houston: { uscis: 'visa', medcenter: 'hospital', heb: 'company', warehouse: 'company', galleria: 'company' }
};
export const isRealOrg = (city: City, id: string): boolean => Object.hasOwn(REAL_ORG[city] ?? {}, id);
/** ids in REAL_ORG that places.ts does not have (should be empty; the U checks print it) */
export function realOrgMissing(): string[] {
	const out: string[] = [];
	for (const [city, ids] of Object.entries(REAL_ORG) as [City, Record<string, TipKind>][]) {
		const have = new Set((PLACES[city] ?? []).map((p) => p.id));
		for (const id of Object.keys(ids)) if (!have.has(id)) out.push(`${city}:${id}`);
	}
	return out;
}

// ------------------------------------------------------------------ what kind of place it is, for the keeper's line

/** the line pool a place draws from */
export type PlaceKind = 'bank' | 'money' | 'phone' | 'church' | 'mosque' | 'clinic' | 'pharmacy' | 'eatery' | 'bar' | 'barber' | 'market' | 'general';

const LOT_KIND: Partial<Record<LotCat, PlaceKind>> = { eatery: 'eatery', grill: 'bar', bar: 'bar', market: 'market', kiosk: 'market', pharmacy: 'pharmacy', salon: 'barber', barber: 'barber', phone: 'phone', money: 'money', bank: 'bank', clinic: 'clinic', church: 'church', mosque: 'mosque' };
/** venue ids by what they are (ids repeat across cities with the same meaning: church, mosque, hospital) */
const VENUE_KIND: Record<string, PlaceKind> = {
	marina: 'bank', cbd: 'bank', phGra: 'bank', canary: 'bank', bay: 'bank', transfer: 'money', casino: 'money', viewingCentre: 'money',
	computerVillage: 'phone',
	church: 'church', christianCentre: 'church', phChurch: 'church', mosque: 'mosque', nationalMosque: 'mosque',
	buka: 'eatery', boleSpot: 'eatery', peckham: 'eatery', brampton: 'eatery', alief: 'eatery',
	quilox: 'bar', rooftop: 'bar', maitama: 'bar', rumuola: 'bar', shoreditch: 'bar', midtown: 'bar', boat: 'bar',
	salon: 'barber', balogun: 'market', wuse: 'market', creekRoad: 'market', aba: 'market', oxford: 'market'
};
export function placeKind(city: City, id: string): PlaceKind {
	if (LOT_ID_RE.test(id)) {
		const lot = lotById(city, id);
		return (lot && LOT_KIND[lot.cat]) || 'general';
	}
	return Object.hasOwn(VENUE_KIND, id) ? VENUE_KIND[id] : 'general';
}

// ------------------------------------------------------------------ the keeper's lines (§3.3)

type Pools = Partial<Record<PlaceKind, readonly string[]>> & { general: readonly string[] };
/** Nigerian keepers: Pidgin is allowed here and only here */
const NG: Pools = {
	general: [
		'Welcome o. Talk your talk, but no phone numbers in my shop.',
		'Gist dey, but no insult. Anybody wey misbehave, report am.',
		'If anybody ask you for money for here, na scam. Report am.',
		'Make una talk well. Wetin dem talk here today go don comot by tomorrow.',
		'No give stranger your address o. Talk na free, your house no be free.',
		'Anybody wey promise you visa for this chat, na lie. Report am.',
		'Welcome. Keep am friendly, and leave person alone when dem say no.'
	],
	bank: [
		'Nobody from this bank will ever ask for your PIN or OTP in a chat. Report anyone who does.',
		'Bank staff no dey do business for chat. If dem ask for your BVN, na scam.',
		'Your account details na your own. Anybody wey ask for am, report am.'
	],
	money: [
		'No send money to anybody you meet for chat. Na so dem dey start.',
		'If dem say "help me receive alert", no do am. Report am.',
		'Nobody fit double your money. Report anybody wey talk am.'
	],
	phone: [
		'Everybody here sells phones. Some sell stories. Keep your number to yourself.',
		'Nobody for chat fit unlock your phone. No give anybody the code wey dem send you.',
		'Cheap phone for chat? Na scam. Report am.'
	],
	church: [
		'You are welcome. No pastor will ask you for money in this chat.',
		'Pray for one another, but no give anybody your details for chat.',
		'Anybody wey dey sell miracle for chat no be from this church. Report am.'
	],
	mosque: [
		'Peace be upon you. Speak gently here.',
		'Assalamu alaikum. Be kind, and keep your details to yourself.',
		'Speak well of one another. Anybody wey ask for money for chat, report am.'
	],
	clinic: [
		'Ask about medicine at the counter, not from strangers.',
		'Nobody for chat fit sell you correct drugs. See the nurse.',
		'You dey feel bad? Talk to the nurse, or somebody you trust. No suffer alone.'
	],
	pharmacy: [
		'Ask about medicine at the counter, not from strangers.',
		'Drugs wey dem sell for chat fit kill person. No buy am.',
		'Pharmacist go answer your question. Stranger no go.'
	],
	eatery: [
		'Welcome o. Talk your talk, but no phone numbers in my shop.',
		'Chop well, talk well. Nobody need your house address for here.',
		'Food dey, gist dey. Insult no dey on the menu.'
	],
	bar: [
		'Night don start. Enjoy, but leave people alone when dem say no.',
		'Drink small, talk plenty. No phone numbers for this chat.',
		'Anybody wey dey disturb you, report am. We no dey here for wahala.'
	],
	barber: [
		'Seat dey, gist dey. Make your voice note short, people dey wait.',
		'Gist sweet for here, but no call anybody name wey no dey here.',
		'Your number no need dey this chat. Keep am.'
	],
	market: [
		'Price dey for shop, not for chat. Nobody fit sell you anything here.',
		'Market people, welcome. Anybody wey ask make you pay first for chat, na scam.',
		'Talk your talk, but your account number stay for your pocket.'
	]
};
/** keepers abroad: plain English */
const ABROAD: Pools = {
	general: [
		'Welcome in. Keep it kind.',
		"Everything said here is gone by tomorrow. Be nice while it lasts.",
		'Nobody here needs your bank details. Report anyone who asks.',
		'Good to see you. Keep your address and number to yourself.',
		'Talk freely, but if anyone makes you uncomfortable, report them.',
		'No job offer worth having starts in a group chat. Be careful.'
	],
	bank: [
		'Nobody from this bank will ever ask for your PIN or a code in a chat. Report anyone who does.',
		'Staff here never ask for card details in a chat. That is a scam.',
		'Keep your account details to yourself. Report anyone who asks.'
	],
	money: [
		'Never send money to someone you met in a chat. That is how it starts.',
		'If someone asks you to receive money for them, say no and report them.',
		'Nobody can double your money. Report anyone who says they can.'
	],
	phone: [
		'Never share the codes your phone gets. Not with anyone.',
		'A phone deal in a chat is usually a scam. Report it.',
		'Keep your number to yourself in here.'
	],
	church: [
		'You are welcome. Nobody here will ask you for money in this chat.',
		'Pray for each other. Keep your address and number to yourself.',
		'Anyone selling blessings in a chat is not from this church. Report them.'
	],
	mosque: [
		'Peace be upon you. Speak gently here.',
		'Be kind to one another, and keep your details to yourself.',
		'Anyone asking for money in this chat is not from this mosque. Report them.'
	],
	clinic: [
		'Ask about medicine at the desk, not from strangers.',
		'No one in a chat can sell you real medicine. See a nurse.',
		'Feeling low? Talk to the staff, or someone you trust.'
	],
	pharmacy: [
		'Ask about medicine at the counter, not from strangers.',
		'Pills sold in a chat can hurt you. Do not buy them.',
		'The pharmacist answers questions. Strangers should not.'
	],
	bar: [
		'Enjoy the night, but when someone says no, leave them alone.',
		'Keep it friendly in here. No numbers, no links.',
		'Anyone bothering you? Report them. We look after each other.'
	]
};
/** a city's own welcome joins the general pool abroad */
const CITY_LINE: Partial<Record<City, string>> = {
	london: "Alright? Keep it friendly. Everything here's gone by tomorrow.",
	toronto: 'Welcome in. Keep it kind, eh.',
	houston: "Y'all keep it clean in here."
};
/** the narrator at real-organisation venues: plain English, no character */
const TIPS: Record<TipKind, readonly string[]> = {
	airport: [
		'Nobody in a chat can sell you a visa. Report anyone who tries.',
		'Real airline and visa staff never take payments in a chat.',
		'Someone offering to "fast-track" your papers in here is running a scam.'
	],
	visa: [
		'Real visa offices never take payments in a chat.',
		'Nobody in a chat can get you an appointment for a fee. Report anyone who offers.',
		'Visa advice from strangers is often wrong. Check the official website yourself.'
	],
	hospital: [
		'Real doctors never sell medicine in a chat. Ask at the desk.',
		'Health advice from strangers can hurt you. Ask the staff.',
		"If you're struggling, talk to someone you trust."
	],
	school: [
		'Nobody in a chat can sell you admission or results. Report anyone who tries.',
		'Exam "help" sold in chats is a scam.',
		'Keep your student details and your school to yourself in here.'
	],
	gov: [
		'No government office does business in a chat. Report anyone who offers "help" for a fee.',
		'Nobody in a chat can fix your papers. Report anyone who says they can.',
		'Keep your ID numbers to yourself.'
	],
	company: [
		'Staff here never ask for payment or your details in a chat.',
		'A job offer in a group chat is usually a scam. Apply through the real thing.',
		'Keep your number and address to yourself in here.'
	]
};

/** the room fields the copy needs (a PlaceRoom has them all) */
export interface CopyRoom {
	channel: string;
	city: City;
	place: string;
	keeper: { name: string | null; role: string; tip: boolean; home: boolean } | null;
}

/** the pool this room's card draws from */
export function keeperPool(room: CopyRoom): readonly string[] {
	if (room.keeper?.tip || !room.keeper || isRealOrg(room.city, room.place)) return TIPS[REAL_ORG[room.city]?.[room.place] ?? 'company'];
	const kind = placeKind(room.city, room.place);
	if (isNgCity(room.city)) return NG[kind] ?? NG.general;
	const own = ABROAD[kind];
	if (own) return own;
	const city = CITY_LINE[room.city];
	return city ? [...ABROAD.general, city] : ABROAD.general;
}
/** today's line: hash32(channel + ':' + lagosDay(now)), so it changes once a day (§3.3) */
export function keeperLine(room: CopyRoom, now: number): string {
	const pool = keeperPool(room);
	return pool[hash32(`${room.channel}:${lagosDay(now)}`) % pool.length];
}

// ------------------------------------------------------------------ "Overheard" (§3.5): lots use their keeper lines, venues a neutral pool

/** snatches of talk, plain English, no names: flavour for an empty room, never shown as a message or a person */
const HEARD_NG = [
	'Is the light back yet?',
	'This traffic will finish me today.',
	'Did anyone watch the match last night?',
	'My phone is on two percent. Who has a charger?',
	'The jollof here is better than the one at the party.',
	'Who parked behind the blue car?'
];
const HEARD_ABROAD = [
	'Is it meant to rain all week?',
	'The train was late again.',
	'Where do you buy proper pepper in this city?',
	'Has anyone got a charger?',
	"I'm calling home after this.",
	"Who's coming to the birthday on Saturday?"
];
/** the empty room's one line of the place's life, changing hourly: never a person's message, never a count */
export function overheard(room: Pick<CopyRoom, 'channel' | 'city' | 'place'>, now: number): string {
	const hour = Math.floor(now / 3_600_000);
	let pool: readonly string[] = [];
	if (LOT_ID_RE.test(room.place)) {
		const lot = lotById(room.city, room.place);
		pool = lot ? lotLines(lot) : [];
	}
	if (!pool.length) pool = isNgCity(room.city) ? HEARD_NG : HEARD_ABROAD;
	return pool[hash32(`${room.channel}:heard:${hour}`) % pool.length];
}

// ------------------------------------------------------------------ where you are, for the inbox (§3.1)

/** the inbox's "Where you are" group, from the layout's player (no server field) */
export type WhereKind = 'chat' | 'home' | 'residential' | 'none';
export interface WhereHere {
	kind: WhereKind;
	name: string;
	emoji: string;
	/** a lot that is shut now */
	shut: boolean;
	/** lotOpensText while shut ("Opens 07:00") */
	opens: string;
}
/** a place's display name and emoji (a venue from places.ts, a lot from the registry) */
export function placeName(city: City, id: string): { name: string; emoji: string } | null {
	if (LOT_ID_RE.test(id)) {
		const lot = lotById(city, id);
		return lot ? { name: lotName(lot), emoji: LOT_CATS[lot.cat].emoji } : null;
	}
	const v = (PLACES[city] ?? []).find((p) => p.id === id);
	return v ? { name: v.name, emoji: v.emoji } : null;
}
export function whereHere(
	p: { city: City; at?: string | null; detainedUntil?: number | null; vacationUntil?: number | null },
	now: number,
	isChat: (city: City, id: string) => boolean
): WhereHere {
	const none: WhereHere = { kind: 'none', name: '', emoji: '', shut: false, opens: '' };
	if ((p.detainedUntil ?? 0) > now || (p.vacationUntil ?? 0) > now) return none;
	const at = p.at ?? 'home';
	if (at === 'home') return { ...none, kind: 'home', emoji: '🏠' };
	if (LOT_ID_RE.test(at)) {
		const lot = lotById(p.city, at);
		if (!lot) return none;
		if (LOT_CATS[lot.cat].residential) return { ...none, kind: 'residential', emoji: '🏠' };
		if (!isChat(p.city, at)) return none;
		const shut = !lotOpen(lot, now);
		return { kind: 'chat', name: lotName(lot), emoji: LOT_CATS[lot.cat].emoji, shut, opens: shut ? lotOpensText(lot, now) : '' };
	}
	if (!isChat(p.city, at)) return none;
	const n = placeName(p.city, at);
	return n ? { kind: 'chat', ...n, shut: false, opens: '' } : none;
}
