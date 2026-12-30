/**
 * Kitchens (WORK-SPEC §2.16.3, §2.16.4): the Amala joint (`chef`, restaurant / buka), the Bole spot (`phBole`,
 * restaurant / grill), the Toronto coffee shop (`toronto:timmies`, restaurant / cafe) and the Mai Shayi's tea corner at
 * the Federal Secretariat (`abjTea`, office / corporate).
 *
 * Restaurant frame (9 × 7): the serving counter with the pots runs x −1.0..2.6 at z −2.6 (you behind it at z −3.12);
 * the pay counter is x 2.2..3.8 at z −1.6; four tables, seats facing north; the door (3.3, 2.9).
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, hm, holdBeat, leaves, N, P, S, SL, W } from './_common.ts';

// ---------------------------------------------------------------- the Amala joint (chef)

const buka = {
	post: P(0.8, -3.0, S),
	front: P(0.8, -1.65, N),
	q1: P(1.3, -0.9, N),
	q2: P(1.6, -0.15, N),
	in: SL('door', 0),
	pay: SL('counter', 0),
	table: SL('table', 1),
	table2: SL('table', 3),
	/** the washing bucket west of the counter */
	basin: P(-1.6, -2.55, N),
	/** the ring light by the pots (L5) */
	ring: P(-1.5, -3.0, S)
};
const chefBase: Beat[] = [
	beat('stir', 8, 'post', 'cook', 'Stirring the pots', 'You stir the soup pots.', { hold: { R: 'spoon' }, hosts: ['steps', 'fix'] }),
	beat('order', 4, 'post', 'talk', 'Taking an order', 'A customer orders at the counter.', front('talk', ['order'])),
	beat('dish', 4, 'post', 'handOver', 'Dishing up', 'You dish amala and soup into an enamel bowl and hand it over.', front('idle', ['order'], { hold: { R: 'bowl' } })),
	beat('eat', [20, 30], 'post', 'cook', 'Customers eating', 'The customer eats at a table while you stir.', { who: 'customer', them: { at: 'table', clip: 'sitEat' }, hold: { R: 'spoon' }, hosts: ['fix'] }),
	beat('wash', 8, 'basin', 'cook', 'Clearing and washing', 'You clear a table and wash the bowls.', { who: 'customer', them: { at: 'pay', clip: 'idle' }, hold: { R: 'bowl' }, hosts: ['steps'] }),
	beat('leave', 2, 'basin', 'idle', 'Clearing and washing', undefined, leaves)
];
const chef: RoutineData = {
	key: 'chef',
	stations: buka,
	dress: [
		{ kind: 'piece', name: 'gasCooker', at: [3.4, -3.2] },
		{ kind: 'helper', name: 'basin', at: [-1.6, -3.1] },
	],
	open: [arrive('post', 'Lighting the fire', 'You light the cooker and set out the pots.', 'cook', { hold: { R: 'spoon' } })],
	cycle: chefBase,
	close: [closing('basin', 'cook', 'Scraping the pots', 'You scrape the pots and wash up.')],
	hold: holdBeat('post'),
	cast: { customers: 3, regulars: ['mamaT', 'iya'] },
	events: ['rush', 'nepa'],
	rush: [{ from: hm(12), to: hm(14) }],
	lines: 'cooks',
	levels: {
		// L1 Dishwasher: at the basin, clearing tables; the head cook dishes
		1: {
			cast: { customers: 3, coworker: { look: { top: 'tee', topColor: '#f8fafc' }, at: 'post', clip: 'cook' }, regulars: ['mamaT', 'iya'] },
			cycle: [
				beat('wash', [8, 10], 'basin', 'cook', 'Washing bowls', 'You wash a stack of enamel bowls at the bucket.', { hold: { R: 'bowl' }, hosts: ['steps'] }),
				beat('order', 4, 'basin', 'idle', 'The head cook takes an order', 'A customer orders from the head cook.', front('talk', ['order'])),
				beat('dish', 4, 'basin', 'idle', 'The head cook dishes up', 'The head cook dishes up and hands it over.', front('idle', ['order'])),
				beat('clear', [6, 8], 'table2', 'carryWalk', 'Clearing a table', 'You clear the bowls from a table.', { who: 'customer', them: { at: 'table', clip: 'sitEat' }, hold: { R: 'bowl' }, hosts: ['fix'] }),
				beat('leave', 2, 'basin', 'idle', 'Washing bowls', undefined, leaves)
			],
			hold: holdBeat('basin')
		},
		// L3 Sous chef: stir and taste, direct the line cook
		3: {
			cast: { customers: 3, coworker: { look: { top: 'tee', topColor: '#f8fafc' }, at: 'basin', clip: 'cook' }, regulars: ['mamaT', 'iya'] },
			cycle: [{ ...chefBase[0], id: 'taste', clip: 'talk', now: 'Tasting the soup', sr: 'You taste the soup and tell the line cook what it needs.' }, ...chefBase.slice(1)]
		},
		// L4 Head chef: plate and check
		4: {
			cycle: [...chefBase.slice(0, 4), beat('check', [6, 8], 'table', 'talk', 'Checking on a table', 'You walk to a table and ask how the food is.', { hosts: ['fix'] }), chefBase[5]]
		},
		// L5 Celebrity chef: you film yourself between dishes
		5: {
			cycle: [...chefBase.slice(0, 3), beat('film', [10, 14], 'ring', 'talk', 'Filming for your page', 'You hold up your phone and film the pots for your page.', { hosts: ['crowd'], hold: { R: 'phone' } }), ...chefBase.slice(3)]
		}
	},
	zone: ['post', 'front', 'table', 'basin']
};

