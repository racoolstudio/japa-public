import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { PageServerLoad } from './$types';
import type { Letter } from '#lib/game/types.ts';
import type { Look } from '#lib/game/avatar.ts';
import type { ForbesData, ForkData, ScoreData, SignData } from '#lib/share/share.ts';
import type { BragData } from '#lib/game/brags.ts';
import { forkLine, signLine } from '#lib/game/letters.ts';

/**
 * Visual QA for the share-card kit (BLUEPRINT-GAPS §3, §5): every card kind, in both formats,
 * from fixture letters. Each kind has a normal fixture and a worst case: a 16-character handle,
 * ₦999,999,999 and the longest copy, which must fit without overflowing. Development only.
 */
const DAY = 86_400_000;
const HANDLE = 'chiamaka_okonkwo'; // 16 characters, the longest a handle can be
const SHORT = 'tunde';
const LONG_JOKE = 'You cleared the funds requirement by ₦999,999,999. The officer has seen more money in a danfo conductor\'s hand on a Friday.';

interface Fixture {
	name: string;
	handle: string;
	look: Partial<Look>;
	src: { type: 'letter'; letter: Letter } | { type: 'forbes'; data: ForbesData } | { type: 'score'; data: ScoreData } | { type: 'fork'; data: ForkData } | { type: 'sign'; data: SignData } | { type: 'brag'; data: BragData };
}

