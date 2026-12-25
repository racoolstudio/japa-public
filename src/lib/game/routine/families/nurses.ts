/**
 * Nurses (WORK-SPEC §2.16.13): `nurse` (General Hospital), `abjNurse` (Teaching Hospital), `phNurse` (UPTH) and the
 * nurses abroad (London: South London General; Toronto: the hospital; Houston: Buffalo Crest Medical Center), all in the
 * counter / hospital hall.
 *
 * Hall frame (10 × 7): the counter with three glass windows runs along z −1.2 (staff behind it, z < −1.6); window 1 is at
 * x 0; the benches are at x −2.6 (z 1.5 and 2.7); the bed lies along x at (3.95, 1.7), you stand at its west side; the
 * staff desk is in the north-west corner; the door (3.8, 2.9). You tend the bed from its open south side. A patient comes to the window, you walk them to the bed,
 * check them, give the medicine, and write the notes while they rest; then they go and the next one comes.
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, front, hm, holdBeat, leaves, N, P, S, SL, W } from './_common.ts';
import type { EventKey } from '../../tasks.ts';

export const HALL = {
	triage: P(0, -1.9, S),
	front: P(0, -0.45, N),
	q1: P(0.8, 0.35, N),
	q2: P(1.6, 0.8, N),
	in: SL('door', 0),
	bed: SL('bed', 0),
	/** on the bed's open south side, facing it (west of the bed the privacy curtain hid you from the default view) */
	bedside: P(3.7, 2.6, N),
	/** the medicine shelf on the back wall, behind the counter */
	shelf: P(2.4, -2.55, N),
	notes: SL('desk', 0),
	/** the far end of the hall, where Matron walks through */
	walk: P(-1.2, 0.9, W)
};
/** the medicine shelf (§9.3, P0); the NEPA generator is R1's group */
const DRESS_NG: RoutineData['dress'] = [{ kind: 'helper', name: 'medShelf', at: [2.4, -3.2] }];
const DRESS_ABROAD = DRESS_NG;

const base: Beat[] = [
	beat('triage', 6, 'triage', 'write', 'Triage', 'A patient comes to the window. You take their details.', front('talk', ['first', 'reply'], { hold: { L: 'clipboard' } })),
	beat('bed', 6, 'bedside', 'idle', 'To the bed', 'You help a patient to the bed.', { who: 'customer', them: { at: 'bed', clip: 'sleep' } }),
	beat('vitals', 8, 'bedside', 'tend', 'Checking vitals', "You check the patient's blood pressure and temperature.", { who: 'customer', them: { at: 'bed', clip: 'sleep' }, hosts: ['steps'] }),
	beat('fetch', 3, 'shelf', 'browse', 'Getting the medicine', 'You take the medicine from the shelf.', { who: 'customer', them: { at: 'bed', clip: 'sleep' }, hold: { R: 'cup' } }),
	beat('meds', 4, 'bedside', 'handOver', 'Giving medicine', 'You give the patient their medicine.', { who: 'customer', them: { at: 'bed', clip: 'sit' }, hold: { R: 'cup' }, hosts: ['spot', 'steps'] }),
	beat('notes', 8, 'notes', 'sitType', 'Writing notes', 'You write up the notes.', { who: 'customer', them: { at: 'bed', clip: 'sleep' }, hosts: ['spot'] }),
	beat('leave', 2, 'notes', 'sitType', 'Writing notes', undefined, leaves)
];
const staffNurse = { look: { top: 'polo', topColor: '#f8fafc', bottom: 'trousers', bottomColor: '#f8fafc' }, at: 'triage', clip: 'talk' as const };

