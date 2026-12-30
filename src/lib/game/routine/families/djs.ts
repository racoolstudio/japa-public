/**
 * DJs (WORK-SPEC §2.16.11): Club Eko (`dj`) and the Rumuola lounge (`phDj`), club template. The decks are on the raised
 * stage (0, −3.0, 0.45 m up); a clubber walks up to the booth's edge with a request; the floor's extras dance. Club
 * colour changes happen at most once a second (the drop changes the lights once, slowly).
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, front, hm, holdBeat, leaves, N, P, SL, W } from './_common.ts';

const club = {
	decks: SL('stage', 0),
	front: P(0.9, -2.3, N),
	q1: P(1.6, -1.6, N),
	q2: P(2.2, -1.0, N),
	/** inside, by the east wall: clubbers come off the floor from here */
	in: P(4.6, 0.4, W),
	floor: SL('floor', 2)
};

function dj(key: string, regulars: string[]): RoutineData {
	return {
		key,
		stations: club,
		open: [arrive('decks', 'Sound check', 'You set up the decks. "Mic test, one two."', 'talk', { hold: { R: 'mic' } })],
		cycle: [
			beat('mix', 10, 'decks', 'cook', 'Mixing', 'You mix the next track.', { hosts: ['crowd', 'steps'] }),
			beat('dance', 8, 'decks', 'dance', 'Dancing', 'You dance behind the decks.'),
			beat('hype', 4, 'decks', 'cheer', 'Hyping the crowd', 'You hype the crowd on the mic.', { hold: { R: 'mic' }, hosts: ['crowd'] }),
			beat('request', 6, 'decks', 'talk', 'A song request', 'Someone asks you to play their song.', front('talk', ['reply', 'crowd'])),
			beat('drop', 3, 'decks', 'dance', 'The drop', 'The beat drops and the crowd jumps.', leaves)
		],
		close: [closing('decks', 'talk', 'The last song', 'You play the last song and thank the crowd.', { hold: { R: 'mic' } })],
		hold: holdBeat('decks', 'clubber'),
		cast: { customers: 1, ...(regulars.length ? { regulars } : {}) },
		events: ['nepa', 'rush'],
		rush: [{ from: hm(23), to: hm(23, 59) }, { from: 0, to: hm(2) }],
		lines: 'djs',
		zone: ['decks', 'front', 'floor']
	};
}

export const ROUTINES: Record<string, Routine> = { dj: dj('dj', ['djTunde', 'precious']), phDj: dj('phDj', ['ngozi']) };
