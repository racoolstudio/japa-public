/**
 * Carers (WORK-SPEC §2.16.13): the London care home's night shift (`london:care`, Fennimore House, counter / care), the
 * Toronto personal support worker (`toronto:psw`, the hospital) and the Houston nursing assistant (`houston:cna`, Buffalo
 * Crest Medical Center), both in the counter / hospital hall. Same hall frame as nurses.ts.
 *
 * The care home is a night shift by name, so its view is night whatever the clock says (`night`). One resident sleeps in
 * the bed all night (the cast's co-worker slot holds that still figure); the one who cannot sleep sits on the bench under
 * the call bell, has her tea, and you walk her to the bathroom (the door) and back.
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, front, hm, holdBeat, leaves, P, S, SL, W } from './_common.ts';
import { HALL } from './nurses.ts';

const sleeper = { look: { top: 'buba', topColor: '#cbd5e1', hairColor: '#9ca3af' }, at: 'bed', clip: 'sleep' as const };

const care: RoutineData = {
	key: 'london:care',
	night: true,
	stations: {
		...HALL,
		/** the bench where the resident who cannot sleep sits, under the call bell */
		front: SL('bench', 0),
		q1: SL('bench', 1),
		q2: P(-1.2, 2.7, W),
		benchside: P(-1.9, 1.0, W),
		tea: P(-1.3, -2.0, S),
		door: P(3.4, 2.3, S),
		in: SL('door', 0)
	},
	dress: [{ kind: 'helper', name: 'callBell', at: [-4.95, 1.5] }, { kind: 'helper', name: 'medShelf', at: [2.4, -3.2] }],
	open: [arrive('notes', 'Taking the handover', 'You take the handover from the evening staff.', 'sitType')],
	cycle: [
		beat('round', 10, 'bedside', 'idle', 'Night round', 'You do a round with a torch.', { hold: { R: 'torch' } }),
		beat('check', 6, 'bedside', 'tend', 'Checking a resident', 'You check on a sleeping resident.', { hosts: ['steps'] }),
		beat('tea', 6, 'tea', 'cook', 'Making tea', 'A resident rings for tea. You make it.', front('sit', ['first'], { hold: { R: 'cup' } })),
		beat('bell', 6, 'benchside', 'handOver', 'Answering the bell', 'You bring the tea to the resident on the bench.', front('sit', ['first', 'reply'], { hold: { R: 'cup' } })),
		beat('notes', 8, 'notes', 'sitType', 'Writing notes', "You write up the night's notes.", front('sit')),
		beat('escort', 12, 'door', 'idle', 'Helping a resident', 'You walk a resident to the bathroom and back.', { ...leaves, hosts: ['steps'] })
	],
	close: [closing('notes', 'talk', 'Handing over', 'You hand over to the day staff.')],
	hold: holdBeat('benchside', 'resident'),
	cast: { customers: 1, coworker: sleeper, regulars: ['shola'] },
	events: ['winter', 'inspect'],
	lines: 'carers',
	zone: ['bedside', 'front', 'notes', 'tea']
};

const psw: RoutineData = {
	key: 'toronto:psw',
	stations: { ...HALL, front: SL('bed', 0), q1: SL('bench', 0), q2: SL('bench', 1), tray: P(-1.3, -2.0, S) },
	dress: [{ kind: 'helper', name: 'medShelf', at: [2.4, -3.2] }],
	open: [arrive('notes', 'Reading the care plan', 'You read the care plans for your patients.', 'sitType')],
	cycle: [
		beat('help', [8, 10], 'bedside', 'idle', 'Helping a patient to bed', 'You walk beside a patient from the bench to the bed.', { who: 'customer', them: { at: 'front', clip: 'sleep' }, hosts: ['first'] }),
		beat('tray', 6, 'tray', 'carry', 'Fetching a meal tray', 'You fetch a meal tray.', { who: 'customer', them: { at: 'front', clip: 'sit' }, hold: { R: 'tray' } }),
		beat('meal', 4, 'bedside', 'handOver', 'Serving a meal', 'You set the meal tray in front of the patient.', { who: 'customer', them: { at: 'front', clip: 'sit' }, hold: { R: 'tray' }, hosts: ['steps'] }),
		beat('turn', 6, 'bedside', 'tend', 'Repositioning a patient', 'You help the patient turn and fix the pillows.', { who: 'customer', them: { at: 'front', clip: 'sleep' }, hosts: ['steps'] }),
		beat('chat', 6, 'bedside', 'talk', 'A chat', 'The patient wants a chat. You listen.', { who: 'customer', them: { at: 'front', clip: 'sit' }, hosts: ['reply'] }),
		beat('notes', 8, 'notes', 'sitType', 'Writing notes', 'You write up your notes.', leaves)
	],
	close: [closing('notes', 'sitType', 'Handing over', 'You hand over to the next shift.')],
	hold: beat('hold', [4, 6], 'bedside', 'talk', 'Serving a patient', 'You turn to the patient in the bed.', front('sit')),
	cast: { customers: 2 },
	events: ['winter', 'rush'],
	rush: [{ from: hm(8), to: hm(11) }],
	lines: 'carers',
	zone: ['bedside', 'bed', 'notes', 'tray']
};

const cna: RoutineData = {
	key: 'houston:cna',
	stations: { ...HALL, ice: P(-1.3, -2.0, S) },
	dress: [{ kind: 'helper', name: 'medShelf', at: [2.4, -3.2] }],
	open: [arrive('notes', 'Reading the board', 'You read the patient board for your rooms.', 'sitType')],
	cycle: [
		beat('greet', 6, 'triage', 'talk', 'Greeting a patient', 'A patient comes to the window. You greet them.', front('talk', ['first', 'reply'])),
		beat('bed', 6, 'bedside', 'idle', 'To the bed', 'You walk the patient to the bed.', { who: 'customer', them: { at: 'bed', clip: 'sleep' } }),
		beat('vitals', 8, 'bedside', 'tend', 'Taking vitals', "You take the patient's blood pressure and temperature.", { who: 'customer', them: { at: 'bed', clip: 'sleep' }, hosts: ['steps'] }),
		beat('ice', 6, 'ice', 'carry', 'Fetching ice water', 'You fetch a cup of ice water.', { who: 'customer', them: { at: 'bed', clip: 'sit' }, hold: { R: 'cup' } }),
		beat('water', 4, 'bedside', 'handOver', 'Bringing ice water', 'You hand the patient the ice water.', { who: 'customer', them: { at: 'bed', clip: 'sit' }, hold: { R: 'cup' }, hosts: ['reply', 'first'] }),
		beat('notes', 8, 'notes', 'sitType', 'Writing notes', 'You chart what you did.', leaves)
	],
	close: [closing('notes', 'sitType', 'Handing over', 'You hand over to the next shift.')],
	hold: holdBeat('triage', 'patient'),
	cast: { customers: 2, regulars: ['uche'] },
	events: ['rush'],
	rush: [{ from: hm(8), to: hm(11) }],
	lines: 'carers',
	zone: ['triage', 'front', 'bed', 'notes']
};

export const ROUTINES: Record<string, Routine> = { 'london:care': care, 'toronto:psw': psw, 'houston:cna': cna };
