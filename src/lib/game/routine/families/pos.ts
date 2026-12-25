/**
 * POS agent at Ojuelegba (`pos`), yard / street with the bridge (WORK-SPEC §2.16.1). The template routine: its `sr`
 * sentences are the spec's own.
 *
 * The stand: a plastic chair at the east end of kiosk 0's stall, a small table with the terminal in front of it, the
 * umbrella over both. You sit side-on to the yard facing east across the table; the customer stands on the far side
 * facing west, so the default camera (south-east) sees both in profile with the flyover behind. The queue bends back
 * towards the way in (5.4, 4.4).
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, hm, holdBeat, leaves, P, S, W } from './_common.ts';

const pos: RoutineData = {
	key: 'pos',
	stations: {
		/** standing beside the chair (south of it), clear of the chair and the umbrella's canopy */
		post: P(3.0, 1.35, E),
		seat: P(3.0, 0.9, E, { seat: 0.45 }),
		front: P(4.1, 1.35, W),
		q1: P(4.7, 0.75, W),
		q2: P(5.3, 0.25, W),
		/** customers step out of the shop doorway behind the stand (out of the yard's open street) */
		in: P(3.8, -3.55, S),
		bag: P(2.85, 0.45, W)
	},
	dress: [
		{ kind: 'helper', name: 'standUmbrella', at: [2.85, 0.55] },
		{ kind: 'piece', name: 'plasticChair', at: 'seat', yaw: E },
		{ kind: 'helper', name: 'smallTable', at: [3.55, 1.1] },
		// L2: two machines on the table (a second terminal on the table top)
		{ kind: 'prop', name: 'pos', at: [3.55, 1.0], level: 2 }
	],
	open: [arrive('post', 'Setting up the stand', 'You set up your POS stand under the umbrella.')],
	cycle: [
		beat('wait', [6, 10], 'seat', 'sit', 'Waiting for customers', 'You wait at your POS stand under the umbrella.'),
		beat('ask', [4, 6], 'post', 'talk', 'Serving a customer', 'A customer comes to the stand and asks for cash.', front('talk', ['reply', 'first'])),
		beat('key', [5, 8], 'post', 'browse', 'Keying the amount', 'You key the amount into the POS and wait for the receipt.', front('idle', ['change', 'spot'], { hold: { R: 'pos' } })),
		beat('pay', 3, 'post', 'handOver', 'Counting out cash', 'You count the cash and hand it over.', front('idle', ['change'], { hold: { R: 'cash' } })),
		beat('leave', 3, 'post', 'idle', 'Serving a customer', undefined, leaves)
	],
	variants: [
		{ every: 4, replaces: 'key', beat: beat('transfer', 8, 'post', 'idle', 'Waiting for an alert', 'A customer says the transfer went through. You wait for the alert. It lands.', front('idle', ['spot', 'reply'], { hold: { R: 'pos' } })) },
		{ every: 7, replaces: 'key', beat: beat('network', [6, 8], 'post', 'wave', 'Looking for network', 'No network. You hold the POS up high until it connects.', front('idle', ['reply'], { hold: { R: 'pos' } })) },
		{ every: 5, replaces: 'pay', beat: beat('nochange', 4, 'bag', 'browse', 'Looking for change', 'You dig in your bag for change.', front('idle', ['change'], { hold: { R: 'cash' } })) }
	],
	close: [closing('seat', 'sit', "Counting the day's cash", "You count the day's cash and pack the POS.", { hold: { R: 'cash' } })],
	hold: holdBeat('post'),
	cast: { customers: 2, regulars: ['bros', 'iya', 'chairman'] },
	events: ['rush', 'network', 'rain'],
	rush: [{ from: hm(17), to: hm(19, 30) }],
	lines: 'pos',
	levels: {
		// L3 Kiosk owner: an apprentice keys and pays; you count at the chair
		3: {
			variants: [],
			cast: { customers: 2, coworker: { look: { top: 'tee', topColor: '#16a34a' }, at: 'post', clip: 'browse' }, regulars: ['bros', 'iya', 'chairman'] },
			cycle: [
				beat('wait', [6, 10], 'seat', 'sit', 'Watching the stand', 'You sit at the stand while your apprentice serves.'),
				beat('ask', [4, 6], 'seat', 'sit', 'Your apprentice serves', 'A customer comes to the stand. Your apprentice serves them.', front('talk', ['reply', 'first'])),
				beat('key', [5, 8], 'seat', 'count', 'Counting the float', 'You count the float while the apprentice keys the amount.', front('idle', ['change', 'spot'], { hold: { R: 'cash' } })),
				beat('pay', 3, 'seat', 'sit', 'Your apprentice pays out', 'The apprentice hands over the cash.', front('idle', ['change'])),
				beat('leave', 3, 'seat', 'sit', 'Watching the stand', undefined, leaves)
			],
			hold: holdBeat('seat', 'customer', 'sit')
		},
		// L4 Agent network boss: you walk between your agents at the two stalls
		4: {
			variants: [],
			stations: { agent2: P(-1.2, 1.4, W) },
			cast: { customers: 2, coworker: { look: { top: 'tee', topColor: '#16a34a' }, at: 'post', clip: 'browse' }, regulars: ['bros', 'iya', 'chairman'] },
			cycle: [
				beat('wait', [6, 10], 'seat', 'sit', 'Watching the stand', 'You sit at your first stand while your agent serves.'),
				beat('ask', [4, 6], 'seat', 'talk', 'Checking on an agent', 'A customer comes to the stand. You check the agent keys it right.', front('talk', ['reply', 'first'])),
				beat('walk', [8, 10], 'agent2', 'talk', 'Visiting your other stand', 'You walk to your other stand to check the float.', { hosts: ['change', 'spot'] }),
				beat('back', [4, 6], 'post', 'idle', 'Back at the first stand', 'You walk back to the first stand.', leaves)
			],
			hold: holdBeat('post')
		},
		// L5 Fintech "founder": at the table with a laptop; the agents serve
		5: {
			variants: [],
			cast: { customers: 2, coworker: { look: { top: 'tee', topColor: '#16a34a' }, at: 'post', clip: 'browse' }, regulars: ['bros', 'iya', 'chairman'] },
			stations: { desk: P(4.6, 2.6, 0, { seat: 0.44 }) },
			cycle: [
				beat('pitch', [12, 18], 'desk', 'sitType', 'Building the rails', 'You type at the table with a laptop while your agents serve.', { hosts: ['spot', 'first'] }),
				beat('ask', [4, 6], 'desk', 'sitType', 'An agent serves', 'A customer comes to the stand. An agent serves them.', front('talk', ['reply', 'change'])),
				beat('leave', 3, 'desk', 'sitType', 'Building the rails', undefined, leaves)
			],
			hold: holdBeat('desk', 'customer', 'sitType')
		}
	},
	zone: ['post', 'front', 'q1']
};

export const ROUTINES: Record<string, Routine> = { pos };
