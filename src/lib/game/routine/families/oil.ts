/**
 * Oil (WORK-SPEC §2.16.14, §2.16.8): Trans Amadi (`phOil`, yard / industrial) and the engineers abroad at a desk
 * (`london:oil` at Canary Wharf, `toronto:oil` at Bay Street, `houston:oil` at Downtown; office / corporate).
 *
 * Trans Amadi frame (14 × 10, open air): the pipe rack along the back (z −3.4), three containers on the east side
 * (x 5.0), the workbench (kiosk 0's place, (2.0, 0.5)) and the tool rack with tyres (kiosk 1's, (−2.6, 0.9)): venue3d
 * builds those on and off shift. The way in (5.4, 4.4).
 */
import type { Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, holdBeat, leaves, N, P, S } from './_common.ts';
import { OFFICE } from './tech.ts';
import type { EventKey } from '../../tasks.ts';

const crew = { look: { top: 'polo', topColor: '#f97316', hat: 'cap' }, at: 'crew', clip: 'idle' as const };

const yard = {
	/** the middle of the yard, where the crew gathers for the toolbox talk */
	yard: P(-0.4, 0.6, S),
	front: P(0.5, 0.9, -E),
	q1: P(1.3, 1.6, -E),
	q2: P(2.0, 2.3, -E),
	in: P(5.4, 4.2, N),
	crew: P(-1.2, 1.1, E),
	pipe: P(-1.2, -2.6, N),
	container: P(4.0, -0.6, E),
	bench: P(2.0, 1.15, N),
	/** the yard's far side (the L5 walk) */
	walk: P(-4.0, 2.0, E)
};
const phOil: RoutineData = {
	key: 'phOil',
	stations: yard,
	open: [arrive('yard', 'The morning safety walk', 'You walk the yard and check the work area is safe.', 'idle')],
	cycle: [
		beat('toolbox', 10, 'yard', 'talk', 'Toolbox talk', 'The crew gathers for a safety talk.', { every: 3, who: 'coworker', them: { at: 'crew', clip: 'idle' }, hosts: ['first'] }),
		beat('inspect', 8, 'pipe', 'browse', 'Inspecting', 'You inspect the pipe rack.', { hosts: ['fix'] }),
		beat('carry', 6, 'container', 'carry', 'Carrying tools', 'You carry a toolbox to the containers.', { hold: { R: 'carton' } }),
		beat('permit', 5, 'bench', 'write', 'Permit to work', 'You fill in a permit to work.', { hold: { L: 'clipboard' }, hosts: ['spot', 'steps'] }),
		beat('visit', 6, 'yard', 'idle', 'The boss is here', 'The boss walks through the yard.', { every: 4, ...front('idle', ['fix', 'first']) }),
		beat('gone', 2, 'yard', 'idle', 'The boss is here', undefined, { every: 4, ...leaves })
	],
	close: [closing('bench', 'write', 'Closing the permits', 'You close the day’s permits and lock the tools away.', { hold: { L: 'clipboard' } })],
	hold: holdBeat('yard', 'visitor'),
	cast: { customers: 1, coworker: crew, regulars: ['engrT'] },
	events: ['rain', 'boss'],
	lines: 'oil',
	levels: {
		// L1 Trainee: the safety walk and carrying
		1: {
			cycle: [
				beat('walk', 10, 'walk', 'idle', 'The safety walk', 'You walk the yard looking for hazards.', { hosts: ['spot', 'fix'] }),
				beat('carry', 6, 'container', 'carry', 'Carrying tools', 'You carry a toolbox to the containers.', { hold: { R: 'carton' }, hosts: ['steps'] }),
				beat('inspect', 8, 'pipe', 'browse', 'Learning the pipe rack', 'The crew shows you how to check the pipe rack.', { who: 'coworker', them: { at: 'crew', clip: 'talk' }, hosts: ['fix'] })
			]
		},
		// L4 Operations lead: you lead the toolbox talk
		4: {
			cycle: [
				beat('toolbox', 10, 'yard', 'khutbah', 'Leading the toolbox talk', 'You lead the crew’s safety talk.', { who: 'coworker', them: { at: 'crew', clip: 'idle' }, hosts: ['first', 'steps'] }),
				beat('inspect', 8, 'pipe', 'browse', 'Inspecting', 'You inspect the pipe rack.', { hosts: ['fix'] }),
				beat('permit', 5, 'bench', 'write', 'Signing permits', 'You sign the crew’s permits to work.', { hold: { L: 'clipboard' }, hosts: ['spot', 'steps'] }),
				beat('visit', 6, 'yard', 'talk', 'A visitor', 'A visitor from head office walks the yard with you.', front('talk', ['first'])),
				beat('gone', 2, 'yard', 'idle', 'A visitor', undefined, leaves)
			]
		},
		// L5 Country manager: walk the yard shaking hands
		5: {
			cycle: [
				beat('greet', [8, 10], 'walk', 'talk', 'Walking the yard', 'You walk the yard and greet the crews.', { hosts: ['first', 'fix'] }),
				beat('visit', 6, 'yard', 'talk', 'Meeting a contractor', 'A contractor comes to talk about a job.', front('talk', ['spot', 'steps'])),
				beat('gone', 2, 'yard', 'idle', 'Walking the yard', undefined, leaves)
			]
		}
	},
	zone: ['yard', 'pipe', 'bench']
};

// ---------------------------------------------------------------- the engineers abroad, at a desk

function oilAbroad(key: string, regulars: string[], events: EventKey[]): RoutineData {
	return {
		key,
		stations: { ...OFFICE, colleague: { slot: 'desk', i: 1 }, deskside: P(-2.25, -0.85, N) },
		open: [arrive('screen', 'The safety moment', 'The team starts with a safety moment at the screen: hold the handrail on the stairs.', 'talk')],
		cycle: [
			beat('model', [15, 22], 'desk', 'sitType', 'Running the model', 'You run the reservoir model at your desk.', { hosts: ['fix', 'spot', 'steps'] }),
			beat('ask', 6, 'deskside', 'talk', 'A colleague asks you', 'A colleague brings you a gauge reading to check.', front('talk', ['spot', 'fix'])),
			beat('field', 10, 'screen', 'talk', 'A call with the field', 'You talk to the crew offshore on the big screen.', { ...leaves, every: 2, hosts: ['steps', 'fix'] }),
			beat('coffee', 6, 'counter', 'cook', 'A coffee', 'You make a coffee at the counter.', { hold: { R: 'cup' } })
		],
		close: [closing('desk', 'sitType', 'Writing the daily report', 'You write the daily report and send it to the field.')],
		hold: holdBeat('deskside', 'colleague'),
		cast: { customers: 1, coworker: { look: { top: 'polo', topColor: '#1e3a8a' }, at: 'colleague', clip: 'sitType' }, ...(regulars.length ? { regulars } : {}) },
		events,
		lines: 'oil',
		zone: ['desk', 'front', 'screen']
	};
}

export const ROUTINES: Record<string, Routine> = {
	phOil,
	'london:oil': oilAbroad('london:oil', ['dami'], ['birthday']),
	'toronto:oil': oilAbroad('toronto:oil', ['seun'], ['birthday', 'winter']),
	'houston:oil': oilAbroad('houston:oil', ['titi'], ['birthday'])
};
