/**
 * Table service (WORK-SPEC §2.16.5): the hotel (`waiter`, lounge / hotel) and the lounges at Maitama (`abjWaiter`) and
 * Rumuola (`phWaiter`), both club template.
 *
 * Hotel frame (11 × 8): the bar along the west wall (its end at (−3.7, −0.4)); three round tables (guests sit on the
 * chairs south of them, facing north); the buffet table with its chafing dishes at (−0.4, −2.8); the pool by the east
 * wall; reception (4.3, −2.2); the door (4.3, 3.4). The guest you serve sits at the table nearest the door.
 * Club frame (11 × 9): the bar along the west wall (you can stand behind it at (−5.05, −1.0)); the sofa and low table
 * in the south-east corner; the dance floor in the middle; the door (4.3, 3.9).
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, hm, leaves, N, P, S, SL, W } from './_common.ts';

// ---------------------------------------------------------------- the hotel (waiter)

const hotel = {
	bar: P(-3.7, -0.4, W),
	/** beside the table nearest the door, facing the guest */
	tableside: P(1.4, 1.6, W),
	front: SL('table', 1),
	q1: P(3.6, -0.9, W),
	q2: P(3.6, -0.1, W),
	in: SL('door', 0),
	buffet: P(-0.4, -2.2, N),
	pool: P(3.9, 2.6, E),
	/** another table on the floor (L4's walk) */
	table2: P(-1.0, 0.4, W),
	/** the F&B director's seat (L5) */
	seat: SL('table', 2)
};
const hotelBase: Beat[] = [
	beat('greet', 6, 'tableside', 'talk', 'Taking an order', 'You take an order at a table.', front('sit', ['order', 'reply'])),
	beat('collect', 4, 'bar', 'carry', 'At the bar', 'You collect the drinks from the bar.', { who: 'customer', them: { at: 'front', clip: 'sit' }, hold: { R: 'tray' }, hosts: ['first'] }),
	beat('carry', 5, 'tableside', 'carry', 'Carrying a tray', 'You carry the tray across the room.', { who: 'customer', them: { at: 'front', clip: 'sit' }, hold: { R: 'tray' } }),
	beat('serve', 3, 'tableside', 'handOver', 'Serving', 'You serve the drinks.', front('sitEat', ['order'], { hold: { R: 'cup' } })),
	beat('buffet', 8, 'buffet', 'browse', 'Topping up the buffet', 'You top up the buffet.', { who: 'customer', them: { at: 'front', clip: 'sitEat' } }),
	beat('leave', 2, 'buffet', 'idle', 'Topping up the buffet', undefined, leaves)
];
const waiter: RoutineData = {
	key: 'waiter',
	stations: hotel,
	open: [arrive('bar', 'Starting the shift', 'You collect your tray and your order pad at the bar.', 'idle')],
	cycle: hotelBase,
	close: [closing('bar', 'browse', 'Closing the tables', 'You clear the last tables and hand over your float.')],
	hold: beat('hold', [4, 6], 'tableside', 'talk', 'Serving a guest', 'You turn to the guest at the table.', front('sit')),
	cast: { customers: 3, regulars: ['madamRonke', 'agentJ'] },
	events: ['nepa'],
	lines: 'waiters',
	levels: {
		// L2 Senior waiter: you also take payment
		2: { cycle: [...hotelBase.slice(0, 4), beat('bill', 4, 'tableside', 'handOver', 'Taking payment', 'You bring the bill and the POS to the table.', front('sit', ['order', 'reply'], { hold: { R: 'pos' } })), ...hotelBase.slice(4)] },
		// L3 Bar supervisor: you mix at the bar while a junior carries
		3: {
			cast: { customers: 3, coworker: { look: { top: 'shirtTie', topColor: '#f8fafc', bottom: 'trousers', bottomColor: '#111827' }, at: 'tableside', clip: 'talk' }, regulars: ['madamRonke', 'agentJ'] },
			cycle: [
				beat('mix', [8, 10], 'bar', 'cook', 'Mixing drinks', 'You mix the drinks at the bar.', { who: 'customer', them: { at: 'front', clip: 'sit' }, hold: { R: 'cup' }, hosts: ['order'] }),
				beat('greet', 6, 'bar', 'talk', 'Checking an order', 'The junior brings you an order. You check it.', front('sit', ['order', 'reply'])),
				beat('send', 4, 'bar', 'handOver', 'Sending out drinks', 'You load the junior’s tray.', { who: 'customer', them: { at: 'front', clip: 'sitEat' }, hold: { R: 'tray' }, hosts: ['first'] }),
				beat('leave', 2, 'bar', 'idle', 'At the bar', undefined, leaves)
			],
			hold: beat('hold', [4, 6], 'bar', 'talk', 'Serving a guest', 'You turn to the guest.', front('sit'))
		},
		// L4 Restaurant manager: walk the floor, greet tables, check the buffet
		4: {
			cycle: [
				beat('greet', 6, 'tableside', 'talk', 'Greeting a table', 'You greet the guests and ask how everything is.', front('sit', ['reply', 'order'])),
				beat('floor', [6, 8], 'table2', 'talk', 'Walking the floor', 'You walk the floor and check the tables.', { who: 'customer', them: { at: 'front', clip: 'sitEat' }, hosts: ['first'] }),
				beat('buffet', 8, 'buffet', 'browse', 'Checking the buffet', 'You check the buffet is full.', { who: 'customer', them: { at: 'front', clip: 'sitEat' } }),
				beat('leave', 2, 'buffet', 'idle', 'Checking the buffet', undefined, leaves)
			]
		},
		// L5 F&B director: a meeting with a supplier at a table
		5: {
			cycle: [
				beat('meet', [12, 16], 'seat', 'sitType', 'Meeting a supplier', 'You meet a supplier at a table with your laptop.', { hosts: ['first', 'order'] }),
				beat('greet', 6, 'tableside', 'talk', 'Greeting a table', 'You stop at a table to greet the guests.', front('sit', ['reply'])),
				beat('leave', 2, 'tableside', 'idle', 'Walking the floor', undefined, leaves)
			]
		}
	},
	zone: ['bar', 'tableside', 'front', 'buffet']
};

