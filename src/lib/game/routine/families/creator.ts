/**
 * The creator at home (`creator`, the room: RoomStage; WORK-SPEC §2.16.16). The room is yours, so its stations are not
 * venue points: RoomStage (R1) resolves `ring` to your ring light (or the spot you stand on today when you have none),
 * `seat` to your bed, sofa or chair, and the rest are offsets from `ring` in its own frame (x to its right, z towards
 * the camera it faces). The phone on a tripod stands in front of you. Nobody comes in (a friend at level 4).
 * When the server's viral roll is set (`shift.hot`), every `post` beat shows the phone buzzing and the sparkle with
 * "The comments are mad!": it shows the server's outcome and adds no reward.
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, holdBeat } from './_common.ts';

const room = {
	ring: { at: [0, 0] as [number, number] },
	/** the tripod in front of you */
	tripod: { from: 'ring', off: [0, 1.0] as [number, number] },
	/** a step to the side for the other character in the skit (you turn 90°) */
	other: { from: 'ring', off: [0.6, 0.2] as [number, number], yaw: Math.PI / 2 },
	seat: { at: [0, 0] as [number, number] },
	/** a friend for a two-person skit (L4), beside you */
	front: { from: 'ring', off: [-0.7, 0.2] as [number, number], yaw: -Math.PI / 2 },
	q1: { from: 'ring', off: [-1.2, 0.8] as [number, number] },
	q2: { from: 'ring', off: [-1.6, 1.4] as [number, number] },
	in: { from: 'ring', off: [-1.8, 2.0] as [number, number] }
};

const creator: RoutineData = {
	key: 'creator',
	stations: room,
	dress: [{ kind: 'prop', name: 'tripodPhone', at: 'tripod' }],
	open: [arrive('ring', 'Setting up the shot', 'You switch on the light and set the phone on its tripod.', 'handOver', { hold: { R: 'phone' } })],
	cycle: [
		beat('setup', 4, 'ring', 'handOver', 'Setting up', 'You set the phone on the tripod and frame the shot.', { hold: { R: 'phone' }, hosts: ['steps'] }),
		beat('record', 12, 'ring', 'talk', 'Recording', 'You record the skit.', { hosts: ['crowd'] }),
		beat('other', 8, 'other', 'talk', 'Playing the other role', 'You turn and play the other character.', { hosts: ['crowd', 'steps'] }),
		beat('review', 8, 'seat', 'sit', 'Watching it back', 'You sit and watch the take back.', { hold: { R: 'phone' }, hosts: ['reply', 'spot'] }),
		beat('post', 6, 'seat', 'sit', 'Posting', 'You post the video.', { hold: { R: 'phone' }, hosts: ['reply'] })
	],
	close: [closing('seat', 'sit', 'Reading the comments', 'You read the comments and switch off the light.', { hold: { R: 'phone' } })],
	hold: holdBeat('ring', 'follower'),
	cast: { customers: 0 },
	events: ['nepa'],
	lines: 'creator',
	levels: {
		// L4: a friend comes over for a two-person skit
		4: {
			cast: { customers: 1 },
			cycle: [
				beat('setup', 4, 'ring', 'handOver', 'Setting up', 'You set the phone on the tripod and frame the shot.', { hold: { R: 'phone' }, hosts: ['steps'] }),
				beat('record', 12, 'ring', 'talk', 'Recording with a friend', 'You and your friend record a two-person skit.', { who: 'customer', them: { at: 'front', clip: 'talk' }, needsFront: true, hosts: ['crowd', 'reply'] }),
				beat('review', 8, 'seat', 'sit', 'Watching it back', 'You watch the take back together.', { who: 'customer', them: { at: 'front', clip: 'idle' }, hold: { R: 'phone' }, hosts: ['spot', 'reply'] }),
				beat('post', 6, 'seat', 'sit', 'Posting', 'You post the video.', { who: 'customer', them: { at: 'in', clip: 'walk' }, hold: { R: 'phone' } })
			]
		}
	},
	zone: ['ring', 'tripod', 'seat']
};

export const ROUTINES: Record<string, Routine> = { creator };
