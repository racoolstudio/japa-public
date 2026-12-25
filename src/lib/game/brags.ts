/**
 * Small brag cards (Me): stamps a life earns, each one a picture you can post.
 * Nothing is stored. A card is on or off from the save you already have.
 */
import type { PlayerState } from './types.ts';

export interface BragData {
	id: string;
	emoji: string;
	title: string;
	line: string;
	stat: string;
}

export interface BragCard extends BragData {
	/** what is left, when the card is still locked */
	hint: string;
	got: boolean;
}

type Who = Pick<PlayerState, 'score' | 'shiftsWorked' | 'passport' | 'sentHomeNaira' | 'car' | 'milestones' | 'jet' | 'businesses' | 'stamps' | 'partner' | 'status'>;

const naira = (minor: number) => `₦${Math.round(minor / 100).toLocaleString('en-NG')}`;
const has = (p: Who, key: string) => p.milestones.includes(key);

/** every small card, earned ones and the ones still to chase, in shelf order */
export const bragCards = (p: Who): BragCard[] => {
	const shifts = p.shiftsWorked;
	const sent = p.sentHomeNaira > 0;
	return [
		{ id: 'started', emoji: '✈️', title: 'I started Japa', line: 'Come and see if you fit leave. Same person, two lives.', stat: `Score ${p.score.toLocaleString('en-NG')}`, hint: '', got: true },
		{ id: 'shift', emoji: '⏰', title: 'First shift', line: 'I clocked in. The pay is small. The gist has started.', stat: shifts === 1 ? '1 shift' : `${shifts} shifts`, hint: 'Clock in once.', got: shifts >= 1 },
		{ id: 'ten', emoji: '🔁', title: 'Still here', line: 'Ten shifts. Saturday rent still knows my name.', stat: `${shifts} shifts`, hint: 'Work ten shifts.', got: shifts >= 10 },
		{ id: 'passport', emoji: '🛂', title: 'Green book', line: 'The passport is in my hand. 32 pages and a plan.', stat: 'Passport ready', hint: 'Collect your passport.', got: p.passport === 'ok' },
		{ id: 'sent', emoji: '💸', title: 'Money went home', line: 'I sent money home. Mummy has seen the alert.', stat: sent ? naira(p.sentHomeNaira) : 'Nothing sent yet', hint: 'Send money home.', got: sent },
		{ id: 'car', emoji: '🚗', title: 'I have a car', line: 'The road can talk now. I bought a car.', stat: 'On the road', hint: 'Buy any car.', got: !!p.car },
		{ id: 'shop', emoji: '🏪', title: 'My own business', line: 'A small business. It sends money on Saturday.', stat: p.businesses.length === 1 ? '1 shop' : `${p.businesses.length} shops`, hint: 'Buy a business. A POS kiosk counts.', got: p.businesses.length > 0 },
		{ id: 'road', emoji: '🗺️', title: 'Another city', line: 'I have been somewhere else. The map is getting smaller.', stat: `${p.stamps.length} ${p.stamps.length === 1 ? 'city' : 'cities'}`, hint: 'Travel to another city.', got: p.stamps.length >= 2 },
		{ id: 'english', emoji: '🗣️', title: 'English don clear', line: 'The class is finished. The accent is a choice now.', stat: 'English done', hint: 'Finish English class.', got: has(p, 'english') },
		{ id: 'winter', emoji: '🧥', title: 'First winter', line: 'I have met the cold. It is a place, not a temperature.', stat: 'One winter', hint: 'Spend a winter abroad.', got: has(p, 'firstWinter') },
		{ id: 'married', emoji: '💍', title: 'Married', line: 'Two handles, one rent. The group chat already knows.', stat: p.partner?.status === 'married' ? `With @${p.partner.handle}` : 'Married', hint: 'Get married.', got: has(p, 'married') || p.partner?.status === 'married' },
		{ id: 'papers', emoji: '🪪', title: 'I can stay', line: 'Papers. I can stay. Mummy still asks when I am coming.', stat: p.status === 'citizen' || has(p, 'citizen') ? 'Citizen' : 'Permanent resident', hint: 'Get PR or citizenship.', got: p.status === 'pr' || p.status === 'citizen' || has(p, 'pr') || has(p, 'citizen') },
		{ id: 'jet', emoji: '🛩️', title: 'A jet', line: 'The airport knows the tail number. I bought a jet.', stat: 'In the air', hint: 'Buy a jet.', got: !!p.jet || has(p, 'jet') }
	];
};

/** the picture's data, without the lock */
export const bragData = (c: BragCard): BragData => ({ id: c.id, emoji: c.emoji, title: c.title, line: c.line, stat: c.stat });