// ---------------------------------------------------------------- the lounges (abjWaiter, phWaiter)

const lounge = {
	/** behind the bar, at its south end (the serve slot's line, where the bar's end lets you out) */
	barback: P(-5.05, -1.45, E),
	bar: P(-3.8, 0, W),
	tableside: P(2.75, 2.0, E),
	front: SL('table', 0),
	q1: P(3.4, 1.0, S),
	q2: P(2.6, 1.0, S),
	in: SL('door', 0)
};
/** a DJ on the decks at Rumuola while you wait tables (§2.17, P0: a club with no DJ looks dead) */
const DJ = { look: { top: 'tee', topColor: '#111827', hat: 'cap' }, at: 'decks', clip: 'dance' as const };
function loungeWaiter(key: string, regulars: string[], dj: boolean): RoutineData {
	return {
		key,
		stations: { ...lounge, decks: SL('stage', 0) },
		open: [arrive('barback', 'Setting up the bar', 'You polish glasses and set up the bar.', 'browse')],
		cycle: [
			beat('greet', 6, 'tableside', 'talk', 'Taking an order', 'You take an order at the sofa.', front('sit', ['order', 'reply'])),
			beat('collect', 4, 'bar', 'carry', 'At the bar', 'You collect the drinks from the bar.', { who: 'customer', them: { at: 'front', clip: 'sit' }, hold: { R: 'tray' }, hosts: ['first'] }),
			beat('carry', 5, 'tableside', 'carry', 'Carrying a tray', 'You carry the tray across the floor.', { who: 'customer', them: { at: 'front', clip: 'sit' }, hold: { R: 'tray' } }),
			beat('serve', 3, 'tableside', 'handOver', 'Serving', 'You serve the drinks.', front('sitEat', ['order'], { hold: { R: 'cup' } })),
			beat('polish', 6, 'barback', 'browse', 'Polishing glasses', 'You polish glasses behind the bar.', { who: 'customer', them: { at: 'front', clip: 'sitEat' } }),
			beat('leave', 2, 'barback', 'idle', 'Polishing glasses', undefined, leaves)
		],
		close: [closing('barback', 'browse', 'Closing the bar', 'You wipe down the bar and count the bottles.')],
		hold: beat('hold', [4, 6], 'tableside', 'talk', 'Serving a guest', 'You turn to the guest on the sofa.', front('sit')),
		cast: { customers: 2, ...(dj ? { coworker: DJ } : {}), regulars },
		events: ['nepa'],
		rush: [{ from: hm(21), to: hm(23, 59) }, { from: 0, to: hm(3) }],
		lines: 'waiters',
		zone: ['barback', 'bar', 'tableside', 'front']
	};
}

export const ROUTINES: Record<string, Routine> = { waiter, abjWaiter: loungeWaiter('abjWaiter', ['honourable'], false), phWaiter: loungeWaiter('phWaiter', ['ngozi'], true) };
