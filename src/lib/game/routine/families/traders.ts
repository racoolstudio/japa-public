/**
 * Market traders: Balogun (`trader`), Wuse (`abjTrader`), Creek Road (`phTrader`), shop / market, open air (WORK-SPEC
 * §2.16.2). The counter with the till box is yours; the nearest stall (aisle 3) is your goods; customers walk up the
 * aisle from the way in, look at the stall, then haggle at the counter.
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, front, hm, holdBeat, leaves, N, P, S, SL } from './_common.ts';

const stations = {
	post: P(3.3, -2.9, S),
	front: P(3.3, -1.2, N),
	q1: P(3.4, -0.4, N),
	q2: P(3.5, 0.4, N),
	in: SL('door', 0),
	/** at your stall's east end, facing the aisle (behind it, its awning hides you) */
	stall: P(1.6, -0.6, S),
	/** where a customer looks over your goods (the stall's aisle side) */
	look: P(0.6, 0.3, N),
	/** the aisle end west of the counter, where you call to passers-by */
	call: P(1.7, -1.0, S),
	/** where a walk-away customer stops and turns */
	away: P(1.9, 0.9, N),
	/** the back corner where the bales wait (the apprentice's carry) */
	back: P(-3.9, -3.1, S),
	/** the plastic chair by the till (L5) */
	chair: P(4.3, -2.9, S, { seat: 0.45 }),
	/** the line of stalls (L4, the line chairman's walk) */
	line: P(-2.1, 1.0, S)
};

const base: Beat[] = [
	beat('call', 5, 'call', 'wave', 'Calling customers', 'You call out to people passing your stall.', { hosts: ['first'] }),
	beat('look', [6, 8], 'stall', 'idle', 'A customer is looking', 'A customer looks through your goods.', { who: 'customer', them: { at: 'look', clip: 'browse' } }),
	beat('haggle', [8, 10], 'post', 'talk', 'Haggling', 'You and the customer haggle over the price.', front('talk', ['haggle'])),
	beat('pack', 4, 'post', 'handOver', 'Packing the goods', 'You pack the goods in a black nylon bag and collect the money.', front('idle', ['change'], { hold: { R: 'nylon' } })),
	beat('leave', 2, 'post', 'idle', 'Packing the goods', undefined, leaves),
	beat('tidy', 6, 'stall', 'browse', 'Tidying the stall', 'You straighten the goods on the stall.', { hosts: ['sort'] })
];
const carry = beat('carry', [6, 8], 'stall', 'carryWalk', 'Bringing out goods', 'You carry a bale of goods from the back to the stall.', { hold: { R: 'carton' }, hosts: ['sort'] });

function trader(key: string, regulars: string[]): RoutineData {
	return {
		key,
		stations,
		open: [arrive('stall', 'Opening the stall', 'You uncover your goods and set out the stall.', 'browse')],
		cycle: base,
		variants: [{ every: 5, replaces: 'haggle', beat: beat('walkaway', [8, 10], 'post', 'talk', 'Haggling', 'The customer walks away, then comes back to buy.', { who: 'customer', them: { at: 'away', clip: 'idle' }, hosts: ['haggle'] }) }],
		close: [closing('stall', 'browse', 'Covering the goods', "You cover your goods and count the day's money.")],
		hold: holdBeat('post'),
		cast: { customers: 2, regulars },
		events: ['rush', 'rain'],
		rush: [{ days: [6], from: hm(10), to: hm(15) }],
		lines: 'traders',
		levels: {
			// L1 Apprentice: you carry and call; your Madam or Oga sells at the counter
			1: {
				variants: [],
				cast: { customers: 2, coworker: { look: { top: 'buba', topColor: '#7c3aed', fabric: 'ankara' }, at: 'post', clip: 'talk' }, regulars },
				cycle: [
					beat('call', 5, 'call', 'wave', 'Calling customers', 'You call out to people passing your Madam’s stall.'),
					{ ...carry, at: 'back', clip: 'browse', id: 'fetch', now: 'Fetching goods', sr: 'You fetch a bale of goods from the back.', s: [4, 5] },
					carry,
					beat('haggle', [8, 10], 'call', 'idle', 'Your Madam haggles', 'A customer haggles with your Madam at the counter.', front('talk', ['haggle'])),
					beat('pack', 4, 'call', 'idle', 'Your Madam sells', 'Your Madam packs the goods and takes the money.', front('idle', ['change'])),
					beat('leave', 2, 'call', 'idle', 'Calling customers', undefined, leaves),
					beat('tidy', 6, 'stall', 'browse', 'Tidying the stall', 'You straighten the goods on the stall.', { hosts: ['sort'] })
				]
			},
			// L2: the base, plus carrying every second cycle
			2: { cycle: [...base, { ...carry, every: 2 }] },
			// L4 Line chairman: you walk the line and settle a quarrel between traders
			4: {
				cycle: [
					...base,
					beat('line', [10, 12], 'line', 'talk', 'Walking the line', 'You walk the line of stalls and greet the other traders.', { hosts: ['first'], every: 2 }),
					beat('quarrel', [6, 8], 'line', 'talk', 'Settling a quarrel', 'Two traders argue over a customer. You settle it.', { every: 3, hosts: ['first'] })
				]
			},
			// L5: you sit by the till and take the money; apprentices sell
			5: {
				variants: [],
				cast: { customers: 2, coworker: { look: { top: 'tee', topColor: '#0f766e' }, at: 'stall', clip: 'browse' }, regulars },
				cycle: [
					beat('watch', [6, 8], 'chair', 'sit', 'Watching the market', 'You sit by the till and watch your apprentices sell.', { hosts: ['first'] }),
					beat('haggle', [8, 10], 'chair', 'sit', 'An apprentice haggles', 'A customer haggles with your apprentice. You nod at the price.', front('talk', ['haggle'])),
					beat('pay', 4, 'chair', 'count', 'Taking the money', 'The customer pays and you count the money.', front('idle', ['change'], { hold: { R: 'cash' } })),
					beat('leave', 2, 'chair', 'sit', 'Watching the market', undefined, leaves),
					beat('tidy', 6, 'chair', 'sit', 'Watching the market', 'An apprentice tidies the stall while you keep an eye.', { hosts: ['sort'] })
				],
				hold: holdBeat('chair', 'customer', 'sit')
			}
		},
		zone: ['post', 'front', 'stall', 'call']
	};
}

export const ROUTINES: Record<string, Routine> = {
	trader: trader('trader', ['chioma', 'mamaT']),
	abjTrader: trader('abjTrader', ['hajia']),
	phTrader: trader('phTrader', ['dede'])
};
