/**
 * The Bonny jetty (`phFerry`, yard / jetty; WORK-SPEC §2.16.14). Tickets at the stall (kiosk 0), bags loaded into the
 * boat, life jackets for every passenger, and the boat sailing out along the lagoon and back with new passengers (the
 * venue's `mover:boat`, one transform). Passengers come and go by boat: they step off at the jetty's edge (`in`), buy
 * a ticket, put on a jacket and board there.
 *
 * Frame (14 × 10, open air): the water along the back (z < −2.8); the boat at (0.8, −4.1); the jetty's edge z −2.5;
 * the ticket stall at kiosk 0 ((2.0, 0.5), you at its east end); the bench (0.2, 3.2).
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, front, hm, holdBeat, leaves, N, P, S, SL, W } from './_common.ts';

const jetty = {
	/** the jetty's edge, by the boat, facing along it */
	jetty: P(2.6, -2.45, W),
	/** at the ticket stall */
	stall: P(3.05, 0.75, S),
	front: P(3.05, 1.55, N),
	q1: P(3.5, 2.3, N),
	q2: P(3.9, 3.0, N),
	/** where passengers step on and off the boat */
	in: P(1.4, -2.45, S),
	board: P(1.9, -2.2, W),
	bench: SL('bench', 0),
	benchside: P(1.0, 3.6, W)
};

const ferry: RoutineData = {
	key: 'phFerry',
	stations: jetty,
	open: [arrive('jetty', 'Checking the boat', 'You check the boat and the life jackets at the jetty.', 'browse')],
	cycle: [
		beat('call', 5, 'jetty', 'wave', 'Calling passengers', 'You call for passengers.', { hosts: ['first'] }),
		beat('tickets', 4, 'stall', 'handOver', 'Selling tickets', 'You sell a ticket.', front('talk', ['change'], { hold: { R: 'ticket' } })),
		beat('load', 6, 'board', 'carry', 'Loading bags', 'You load bags into the boat.', { who: 'customer', them: { at: 'board', clip: 'idle' }, hold: { R: 'carton' }, hosts: ['steps'] }),
		beat('jackets', 4, 'board', 'handOver', 'Life jackets', 'You hand out life jackets.', { who: 'customer', them: { at: 'board', clip: 'idle' }, hosts: ['first', 'steps'] }),
		beat('sail', [30, 40], 'jetty', 'idle', 'The boat leaves', 'The boat leaves for Bonny and another comes in.', { ...leaves, hosts: ['route', 'fix'] })
	],
	close: [closing('stall', 'count', 'Counting the fares', 'You count the day’s fares and tie up the boat.', { hold: { R: 'cash' } })],
	hold: holdBeat('stall', 'passenger'),
	cast: { customers: 2, regulars: ['dede'] },
	events: ['rain', 'rush'],
	rush: [{ from: hm(6, 30), to: hm(9) }, { from: hm(16), to: hm(18, 30) }],
	lines: 'ferry',
	levels: {
		// L1 Deck boy: loading
		1: {
			cycle: [
				beat('load', 6, 'board', 'carry', 'Loading bags', 'You load bags and crayfish sacks into the boat.', { hold: { R: 'carton' }, hosts: ['steps'] }),
				beat('tickets', 4, 'board', 'idle', 'Passengers arrive', 'Passengers buy tickets at the stall.', front('talk', ['change', 'first'])),
				beat('jackets', 4, 'board', 'handOver', 'Life jackets', 'You hand out life jackets.', { who: 'customer', them: { at: 'board', clip: 'idle' }, hosts: ['first', 'steps'] }),
				beat('sail', [30, 40], 'jetty', 'idle', 'The boat leaves', 'The boat leaves for Bonny and another comes in.', leaves)
			]
		},
		// L5 Jetty chairman: you sit on the bench and collect the day's dues
		5: {
			stations: { ...jetty, front: P(1.0, 3.6, W) },
			cycle: [
				beat('watch', [10, 14], 'bench', 'sit', 'Watching the jetty', 'You sit on the bench and watch the boats.', { hosts: ['first', 'route'] }),
				beat('dues', 6, 'bench', 'count', 'Collecting the dues', 'A boat driver brings the day’s dues and you count them.', front('talk', ['change', 'fix'], { hold: { R: 'cash' } })),
				beat('leave', 3, 'bench', 'sit', 'Watching the jetty', undefined, { ...leaves, hosts: ['steps'] })
			],
			hold: holdBeat('bench', 'boat driver', 'sit')
		}
	},
	zone: ['jetty', 'stall', 'front', 'board']
};

export const ROUTINES: Record<string, Routine> = { phFerry: ferry };
