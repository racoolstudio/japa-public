/**
 * Warehouses (WORK-SPEC §2.16.14): `london:warehouse` (the fulfilment centre at Tilbury), `toronto:warehouse` (the
 * Brampton workroom) and `houston:warehouse`, all shop / warehouse.
 *
 * Frame (10 × 8): three blue pallet racks run north–south at x −3.0, −1.2 and 0.6 (you pick from their east faces, the
 * shelf slots); the packing counter with its screen is at (3.3, −1.9) (you pack on its south side); the conveyor runs
 * east–west along z 0.9 (its boxes are the venue's `mover:belt`, which slide along it); the loading door (3.6, 3.4).
 * No pick rate is ever shown. The team lead with a clipboard walks by every few cycles; a water break every ~4 minutes.
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, N, P, S, SL } from './_common.ts';
import type { EventKey } from '../../tasks.ts';

const stations = {
	rack1: SL('shelf', 0),
	rack2: SL('shelf', 1),
	rack3: SL('shelf', 2),
	pack: P(3.3, -1.1, N),
	belt: P(2.6, 0.3, S),
	/** the team lead's mark beside the packing counter (the person you talk to, and the held "customer") */
	front: P(2.3, -1.1, E),
	q1: P(1.6, -1.6, E),
	q2: P(1.0, -2.2, E),
	/** the back of the floor, behind the racks: people come and go from here */
	in: P(-1.6, -3.2, S),
	table: SL('table', 0),
	/** the safety talk at the screen */
	talk: P(-0.2, -2.4, N)
};
const lead = { look: { top: 'polo', topColor: '#f97316', hat: 'cap' }, at: 'front', clip: 'write' as const };

function warehouse(key: string, regulars: string[], events: EventKey[], room?: Routine['room']): RoutineData {
	return {
		key,
		...(room ? { room } : {}),
		stations,
		open: [arrive('talk', 'The shift briefing', 'The team lead reads out today’s targets at the screen.', 'idle')],
		cycle: [
			beat('go', 4, 'rack1', 'idle', 'To the next pick', 'You walk to the next pick location.'),
			beat('pick', 4, 'rack1', 'carry', 'Picking', 'You take a box from the rack.', { hold: { R: 'carton' }, hosts: ['sort'] }),
			beat('carry', 5, 'pack', 'carry', 'Carrying', 'You carry it to the packing station.', { hold: { R: 'carton' } }),
			beat('pack', 6, 'pack', 'scan', 'Scanning and packing', 'You scan and pack the order.', { hold: { R: 'carton' }, hosts: ['spot', 'steps'] }),
			beat('belt', 3, 'belt', 'handOver', 'Onto the belt', 'You put the parcel on the conveyor.', { hold: { R: 'carton' } }),
			beat('lead', 5, 'pack', 'idle', 'The team lead checks in', 'The team lead walks by and ticks the board.', { every: 4, who: 'coworker', them: { at: 'front', clip: 'write' }, hosts: ['sort', 'spot', 'steps'] }),
			beat('water', 20, 'table', 'sitEat', 'Water break', 'Water break. Everyone sits down with a cup.', { every: 10, hold: { R: 'cup' } })
		],
		variants: [
			{ every: 2, replaces: 'go', beat: beat('go', 4, 'rack2', 'idle', 'To the next pick', 'You walk to the next pick location.') },
			{ every: 3, replaces: 'pick', beat: beat('pick', 4, 'rack3', 'carry', 'Picking', 'You take a box from the rack.', { hold: { R: 'carton' }, hosts: ['sort'] }) }
		],
		close: [closing('talk', 'idle', 'The end-of-shift huddle', 'The team gathers at the screen and signs off the shift.')],
		hold: beat('hold', [4, 6], 'pack', 'talk', 'Talking to the team lead', 'You turn to the team lead.', { who: 'coworker', them: { at: 'front', clip: 'idle' } }),
		cast: { customers: 0, coworker: lead, ...(regulars.length ? { regulars } : {}) },
		events,
		lines: 'warehouse',
		zone: ['rack1', 'pack', 'belt']
	};
}

export const ROUTINES: Record<string, Routine> = {
	'london:warehouse': warehouse('london:warehouse', [], ['inspect']),
	'toronto:warehouse': warehouse('toronto:warehouse', ['ola', 'pastorD'], ['inspect', 'winter'], { template: 'shop', variant: 'warehouse', sign: 'FULFILMENT CENTRE · BRAMPTON' }),
	'houston:warehouse': warehouse('houston:warehouse', ['jamal'], ['inspect', 'heat'])
};
