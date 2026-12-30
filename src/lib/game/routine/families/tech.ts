/**
 * Tech (WORK-SPEC §2.16.8): `techbro` (Yaba tech hub), `abjTech` (Ventures Park), `phTech` (PH tech hub), all office /
 * hub; London (the Shoreditch workroom, office / hub, PEPPERMOTH LABS), Toronto (the Downtown workroom, office /
 * corporate, WRENFIELD TOWER) and Houston (Downtown, office / corporate).
 *
 * Office frame (10 × 7): four desks (chairs facing north at z −1.4 and 0.7, x −2.9 and −0.9); the reception counter
 * (x 1.8..3.8 at z −1.9) with the wall screen behind it at (2.9, −2.6); the meeting table and armchair at (3.4, 1.9); the
 * door (3.6, 2.9). You have desk 0 (north-west); the colleague you help sits at desk 1; extras type at the others.
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, holdBeat, leaves, N, P, SL, W } from './_common.ts';
import type { EventKey } from '../../tasks.ts';
import type { Look } from '../../avatar.ts';

/** the office stations every desk routine shares (tech, accountants abroad, oil abroad, the civil servant) */
export const OFFICE = {
	desk: SL('desk', 0),
	/** standing at your desk (the small celebration) */
	deskStand: P(-2.25, -0.85, N),
	/** behind the colleague at desk 1 */
	pair: P(-0.9, -0.75, N),
	/** a colleague or visitor at your desk */
	front: P(-2.15, -0.75, W),
	q1: P(-1.6, -0.05, W),
	q2: P(-1.0, 0.35, W),
	in: SL('door', 0),
	/** the team at the wall screen (west of the counter) */
	screen: P(1.35, -2.6, E),
	/** the tea or coffee at the reception counter */
	counter: SL('counter', 0),
	table: SL('table', 0),
	center: SL('center', 0)
};
const colleague = (topColor: string): { look: Partial<Look>; at: string; clip: 'sitType' } => ({ look: { top: 'tee', topColor }, at: 'colleague', clip: 'sitType' });

const base: Beat[] = [
	beat('code', [15, 25], 'desk', 'sitType', 'Writing code', 'You write code at your desk.', { hosts: ['spot', 'fix', 'steps'] }),
	beat('ask', 6, 'desk', 'sitType', 'A colleague asks you', 'A colleague comes to your desk with a question.', front('talk', ['reply', 'spot'])),
	beat('pair', 8, 'pair', 'browse', 'Helping a colleague', 'A colleague asks you to look at a bug. You lean over their screen.', { ...leaves, hosts: ['reply', 'fix'] }),
	beat('standup', 10, 'screen', 'talk', 'Daily standup', 'The team stands at the screen for the daily meeting.', { every: 3, hosts: ['reply', 'steps'] }),
	beat('tea', 6, 'counter', 'cook', 'Making tea', 'You make a cup of tea at the counter.', { hold: { R: 'cup' } }),
	beat('ship', 3, 'deskStand', 'cheer', 'It works', 'Your fix works. A small celebration.', { every: 4 })
];

function tech(key: string, regulars: string[], events: EventKey[], ng: boolean, room?: Routine['room']): RoutineData {
	return {
		key,
		...(room ? { room } : {}),
		stations: { ...OFFICE, colleague: SL('desk', 1) },
		dress: [{ kind: 'helper', name: 'fileStack', at: [-2.4, -1.75] }],
		open: [arrive('desk', 'Opening the laptop', 'You sit down and open your laptop.', 'sitType')],
		cycle: base,
		close: [closing('desk', 'sitType', 'Pushing the last commit', 'You push your last change and shut the laptop.')],
		hold: holdBeat('desk', 'colleague', 'sitType', 'You turn to the colleague at your desk.'),
		cast: { customers: 1, coworker: colleague('#0f766e'), ...(regulars.length ? { regulars } : {}) },
		events,
		lines: 'tech',
		levels: ng
			? {
					// L1 Intern: you carry mugs and laptops and sit beside the senior
					1: {
						cycle: [
							beat('notes', [12, 18], 'desk', 'sitType', 'Taking notes', 'You sit beside the senior developer and take notes.', { hosts: ['spot', 'fix'] }),
							beat('ask', 6, 'desk', 'sitType', 'Asking a question', 'You ask the senior a question about the code.', front('talk', ['reply'])),
							beat('mugs', [6, 8], 'counter', 'carry', 'Fetching mugs', 'You carry a tray of mugs from the counter.', { ...leaves, hold: { R: 'tray' } }),
							beat('laptop', 6, 'pair', 'handOver', 'Delivering a laptop', 'You bring a laptop to a colleague.', { hold: { R: 'files' }, hosts: ['reply'] })
						]
					},
					// L4 Senior: you review at the screen
					4: { cycle: [...base.slice(0, 3), beat('review', [10, 12], 'screen', 'talk', 'Reviewing code', 'You review the team’s code on the big screen.', { hosts: ['spot', 'steps'] }), ...base.slice(4)] },
					// L5 CTO of a startup: you pitch at the table
					5: {
						cycle: [
							beat('pitch', [12, 16], 'table', 'talk', 'Pitching to investors', 'You pitch the company at the meeting table.', { hosts: ['reply', 'steps'] }),
							beat('ask', 6, 'table', 'talk', 'A developer asks you', 'A developer comes over with a question.', front('talk', ['reply', 'spot'])),
							beat('code', [10, 14], 'desk', 'sitType', 'Checking the build', 'You check the build at your desk.', { ...leaves, hosts: ['spot', 'fix'] })
						],
						hold: holdBeat('table', 'colleague', 'talk', 'You turn to the colleague beside you.')
					}
				}
			: undefined,
		zone: ['desk', 'front', 'pair', 'screen']
	};
}

export const ROUTINES: Record<string, Routine> = {
	techbro: tech('techbro', ['kelvin'], ['nepa', 'birthday'], true),
	abjTech: tech('abjTech', ['sam'], ['nepa', 'birthday'], true),
	phTech: tech('phTech', [], ['nepa', 'birthday'], true),
	'london:techbro': tech('london:techbro', ['dami'], ['birthday'], false, { template: 'office', variant: 'hub', sign: 'PEPPERMOTH LABS' }),
	'toronto:techbro': tech('toronto:techbro', ['seun'], ['birthday', 'winter'], false, { template: 'office', variant: 'corporate', sign: 'WRENFIELD TOWER' }),
	'houston:techbro': tech('houston:techbro', ['titi'], ['birthday'], false)
};
