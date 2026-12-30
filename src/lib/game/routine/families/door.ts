/**
 * The door (WORK-SPEC §2.16.11, §2.16.12): the bouncer at Club Eko (`bouncer`, club), PH Mall security (`phSecurity`,
 * shop / mall), the Canary Wharf lobby (`london:security`, office / corporate), the Toronto condo lobby
 * (`toronto:security`, THE QUILLWOOD workroom, office / corporate) and Houston club security (`houston:security`,
 * Midtown, club).
 *
 * No reward ever floats over a guest at the door: the door family's bonus is the employer's (§5.2).
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, hm, holdBeat, leaves, N, P, S, SL, W } from './_common.ts';
import type { EventKey } from '../../tasks.ts';

// ---------------------------------------------------------------- the club door (bouncer, houston:security)

const clubDoor = {
	/** just inside the doorway, east of the path in, facing the entrance (the sofa takes the west side) */
	door: P(4.95, 3.85, W),
	front: P(4.25, 3.85, E),
	q1: P(3.55, 4.0, E),
	q2: P(2.85, 4.0, E),
	in: SL('door', 0),
	patrol: SL('floor', 0),
	patrol2: SL('floor', 2),
	calm: P(0.0, 1.6, N),
	bar: P(-3.8, 0.4, W)
};
/** a DJ on the decks while you work the door (§2.17, P0: a club with no DJ looks dead) */
const DJ = { look: { top: 'tee', topColor: '#111827', hat: 'cap' }, at: 'decks', clip: 'dance' as const };

function clubSecurity(key: string, regulars: string[], ng: boolean, events: EventKey[]): RoutineData {
	const base: Beat[] = [
		beat('door', 8, 'door', 'idle', 'At the door', 'You stand at the door.', { hosts: ['first'] }),
		beat('check', 5, 'door', 'write', 'Checking the list', ng ? 'A guest arrives. You check the list.' : 'A guest arrives. You check their ID.', front('talk', ['spot', 'reply'], { hold: { L: 'clipboard' } })),
		beat('verdict', 2, 'door', 'wave', 'Letting them in', 'You let them in.', leaves),
		beat('patrol', 10, 'patrol', 'idle', 'Patrolling', 'You walk round the floor.'),
		beat('calm', 6, 'calm', 'talk', 'Calming a quarrel', 'Two guests argue. You calm them down.', { every: 4, hosts: ['reply'] })
	];
	return {
		key,
		stations: { ...clubDoor, decks: SL('stage', 0) },
		open: [arrive('door', 'Taking the door', 'You take your place at the door.', 'idle')],
		cycle: base,
		close: [closing('door', 'idle', 'Closing the door', 'The last guests leave. You lock the door.')],
		hold: holdBeat('door', 'guest'),
		cast: { customers: 2, coworker: DJ, ...(regulars.length ? { regulars } : {}) },
		events,
		rush: [{ from: hm(22), to: hm(23, 59) }, { from: 0, to: hm(1) }],
		lines: 'door',
		levels: ng
			? {
					// L1 Door boy: crates to the bar
					1: { cycle: [base[0], base[1], base[2], beat('crates', 8, 'bar', 'carry', 'Carrying crates', 'You carry a crate of drinks to the bar.', { hold: { R: 'carton' }, hosts: ['first'] })] },
					// L4 VIP security: you escort a guest from the door to the table
					4: { cycle: [base[0], base[1], beat('escort', 8, 'patrol2', 'idle', 'Escorting a guest', 'You walk a guest from the door to their table.', { ...leaves, hosts: ['first', 'reply'] }), base[3]] },
					// L5 The guy who knows everyone: you talk with everyone at the door
					5: { cycle: [beat('greet', 8, 'door', 'talk', 'Greeting everyone', 'You greet everyone at the door by name.', front('talk', ['reply', 'first', 'spot'])), beat('verdict', 2, 'door', 'wave', 'Letting them in', 'You wave them in.', leaves), base[3]] }
				}
			: undefined,
		zone: ['door', 'front', 'q1']
	};
}

// ---------------------------------------------------------------- PH Mall (phSecurity)

const phSecurity: RoutineData = {
	key: 'phSecurity',
	stations: {
		door: P(2.8, 2.6, E),
		front: P(3.6, 2.6, W),
		q1: P(4.1, 3.0, W),
		q2: P(4.4, 3.4, W),
		in: SL('door', 0),
		patrol: P(-1.4, -3.1, W),
		cinema: P(3.0, -3.0, E),
		cinemaQ: P(3.6, -2.7, N)
	},
	open: [arrive('door', 'Taking the entrance', 'You take your place at the mall entrance.', 'idle')],
	cycle: [
		beat('stand', 8, 'door', 'idle', 'At the entrance', 'You stand at the mall entrance.', { hosts: ['first', 'reply'] }),
		beat('bags', 5, 'door', 'browse', 'Checking bags', 'You check a shopper’s bag.', front('idle', ['spot', 'reply'])),
		beat('door', 3, 'door', 'wave', 'Holding the door', 'You hold the door for a shopper.', leaves),
		beat('patrol', 12, 'patrol', 'idle', 'Patrolling', 'You walk past the shops.'),
		beat('cinema', 6, 'cinema', 'talk', 'Cinema queue', 'You keep the cinema queue in order.', { every: 3, hosts: ['first'] })
	],
	close: [closing('door', 'idle', 'Locking up', 'The mall closes. You lock the entrance.')],
	hold: holdBeat('door', 'shopper'),
	cast: { customers: 2, regulars: ['mamaAba'] },
	events: ['rush', 'nepa'],
	rush: [{ days: [6], from: hm(12), to: hm(18) }],
	lines: 'door',
	zone: ['door', 'front', 'q1']
};

