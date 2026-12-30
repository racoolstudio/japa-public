/**
 * The lifeguard at Elegushi Beach (`lifeguard`, yard / beach; WORK-SPEC §2.16.12). Your post is the umbrella at kiosk 0
 * (east end of the stall); the surf runs along z −2.5 (the sea beyond is not walkable); the chairs and umbrellas for
 * rent are at kiosk 1's stall. Beach-goers play at the waterline; you walk it, call swimmers back from the current, set
 * up chairs and take photos.
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, front, hm, holdBeat, leaves, N, P, S, SL, W } from './_common.ts';

const beach = {
	/** beside kiosk 0's stool, clear of the beach umbrella's canopy (it hid your head from the default view) */
	post: P(2.2, 1.9, S),
	front: P(2.95, 2.2, W),
	q1: P(3.6, 2.6, W),
	q2: P(4.0, 3.3, W),
	in: SL('door', 0),
	/** where a swimmer plays in the surf */
	swim: P(1.6, -2.5, S),
	wl1: P(-2.5, -2.3, W),
	wl2: P(0.6, -2.3, N),
	stall: P(-1.55, 1.15, S),
	/** under an umbrella with a cold drink (L5) */
	shade: SL('table', 0)
};

const lifeguard: RoutineData = {
	key: 'lifeguard',
	stations: beach,
	open: [arrive('post', 'Opening the beach', 'You check the flags and take your post under the umbrella.', 'idle')],
	cycle: [
		beat('watch', 10, 'post', 'idle', 'Watching the sea', 'You watch the swimmers.', { who: 'customer', them: { at: 'swim', clip: 'cheer' }, hosts: ['first', 'spot'] }),
		beat('walk', 12, 'wl1', 'idle', 'Walking the beach', 'You walk along the waterline.', { who: 'customer', them: { at: 'swim', clip: 'cheer' } }),
		beat('warn', 4, 'wl2', 'wave', 'Calling swimmers back', 'You wave swimmers back from the deep water.', { who: 'customer', them: { at: 'swim', clip: 'idle' }, hosts: ['reply', 'steps'] }),
		beat('chairs', 6, 'stall', 'carry', 'Setting up chairs', 'You set up chairs and an umbrella for guests.', { ...leaves, hold: { R: 'carton' } }),
		beat('photo', 4, 'post', 'idle', 'Taking a photo', 'Two guests ask you to take their photo.', front('cheer', ['reply'], { every: 3, hold: { R: 'phone' } })),
		beat('gone', 2, 'post', 'idle', 'Watching the sea', undefined, { ...leaves, every: 3 })
	],
	close: [closing('stall', 'carry', 'Packing the chairs', 'You stack the chairs and close the beach.', { hold: { R: 'carton' } })],
	hold: holdBeat('post', 'beach-goer'),
	cast: { customers: 2, regulars: ['chioma', 'coachB', 'nkechi'] },
	events: ['rush', 'rain'],
	rush: [{ days: [0, 6], from: hm(12), to: hm(18) }],
	lines: 'lifeguard',
	levels: {
		// L1 Beach boy: chairs, umbrellas, photos and the money
		1: {
			cycle: [
				beat('chairs', 6, 'stall', 'carry', 'Setting up chairs', 'You set up chairs and an umbrella for guests.', { hold: { R: 'carton' }, hosts: ['first'] }),
				beat('money', 4, 'post', 'handOver', 'Collecting chair money', 'A guest pays for a chair.', front('talk', ['reply', 'spot'], { hold: { R: 'cash' } })),
				beat('photo', 4, 'post', 'idle', 'Taking a photo', 'Two guests ask you to take their photo.', front('cheer', ['reply'], { hold: { R: 'phone' } })),
				beat('watch', 10, 'post', 'idle', 'Watching the sea', 'You watch the swimmers.', { ...leaves, hosts: ['first', 'spot'] })
			]
		},
		// L4 Beach manager: walk the stalls
		4: {
			cycle: [
				beat('watch', 10, 'post', 'idle', 'Watching the sea', 'You watch the swimmers.', { who: 'customer', them: { at: 'swim', clip: 'cheer' }, hosts: ['first', 'spot'] }),
				beat('stalls', 10, 'stall', 'talk', 'Walking the stalls', 'You walk the stalls and check on the chair boys.', { hosts: ['steps', 'reply'] }),
				beat('warn', 4, 'wl2', 'wave', 'Calling swimmers back', 'You wave swimmers back from the deep water.', { ...leaves, hosts: ['reply', 'steps'] })
			]
		},
		// L5 The beach owner's friend: a cold drink under an umbrella, waving at guests
		5: {
			cycle: [
				beat('relax', [12, 16], 'shade', 'sitEat', 'Under the umbrella', 'You sit under an umbrella with a cold drink and wave at guests.', { hold: { R: 'cup' }, hosts: ['first', 'spot'] }),
				beat('guest', 6, 'shade', 'sitEat', 'A guest stops by', 'A regular stops by your table to greet you.', front('talk', ['reply', 'steps'])),
				beat('gone', 2, 'shade', 'sitEat', 'Under the umbrella', undefined, leaves)
			],
			stations: { ...beach, front: P(4.0, 2.6, W) },
			hold: holdBeat('shade', 'guest', 'sitEat')
		}
	},
	zone: ['post', 'front', 'wl2']
};

export const ROUTINES: Record<string, Routine> = { lifeguard };
