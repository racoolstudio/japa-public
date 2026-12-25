/**
 * The civil servant at the Federal Secretariat (`abjCivil`, office / corporate; WORK-SPEC §2.16.8). Files, visitors who
 * came about their file, a file carried to another desk, and the tea break at the Mai Shayi's corner by reception
 * (the Mai Shayi cooks there: the cast's co-worker, §2.17).
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, hm, holdBeat, leaves, N, P, SL } from './_common.ts';
import { OFFICE } from './tech.ts';

const stations = {
	...OFFICE,
	deskside: P(-2.25, -0.85, N),
	/** beside desk 1, where a colleague takes the file */
	colleague: P(-0.25, -0.85, N),
	/** the tea corner by reception: the Mai Shayi behind her stove; you on the bench (the plastic chairs at the table) */
	maiShayi: P(2.6, -1.15, 0),
	bench: SL('table', 0),
	meet: P(2.55, 2.35, E),
	/** where everyone stands when the Permanent Secretary walks in (L5) */
	entrance: P(3.2, 1.6, N)
};

const civil: RoutineData = {
	key: 'abjCivil',
	stations,
	dress: [
		{ kind: 'helper', name: 'fileStack', at: [-2.4, -1.75] },
		{ kind: 'helper', name: 'fileStack', at: [-2.0, -1.8], yaw: 0.4 },
		{ kind: 'piece', name: 'keroStove', at: [2.6, -0.6] },
		{ kind: 'piece', name: 'foodBox', at: [3.5, -1.05] },
		{ kind: 'piece', name: 'plasticChair', at: [2.8, 2.6], yaw: N },
	],
	open: [arrive('desk', 'Signing in', 'You sign the attendance register and sit at your desk.', 'sitType')],
	cycle: [
		beat('files', 15, 'desk', 'sitType', 'Treating files', 'You work through a stack of files.', { hosts: ['first', 'sort', 'spot'] }),
		beat('visitor', 6, 'deskside', 'talk', 'A visitor asks about a file', 'Someone asks about their file. You tell them Oga is not on seat.', front('talk', ['reply', 'first'])),
		beat('move', 6, 'colleague', 'handOver', 'Moving a file', 'You carry a file to another desk.', { ...leaves, hold: { R: 'file' }, hosts: ['sort'] }),
		beat('tea', 12, 'bench', 'sitEat', 'Tea break', 'You take a tea break at the Mai Shayi corner.', { hold: { R: 'cup' } }),
		beat('meeting', 10, 'meet', 'talk', 'A short meeting', 'A short meeting at the table.', { every: 3, hosts: ['reply'] })
	],
	close: [closing('desk', 'sitType', 'Closing for the day', 'You lock your files in the drawer and close for the day.')],
	hold: holdBeat('deskside', 'visitor'),
	cast: { customers: 1, coworker: { look: { top: 'tee', topColor: '#f8fafc' }, at: 'maiShayi', clip: 'cook' }, regulars: ['honourable'] },
	events: ['nepa', 'jumuah', 'birthday'],
	rush: [{ from: hm(9), to: hm(11) }],
	lines: 'civil',
	levels: {
		// L2: memos
		2: {
			cycle: [
				beat('files', 15, 'desk', 'sitType', 'Treating files', 'You work through a stack of files.', { hosts: ['first', 'sort', 'spot'] }),
				beat('memo', 8, 'deskside', 'write', 'Writing a memo', 'You write a memo for your director.', { hold: { L: 'clipboard' }, hosts: ['spot'] }),
				beat('visitor', 6, 'deskside', 'talk', 'A visitor asks about a file', 'Someone asks about their file. You tell them Oga is not on seat.', front('talk', ['reply', 'first'])),
				beat('move', 6, 'colleague', 'handOver', 'Moving a file', 'You carry a file to another desk.', { ...leaves, hold: { R: 'file' }, hosts: ['sort'] }),
				beat('tea', 12, 'bench', 'sitEat', 'Tea break', 'You take a tea break at the Mai Shayi corner.', { hold: { R: 'cup' } })
			]
		},
		// L4: meetings
		4: {
			cycle: [
				beat('files', 12, 'desk', 'sitType', 'Treating files', 'You minute the files that reached your desk.', { hosts: ['first', 'sort', 'spot'] }),
				beat('meeting', 12, 'meet', 'talk', 'A meeting', 'You chair a meeting at the table.', { hosts: ['reply', 'first'] }),
				beat('visitor', 6, 'deskside', 'talk', 'A visitor asks about a file', 'A visitor asks about a file. You promise to look into it.', front('talk', ['reply'])),
				beat('tea', 12, 'bench', 'sitEat', 'Tea break', 'You take a tea break at the Mai Shayi corner.', { ...leaves, hold: { R: 'cup' } })
			]
		},
		// L5 Permanent Secretary: you walk in and everyone stands; a PA carries your files
		5: {
			cycle: [
				beat('walkin', 6, 'entrance', 'idle', 'Walking in', 'You walk in. Everyone stands.', { every: 6, hosts: ['first'] }),
				beat('brief', [10, 12], 'meet', 'talk', 'A briefing', 'Your directors brief you at the table.', { hosts: ['reply', 'sort'] }),
				beat('sign', [10, 12], 'desk', 'sitType', 'Signing files', 'Your PA brings files and you sign them.', front('talk', ['spot', 'first'])),
				beat('leave', 2, 'desk', 'sitType', 'Signing files', undefined, leaves)
			]
		}
	},
	zone: ['desk', 'front', 'colleague', 'bench']
};

export const ROUTINES: Record<string, Routine> = { abjCivil: civil };