// ---------------------------------------------------------------- the Bole spot (phBole)

const boleBase: Beat[] = [
	beat('turn', 8, 'grill', 'cook', 'Turning the bole', 'You turn plantain and fish on the charcoal grill.', { hosts: ['steps'] }),
	beat('order', 4, 'board', 'talk', 'Taking an order', 'A customer orders bole and fish.', front('talk', ['order'])),
	beat('plate', 5, 'board', 'handOver', 'Plating up', 'You cut the bole, add fish and pepper sauce, and hand it over.', front('idle', ['change'], { hold: { R: 'plate' } })),
	beat('eat', 20, 'grill', 'cook', 'Customers eating', 'The customer eats under the umbrella.', { who: 'customer', them: { at: 'table', clip: 'sitEat' }, hosts: ['steps'] }),
	beat('fan', 5, 'grill', 'fan', 'Fanning the coals', 'You fan the coals and smoke rises.', leaves)
];
const phBole: RoutineData = {
	key: 'phBole',
	stations: { grill: P(3.4, -2.9, W), board: P(0.8, -3.0, S), front: P(0.8, -1.65, N), q1: P(1.3, -0.9, N), q2: P(1.6, -0.15, N), in: SL('door', 0), table: SL('table', 1), coal: P(-1.6, -2.6, N) },
	dress: [{ kind: 'helper', name: 'basin', at: [-1.6, -3.1] }],
	open: [arrive('grill', 'Lighting the coals', 'You light the charcoal and lay the first plantain on the grill.', 'cook')],
	cycle: boleBase,
	close: [closing('grill', 'cook', 'Putting out the coals', 'You put out the coals and scrape the grill.')],
	hold: holdBeat('board'),
	cast: { customers: 2, regulars: ['ngozi'] },
	events: ['rush', 'nepa', 'rain'],
	rush: [{ from: hm(17), to: hm(21) }],
	lines: 'cooks',
	levels: {
		// L1 Fire boy: fan and carry charcoal
		1: {
			cast: { customers: 2, coworker: { look: { top: 'tee', topColor: '#f8fafc' }, at: 'board', clip: 'cook' }, regulars: ['ngozi'] },
			cycle: [
				beat('fan', [6, 8], 'grill', 'fan', 'Fanning the coals', 'You fan the coals and smoke rises.', { hosts: ['steps'] }),
				beat('order', 4, 'grill', 'cook', 'The cook takes an order', 'A customer orders bole and fish from the cook.', front('talk', ['order'])),
				beat('plate', 5, 'grill', 'cook', 'The cook plates up', 'The cook plates up and takes the money.', front('idle', ['change'])),
				beat('coal', [6, 8], 'coal', 'carryWalk', 'Carrying charcoal', 'You carry a sack of charcoal to the grill.', { ...leaves, hold: { R: 'carton' } })
			],
			hold: holdBeat('grill', 'customer', 'cook')
		}
	},
	zone: ['grill', 'board', 'front', 'table']
};

// ---------------------------------------------------------------- the coffee shop (toronto:timmies)

const timmies: RoutineData = {
	key: 'toronto:timmies',
	stations: { till: P(3.0, -2.2, S), machine: P(2.2, -3.0, S), front: P(3.0, -0.9, N), q1: P(3.0, -0.1, N), q2: P(3.0, 0.7, N), in: SL('door', 0), table: SL('table', 1), wipe: P(0.55, -0.4, W) },
	open: [arrive('till', 'Opening the till', 'You count the float and open the till.', 'browse')],
	cycle: [
		beat('order', 5, 'till', 'talk', 'Taking an order', 'A customer orders at the till.', front('talk', ['order', 'change'])),
		beat('brew', 6, 'machine', 'cook', 'Making coffee', 'You make the coffee at the machine.', { hosts: ['steps'] }),
		beat('serve', 3, 'till', 'handOver', 'Serving', 'You hand over the coffee.', front('idle', ['change'], { hold: { R: 'cup' } })),
		beat('sit', 2, 'till', 'idle', 'Serving', undefined, { who: 'customer', them: { at: 'table', clip: 'sitEat' } }),
		beat('wipe', 5, 'wipe', 'wipe', 'Wiping tables', 'You wipe down a table.', leaves)
	],
	close: [closing('till', 'browse', 'Cashing up', 'You cash up the till and wipe the counter.')],
	hold: holdBeat('till'),
	cast: { customers: 2, regulars: ['priya'] },
	events: ['rush', 'winter'],
	rush: [{ from: hm(7), to: hm(9, 30) }],
	lines: 'cooks',
	zone: ['till', 'machine', 'front', 'table']
};

