/**
 * The contract chaser at the Federal Secretariat (`abjContract`, office / corporate; WORK-SPEC §2.16.8). No money is ever
 * shown changing hands: the joke is the waiting. You wait in the lobby with your file, chase a director across the
 * floor, sit, phone to ask if Oga is on seat, and once in a while a clerk stamps your file. Progress.
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, holdBeat, leaves, N, P, S, SL, W } from './_common.ts';

const stations = {
	lobby: P(1.2, 1.0, S),
	/** where you catch the director as he crosses the floor */
	chase: P(1.4, 0.2, E),
	front: P(2.2, 0.2, W),
	q1: P(2.9, 0.8, W),
	q2: P(3.2, 1.6, W),
	in: SL('door', 0),
	/** a plastic chair in the lobby */
	chair: P(0.3, 2.6, S, { seat: 0.45 }),
	/** at reception, where the clerk stamps */
	counter: SL('counter', 0),
	table: SL('table', 0),
	tableside: P(2.6, 2.3, E)
};
const clerk = { look: { top: 'shirtTie', topColor: '#e5e7eb' }, at: 'clerk', clip: 'write' as const };

const contract: RoutineData = {
	key: 'abjContract',
	stations: { ...stations, clerk: P(2.8, -2.65, S) },
	dress: [{ kind: 'piece', name: 'plasticChair', at: [0.3, 2.6] }],
	open: [arrive('lobby', 'Arriving at the Secretariat', 'You arrive at the Secretariat with your file under your arm.', 'idle', { hold: { R: 'file' } })],
	cycle: [
		beat('wait', 10, 'lobby', 'idle', 'Waiting in the lobby', 'You wait in the lobby with your file.', { hold: { R: 'file' }, hosts: ['first'] }),
		beat('chase', 6, 'chase', 'talk', 'Chasing a director', 'A director walks past. You follow and ask about your file.', front('talk', ['reply', 'haggle'], { hold: { R: 'file' } })),
		beat('gone', 2, 'chase', 'idle', 'Chasing a director', undefined, leaves),
		beat('sit', 12, 'chair', 'sit', 'Waiting', 'You sit and wait.', { hold: { R: 'file' } }),
		beat('call', 6, 'lobby', 'phone', 'On the phone', 'You call to ask if Oga is on seat.', { hold: { R: 'phone' }, hosts: ['reply'] }),
		beat('stamp', 3, 'counter', 'cheer', 'Progress', 'A clerk stamps your file. Progress.', { every: 3 })
	],
	close: [closing('chair', 'sit', 'Still waiting', 'Close of work. You will come back on Monday.', { hold: { R: 'file' } })],
	hold: holdBeat('chase', 'director'),
	cast: { customers: 1, coworker: clerk, regulars: ['honourable'] },
	events: ['nepa', 'jumuah'],
	lines: 'contract',
	levels: {
		// L1 Follow-up boy: you carry the consultant's files
		1: {
			cycle: [
				beat('wait', 10, 'lobby', 'carry', 'Holding the files', 'You hold the consultant’s files in the lobby.', { hold: { R: 'files' }, hosts: ['first'] }),
				beat('chase', 6, 'chase', 'talk', 'Chasing a director', 'A director walks past. You ask about your Oga’s file.', front('talk', ['reply', 'haggle'])),
				beat('gone', 2, 'chase', 'idle', 'Chasing a director', undefined, leaves),
				beat('sit', 12, 'chair', 'sit', 'Waiting', 'You sit and wait.', { hold: { R: 'files' } })
			]
		},
		// L4 Big contractor: people come to you at the table
		4: {
			stations: { ...stations, clerk: P(2.8, -2.65, S), front: P(2.6, 1.4, N) },
			cycle: [
				beat('table', [10, 12], 'table', 'sitType', 'At the table', 'You go through a bid at the table.', { hosts: ['haggle', 'first'] }),
				beat('visitor', 6, 'tableside', 'talk', 'A supplier comes over', 'A supplier comes to your table to talk about a job.', front('talk', ['reply', 'haggle'])),
				beat('call', 6, 'table', 'phone', 'On the phone', 'You phone to ask if the file has moved.', { ...leaves, hold: { R: 'phone' } })
			],
			hold: holdBeat('tableside', 'visitor')
		},
		// L5 Chairman of a company that supplies: the table and the phone; a follow-up boy chases for you
		5: {
			stations: { ...stations, clerk: P(2.8, -2.65, S), front: P(2.6, 1.4, N) },
			clothes: { top: 'agbada', fabric: 'asooke' },
			cycle: [
				beat('phone', [10, 12], 'table', 'phone', 'On the phone', 'You take calls at the table. Your follow-up boy does the chasing.', { hold: { R: 'phone' }, hosts: ['reply', 'first'] }),
				beat('visitor', 6, 'tableside', 'talk', 'A visitor at your table', 'A follow-up boy reports that the file has moved.', front('talk', ['reply', 'haggle'])),
				beat('leave', 2, 'tableside', 'idle', 'At the table', undefined, leaves)
			],
			hold: holdBeat('tableside', 'visitor')
		}
	},
	zone: ['lobby', 'chase', 'front', 'chair']
};

export const ROUTINES: Record<string, Routine> = { abjContract: contract };
