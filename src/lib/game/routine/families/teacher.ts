/**
 * The lecturer at UNILAG (`teacher`, classroom / lecture; WORK-SPEC §2.16.10). The lectern at the front (0, −2.0), the
 * chalkboard behind it, six desks where students sit and type, the clerk's desk by the east wall (3.7, −2.5), the door
 * (3.8, 3.4). A student stands at the front row to ask; a late one comes in from the door.
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, hm, holdBeat, leaves, N, P, S, SL, W } from './_common.ts';

const room = {
	lectern: P(0, -2.0, S),
	board: P(-1.6, -2.6, N),
	front: P(0.6, -1.05, N),
	q1: SL('desk', 4),
	q2: SL('desk', 5),
	in: SL('door', 0),
	late: SL('desk', 3),
	/** the clerk's desk chair, facing the desk */
	mark: P(3.7, -3.0, S, { seat: 0.45 }),
	/** walking the rows (L1) */
	rows: P(1.3, 0.3, W),
	/** the small group at the side table (L2) */
	group: P(-3.0, 2.0, W),
	tableSeat: SL('table', 0)
};

const teacher: RoutineData = {
	key: 'teacher',
	stations: room,
	open: [arrive('lectern', 'Starting the lecture', 'You set your notes on the lectern and greet the class.', 'talk')],
	cycle: [
		beat('lecture', 15, 'lectern', 'khutbah', 'Lecturing', 'You lecture from the front.', { hosts: ['crowd', 'reply'] }),
		beat('board', 8, 'board', 'board', 'Writing on the board', 'You write on the chalkboard.', { hosts: ['spot'] }),
		beat('question', 6, 'lectern', 'talk', 'Answering a question', 'A student asks a question and you answer.', front('idle', ['reply', 'first'])),
		beat('sit', 2, 'lectern', 'idle', 'Answering a question', undefined, leaves),
		beat('late', 5, 'lectern', 'idle', 'A late student', 'A student comes in late.', { every: 3, who: 'customer', them: { at: 'late', clip: 'sitType' }, hosts: ['first'] }),
		beat('mark', 10, 'mark', 'sitType', 'Marking scripts', 'You mark scripts at the desk.', { every: 3, hosts: ['spot'] })
	],
	close: [closing('lectern', 'talk', 'Giving the assignment', 'You give the assignment. It will come out in the exam.')],
	hold: holdBeat('lectern', 'student'),
	cast: { customers: 2 },
	events: ['nepa'],
	rush: [{ from: hm(8), to: hm(10) }],
	lines: 'teacher',
	levels: {
		// L1 Teaching assistant: attendance down the rows, handouts
		1: {
			cast: { customers: 2, coworker: { look: { top: 'blazer', topColor: '#1d2433' }, at: 'lectern', clip: 'khutbah' } },
			cycle: [
				beat('attendance', [10, 12], 'rows', 'write', 'Taking attendance', 'You walk the rows and take attendance.', { hold: { L: 'clipboard' }, hosts: ['spot', 'first'] }),
				beat('handouts', 6, 'rows', 'handOver', 'Handing out handouts', 'You hand out the handouts.', { hold: { R: 'files' } }),
				beat('question', 6, 'rows', 'talk', 'Answering a question', 'A student asks you a question after class.', front('idle', ['reply'])),
				beat('sit', 2, 'rows', 'idle', 'Answering a question', undefined, leaves)
			],
			hold: holdBeat('rows', 'student')
		},
		// L2 Tutor: a small group at the side table
		2: {
			cycle: [
				beat('group', [12, 15], 'group', 'talk', 'Tutoring a small group', 'You go through a problem with a small group at the side table.', { hosts: ['reply', 'spot'] }),
				beat('lecture', 12, 'lectern', 'khutbah', 'Lecturing', 'You lecture from the front.', { hosts: ['crowd', 'reply'] }),
				beat('question', 6, 'lectern', 'talk', 'Answering a question', 'A student asks a question and you answer.', front('idle', ['reply', 'first'])),
				beat('sit', 2, 'lectern', 'idle', 'Answering a question', undefined, leaves)
			]
		},
		// L5 Professor: at the clerk's desk while a TA lectures
		5: {
			cast: { customers: 2, coworker: { look: { top: 'tee', topColor: '#0f766e' }, at: 'lectern', clip: 'khutbah' } },
			cycle: [
				beat('mark', [12, 16], 'mark', 'sitType', 'Reviewing a thesis', 'You read a student’s thesis at the desk while your TA lectures.', { hosts: ['spot', 'crowd'] }),
				beat('question', 6, 'mark', 'sitType', 'A student comes to you', 'A student comes to your desk with a question.', front('idle', ['reply', 'first'])),
				beat('sit', 2, 'mark', 'sitType', 'Reviewing a thesis', undefined, leaves)
			],
			stations: { ...room, front: P(3.0, -2.0, E) },
			hold: holdBeat('mark', 'student', 'sitType')
		}
	},
	zone: ['lectern', 'front', 'board']
};

export const ROUTINES: Record<string, Routine> = { teacher };
