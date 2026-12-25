/**
 * The banking hall (WORK-SPEC §2.16.7): Marina (`banker`) and the CBD (`abjBanker`), counter / bank.
 *
 * Hall frame (10 × 7): three glass windows along the counter at z −1.2 (x −2.6, 0, 2.6); staff work behind it (z < −1.6)
 * and reach the hall round its ends; the queue rope runs along z 0.4 with the queue on its south side; the benches at
 * x −2.6; the staff desk in the north-west corner with a client chair beside it (dressing); the ticket screen on the
 * west wall ("Now serving A047", a canvas the routine redraws once a minute); the door (3.8, 2.9).
 * Teller (level 2) is the base; customer care (1), the relationship officer (3), the branch manager (4) and the regional
 * head (5) are level variants.
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, holdBeat, leaves, N, P, S, SL, W } from './_common.ts';

export const BANK = {
	post: P(0, -1.9, S),
	front: P(0, -0.45, N),
	q1: P(0.5, 0.95, N),
	q2: P(1.3, 0.95, N),
	in: SL('door', 0),
	floor: SL('center', 0),
	bench: SL('bench', 0),
	benchside: P(-1.9, 1.0, W),
	/** your seat at the staff desk */
	desk: SL('desk', 0),
	/** the client chair beside the staff desk (dressing: the chair helper, facing west) */
	client: P(-3.0, -2.6, W, { seat: 0.45 }),
	/** standing beside the staff desk */
	deskside: P(-3.3, -1.95, N),
	/** behind a teller at window 0 */
	behind: P(-2.6, -2.5, S),
	door: P(3.4, 2.4, N)
};
/** the client chair and the ticket screen (§9.3, P0) */
export const BANK_DRESS: NonNullable<Routine['dress']> = [
	{ kind: 'helper', name: 'chair', at: [-3.0, -2.6], yaw: W },
	{ kind: 'helper', name: 'ticketScreen', at: [-4.93, -0.9], yaw: E }
];

const teller: Beat[] = [
	beat('call', 3, 'post', 'talk', 'Calling the next number', 'You call the next number.', { hosts: ['first'] }),
	beat('step', 4, 'post', 'idle', 'Serving a customer', 'A customer comes to your window.', front('idle', ['reply'])),
	beat('count', 6, 'post', 'count', 'Counting cash', 'You count the cash.', front('idle', ['change', 'spot'], { hold: { R: 'cash' } })),
	beat('pass', 3, 'post', 'handOver', 'Paying out', 'You pass the money through the window.', front('idle', ['change'], { hold: { R: 'cash' } })),
	beat('stamp', 3, 'post', 'write', 'Stamping the slip', 'You stamp and sign the slip.', { ...leaves, hold: { L: 'clipboard' }, hosts: ['spot'] })
];

function banker(key: string, regulars: string[]): RoutineData {
	return {
		key,
		stations: BANK,
		dress: BANK_DRESS,
		open: [arrive('post', 'Opening your till', 'You count your float and open your window.', 'count', { hold: { R: 'cash' } })],
		cycle: teller,
		close: [closing('post', 'count', 'Balancing the till', 'You balance your till and lock the cash away.', { hold: { R: 'cash' } })],
		hold: holdBeat('post'),
		cast: { customers: 3, ...(regulars.length ? { regulars } : {}) },
		events: ['rush', 'network', 'nepa'],
		rush: [{ monthDay: 25, from: 0, to: 0 }],
		lines: 'bankers',
		levels: {
			// L1 Customer care: greet at the door, help with a form on the bench, point people to a window
			1: {
				cycle: [
					beat('greet', 5, 'floor', 'talk', 'Greeting customers', 'You greet customers at the door.', front('talk', ['first', 'reply'])),
					beat('form', [8, 10], 'benchside', 'write', 'Helping with a form', 'You help a customer fill a form.', { who: 'customer', them: { at: 'bench', clip: 'sit' }, hold: { L: 'clipboard' }, hosts: ['spot'] }),
					beat('complaint', 6, 'benchside', 'talk', 'Taking a complaint', 'A customer complains. You listen and write it down.', { who: 'customer', them: { at: 'bench', clip: 'sit' }, hosts: ['reply'] }),
					beat('point', 3, 'floor', 'wave', 'Pointing the way', 'You point the customer to a window.', leaves)
				],
				hold: holdBeat('floor')
			},
			// L3 Relationship officer: a client at your desk, a printed statement from the counter
			3: {
				stations: { ...BANK, front: BANK.client, in: P(-4.45, 0.4, N), q1: P(-4.45, -0.4, N), q2: P(-4.45, 1.2, N) },
				cycle: [
					beat('meet', [12, 15], 'desk', 'sitType', 'A client meeting', 'A client sits at your desk to talk about a loan.', front('sit', ['reply', 'first'])),
					beat('fetch', 6, 'behind', 'carry', 'Fetching a statement', 'You fetch a printed statement from the counter.', { who: 'customer', them: { at: 'front', clip: 'sit' }, hold: { R: 'files' } }),
					beat('explain', 6, 'deskside', 'talk', 'Explaining the statement', 'You go through the statement with the client.', front('sit', ['change', 'spot'])),
					beat('leave', 2, 'desk', 'sitType', 'At your desk', undefined, leaves)
				],
				hold: beat('hold', [4, 6], 'deskside', 'talk', 'Serving a client', 'You turn to the client at your desk.', front('sit'))
			},
			// L4 Branch manager: walk the floor, greet a guest, stand behind a teller
			4: {
				cast: { customers: 3, coworker: { look: { top: 'shirtTie', topColor: '#dbeafe' }, at: 'post', clip: 'count' }, ...(regulars.length ? { regulars } : {}) },
				cycle: [
					beat('floor', [8, 10], 'floor', 'talk', 'Walking the floor', 'You walk the banking hall and greet a customer.', front('idle', ['first', 'reply'])),
					beat('teller', 6, 'behind', 'talk', 'Checking on a teller', 'You stand behind a teller and check the queue.', { who: 'customer', them: { at: 'front', clip: 'idle' }, hosts: ['spot', 'change'] }),
					beat('desk', [8, 10], 'desk', 'sitType', 'At your desk', 'You sign approvals at your desk.', leaves)
				],
				hold: holdBeat('floor')
			},
			// L5 Regional head: at the desk, on the phone
			5: {
				cast: { customers: 3, coworker: { look: { top: 'shirtTie', topColor: '#dbeafe' }, at: 'post', clip: 'count' }, ...(regulars.length ? { regulars } : {}) },
				cycle: [
					beat('calls', [10, 14], 'desk', 'phone', 'On a call', 'You take a call from head office.', { hold: { R: 'phone' }, hosts: ['reply', 'first'] }),
					beat('sign', [8, 10], 'desk', 'sitType', 'Signing approvals', 'You sign loan approvals.', { hosts: ['spot', 'change'] }),
					beat('visit', 6, 'deskside', 'talk', 'A manager reports', 'A branch manager reports to you.', front('idle', ['reply']))
				],
				stations: { ...BANK, front: P(-2.6, -1.95, W), in: P(-4.45, 0.4, N), q1: P(-4.45, -0.4, N), q2: P(-4.45, 1.2, N) },
				hold: holdBeat('deskside')
			}
		},
		zone: ['post', 'front', 'q1']
	};
}

export const ROUTINES: Record<string, Routine> = { banker: banker('banker', []), abjBanker: banker('abjBanker', ['sam']) };
