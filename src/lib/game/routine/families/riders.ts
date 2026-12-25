/**
 * The five driving jobs' venue routines (WORK-SPEC §2.15, "The base venue during a drive shift"): okada, abjKeke,
 * london:delivery, toronto:uber, houston:uber. The road itself is D's drive view (src/lib/game/drive.ts); what is here is
 * the base: the rank beat (astride the parked bike calling for passengers, or beside the parked car on the phone), the
 * passenger walking up, and the empty post while you are out on a run ("Out on a run"; D's timeline says when). Okada
 * level 5 (Fleet owner) and abjKeke levels 3 to 5 stop driving and play the fleet owner's yard here instead.
 *
 * The bike is the street yard's parked okada (venue3d BIKE, the kiosk slot's `ride`): its saddle is the `bike` station.
 */
import type { TaskKind } from '../../tasks.ts';
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, hm, holdBeat, leaves, N, P, S, W } from './_common.ts';

/** the street yard's parked okada (venue3d.ts BIKE): saddle point and facing */
const SADDLE = P(4.5 - Math.sin(0.35) * 0.12, -0.9 - Math.cos(0.35) * 0.12, 0.35, { seat: 0.8 });

/** the rank, the walk-up and the run, for a bike base */
function bikeRank(word: string, call: string, sr: string, board: TaskKind[], out: TaskKind[]): Pick<Routine, 'open' | 'cycle' | 'close' | 'hold'> {
	return {
		open: [arrive('bike', 'Waiting at the rank', 'You park at the rank and wait for a passenger.', 'ride')],
		cycle: [
			beat('rank', [10, 20], 'bike', 'ride', call, sr, { hosts: ['reply'] }),
			beat('board', [6, 10], 'bike', 'ride', `A ${word} gets on`, `A ${word} walks up and gets on.`, front('talk', board)),
			beat('out', [90, 120], 'gone', 'idle', 'Out on a run', 'You are out on a run.', { ...leaves, hosts: out })
		],
		close: [closing('bike', 'ride', 'Back at the rank', 'You park at the rank for the last time today.')],
		hold: holdBeat('bike', word, 'ride')
	};
}

/** the fleet owner's yard (okada L5, abjKeke L3-5): riders remit, you inspect a bike, the union ticket, a quarrel */
function fleet(regs: string[], phone: TaskKind[]): Partial<Omit<Routine, 'key' | 'levels'>> {
	const cycle: Beat[] = [
		beat('bench', [8, 12], 'bench', 'sit', 'On the bench', 'You sit on the bench under the umbrella and watch your riders.', { hosts: ['reply'] }),
		beat('remit', [5, 7], 'bench', 'sit', 'A rider remits', 'A rider brings the day’s money and you count it.', front('talk', ['change', 'reply'], { hold: { R: 'cash' } })),
		beat('inspect', [8, 10], 'inspect', 'browse', 'Inspecting a bike', 'You walk to a bike and check the engine.', { ...leaves, hosts: ['fix'] }),
		beat('phone', [6, 8], 'bench', 'phone', 'On the phone', 'You call a rider who has not remitted.', { hold: { R: 'phone' }, hosts: phone }),
		beat('settle', [6, 8], 'settle', 'talk', 'Settling a quarrel', 'Two riders argue over a passenger. You settle it.', { hosts: ['sort', 'reply'], every: 3, who: 'coworker' })
	];
	return {
		stations: { bench: P(0.2, 3.2, S, { seat: 0.45 }), front: P(1.1, 3.4, W), q1: P(1.9, 3.6, W), q2: P(2.7, 3.8, W), in: P(5.4, 4.2, W), inspect: P(3.9, -0.4, E), settle: P(-1.0, 2.4, S), bike: SADDLE, gone: P(5.4, 4.2, S) },
		open: [arrive('bench', 'Opening the yard', 'You open the yard and sit on the bench.', 'sit')],
		cycle,
		close: [closing('bench', 'sit', 'Counting the day’s remittance', 'You count the day’s remittance from your riders.', { hold: { R: 'cash' } })],
		hold: holdBeat('bench', 'rider', 'sit'),
		cast: { customers: 2, coworker: { look: { top: 'singlet', topColor: '#f59e0b' }, at: 'settle', clip: 'idle' }, regulars: regs },
		zone: ['bench', 'front', 'inspect']
	};
}

const okadaFleet = fleet(['bros', 'chairman'], ['reply']);
const okada: RoutineData = {
	key: 'okada',
	drive: true,
	stations: { bike: SADDLE, front: P(3.7, -0.2, E), q1: P(3.2, 0.5, E), q2: P(2.8, 1.2, E), in: P(3.8, -3.55, S), gone: P(3.8, -3.55, N) },
	...bikeRank('passenger', 'Calling "Yaba! Yaba!"', 'You sit on your okada at the rank and call for passengers.', ['route', 'change', 'reply'], ['route', 'change']),
	cast: { customers: 1, regulars: ['bros', 'iya', 'chairman'] },
	events: ['rush', 'rain'],
	rush: [{ from: hm(17), to: hm(19, 30) }, { from: hm(7), to: hm(9) }],
	lines: 'riders',
	levels: { 5: okadaFleet },
	zone: ['bike', 'front']
};