function fixtures(now: number): Fixture[] {
	const at = now - 2 * 3_600_000;
	const lookA: Partial<Look> = { body: 'f', hair: 'braids', top: 'buba', fabric: 'ankara', topColor: '#14b8a6', bottom: 'iro', bottomColor: '#14b8a6', shoes: 'slides' };
	const lookB: Partial<Look> = { top: 'senator', fabric: 'adire', topColor: '#2f7de1', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', hair: 'waves', beard: 'goatee' };
	const L = (name: string, handle: string, look: Partial<Look>, letter: Letter): Fixture => ({ name, handle, look, src: { type: 'letter', letter } });
	return [
		L('granted', SHORT, lookB, { id: 'EYD/CA/26/048213', kind: 'granted', at, dest: 'ca', route: 'study', odds: 62, attempt: 2, city: 'toronto', home: 'lagos', note: 'Strong point: a 2:1 the officer could not argue with.', line: 'VISA GRANTED 🇨🇦 Next stop: Toronto. Goodbye, Third Mainland Bridge! Odds were 62 %, attempt 2.' }),
		L('granted-long', HANDLE, lookA, { id: 'EYD/UK/26/999999', kind: 'granted', at, dest: 'uk', route: 'work', odds: 97, attempt: 12, city: 'london', home: 'ph', note: 'Strong point: your uncle. Do not tell him. Also money that has clearly been there a while, which is rarer than the officer would like to admit.', line: 'VISA GRANTED 🇬🇧' }),
		L('refused', SHORT, lookB, {
			id: 'EYD/US/26/310442', kind: 'refused', at, dest: 'us', route: 'study', odds: 41, attempt: 1, amount: 18_500, cur: 'USD', naira: 28_675_000,
			reasons: [
				{ key: 'weakTies', official: 'Refused under Section 214(b).', joke: 'The officer said your ties to home are weaker than your wifi.' },
				{ key: 'squatting', official: 'Section 214(b): residence not established.', joke: "Address on file: 'Squatting at a friend's'. The officer has one question: which friend?" }
			],
			line: 'Refused under Section 214(b) because the officer said my ties to home are weaker than my wifi. Fee: $185. Odds were 41 %. 🥲'
		}),
		L('refused-long', HANDLE, lookA, {
			id: 'EYD/UK/26/000001', kind: 'refused', at, dest: 'uk', route: 'study', odds: 3, attempt: 14, amount: 99_999_999, cur: 'GBP', naira: 99_999_999_900,
			reasons: [
				{ key: 'thinFunds', official: 'Rule 7(b) of the Rules of Your Dreams: not satisfied you are a genuine student.', joke: LONG_JOKE },
				{ key: 'englishMin', official: 'Rule 7(c) of the Rules of Your Dreams: English at the minimum.', joke: "IELTS 6.0. Exactly the minimum. Your statement of purpose says 'I am coming to further my studies furthermore.'" },
				{ key: 'repeat', official: 'Rule 9 of the Rules of Your Dreams: previous refusals.', joke: "Application number 14. The officer now knows your mother's name and your chat status, and has opinions on both." }
			],
			line: 'Refused.'
		}),
		L('refused-uk', SHORT, lookA, {
			id: 'EYD/UK/26/701209', kind: 'refused', at, dest: 'uk', route: 'study', odds: 97, attempt: 1, amount: 126_600, cur: 'GBP', naira: 259_692_300,
			reasons: [
				{ key: 'weakTies', official: 'Rule 7(b) of the Rules of Your Dreams: not satisfied you are a genuine student.', joke: 'Your ties to Nigeria: a taxi app and a group chat.' },
				{ key: 'squatting', official: 'Rule 7(b) of the Rules of Your Dreams: not satisfied you are a genuine student.', joke: "Address on file: 'Squatting at a friend's'. The officer has one question: which friend?" },
				{ key: 'noJob', official: 'Rule 7(b) of the Rules of Your Dreams: not satisfied you are a genuine student.', joke: "Occupation: 'CEO, self-employed'. Company: your social page. Staff: you." }
			],
			line: 'Refused under Rule 7(b) of Your Dreams because my ties to Nigeria are a taxi app and a group chat. Fee: £1,266. Odds were 97 %. 🥲'
		}),
		L('refused-deception', SHORT, lookB, {
			id: 'EYD/UK/26/552190', kind: 'refused', at, dest: 'uk', route: 'study', odds: 55, attempt: 1, amount: 126_600, cur: 'GBP', naira: 286_000_000, deception: true, until: now + 7 * DAY,
			reasons: [{ key: 'fakeOffer', official: 'Refused for deception.', joke: 'Your admission letter came from a university whose website is a Wix template. The officer knows Wix.' }],
			line: 'REFUSED for deception. My admission letter came from a Wix template. 🚫'
		}),
		L('scammed', SHORT, lookB, { id: 'EYD/NG/26/771020', kind: 'scammed', at, amount: 80_000_000, cur: 'NGN', who: 'Agent Emeka', story: "Agent Emeka's number is switched off. His page now sells wigs.", back: 'POS business', line: 'Lost ₦800,000 to Agent Emeka. His page now sells wigs. Back to POS business. 🥲' }),
		L('scammed-long', HANDLE, lookA, { id: 'EYD/NG/26/999999', kind: 'scammed', at, amount: 99_999_999_900, cur: 'NGN', who: 'Mr Bayo POF Services (Nationwide) Limited', story: 'The statement was flagged before the ink was dry. The embassy had seen that exact statement eleven times this month, same bank, same 48 hours, and Mr Bayo is now "not available" on every number including his wife\'s.', back: 'selling chin-chin at the bus stop in front of the embassy', line: 'Rented proof of funds for 48 hours. 🥲' }),
		L('deported', SHORT, lookB, { id: 'EYD/UK/26/120934', kind: 'deported', at, dest: 'uk', city: 'london', home: 'lagos', who: 'Somebody reported your 48-hour bank statement. Immigration looked again. It was not a long look.', until: now + 14 * DAY, weeks: 6, amount: 4_500_000, cur: 'NGN', line: 'Deported from London after 6 weeks. The only thing I brought back is an accent. ✈️🇳🇬' }),
		L('deported-long', HANDLE, lookA, { id: 'EYD/US/26/999999', kind: 'deported', at, dest: 'us', city: 'houston', home: 'ph', who: "The visa says 'study'. The record says 'phone snatching, obstruction, two counts of selling suya without a permit and one of dancing on a police car'. Immigration read both, twice, slowly.", until: now + 30 * DAY, weeks: 52, line: 'Deported.' }),
		L('turnedBack', SHORT, lookB, { id: 'EYD/CA/26/431101', kind: 'turnedBack', at, dest: 'ca', city: 'toronto', home: 'lagos', until: now + 7 * DAY, quote: { q: 'Purpose of visit?', a: 'Study… and work small.', fact: 'study' }, line: "Turned back at YYZ. 'Purpose of visit?' 'Study.' 'Study what?' 'Business… management… and… vibes.' Same plane. Same seat. Same jollof. 🛬" }),
		L('landed', SHORT, lookB, { id: 'EYD/UK/26/650021', kind: 'landed', at, dest: 'uk', route: 'study', city: 'london', home: 'lagos', status: 'student', winter: true, stats: { days: 12, apps: 3, refusals: 1, spent: 420_000_000 }, amount: 420_000_000, cur: 'NGN', line: 'Landed in London. −4 °C. Cold is a place, not a temperature. 🥶' }),
		L('landed-long', HANDLE, lookA, { id: 'EYD/CA/26/999999', kind: 'landed', at, dest: 'ca', route: 'work', city: 'toronto', home: 'abuja', status: 'pr', stats: { days: 365, apps: 14, refusals: 13, spent: 99_999_999_900 }, line: 'Landed in Toronto. Day 1, 24 °C. I have already bought a coat I cannot afford, two pairs of boots and a scarf my mother will borrow. 🧥' }),
		L('fx', SHORT, lookB, { id: 'EYD/NG/26/300301', kind: 'fx', at, dest: 'uk', amount: 34_600, cur: 'GBP', who: 'Central Bank of Your Dreams floats the naira', line: 'My proof of funds lost £346 before lunch and I did nothing. 📉', ...{ before: 150_000, after: 115_400 } } as Letter),
		L('fx-long', HANDLE, lookA, { id: 'EYD/NG/26/999999', kind: 'fx', at, amount: 99_999_999, cur: 'CAD', who: 'Naira falls through the floor, the basement and the foundation; analysts say "e go better"', line: 'My proof of funds lost C$999,999.99 before lunch and I did nothing. My uncle said he told me. He did not. 📉' }),
		// Japa Houses (PROPERTY-SPEC §4.5): the quit notice on the iron door
		L('quit', SHORT, lookB, { id: 'QTN/NG/26/130013', kind: 'quit', at, city: 'lagos', amount: 1_300_000, cur: 'NGN', until: at + 3 * DAY, notice: { arrears: 1_300_000, until: at + 3 * DAY, landlord: 'Alhaji Lukmon', unit: 'ROOM AND PARLOUR' }, line: 'Quit notice on my door. ₦13,000 owed. The whole compound has read it. Twice. 📜' }),
		L('quit-long', HANDLE, lookA, { id: 'QTN/NG/26/999999', kind: 'quit', at, city: 'toronto', amount: 99_999_999, cur: 'CAD', until: at + 7 * DAY, notice: { arrears: 99_999_999, until: at + 7 * DAY, landlord: 'Brother Kunle, upstairs (also Nigerian)', unit: 'APARTMENT' }, line: 'Notice to quit in my inbox. C$999,999.99 owed, C$50 of it an "admin fee". The letting agent has "escalated". 📜' }),
		// the Keys card (a deed, every way you get one) and Uncle Bayo's audit (the two WhatsApp columns)
		L('keys', SHORT, lookB, { id: 'DOO/NG/26/000412', kind: 'keys', at, city: 'lagos', amount: 168_600_000, cur: 'NGN', rentPaid: 41_200_000, house: { name: 'Self-con, Yaba', area: 'Yaba', city: 'lagos', key: 'lagos.yaba', title: 'deed', how: 'bought' } }),
		L('keys-long', HANDLE, lookA, { id: 'DOO/NG/26/999999', kind: 'keys', at, city: 'lagos', amount: 99_999_999_900, cur: 'NGN', rentPaid: 99_999_999_900, house: { name: 'Face-me-I-face-you compound, Mushin', area: 'Mushin', city: 'lagos', key: 'lagos.mushin', title: 'cofo', how: 'fromLandlord' } }),
		L('keys-mummy', SHORT, lookA, { id: 'DOO/NG/26/000777', kind: 'keys', at, city: 'abuja', amount: 0, cur: 'NGN', house: { name: 'Self-con, Wuse', area: 'Wuse', city: 'abuja', key: 'abuja.wuse', title: 'receipt', how: 'mummy' } }),
		L('bayo', SHORT, lookB, { id: 'AUD/NG/26/000210', kind: 'bayo', at, city: 'lagos', amount: 48_000_000, cur: 'NGN', bayo: { said: 21_000_000, found: 48_000_000, weeks: 4, camry: true } }),
		L('bayo-long', HANDLE, lookA, { id: 'AUD/NG/26/999999', kind: 'bayo', at, city: 'ph', amount: 99_999_999_900, cur: 'NGN', bayo: { said: 99_999_999_900, found: 99_999_999_900, weeks: 4 } }),
		// Japa or Landlord? (a ShareSource, not a letter) and THIS HOUSE IS NOT FOR SALE
		{ name: 'fork', handle: SHORT, look: lookB, src: { type: 'fork', data: { visa: 'a UK student visa', dest: 'uk', city: 'lagos', totalNaira: 920_000_000, parts: [{ label: 'Application fee', naira: 15_000_000 }, { label: 'Tuition deposit', naira: 400_000_000 }, { label: 'Proof of funds', naira: 380_000_000 }, { label: 'Visa fee', naira: 75_000_000 }, { label: 'Ticket', naira: 50_000_000 }], listing: { name: 'Mini flat, Lekki Phase 1', total: 705_000_000 }, car: { name: 'Second-hand saloon', price: 180_000_000 }, restNaira: 35_000_000, line: forkLine(920_000_000, 'a UK student visa', 'Mini flat, Lekki Phase 1', 'Second-hand saloon') } } },
		{ name: 'fork-long', handle: HANDLE, look: lookA, src: { type: 'fork', data: { visa: 'a Canadian student visa', dest: 'ca', city: 'ph', totalNaira: 99_999_999_900, parts: [{ label: 'Application fee', naira: 99_999_999_900 }, { label: 'Proof of funds', naira: 99_999_999_900 }], listing: { name: 'Face-me-I-face-you compound, Mushin', total: 99_999_999_900 }, car: { name: 'Boxy luxury SUV', price: 99_999_999_900 }, restNaira: 99_999_999_900, line: forkLine(99_999_999_900, 'a Canadian student visa', 'Face-me-I-face-you compound, Mushin', 'Boxy luxury SUV') } } },
		{ name: 'sign', handle: SHORT, look: lookB, src: { type: 'sign', data: { name: 'Self-con, Yaba', area: 'Yaba', city: 'lagos', line: signLine('Self-con, Yaba') } } },
		{ name: 'sign-long', handle: HANDLE, look: lookA, src: { type: 'sign', data: { name: 'Face-me-I-face-you compound, Mushin', area: 'Lekki Phase 1', city: 'lagos', line: signLine('Face-me-I-face-you compound, Mushin') } } },
		{ name: 'forbes', handle: SHORT, look: lookB, src: { type: 'forbes', data: { rank: 3, netWorth: '£48,210', sentHome: '₦3,400,000', car: 'Family saloon', nick: 'Muscle', city: 'London', flag: '🇬🇧', score: 18_420, houses: 'Houses: 3 (Lekki Phase 1, Yaba, Mushin)' } } },
		{ name: 'forbes-long', handle: HANDLE, look: lookA, src: { type: 'forbes', data: { rank: 1999, netWorth: '₦999,999,999', sentHome: '₦999,999,999', car: 'Boxy luxury SUV ("Big Daddy Wagon")', city: 'Port Harcourt', flag: '🇳🇬' } } },
		{ name: 'score', handle: '', look: {}, src: { type: 'score', data: { jpi: 62, band: 'Embassy Thursday ready', route: '🇨🇦 Canada Express Entry', strengths: ['💪 Nurse: the wards are waiting', '🗣️ IELTS 7.0+'], wahala: ['😬 Savings: small small'], name: 'Ada', country: 'ng' } } },
		{ name: 'score-long', handle: '', look: {}, src: { type: 'score', data: { jpi: 3, band: 'Village people are watching', route: '🇳🇬 Stay and build (for now). Or Agent Emeka. Do not use Agent Emeka.', strengths: ['💪 Tech bro (remote): the H-1B lawyers are typing', '🏠 Land or house in my name'], wahala: ['😬 IELTS: never sat, never will, never again'], name: 'Oluwaseyifunmi_', country: 'za', vs: 71 } } },
		{ name: 'score-vs', handle: '', look: {}, src: { type: 'score', data: { jpi: 74, band: 'Heathrow is calling', route: '🇬🇧 UK Skilled Worker', strengths: ['💪 Tech bro (remote)', '🗣️ IELTS 7.0+', '🏠 Land in my name'], wahala: ['😬 Savings: small small'], country: 'gh', vs: 58 } } },
		{ name: 'brag', handle: SHORT, look: lookB, src: { type: 'brag', data: { id: 'started', emoji: '✈️', title: 'I started Japa', line: 'Come and see if you fit leave. Same person, two lives.', stat: 'Score 1,240' } } },
		{ name: 'brag-long', handle: HANDLE, look: lookA, src: { type: 'brag', data: { id: 'sent', emoji: '💸', title: 'Money went home', line: 'I sent money home. Mummy has seen the alert, the family group has seen the alert, and somebody has already asked for school fees.', stat: '₦999,999,999' } } }
	];
}

export const load: PageServerLoad = () => {
	if (!dev) error(404, 'Not found');
	return { fixtures: fixtures(Date.now()) };
};