function nurse(key: string, regulars: string[], ng: boolean, events: EventKey[]): RoutineData {
	return {
		key,
		stations: HALL,
		dress: ng ? DRESS_NG : DRESS_ABROAD,
		open: [arrive('triage', 'Starting the shift', 'You take over the ward and read the handover notes.', 'write', { hold: { L: 'clipboard' } })],
		cycle: base,
		close: [closing('notes', 'sitType', 'Handing over', 'You hand over to the next shift.')],
		hold: holdBeat('triage', 'patient'),
		cast: { customers: 2, ...(regulars.length ? { regulars } : {}) },
		events,
		rush: [{ from: hm(8), to: hm(11) }],
		lines: 'nurses',
		levels: ng
			? {
					// L1 Student nurse: you follow the staff nurse and carry trays
					1: {
						cast: { customers: 2, coworker: staffNurse, ...(regulars.length ? { regulars } : {}) },
						cycle: [
							beat('triage', 6, 'walk', 'idle', 'Watching triage', 'A patient comes to the window. The staff nurse takes their details.', front('talk', ['first', 'reply'])),
							beat('bed', 6, 'bedside', 'idle', 'To the bed', 'You help the patient to the bed.', { who: 'customer', them: { at: 'bed', clip: 'sleep' } }),
							beat('tray', [6, 8], 'bedside', 'carry', 'Carrying a tray', 'You carry the dressing tray to the bed.', { who: 'customer', them: { at: 'bed', clip: 'sleep' }, hold: { R: 'tray' }, hosts: ['steps'] }),
							beat('vitals', 8, 'bedside', 'tend', 'Checking vitals', 'You check the temperature while the staff nurse watches.', { who: 'customer', them: { at: 'bed', clip: 'sleep' }, hosts: ['steps', 'reply'] }),
							beat('leave', 2, 'bedside', 'idle', 'To the bed', undefined, leaves)
						],
						hold: holdBeat('bedside', 'patient')
					},
					// L4 Charge nurse: you assign the others and check the charts
					4: {
						cast: { customers: 2, coworker: staffNurse, ...(regulars.length ? { regulars } : {}) },
						cycle: [
							beat('assign', [6, 8], 'triage', 'talk', 'Assigning the ward', 'You tell the staff nurse which patients to see first.', front('talk', ['first', 'reply'])),
							beat('chart', [8, 10], 'bedside', 'write', 'Checking a chart', "You check a patient's chart at the bed.", { who: 'customer', them: { at: 'bed', clip: 'sleep' }, hold: { L: 'clipboard' }, hosts: ['spot', 'steps'] }),
							beat('notes', 8, 'notes', 'sitType', 'Writing notes', 'You write up the notes.', { who: 'customer', them: { at: 'bed', clip: 'sleep' } }),
							beat('leave', 2, 'notes', 'sitType', 'Writing notes', undefined, leaves)
						]
					},
					// L5 Matron: you walk through and everyone straightens up
					5: {
						cast: { customers: 2, coworker: staffNurse, ...(regulars.length ? { regulars } : {}) },
						cycle: [
							beat('round', [8, 10], 'walk', 'idle', 'Walking the ward', 'You walk through the ward. Everyone straightens up.', { hosts: ['first'] }),
							beat('check', [6, 8], 'bedside', 'talk', 'Checking on a patient', 'You stop at the bed and ask how the patient is.', { who: 'customer', them: { at: 'bed', clip: 'sleep' }, hosts: ['reply', 'steps'] }),
							beat('chart', [6, 8], 'bedside', 'write', 'Signing a chart', 'You read the chart and sign it.', { who: 'customer', them: { at: 'bed', clip: 'sleep' }, hold: { L: 'clipboard' }, hosts: ['spot'] }),
							beat('leave', 2, 'notes', 'sitType', 'At the desk', undefined, leaves)
						],
						hold: holdBeat('bedside', 'patient')
					}
				}
			: undefined,
		zone: ['triage', 'front', 'bed', 'notes']
	};
}

export const ROUTINES: Record<string, Routine> = {
	nurse: nurse('nurse', [], true, ['rush', 'nepa']),
	abjNurse: nurse('abjNurse', ['drIsa'], true, ['rush', 'nepa']),
	phNurse: nurse('phNurse', [], true, ['rush', 'nepa']),
	'london:nurse': nurse('london:nurse', ['shola'], false, ['rush', 'winter']),
	'toronto:nurse': nurse('toronto:nurse', [], false, ['rush', 'winter']),
	'houston:nurse': nurse('houston:nurse', ['uche'], false, ['rush'])
};
