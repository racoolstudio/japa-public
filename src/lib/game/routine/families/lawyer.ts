/**
 * The lawyer at the High Court (`lawyer`, classroom / court; WORK-SPEC §2.16.10). Counsel sit on the front bench (desk
 * slot 0); the bar is the floor before the judge's raised bench, where you stand facing north to address the court
 * (the old slot faced the camera, its back to the judge); the judge sits at the bench (the cast's co-worker); your
 * client waits on a back bench. The default camera looks in from the east so your face at the bar and the bench are
 * both in frame. Cases are called, argued and, mostly, adjourned.
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, front, leaves, N, P, S, SL, W } from './_common.ts';

const court = {
	counsel: SL('desk', 0),
	counselSide: P(-2.0, -1.1, N),
	/** the bar, facing the judge */
	bar: P(0, -2.0, N),
	/** the other side's place at the bar */
	bar2: P(0.9, -1.95, N),
	/** the judge's chair at the raised bench */
	judge: P(0, -3.3, S, { seat: 0.75 }),
	/** your client, on a back bench */
	front: SL('desk', 4),
	q1: SL('desk', 5),
	q2: SL('desk', 3),
	in: SL('door', 0),
	door: P(3.4, 2.9, W)
};
const judge = { look: { top: 'senator', topColor: '#111827', bottom: 'trousers', bottomColor: '#111827' }, at: 'judge', clip: 'sit' as const };

const lawyer: RoutineData = {
	key: 'lawyer',
	stations: court,
	open: [arrive('counsel', 'Waiting for the court to sit', 'You take your seat on the counsel’s bench and arrange your files.', 'sit', { hold: { R: 'files' } })],
	cycle: [
		beat('wait', 15, 'counsel', 'sit', 'Waiting for your case', 'You wait for your case to be called.', { hosts: ['spot', 'steps'] }),
		beat('appear', 4, 'bar', 'bow', 'Announcing appearance', 'You stand and announce your appearance.'),
		beat('argue', 12, 'bar', 'khutbah', 'Arguing', 'You argue your client’s case.', { hosts: ['reply'] }),
		beat('reply', 8, 'counsel', 'sit', 'The other side', 'The other side responds.', { who: 'customer', them: { at: 'bar2', clip: 'khutbah' }, hosts: ['spot'] }),
		beat('client', 6, 'counselSide', 'talk', 'Your client asks', 'Your client asks when the case will end.', { every: 3, who: 'customer', them: { at: 'front', clip: 'sit' }, hosts: ['reply'] }),
		beat('adjourn', 4, 'counselSide', 'carry', 'Adjourned', 'The judge adjourns the case. Again.', { ...leaves, hold: { R: 'files' } })
	],
	close: [closing('counsel', 'sit', 'The court rises', 'The court rises for the day. You pack your files.', { hold: { R: 'files' } })],
	hold: beat('hold', [4, 6], 'counselSide', 'talk', 'Serving a client', 'You turn to your client.', front('sit')),
	cast: { customers: 2, coworker: judge },
	events: ['nepa'],
	lines: 'lawyer',
	levels: {
		// L1 Pupil: you carry the senior's files and take notes
		1: {
			cycle: [
				beat('files', 6, 'counselSide', 'carry', 'Carrying the files', 'You carry your senior’s files to the bench.', { hold: { R: 'files' }, hosts: ['steps'] }),
				beat('notes', [12, 15], 'counsel', 'sit', 'Taking notes', 'You take notes while your senior argues.', { hosts: ['spot', 'reply'] }),
				beat('reply', 8, 'counsel', 'sit', 'The other side', 'The other side responds.', { who: 'customer', them: { at: 'bar2', clip: 'khutbah' } }),
				beat('adjourn', 4, 'counselSide', 'carry', 'Adjourned', 'The judge adjourns the case. Again.', { ...leaves, hold: { R: 'files' } })
			]
		},
		// L5 SAN: you walk in and the juniors stand; they carry your files
		5: {
			cycle: [
				beat('walkin', 6, 'door', 'idle', 'Walking in', 'You walk into court. The juniors stand.', { every: 4 }),
				beat('wait', 10, 'counsel', 'sit', 'Waiting for your case', 'Your case is called first.', { hosts: ['spot', 'steps'] }),
				beat('argue', 14, 'bar', 'khutbah', 'Arguing', 'You argue the case. The court listens.', { hosts: ['reply'] }),
				beat('reply', 8, 'counsel', 'sit', 'The other side', 'The other side responds.', { who: 'customer', them: { at: 'bar2', clip: 'khutbah' } })
			]
		}
	},
	zone: ['counsel', 'bar', 'judge']
};

export const ROUTINES: Record<string, Routine> = { lawyer };
