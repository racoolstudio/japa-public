/**
 * Retail abroad (WORK-SPEC §2.16.15): the London supermarket (`london:retail`) and the Houston grocery (`houston:retail`),
 * shop / supermarket. You are at the till behind the counter (serve); the customer at the counter's front; stock boxes
 * wait at the back by the screen; three aisles of shelves.
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, front, hm, holdBeat, leaves, N, P, SL, W } from './_common.ts';
import type { EventKey } from '../../tasks.ts';

const shop = {
	till: SL('serve', 0),
	front: P(3.3, -1.15, N),
	q1: P(3.3, -0.35, N),
	q2: P(3.3, 0.45, N),
	in: SL('door', 0),
	back: P(-0.2, -2.6, N),
	shelf: SL('shelf', 1),
	/** the aisle where you walk a customer to what they want */
	aisle: P(0.2, 0.6, W),
	aisleThem: P(0.2, 1.3, N)
};

function retail(key: string, regulars: string[], events: EventKey[], rush: NonNullable<Routine['rush']>): RoutineData {
	return {
		key,
		stations: shop,
		open: [arrive('till', 'Opening the till', 'You log in to the till and count the float.', 'browse')],
		cycle: [
			beat('scan', 6, 'till', 'scan', 'Scanning', 'You scan a customer’s shopping.', front('idle', ['spot', 'reply'])),
			beat('pay', 3, 'till', 'handOver', 'Taking payment', 'The customer pays and you hand over the receipt.', front('idle', ['change'], { hold: { R: 'ticket' } })),
			beat('leave', 2, 'till', 'idle', 'Taking payment', undefined, leaves),
			beat('stock', 6, 'back', 'carry', 'Fetching stock', 'You fetch a box of stock from the back.', { every: 2, hold: { R: 'carton' }, hosts: ['sort'] }),
			beat('shelve', 6, 'shelf', 'browse', 'Restocking', 'You restock a shelf.', { every: 2, hosts: ['sort'] }),
			beat('where', 6, 'aisle', 'wave', 'Helping a customer', 'A customer cannot find something. You walk them to the shelf.', { every: 3, who: 'customer', them: { at: 'aisleThem', clip: 'idle' }, hosts: ['reply'] }),
			beat('gone', 2, 'aisle', 'idle', 'Helping a customer', undefined, { ...leaves, every: 3 })
		],
		close: [closing('till', 'count', 'Cashing up', 'You cash up the till and hand over the drawer.', { hold: { R: 'cash' } })],
		hold: holdBeat('till'),
		cast: { customers: 2, ...(regulars.length ? { regulars } : {}) },
		events,
		rush,
		lines: 'retail',
		zone: ['till', 'front', 'q1', 'shelf']
	};
}

export const ROUTINES: Record<string, Routine> = {
	'london:retail': retail('london:retail', ['mrPatel'], ['rain', 'winter', 'rush'], [{ from: hm(17), to: hm(19) }, { from: hm(19), to: hm(20) }]),
	'houston:retail': retail('houston:retail', ['bola'], ['rush'], [{ from: hm(17), to: hm(19) }, { days: [6], from: hm(10), to: hm(14) }])
};