// the keke boss still routes his riders by phone (abjKeke keeps `route` at every level)
const kekeFleet = fleet(['drIsa'], ['route', 'reply']);
const abjKeke: RoutineData = {
	key: 'abjKeke',
	drive: true,
	stations: { bike: SADDLE, front: P(3.7, -0.2, E), q1: P(3.2, 0.5, E), q2: P(2.8, 1.2, E), in: P(3.8, -3.55, S), gone: P(3.8, -3.55, N) },
	...bikeRank('passenger', 'Calling "Market! Market!"', 'You wait at the Gwagwalada rank and call for passengers.', ['route', 'change', 'reply'], ['route', 'change']),
	cast: { customers: 1, regulars: ['drIsa'] },
	events: ['rush', 'rain'],
	rush: [{ from: hm(17), to: hm(19, 30) }, { from: hm(7), to: hm(9) }],
	lines: 'riders',
	levels: { 3: kekeFleet, 4: kekeFleet, 5: kekeFleet },
	zone: ['bike', 'front']
};

const delivery: RoutineData = {
	key: 'london:delivery',
	drive: true,
	stations: { bike: SADDLE, front: P(3.7, -0.2, E), q1: P(3.2, 0.5, E), q2: P(2.8, 1.2, E), in: P(3.8, -3.55, S), gone: P(3.8, -3.55, N) },
	...bikeRank('customer', 'Waiting for an order', 'You sit on your moped on Rye Lane and wait for the next order.', ['route', 'reply'], ['route', 'steps']),
	cast: { customers: 1, regulars: ['shola', 'auntyF'] },
	events: ['rain', 'winter'],
	rush: [{ from: hm(12), to: hm(14) }, { from: hm(18), to: hm(21) }],
	lines: 'riders',
	zone: ['bike', 'front']
};

/** the car jobs wait on foot beside the car (Toronto) or at the lot door (Houston), phone in hand */
function carRank(word: string, now: string, sr: string, out: TaskKind[]): Pick<Routine, 'open' | 'cycle' | 'close' | 'hold'> {
	return {
		open: [arrive('post', 'Waiting for a trip', 'You wait beside the car with the app open.', 'idle', { hold: { R: 'phone' } })],
		cycle: [
			beat('rank', [10, 20], 'post', 'phone', now, sr, { hosts: ['reply'], hold: { R: 'phone' } }),
			beat('board', [6, 10], 'post', 'talk', `A ${word} is ready`, `A ${word} comes out to the car.`, front('talk', ['route', 'reply'])),
			beat('out', [90, 120], 'gone', 'idle', 'Out on a run', 'You are out on a run.', { ...leaves, hosts: out })
		],
		close: [closing('post', 'idle', 'Done for the day', 'You park and switch the app off.', { hold: { R: 'phone' } })],
		hold: holdBeat('post', word)
	};
}

const torontoUber: RoutineData = {
	key: 'toronto:uber',
	drive: true,
	// beside the parked car on the towers street (venue3d draws a car there instead of the okada)
	stations: { post: P(3.7, -0.4, S), front: P(3.7, 0.4, N), q1: P(3.0, 1.0, E), q2: P(2.4, 1.6, E), in: P(3.8, -3.55, S), gone: P(3.8, -3.55, N) },
	...carRank('customer', 'Waiting for an order', 'You wait beside the car for the next food order.', ['route', 'steps']),
	cast: { customers: 1, regulars: ['seun'] },
	events: ['winter', 'rush'],
	rush: [{ from: hm(11, 30), to: hm(13, 30) }, { from: hm(17, 30), to: hm(20) }],
	lines: 'riders',
	zone: ['post', 'front']
};

const houstonUber: RoutineData = {
	key: 'houston:uber',
	drive: true,
	// at the door to the rideshare lot (Houston Downtown is an office lobby; the lot is through the door)
	stations: { post: P(3.6, 2.3, N), front: P(2.8, 2.3, E), q1: P(2.0, 2.3, E), q2: P(1.2, 2.3, E), in: P(3.6, 2.9, N), gone: P(3.6, 2.9, S) },
	...carRank('passenger', 'Waiting for a ride request', 'You wait at the rideshare lot door with the app open.', ['route', 'fix']),
	cast: { customers: 1, regulars: ['titi'] },
	events: ['heat', 'rush'],
	rush: [{ from: hm(7), to: hm(9) }, { from: hm(16, 30), to: hm(19) }],
	lines: 'riders',
	zone: ['post', 'front']
};

export const ROUTINES: Record<string, Routine> = { okada, abjKeke, 'london:delivery': delivery, 'toronto:uber': torontoUber, 'houston:uber': houstonUber };
