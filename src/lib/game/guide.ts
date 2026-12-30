/**
 * The beginner guide (player feedback, 15 Oct: "I have no idea what's going on here"). One list of words for the
 * first-day coach (Coach.svelte: eight short steps with a pointer at the real element) and the How to play page
 * (/play/guide). No game rules live here: every number is read from config.ts, so the guide cannot drift.
 */
import { SHIFT, WORK_MIN_VIBES } from './config.ts';

export interface CoachStep {
	key: string;
	icon: string;
	title: string;
	/** the lines of the card; "{energy}" style tokens are not used, the text is final */
	lines: string[];
	/** CSS selector of the real element the pointer rings; the first one on the page wins; null: nothing to point at */
	target: string | null;
	/** the checklist item this step shares (First minute in Lagos), shown as a tick */
	check?: 'job' | 'shift' | 'ate' | 'saved';
}

const SHIFT_MIN = Math.round(SHIFT.ms / 60_000);

/** the eight coach steps. `food` is the id of the cheapest place to eat in this city (its chip on the strip is ringed) */
export function coachSteps(o: { food: string | null; instant: boolean }): CoachStep[] {
	return [
		{
			key: 'bars',
			icon: '📊',
			title: 'Your four bars',
			lines: [
				'⚡ Energy: work and trips use it, rest refills it (not on an empty stomach).',
				'🍲 Belle (hunger): at 0 energy stops refilling. Chop something.',
				`✨ Vibes: food, friends, church and calls home lift it. Under ${WORK_MIN_VIBES} you cannot face work.`,
				'🧼 Hygiene: gym, beach and nights out drop it. Bathe at Home.'
			],
			target: '[data-hud-pill]'
		},
		{
			key: 'job',
			icon: '💼',
			title: 'Take a job',
			lines: ['Jobs near you are the buttons at the bottom. No experience needed. Workplaces around the city post more on their job boards.'],
			target: '.ov.bottom .workbar',
			check: 'job'
		},
		{
			key: 'go',
			icon: '🛵',
			title: 'Tap a place, then Go',
			lines: [
				'Tap a place on the map or on the strip, pick a ride, press Go. Fares and energy are shown before you pay.',
				o.instant
					? 'Trips are instant on this phone (Reduce motion is on). Turn on animations in Me to watch the ride.'
					: 'The ride plays on the map for a few seconds. Skip › jumps to the end.'
			],
			target: '.ov.bottom .striprow .tabs'
		},
		{
			key: 'shift',
			icon: '⏱️',
			title: 'Work a shift',
			lines: [`Press Clock in on the bar. A shift is ${SHIFT_MIN} minutes and pays at the end; leave early and the pay is cut. Two shifts a day is coming.`],
			target: '.ov.bottom .workbar .clockin, .ov.bottom .workbar',
			check: 'shift'
		},
		{
			key: 'eat',
			icon: '🍲',
			title: 'Chop something',
			lines: ['Belle drops with time. Go to a food place and eat: the cheapest one is ringed.'],
			target: o.food ? `[data-place="${o.food}"]` : '.ov.bottom .striprow .tabs',
			check: 'ate'
		},
		{
			key: 'rent',
			icon: '🏠',
			title: 'Rent is due every Saturday',
			lines: ['Keep cash for it. Home is where you sleep, bathe and see your rent. Miss it and things get worse.'],
			target: '[data-place="home"]'
		},
		{
			key: 'walk',
			icon: '🎮',
			title: 'Walk inside places',
			lines: ['Inside a place, tap 🎮 Walk and use the joystick to move around. Stand near something and its button appears. 👆 Tap mode lists everything.'],
			target: null
		},
		{
			key: 'japa',
			icon: '✈️',
			title: 'The point: japa',
			lines: ['The Japa tab is the visa path: save money, build skills, get your papers, then leave. Start saving at the bank now.'],
			target: '.nav [data-tab="japa"]',
			check: 'saved'
		}
	];
}

export interface GuideSection {
	id: string;
	icon: string;
	title: string;
	/** a one-line picture made of emoji */
	pic: string;
	lines: string[];
}

/** the How to play page: short sections, in the order a new player needs them */
export const GUIDE_SECTIONS: GuideSection[] = [
	{ id: 'bars', icon: '📊', title: 'The four bars', pic: '⚡ 🍲 ✨ 🧼', lines: [
		'Tap the bar at the top of the screen to open them.',
		'⚡ Energy is spent by work, study and travel. It refills with time, but not when your belle is empty.',
		'🍲 Belle is your stomach. It falls with time. Eat at a food place.',
		`✨ Vibes is your mood. Under ${WORK_MIN_VIBES} you cannot work. Food, friends, church, parties and calls home lift it.`,
		'🧼 Hygiene falls with sweaty things (gym, beach, nights out). Under 25 your vibes fall twice as fast. Bathe at Home or visit the salon.'
	] },
	{ id: 'jobs', icon: '💼', title: 'Jobs and shifts', pic: '💼 → ⏱️ → 💵', lines: [
		'Take a job from the buttons at the bottom of the map, or from the job board when you open a workplace.',
		`Press Clock in. A shift is ${SHIFT_MIN} minutes and pays when it ends. Leaving early cuts the pay.`,
		'Shifts build the job level, and the level raises the pay. Two shifts a day is coming.'
	] },
	{ id: 'go', icon: '🛵', title: 'Getting around', pic: '📍 → 🛵 → 🏪', lines: [
		'Tap a place on the map or on the strip at the bottom. The card shows the rides with their fare and energy.',
		'Press Go. The ride plays on the map for a few seconds and then you are inside. Skip › jumps ahead.',
		'If trips look instant, your phone has Reduce motion on. Turn on animations in Me, under Trips.'
	] },
	{ id: 'eat', icon: '🍲', title: 'Eating and rent', pic: '🍲 🏠 📅', lines: [
		'Cheap food keeps belle up. The cheapest place in your city is the one the tour rings.',
		'Rent is due every Saturday. Keep the cash. Home is where you sleep, bathe and see what you owe.'
	] },
	{ id: 'walk', icon: '🎮', title: 'Walk mode', pic: '🎮 🚶 ✨', lines: [
		'Inside a place you can tap buttons (👆 Tap) or walk your character with a joystick (🎮 Walk).',
		'In Walk mode, stand near a counter, a door or a person and its button appears. The choice is remembered on this phone.'
	] },
	{ id: 'bank', icon: '🏦', title: 'Money and the bank', pic: '💵 → 🏦 → 📈', lines: [
		'Cash is in your pocket. Savings sit at the bank and are what the embassy looks at.',
		'Save the first ₦10,000 at the bank to finish the First minute checklist.'
	] },
	{ id: 'japa', icon: '✈️', title: 'The visa path', pic: '💰 → 🛂 → ✈️', lines: [
		'The Japa tab shows the way out: money, skills, a visa and a ticket. It tells you what is missing.',
		'Everything you do in the city feeds it. Take your time: every choice costs something.'
	] },
	{ id: 'law', icon: '🚓', title: 'The wrong side of the law', pic: '🔓 → 🚓 → ⚖️', lines: [
		'Some hustles are illegal. They can pay more than a shift, and they can end in a cell.',
		'Caught: you are detained and cannot work, then bail, then court. Think before you tap.'
	] }
];