// ---------------------------------------------------------------- the Mai Shayi's tea corner (abjTea)

const tea = {
	/** behind the kerosene stove, facing the office */
	post: P(2.6, -1.15, S),
	front: P(1.9, -0.45, E),
	q1: P(1.2, -0.2, E),
	q2: P(0.5, 0.1, E),
	/** customers are the office's own people: they get up from a desk */
	in: SL('desk', 3),
	/** the washing bucket */
	wash: P(1.6, -1.15, W),
	/** the bench: the plastic chairs at the table */
	bench: SL('table', 0),
	/** the caterer's desk (L5) */
	desk: SL('desk', 1)
};
const teaBase: Beat[] = [
	beat('fire', 8, 'post', 'cook', 'Frying eggs', 'You fry eggs on the kerosene stove.', { hold: { R: 'spoon' }, hosts: ['steps'] }),
	beat('order', 4, 'post', 'talk', 'Taking an order', 'A civil servant comes over for tea and bread.', front('talk', ['order', 'reply'])),
	beat('pour', 5, 'post', 'handOver', 'Pouring tea', 'You pour hot tea with plenty of milk and hand it over.', front('idle', ['order'], { hold: { R: 'cup' } })),
	beat('eat', [15, 20], 'wash', 'cook', 'Washing cups', 'The customer eats on the bench while you wash cups.', { who: 'customer', them: { at: 'bench', clip: 'sitEat' }, hold: { R: 'cup' } }),
	beat('pay', 3, 'post', 'idle', 'Collecting money', 'The customer pays, or asks you to write it down till month end.', front('idle', ['change'])),
	beat('leave', 2, 'post', 'idle', 'Collecting money', undefined, leaves)
];
const abjTea: RoutineData = {
	key: 'abjTea',
	stations: tea,
	dress: [
		{ kind: 'piece', name: 'keroStove', at: [2.6, -0.6] },
		{ kind: 'prop', name: 'kettle', at: [2.6, -0.6] },
		{ kind: 'piece', name: 'foodBox', at: [3.5, -1.05] },
		{ kind: 'helper', name: 'basin', at: [1.6, -1.6] },
		{ kind: 'piece', name: 'plasticChair', at: [2.8, 2.6], yaw: N },
		// L2: a second kettle (the L3 showglass and the chef's L5 ring light are P1, §9.3: they would pass the low tier's 2 calls)
		{ kind: 'prop', name: 'kettle', at: [2.9, -0.6], level: 2 },
	],
	open: [arrive('post', 'Lighting the stove', 'You pump the kerosene stove and put the kettle on.', 'cook', { hold: { R: 'kettle' } })],
	cycle: teaBase,
	close: [closing('wash', 'cook', 'Packing the stove', 'You wash the last cups and pack the stove.', { hold: { R: 'cup' } })],
	hold: holdBeat('post'),
	cast: { customers: 2, regulars: ['honourable'] },
	events: ['rush', 'nepa', 'jumuah'],
	rush: [{ from: hm(8), to: hm(10) }],
	lines: 'cooks',
	levels: {
		// L4 Canteen owner: a helper cooks; you take the orders and the money
		4: {
			cast: { customers: 2, coworker: { look: { top: 'tee', topColor: '#f8fafc' }, at: 'post', clip: 'cook' }, regulars: ['honourable'] },
			stations: { ...tea, post: P(1.9, -1.15, S), front: P(1.4, -0.45, E), q1: P(0.7, -0.2, E), q2: P(0.0, 0.1, E), wash: P(1.0, -1.15, W) },
			cycle: [teaBase[1], teaBase[2], { ...teaBase[3], at: 'post', clip: 'idle', now: 'Watching the corner', sr: 'The customer eats on the bench. Your helper keeps frying.' }, teaBase[4], teaBase[5], { ...teaBase[0], at: 'post', clip: 'talk', id: 'fire', now: 'Telling the helper', sr: 'You tell the helper how many eggs to fry.', hold: undefined }]
		},
		// L5 Catering contractor: at a desk with a phone and invoices
		5: {
			cast: { customers: 2, coworker: { look: { top: 'tee', topColor: '#f8fafc' }, at: 'post', clip: 'cook' }, regulars: ['honourable'] },
			cycle: [
				beat('invoices', [12, 16], 'desk', 'sitType', 'Writing invoices', 'You write invoices for the ministry’s catering at a desk.', { hosts: ['steps', 'change'] }),
				beat('order', 4, 'desk', 'sitType', 'Your helper takes an order', 'A civil servant orders tea from your helper.', front('talk', ['order', 'reply'])),
				beat('call', [6, 8], 'desk', 'phone', 'Chasing a payment', 'You phone the ministry about the money it owes.', { ...leaves, hold: { R: 'phone' } })
			],
			hold: holdBeat('desk', 'customer', 'sitType')
		}
	},
	zone: ['post', 'front', 'bench']
};

export const ROUTINES: Record<string, Routine> = { chef, phBole, 'toronto:timmies': timmies, abjTea };
