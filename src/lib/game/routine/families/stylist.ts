/**
 * Mama Tee's Salon (`stylist`, shop / salon; WORK-SPEC §2.16.6). The venue always wears the salon dressing now (barber
 * chairs at mirror stations along z −0.6, hood dryers over them, wig heads at the rail; interiors.ts `trade: 'salon'`).
 * The customer sits in the chair nearest the counter (x 0.6) facing her mirror; you braid from behind; the next one waits
 * in the chair by the west wall. A customer every three minutes: she walks in with an afro or curls and leaves in braids
 * (beat `mirror`: her figure is rebuilt with `hair: braids`). A small TV plays a film.
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, hm, holdBeat, leaves, N, P, SL, W } from './_common.ts';

const salon = {
	/** behind the chair nearest the counter */
	behind: P(0.6, 0.05, N),
	front: P(0.6, -0.6, N, { seat: 0.5 }),
	/** the waiting chair by the west wall, then the next chair along */
	q1: SL('mirror', 0),
	q2: P(-2.8, 2.6, W),
	in: SL('door', 0),
	/** the next chair along, under its hood dryer (L3's second chair) */
	dryer: P(-1.2, -0.6, N, { seat: 0.5 }),
	dryerBehind: P(-1.2, 0.05, N),
	/** behind the counter, at the till */
	till: SL('serve', 0),
	/** where she pays */
	counter: SL('counter', 0),
	/** the floor by the chair, where you sweep */
	floor: P(1.3, 0.6, W)
};

const base: Beat[] = [
	beat('seat', 6, 'behind', 'talk', 'Seating a customer', 'A customer comes in and sits in your chair.', front('sit', ['reply', 'order'])),
	beat('braid', [40, 60], 'behind', 'braid', 'Braiding', 'You braid her hair while you both gist.', front('sit', ['steps', 'fix'])),
	beat('film', 10, 'behind', 'braid', 'A film is on', 'A Nollywood film plays on the small TV. The waiting customer laughs.', front('sit')),
	beat('braid2', [40, 60], 'behind', 'braid', 'Braiding', 'You keep braiding. The gist gets better.', front('sit', ['steps', 'reply'])),
	beat('mirror', 4, 'behind', 'handOver', 'Showing the mirror', 'You hand her the mirror. The braids are done and she is happy.', front('sit', ['reply'], { hold: { R: 'mirror' } })),
	beat('pay', 6, 'floor', 'sweep', 'Sweeping up', 'She pays and leaves. You sweep up.', { who: 'customer', them: { at: 'counter', clip: 'idle' } }),
	beat('leave', 2, 'floor', 'sweep', 'Sweeping up', undefined, leaves)
];

const stylist: RoutineData = {
	key: 'stylist',
	stations: salon,
	dress: [{ kind: 'piece', name: 'tvSmall', at: [-4.4, 1.6], yaw: E }],
	open: [arrive('behind', 'Setting out the attachments', 'You set out combs and attachments at your station.', 'browse')],
	cycle: base,
	close: [closing('floor', 'sweep', 'Sweeping up', 'You sweep the floor and wash the combs.')],
	hold: beat('hold', [4, 6], 'behind', 'talk', 'Serving a customer', 'You turn to the customer in your chair.', front('sit')),
	cast: { customers: 2, regulars: ['madamK'] },
	events: ['nepa', 'rush'],
	rush: [{ days: [5, 6], from: hm(9), to: hm(18) }],
	lines: 'stylist',
	levels: {
		// L1 Salon assistant: comb out, sweep, hand over products, take payment
		1: {
			cast: { customers: 2, coworker: { look: { top: 'buba', topColor: '#db2777', fabric: 'ankara' }, at: 'behind', clip: 'braid' }, regulars: ['madamK'] },
			stations: { ...salon, comb: P(1.25, -0.25, W) },
			cycle: [
				beat('comb', [10, 14], 'comb', 'braid', 'Combing out', 'You comb out the customer’s hair for the stylist.', front('sit', ['steps', 'reply'])),
				beat('products', 4, 'comb', 'handOver', 'Handing over products', 'You hand the stylist the attachments.', front('sit', ['fix'])),
				beat('sweep', [8, 10], 'floor', 'sweep', 'Sweeping up', 'You sweep the hair off the floor.', front('sit')),
				beat('pay', 6, 'till', 'handOver', 'Taking payment', 'The customer pays at the counter.', { who: 'customer', them: { at: 'counter', clip: 'idle' }, hosts: ['reply'] }),
				beat('leave', 2, 'till', 'idle', 'Taking payment', undefined, leaves)
			],
			hold: beat('hold', [4, 6], 'comb', 'talk', 'Serving a customer', 'You turn to the customer in the chair.', front('sit'))
		},
		// L3 Braiding pro: two chairs, alternating
		3: {
			cycle: [base[0], base[1], beat('second', [20, 30], 'dryerBehind', 'braid', 'At the second chair', 'You braid at the second chair while the first one rests under the dryer.', front('sit', ['order', 'steps'])), base[3], base[4], base[5], base[6]]
		},
		// L4 Salon manager: payment, bookings, checking the work
		4: {
			cast: { customers: 2, coworker: { look: { top: 'buba', topColor: '#db2777', fabric: 'ankara' }, at: 'behind', clip: 'braid' }, regulars: ['madamK'] },
			cycle: [
				beat('book', [10, 12], 'till', 'phone', 'Taking a booking', 'You take a booking on the phone.', { hold: { R: 'phone' }, hosts: ['order', 'reply'] }),
				beat('check', 6, 'floor', 'talk', 'Checking the work', 'You check the braids at the chair.', front('sit', ['steps', 'fix'])),
				beat('pay', 6, 'till', 'handOver', 'Taking payment', 'The customer pays at the counter.', { who: 'customer', them: { at: 'counter', clip: 'idle' }, hosts: ['reply'] }),
				beat('leave', 2, 'till', 'idle', 'Taking payment', undefined, leaves)
			],
			hold: holdBeat('till')
		},
		// L5 Salon boss: at the counter on the phone; a stylist braids
		5: {
			cast: { customers: 2, coworker: { look: { top: 'buba', topColor: '#db2777', fabric: 'ankara' }, at: 'behind', clip: 'braid' }, regulars: ['madamK'] },
			cycle: [
				beat('phone', [12, 16], 'till', 'phone', 'On the phone', 'You talk to a supplier about the next shipment of attachments.', { hold: { R: 'phone' }, hosts: ['order', 'fix'] }),
				beat('greet', 6, 'till', 'talk', 'Greeting a customer', 'A customer greets you on her way to the chair.', front('sit', ['reply', 'steps'])),
				beat('leave', 2, 'till', 'idle', 'At the counter', undefined, leaves)
			],
			hold: holdBeat('till')
		}
	},
	zone: ['behind', 'front', 'counter']
};

export const ROUTINES: Record<string, Routine> = { stylist };