// ---------------------------------------------------------------- lobbies (london:security, toronto:security)

const lobby = {
	/** behind the reception counter, facing the lobby */
	desk: P(2.8, -2.65, S),
	front: P(2.8, -0.9, N),
	q1: P(2.8, -0.1, N),
	q2: P(2.8, 0.7, N),
	in: SL('door', 0),
	/** pointing towards the lifts (the screen behind reception) */
	lifts: P(2.0, -0.6, N),
	patrol: P(-1.5, 2.0, W),
	/** the parcel shelf on the back wall (Toronto) */
	shelf: P(0.9, -2.55, N)
};

const londonSecurity: RoutineData = {
	key: 'london:security',
	stations: lobby,
	open: [arrive('desk', 'Taking the desk', 'You take over the security desk and check the visitor book.', 'idle')],
	cycle: [
		beat('desk', 8, 'desk', 'idle', 'At the desk', 'You are at the security desk.', { hosts: ['first'] }),
		beat('sign', 6, 'desk', 'write', 'Signing in a visitor', 'You sign in a visitor and give them a pass.', front('talk', ['spot', 'reply'], { hold: { L: 'clipboard', R: 'ticket' } })),
		beat('pass', 2, 'desk', 'handOver', 'Handing over a pass', 'You hand over the visitor’s pass.', { ...leaves, hold: { R: 'ticket' } }),
		beat('patrol', 10, 'patrol', 'idle', 'Patrolling', 'You walk the lobby.'),
		beat('courier', 6, 'lifts', 'wave', 'A lost courier', 'A courier is at the wrong building. You point the way.', { every: 3, who: 'customer', them: { at: 'front', clip: 'idle', hold: { R: 'carton' } }, hosts: ['reply'] })
	],
	close: [closing('desk', 'write', 'Handing over the desk', 'You hand over the desk to the night guard.', { hold: { L: 'clipboard' } })],
	hold: holdBeat('desk', 'visitor'),
	cast: { customers: 2, regulars: ['dami'] },
	events: ['rush'],
	rush: [{ from: hm(8), to: hm(9, 30) }],
	lines: 'door',
	zone: ['desk', 'front', 'q1']
};

const torontoSecurity: RoutineData = {
	key: 'toronto:security',
	room: { template: 'office', variant: 'corporate', sign: 'THE QUILLWOOD' },
	stations: lobby,
	dress: [{ kind: 'helper', name: 'parcelShelf', at: [0.9, -3.2] }],
	open: [arrive('desk', 'Taking the concierge desk', 'You take over the concierge desk.', 'idle')],
	cycle: [
		beat('desk', 8, 'desk', 'idle', 'At the concierge desk', 'You are at the concierge desk.', { hosts: ['reply', 'first'] }),
		beat('sign', 5, 'desk', 'write', 'Signing for parcels', 'A courier brings parcels. You sign for them.', front('talk', ['spot'], { hold: { L: 'clipboard' }, them: { at: 'front', clip: 'talk', hold: { R: 'carton' } } })),
		beat('parcels', 5, 'shelf', 'carry', 'Shelving parcels', 'You put the parcels on the shelf.', { ...leaves, hold: { R: 'carton' } }),
		beat('collect', 4, 'desk', 'handOver', 'A resident collects a parcel', 'A resident picks up their parcel.', front('idle', ['reply'], { hold: { R: 'carton' }, every: 2 })),
		beat('gone', 2, 'desk', 'idle', 'At the concierge desk', undefined, { ...leaves, every: 2 }),
		beat('patrol', 10, 'patrol', 'idle', 'Patrolling', 'You walk the lobby.')
	],
	close: [closing('desk', 'write', 'Handing over the desk', 'You hand over the desk and the parcel log.', { hold: { L: 'clipboard' } })],
	hold: holdBeat('desk', 'resident'),
	cast: { customers: 2, regulars: ['seun'] },
	events: ['winter'],
	lines: 'door',
	zone: ['desk', 'front', 'shelf']
};

export const ROUTINES: Record<string, Routine> = {
	bouncer: clubSecurity('bouncer', ['djTunde', 'demola'], true, ['nepa', 'rush']),
	phSecurity,
	'london:security': londonSecurity,
	'toronto:security': torontoSecurity,
	'houston:security': clubSecurity('houston:security', ['titi'], false, ['rush'])
};
