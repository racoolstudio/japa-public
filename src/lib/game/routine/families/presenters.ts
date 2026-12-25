/**
 * The studio (WORK-SPEC §2.16.9): Radio house (`presenter`) and Aso Radio (`abjPresenter`), office / studio.
 * Desk 0 is the mic (its stand is on the desk); a guest sits at desk 1; the producer stands at the door; the ON AIR light
 * (`mover:onair`) is off during the music break (beat `music`).
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, front, hm, holdBeat, leaves, N, P, SL } from './_common.ts';

const studio = {
	mic: SL('desk', 0),
	micside: P(-2.25, -0.85, N),
	front: SL('desk', 1),
	q1: P(1.2, 0.4, -Math.PI / 2),
	q2: P(1.9, 0.9, -Math.PI / 2),
	in: SL('door', 0),
	producer: P(3.0, 2.2, N),
	/** desk 2, where the intern sorts the playlist (L1) */
	playlist: SL('desk', 2),
	counter: SL('counter', 0)
};
const producer = { look: { top: 'hoodie', topColor: '#1d2433' }, at: 'producer', clip: 'idle' as const };

const base: Beat[] = [
	beat('air', 12, 'mic', 'sitType', 'On air', 'You are on air, talking to the city.', { hosts: ['crowd', 'route', 'steps'] }),
	beat('caller', 8, 'mic', 'sitType', 'Taking a caller', 'You take a caller on air.', { hold: { R: 'phone' }, hosts: ['reply'] }),
	beat('music', 8, 'mic', 'sitEat', 'Music break', 'Music plays. You take a sip of water.', { hold: { R: 'cup' } }),
	beat('guest', 15, 'mic', 'sitType', 'A guest on the show', 'A guest joins you on the mic.', front('sit', ['reply', 'crowd'], { every: 2 })),
	beat('ads', 6, 'mic', 'sitType', 'Reading an advert', 'You read an advert.', { ...leaves, hosts: ['steps'] })
];

function presenter(key: string): RoutineData {
	return {
		key,
		stations: studio,
		open: [arrive('mic', 'Going on air', 'You sit at the mic and put on the headphones.', 'sitType')],
		cycle: base,
		close: [closing('mic', 'sitType', 'Signing off', 'You sign off and hand over to the next show.')],
		hold: beat('hold', [4, 6], 'mic', 'sitType', 'Serving a guest', 'You turn to your guest.', front('sit')),
		cast: { customers: 1, coworker: producer },
		events: ['nepa', 'rush'],
		rush: [{ from: hm(7), to: hm(9, 30) }, { from: hm(17), to: hm(19) }],
		lines: 'presenters',
		levels: {
			// L1 Intern: you bring the presenter water and sort the playlist
			1: {
				cast: { customers: 1, coworker: { look: { top: 'shirtTie', topColor: '#e5e7eb' }, at: 'mic', clip: 'sitType' } },
				cycle: [
					beat('playlist', [12, 15], 'playlist', 'sitType', 'Sorting the playlist', 'You sort the playlist at the next desk.', { hosts: ['crowd', 'steps'] }),
					beat('water', 6, 'micside', 'handOver', 'Bringing water', 'You bring the presenter a cup of water.', { hold: { R: 'cup' }, hosts: ['reply'] }),
					beat('caller', 8, 'playlist', 'sitType', 'Screening a caller', 'You screen a caller before they go on air.', { hold: { R: 'phone' }, hosts: ['reply', 'route'] }),
					beat('guest', 10, 'micside', 'idle', 'Bringing in a guest', 'You bring a guest to the mic.', front('sit', ['reply'], { every: 2 })),
					beat('leave', 2, 'playlist', 'sitType', 'Sorting the playlist', undefined, leaves)
				],
				hold: holdBeat('micside', 'guest')
			},
			// L5: the celebrity guest every cycle
			5: { cycle: [base[0], base[1], base[2], { ...base[3], every: 1, now: 'A star on the show', sr: 'A famous guest joins you on the mic.' }, base[4]] }
		},
		zone: ['mic', 'front']
	};
}

export const ROUTINES: Record<string, Routine> = { presenter: presenter('presenter'), abjPresenter: presenter('abjPresenter') };
