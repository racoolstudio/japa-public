/**
 * Cooks (WORK-SPEC §3.3 rows 5, 20, 31, 49; §3.4; owner W). Jobs and kinds (tasks.ts TASK_JOBS):
 * - chef (the amala joint, Lagos): order, steps, fix; crowd at L5 (the celebrity chef).
 * - abjTea (the Mai Shayi's tea corner at the Federal Secretariat): order, change, steps; reply from L3.
 * - phBole (the bole spot, Port Harcourt): order, steps, change.
 * - toronto:timmies (the coffee shop): order, change, steps.
 * The reward is the customer's dash at home and the tip jar in Toronto. No food or drink brand is named ("noodles",
 * "tinned milk", "coffee"). Kitchen safety follows ordinary food-hygiene advice (wash hands, raw and cooked apart).
 */
import type { Level } from '../../../game/tasks.ts';
import { cap, change, choice, fam, nobody, order, recall, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('cooks');
type Kitchen = 'chef' | 'abjTea' | 'phBole' | 'toronto:timmies';
const kitchen = (c: Ctx): Kitchen => c.d.job as Kitchen;
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];

// ================================================================ order: every kitchen's menu (K2)

interface Dish { name: string; no?: string }
const MENU: Record<Kitchen, Dish[]> = {
	chef: [
		{ name: 'Amala' }, { name: 'Ewedu' }, { name: 'Gbegiri' }, { name: 'Eba' }, { name: 'Pounded yam' },
		{ name: 'Efo riro', no: 'Efo riro, no pepper' }, { name: 'Ponmo' }, { name: 'Shaki' }, { name: 'Beef', no: 'Beef, no fat' },
		{ name: 'Fried fish' }, { name: 'Goat meat' }, { name: 'Pure water' }
	],
	abjTea: [
		{ name: 'Tea', no: 'Tea, no sugar' }, { name: 'Bread' }, { name: 'Fried egg', no: 'Fried egg, no onions' }, { name: 'Spaghetti' },
		{ name: 'Noodles', no: 'Noodles, no pepper' }, { name: 'Boiled egg' }, { name: 'Butter for the bread' }, { name: 'Coffee' },
		{ name: 'Sardine' }, { name: 'Pure water' }, { name: 'Tinned milk, extra' }, { name: 'Akara' }
	],
	phBole: [
		{ name: 'Bole' }, { name: 'Roasted yam' }, { name: 'Roasted fish', no: 'Fish, no head' }, { name: 'Pepper sauce', no: 'Pepper sauce, mild' },
		{ name: 'Ugba' }, { name: 'Pure water' }, { name: 'Malt' }, { name: 'Roasted corn' },
		{ name: 'Fried onions' }, { name: 'Palm oil sauce' }, { name: 'Catfish' }, { name: 'Roasted plantain chips' }
	],
	'toronto:timmies': [
		{ name: 'Coffee', no: 'Coffee, black' }, { name: 'Two-and-two' }, { name: 'Tea' }, { name: 'Hot chocolate' },
		{ name: 'Bagel', no: 'Bagel, plain' }, { name: 'Doughnut' }, { name: 'Muffin' }, { name: 'Breakfast sandwich' },
		{ name: 'Iced coffee' }, { name: 'Chili' }, { name: 'Croissant' }, { name: 'Bottle of water' }
	]
};
function dealOrder(c: Ctx, o: { twice?: boolean } = {}): { tiles: string[]; want: Record<number, 1 | 2>; words: string; swap?: string } {
	const menu = MENU[kitchen(c)];
	const nTiles = c.d.lvl <= 2 ? 6 : c.d.lvl <= 4 ? 8 : 9;
	const nWant = c.d.lvl <= 2 ? 2 : c.d.lvl <= 4 ? 3 : 4;
	const start = c.int('start', 0, menu.length - 1);
	const picked = Array.from({ length: nWant }, (_, k) => menu[(start + k * 5) % menu.length]);
	const withNo = c.d.lvl >= 3 ? picked.find((d) => d.no) : undefined;
	const tiles: string[] = [];
	const add = (t: string) => { if (!tiles.includes(t)) tiles.push(t); };
	for (const d of picked) { add(d.name); if (d.no && c.d.lvl >= 3) add(d.no); }
	for (let k = 0; tiles.length < nTiles && k < menu.length * 2; k++) add(menu[(start + 3 + k * 7) % menu.length].name);
	tiles.length = Math.min(tiles.length, nTiles);
	const want: Record<number, 1 | 2> = {};
	const words: string[] = [];
	picked.forEach((d, k) => {
		const label = d === withNo ? d.no! : d.name;
		const n: 1 | 2 = o.twice || (k === 0 && c.d.lvl >= 3) ? 2 : 1;
		want[tiles.indexOf(label)] = n;
		words.push(`${label}${n === 2 && !o.twice ? ' ×2' : ''}`);
	});
	let swap: string | undefined;
	if (c.d.lvl >= 5) {
		const last = picked[picked.length - 1];
		const lastLabel = last === withNo ? last.no! : last.name;
		const base = (t: string) => t.split(',')[0];
		const wanted = Object.keys(want).map(Number).map((i) => base(tiles[i]));
		const to = tiles.find((t) => !wanted.includes(base(t)) && !t.includes(','))!;
		const n = want[tiles.indexOf(lastLabel)];
		delete want[tiles.indexOf(lastLabel)];
		want[tiles.indexOf(to)] = n;
		swap = `Then: 'Swap the ${lastLabel} for ${to}.'`;
	}
	return { tiles, want, words: words.join('; '), swap };
}
const ORDER_REACT = (c: Ctx): React4 => [
	`${c.She} looks at the plate. 'Is this mine?' Back it goes.`,
	`Two things off. ${c.She} eats it anyway, sighing.`,
	`One small slip. ${c.She} points; you fix it.`,
	kitchen(c) === 'toronto:timmies' ? "'Perfect, thanks! Have a good one!'" : `'${kitchen(c) === 'abjTea' ? 'Mai Shayi, na you!' : 'Your food sweet o!'}'`
];
const by = (c: Ctx, w: Record<Kitchen, string>) => w[kitchen(c)];
function orderCard(id: string, title: string, prompt: (c: Ctx, o: ReturnType<typeof dealOrder>) => string, opts: { twice?: boolean } = {}): CardDef {
	return order(F({ id }), (c) => {
		const o = dealOrder(c, opts);
		return { title, who: whoOf(c, 'customer'), prompt: prompt(c, o), tiles: o.tiles, want: o.want, react: ORDER_REACT(c), recall: recall(c, { three: c.ng ? 'Last time my food correct. Same thing.' : 'Got it right last time! Same again?' }) };
	});
}
const swap = (o: { swap?: string }) => (o.swap ? ' ' + o.swap : '');
const orders: CardDef[] = [
	orderCard('cooks.order.plain', 'Serve the order', (c, o) => `${c.p.name}: '${o.words}.'${swap(o)}`),
	orderCard('cooks.order.rush', 'A takeaway order', (c, o) => `${c.p.name}, ${by(c, { chef: 'danfo waiting', abjTea: 'Oga is calling', phBole: 'keke waiting', 'toronto:timmies': 'late for a streetcar' })}: '${o.words}.'${swap(o)}`),
	orderCard('cooks.order.two', 'For two', (c, o) => `${c.p.name} and a friend, two of each: ${o.words}.${swap(o)}`, { twice: true }),
	orderCard('cooks.order.office', 'An office order', (c, o) => `${c.p.name} orders for the office: ${o.words}.${swap(o)}`),
	orderCard('cooks.order.usual', 'The usual', (c, o) => `${c.p.name}: 'The usual.' Your notebook: ${o.words}.${swap(o)}`),
	orderCard('cooks.order.phone', 'A phone order', (c, o) => `${c.p.name} calls: '${o.words}.' ${c.ng ? 'I dey come.' : 'On my way.'}${swap(o)}`)
];

// ================================================================ steps: each kitchen's own recipes (3 at L1-2, 4 at L3-4, 5 at L5)

const STEP_REACT = (c: Ctx): React4 => [
	kitchen(c) === 'toronto:timmies' ? 'Your manager re-does it, kindly.' : 'The head cook takes over, kindly. Watch and learn.',
	'The first step was right. The rest, practice.',
	'One swap. It still tastes fine.',
	kitchen(c) === 'toronto:timmies' ? "Textbook. 'Nice work, eh.'" : 'Textbook. The pot sings.'
];
const byLevel = (lvl: Level, s: string[]) => {
	const n = lvl <= 2 ? 3 : lvl <= 4 ? 4 : 5;
	return s.length <= n ? s : [...s.slice(0, n - 1), s[s.length - 1]];
};
const recipe = (id: string, jobs: Kitchen[], title: string, prompt: string, list: string[]): CardDef =>
	steps(F({ id, jobs }), (c) => ({ title, who: nobody(kitchen(c) === 'toronto:timmies' ? 'The order screen' : 'The kitchen', kitchen(c) === 'toronto:timmies' ? '☕' : '🍲', 'customer'), prompt, steps: byLevel(c.d.lvl, list), react: STEP_REACT(c) }), { useRegular: false });
const ALL: Kitchen[] = ['chef', 'abjTea', 'phBole', 'toronto:timmies'];
const stepCards: CardDef[] = [
	recipe('cooks.steps.hands', ALL, 'Before you cook', 'Start of your shift in the kitchen. In what order?', ['Wash your hands', 'Tie back your hair', 'Wipe the counter', 'Lay out what you need', 'Start cooking']),
	recipe('cooks.steps.ewedu', ['chef'], 'Ewedu', 'Ewedu for the lunch rush. In what order?', ['Pick the leaves off the stems', 'Wash the leaves', 'Boil with a pinch of potash', 'Whisk with the ijabe', 'Season and serve']),
	recipe('cooks.steps.amala', ['chef'], 'Amala', 'A fresh pot of amala. In what order?', ['Boil the water', 'Add the yam flour bit by bit', 'Turn it hard with the stick', 'Cover and let it steam', 'Turn again and wrap']),
	recipe('cooks.steps.gbegiri', ['chef'], 'Gbegiri', 'Gbegiri soup. In what order?', ['Soak the beans', 'Peel off the skins', 'Boil until soft', 'Mash it smooth', 'Add palm oil and season']),
	recipe('cooks.steps.efo', ['chef'], 'Efo riro', 'Efo riro for the evening. In what order?', ['Wash and cut the greens', 'Fry the pepper in palm oil', 'Add the meat and locust beans', 'Add the greens', 'Stir and serve']),
	recipe('cooks.steps.tea', ['abjTea'], 'A cup of tea', 'Tea for the Director. In what order?', ['Fill the kettle', 'Boil the water', 'Pour it on the tea bag', 'Add tinned milk and sugar', 'Stir and serve']),
	recipe('cooks.steps.egg', ['abjTea'], 'Fried egg', 'Bread and egg, two eggs. In what order?', ['Heat the oil', 'Fry the onions', 'Crack in the eggs', 'Add salt and pepper', 'Fold it and serve with bread']),
	recipe('cooks.steps.spag', ['abjTea'], 'Spaghetti and egg', 'Spaghetti with egg. In what order?', ['Boil the water', 'Put in the spaghetti', 'Drain it', 'Fry it with tomato and pepper', 'Top with the fried egg']),
	recipe('cooks.steps.morning', ['abjTea'], 'Open the tea corner', '7 a.m. at the Secretariat. In what order?', ['Light the stove', 'Fill the kettle', 'Lay out the cups', 'Slice the bread', 'Call the first customers']),
	recipe('cooks.steps.bole', ['phBole'], 'Bole', 'Bole for the evening rush. In what order?', ['Fan the coals', 'Plantain on the grill', 'Turn it', 'Scrape off the black', 'Slice and serve']),
	recipe('cooks.steps.fish', ['phBole'], 'Roast fish', 'A roasted fish for Ngozi. In what order?', ['Clean and gut the fish', 'Season it', 'Onto the grill', 'Turn it once', 'Serve with pepper sauce']),
	recipe('cooks.steps.sauce', ['phBole'], 'Pepper sauce', 'Pepper sauce, the PH way. In what order?', ['Blend the pepper and onions', 'Heat the palm oil', 'Fry the pepper', 'Season it', 'Spoon it over the fish']),
	recipe('cooks.steps.fire', ['phBole'], 'Start the fire', 'Evening. Start the grill. In what order?', ['Clear out the old ash', 'Add fresh charcoal', 'Light it', 'Fan until it glows', 'Start grilling']),
	recipe('cooks.steps.dd', ['toronto:timmies'], 'A two-and-two', 'A medium two-and-two. In what order?', ['Brew a fresh pot', 'Medium cup', 'Two cream', 'Two sugar', 'Lid on']),
	recipe('cooks.steps.sandwich', ['toronto:timmies'], 'Breakfast sandwich', 'A breakfast sandwich. In what order?', ['Toast the muffin', 'Cook the egg', 'Add the cheese', 'Build the sandwich', 'Wrap it']),
	recipe('cooks.steps.iced', ['toronto:timmies'], 'Iced coffee', 'An iced coffee. In what order?', ['Cup of ice', 'Pour the coffee', 'Add the milk', 'Stir', 'Lid and straw']),
	recipe('cooks.steps.close', ['toronto:timmies'], 'Closing up', 'Closing time at the coffee shop. In what order?', ['Empty the coffee pots', 'Wash the pots', 'Wipe the counters', 'Mop the floor', 'Lock up'])
];

// ================================================================ fix: the buka (chef)

const FIX_REACT = R4('Now it is worse. The head cook sighs.', 'Harmless, but still a problem.', 'It works. It cost you.', 'Fixed, cheap and right. The pot sings.');
const fixCard = (id: string, title: string, prompt: string, options: Opt[]): CardDef =>
	choice(F({ id, kind: 'fix', jobs: ['chef'] }), (c) => ({ title, who: nobody('The kitchen', '🍲', 'customer'), prompt, options: upto(c, options), react: FIX_REACT }), { useRegular: false });
const fixes: CardDef[] = [
	fixCard('cooks.fix.salty', 'Too salty', 'The stew is too salty and service is in five minutes.', [
		['More blended tomato and pepper', 3, 'Balanced. Nobody will ever know.'],
		['Add water', 1, 'Now it is salty water.'],
		['Add sugar', 0, 'Now it is salty and sweet. A crime.'],
		["Serve it, they won't notice", 0, 'They noticed. Loudly.']
	]),
	fixCard('cooks.fix.lumps', 'Lumpy amala', 'The amala has lumps and the queue is out the door.', [
		['Turn it hard with the stick, a little hot water', 3, 'Smooth as silk. Abula!'],
		['Sieve it and start again', 2, 'Smooth, but the queue waited.'],
		['Blame the yam flour', 1, 'The yam flour does not care.'],
		['Serve it with the lumps', 0, "'Na stone be this?'"]
	]),
	fixCard('cooks.fix.gas', 'Gas finished', 'The gas finishes with the soup half cooked.', [
		['Switch to the spare cylinder', 3, 'Two minutes. The soup never noticed.'],
		["Borrow from the joint next door", 2, 'It works. Now you owe them.'],
		['Firewood in the backyard', 1, 'It works. Smoke in every eye.'],
		['Serve it half cooked', 0, 'No. Never.']
	]),
	fixCard('cooks.fix.blender', 'No light for the blender', 'NEPA took the light. The pepper is not blended.', [
		['Grind it on the grinding stone', 3, 'The old way. The best way.'],
		['Buy blended pepper at the market', 2, 'Works. Costs, and a walk.'],
		['Wait for NEPA', 1, 'NEPA does not care about your lunch rush.'],
		['Use the pepper whole', 0, 'A whole pepper in someone\'s mouth. Tears.']
	]),
	fixCard('cooks.fix.ewedu', 'Ewedu will not draw', "The ewedu is flat and won't draw.", [
		['A small pinch of potash', 3, 'It draws. Perfect.'],
		['Blend it longer', 2, 'Better. Not perfect.'],
		['More water', 1, 'Now it is green water.'],
		['A spoon of vinegar', 0, 'Nobody has ever wanted sour ewedu.']
	]),
	fixCard('cooks.fix.burnt', 'Burnt at the bottom', 'The stew has burnt at the bottom of the pot.', [
		['Pour the top into a clean pot; leave the bottom', 3, 'No burnt taste. Saved.'],
		['Start again from scratch', 2, 'Works. Costs an hour and a pot of tomatoes.'],
		['Add more spice to hide it', 1, 'Now it is spicy and smoky.'],
		['Stir the burnt bits in', 0, 'The whole pot tastes of smoke.']
	]),
	fixCard('cooks.fix.raw', 'Raw and cooked', 'The new boy is cutting raw chicken on the board for the cooked meat.', [
		['Stop him: a clean board for cooked food', 3, 'Clean board, safe food. He learns.'],
		['Wash the board quickly and carry on', 2, 'Better. A separate board is best.'],
		["Let him finish, it's only once", 0, 'Once is enough to make people sick.'],
		['Shout at him', 1, 'He stops. He is also scared of you now.']
	])
];

// ================================================================ change: the tea corner, the bole spot, the coffee shop

const CHANGE_REACT = (c: Ctx): React4 => [
	`${c.She} counts it twice. ${c.ng ? "'Check am again, abeg.'" : "'Sorry, I think that's off?'"}`,
	`${c.She} smiles. You gave ${c.him} a little extra.`,
	`Correct, but ${c.she} is still counting the coins.`,
	c.ng ? "'Correct! God bless you.'" : "'Perfect, thanks! Have a good one!'"
];
interface Price { item: string; p: number }
/** a few priced items per kitchen, minor units of the shift's currency */
const PRICES: Record<Exclude<Kitchen, 'chef'>, Price[]> = {
	abjTea: [{ item: 'tea', p: 40000 }, { item: 'bread and egg', p: 90000 }, { item: 'spaghetti and egg', p: 120000 }, { item: 'noodles and egg', p: 110000 }, { item: 'akara', p: 50000 }, { item: 'coffee', p: 50000 }],
	phBole: [{ item: 'bole and fish', p: 450000 }, { item: 'bole and pepper sauce', p: 180000 }, { item: 'roasted yam', p: 150000 }, { item: 'a malt', p: 70000 }, { item: 'catfish', p: 350000 }, { item: 'roasted corn', p: 60000 }],
	'toronto:timmies': [{ item: 'a medium coffee', p: 215 }, { item: 'a bagel', p: 285 }, { item: 'a breakfast sandwich', p: 545 }, { item: 'a muffin', p: 225 }, { item: 'an iced coffee', p: 365 }, { item: 'a hot chocolate', p: 265 }]
};
/** what the customer hands over: whole naira notes at home, a $5, $10 or $20 note in Toronto */
const handOver = (c: Ctx, total: number) => (c.ng ? Math.ceil((total + 1000) / 100000) * 100000 : [500, 1000, 2000].find((n) => n > total) ?? 2000);
const paidWith = (c: Ctx, x: number) => (c.ng ? `${c.m(x / 100)}` : `a ${c.m(x / 100)} note`);
/** Toronto rounds cash to 5¢ (no penny); the till shows the rounded total */
const cash = (c: Ctx, x: number) => (c.ng ? x : Math.round(x / 5) * 5);
function till(id: string, title: string, body: (c: Ctx, menu: Price[]) => { prompt: (paid: string, total: string) => string; total: number }): CardDef {
	return change(F({ id, jobs: ['abjTea', 'phBole', 'toronto:timmies'] }), (c) => {
		const menu = PRICES[kitchen(c) as Exclude<Kitchen, 'chef'>];
		const b = body(c, menu);
		const total = cash(c, b.total);
		const paid = handOver(c, total);
		return { title, who: whoOf(c, 'customer'), prompt: b.prompt(paidWith(c, paid), c.m(total / 100)), total: paid - total, react: CHANGE_REACT(c), recall: recall(c) };
	});
}
const tills: CardDef[] = [
	till('cooks.change.one', 'Count the change', (c, m) => {
		const x = c.one('a', m);
		return { prompt: (paid, total) => `${c.p.name} pays for ${x.item}, ${total}, with ${paid}.`, total: x.p };
	}),
	till('cooks.change.two', 'Two things', (c, m) => {
		const a = c.one('a', m), b = c.one('b', m.filter((x) => x !== a));
		return { prompt: (paid, total) => `${c.p.name} has ${a.item} and ${b.item}: ${total} in all. ${c.She} pays with ${paid}.`, total: a.p + b.p };
	}),
	till('cooks.change.double', 'Two of the same', (c, m) => {
		const a = c.one('a', m);
		return { prompt: (paid, total) => `${cap(a.item)} twice, for ${c.p.name} and a friend: ${total}. Paid with ${paid}.`, total: a.p * 2 };
	}),
	till('cooks.change.office', 'For the office', (c, m) => {
		const a = c.one('a', m.slice(0, 3));
		const n = c.d.lvl >= 3 ? 3 : 2;
		return { prompt: (paid, total) => `${c.p.name} buys ${a.item} each for ${n} colleagues: ${total}. Paid with ${paid}.`, total: a.p * n };
	}),
	till('cooks.change.extra', 'With an extra', (c, m) => {
		const a = c.one('a', m);
		const extra = c.ng ? 20000 : 50;
		return { prompt: (paid, total) => `${c.p.name}: ${a.item}, plus an extra ${c.ng ? 'egg' : 'shot'} (${c.m(extra / 100)}). That is ${total}. Paid with ${paid}.`, total: a.p + extra };
	}),
	till('cooks.change.round', 'Keep it simple', (c, m) => {
		const a = c.one('a', m), b = c.one('b', m.filter((x) => x !== a));
		return { prompt: (paid, total) => `${c.p.name} orders ${a.item} and ${b.item}, ${total}, and hands you ${paid}.`, total: a.p + b.p };
	})
];

// ================================================================ crowd: the celebrity chef (chef L5)

const AUD = () => nobody('The audience', '📺', 'customer');
const CROWD_REACT = R4('The comments are not kind.', 'A few likes. Mostly confused.', 'Good numbers.', 'The comments are mad! Everybody wants the recipe.');
const crowd = (id: string, title: string, prompt: string, options: Opt[]): CardDef =>
	choice(F({ id, kind: 'crowd', jobs: ['chef'], minLevel: 5 }), () => ({ title, who: AUD(), prompt, options, react: CROWD_REACT }), { useRegular: false });
const crowds: CardDef[] = [
	crowd('cooks.crowd.aunties', 'The aunties', "The cooking show's studio audience is mostly aunties in gele. Which dish?", [
		['Efo riro with assorted meat', 3, "The aunties stand up. One tries to take the pot home."],
		['Jollof, the party way', 2, 'Loved, but they have opinions about your pepper.'],
		['Spaghetti bolognese', 1, "'Is this one Nigerian food?'"],
		['Avocado toast', 0, 'Silence. An auntie leaves to make a phone call.']
	]),
	crowd('cooks.crowd.yaba', 'The Yaba crowd', "Tonight's video is for students in Yaba. Which one?", [
		['Amala at 2 a.m.: the student budget way', 3, 'Millions of views. Every hostel is cooking.'],
		['A five-course tasting menu', 0, "'Na who get this money?'"],
		['Jollof with whatever is in the fridge', 2, 'Relatable. Big numbers.'],
		['Pepper soup for one', 1, 'Nice. Not quite the vibe.']
	]),
	crowd('cooks.crowd.diaspora', 'Homesick viewers', 'A livestream for viewers in London, Toronto and Houston. They are homesick. Which dish?', [
		["Jollof the way your mum made it", 3, 'The comments are crying. In a good way.'],
		['A fusion jollof sushi', 1, 'Interesting. Confusing. Some anger.'],
		['How to cook with only foreign ingredients', 2, 'Useful, and they appreciate it.'],
		['A plain salad', 0, 'Nobody is homesick for salad.']
	]),
	crowd('cooks.crowd.kids', 'Kids in the kitchen', "A Saturday kids' cooking class. Which dish?", [
		['Puff-puff: easy, fun, sweet', 3, 'Sticky hands, happy faces.'],
		['Pepper soup', 0, 'Tears. Not the happy kind.'],
		['Fried rice', 2, 'Good, with a lot of help.'],
		['Ewedu with the ijabe', 1, 'They love the ijabe. The ewedu, less.']
	]),
	crowd('cooks.crowd.gym', 'The gym crowd', 'A sponsored video for a gym crowd. Which dish?', [
		['Grilled fish with vegetable sauce', 3, "'Gains and taste!' The comments approve."],
		['Fried plantain and fried chicken', 0, 'Delicious. Not on brief.'],
		['Moi moi with boiled egg', 2, 'Protein, and very Nigerian. Approved.'],
		['A big bowl of amala', 1, 'Some love it. Some count the calories.']
	]),
	crowd('cooks.crowd.wedding', 'The wedding', 'You cook for a Lagos wedding. Two thousand guests, all hungry. Which menu?', [
		['Party jollof, fried rice, small chops, moi moi', 3, 'Nobody went home hungry. Some took plates.'],
		['A three-course French menu', 0, "'Where is the jollof?' Chaos."],
		['Pounded yam and egusi only', 2, 'Delicious. The jollof fans are upset.'],
		['Small chops only', 1, 'Lovely, but where is the food?']
	])
];

// ================================================================ reply: the Mai Shayi (abjTea from L3)

const TEA_REACT = R4('The office will talk about it.', 'It will do.', 'Good.', "'Mai Shayi, na you!'");
const teaTalk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }, regular?: string): CardDef =>
	choice(F({ id, kind: 'reply', jobs: ['abjTea'], minLevel: 3, ...(regular ? { regular } : {}) }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'customer'), prompt: b.prompt, options: b.options, react: TEA_REACT, recall: recall(c) };
	});
const teaReplies: CardDef[] = [
	teaTalk('cooks.reply.write', 'Write it down', (c) => ({
		prompt: `${c.p.name}, the Director's driver: 'Write it down. Oga will pay at month end.' Oga still owes for March.`,
		options: [
			["I'll write it. March's balance first, please.", 3, "'Fair. I go tell Oga.' March is paid on Friday."],
			['No credit today.', 2, 'Fair. A little cold.'],
			['Your Oga is my biggest debtor.', 1, 'True. Now the whole floor knows.'],
			['Tell your Oga to come himself.', 0, 'Oga does not come. Neither does the money.']
		]
	})),
	teaTalk('cooks.reply.special', 'Make it special', (c) => ({
		prompt: `${c.p.name}: 'Mai Shayi, make am special. Oga dey wait.'`,
		options: [
			['Special coming: two eggs, extra onions, hot bread.', 3, "'Correct!' Oga sends a thank-you."],
			['Everything I make is special.', 2, 'True. A bit slow.'],
			['Special costs double.', 1, 'Oga can afford it. He grumbles anyway.'],
			['Tell Oga to wait his turn.', 0, 'Oga does not like waiting. Or you.']
		]
	})),
	teaTalk('cooks.reply.salary', 'Salary never come', (c) => ({
		prompt: `${c.p.name}: 'The ministry has not paid salaries since March. Can I owe you?'`,
		options: [
			["I'll write it in the book. Pay me when the salary comes.", 3, "'God bless you, Mai Shayi.' Paid in full in June."],
			['Half now, half later.', 2, 'Fair. Everybody survives.'],
			['Since March? Ah!', 1, 'Sympathy, but no tea.'],
			['No money, no tea.', 0, 'True. Cold.']
		]
	})),
	teaTalk('cooks.reply.clean', 'Clean water?', (c) => ({
		prompt: `A new officer, ${c.p.name}: 'Is this tea made with clean water?'`,
		options: [
			['Yes. Boiled, from the sealed water. See the kettle.', 3, "'Okay! Tea, please.' A new regular."],
			['Na the same water everybody drink.', 1, "'That is not an answer.'"],
			['If you no trust me, go elsewhere.', 0, 'There is nowhere else on this floor.'],
			['Boiled for ten minutes.', 2, "'Good.'"]
		]
	})),
	teaTalk('cooks.reply.oat', 'Oat milk?', (c) => ({
		prompt: `${c.p.name}, just back from studying abroad: 'Do you have oat milk?'`,
		options: [
			['No oat milk. Tinned milk. Try it, you will like it.', 3, "'Hmm. It's actually very good.' A convert."],
			['Oat? Like horse food?', 1, 'A laugh from the queue.'],
			['Abroad don spoil you.', 2, 'Banter. They order tea.'],
			["We don't serve people like you.", 0, 'Too far. They leave.']
		]
	})),
	teaTalk('cooks.reply.bread', 'Hard bread', (c) => ({
		prompt: `${c.p.name}: 'Why your bread dey hard today?'`,
		options: [
			["Sorry, it's yesterday's. Fresh bread comes at ten.", 3, "'Okay. I'll take it toasted.'"],
			['Na the harmattan.', 2, 'Partly true. The harmattan is guilty of many things.'],
			['Your teeth are soft.', 0, 'The queue gasps.'],
			['Hard bread, strong teeth.', 1, 'A laugh. Still hard bread.']
		]
	})),
	teaTalk('cooks.reply.honourable', 'The Honourable', () => ({
		prompt: "The Honourable: 'Twelve cups of tea for my team. Put it on my account.'",
		options: [
			['Twelve cups coming. I will bring the account book to sign.', 3, "He signs. 'You run a tight ship, Mai Shayi.'"],
			['Yes, Honourable!', 2, 'Twelve cups. No signature. Hmm.'],
			['Your account is already full, sir.', 1, 'True. A tense silence.'],
			['Cash first, Honourable.', 0, 'The Honourable does not carry cash.']
		]
	}), 'honourable')
];

// ================================================================ more (variety)

const moreFixes: CardDef[] = [
	fixCard('cooks.fix.fly', 'Flies everywhere', 'Flies are gathering over the open pots before lunch.', [
		['Cover every pot and clean the counter', 3, 'Covered and clean. Customers notice.'],
		['Wave them away with a cloth', 1, 'They come back. With friends.'],
		['Spray insecticide near the food', 0, 'Never spray near food.'],
		['Hang a net over the serving area', 2, 'Helps. Cover the pots too.']
	]),
	fixCard('cooks.fix.thin', 'Watery egusi', "The egusi soup is too watery and the lunch rush is starting.", [
		['Let it simmer down, add a little more ground egusi', 3, 'Thick and rich. Perfect.'],
		['Add flour', 1, 'Thick, and tastes of flour.'],
		['Serve it as a drink', 0, 'Nobody wants egusi tea.'],
		['Serve smaller portions', 2, 'Clever. Still watery.']
	])
];
const moreTea: CardDef[] = [
	teaTalk('cooks.reply.jumuah', "Jumu'ah", (c) => ({
		prompt: `${c.p.name}: 'Mai Shayi, it's almost Jumu'ah. Keep my bread, I'll come back after prayers.'`,
		options: [
			["No wahala. I'll keep it warm for you.", 3, 'Warm bread after prayers. A loyal customer.'],
			['First come, first served.', 1, 'Fair. A bit cold.'],
			['Pay now, then go.', 2, 'Fine. Practical.'],
			['Sell it to someone else.', 0, 'Unkind. And noticed.']
		]
	})),
	teaTalk('cooks.reply.diet', 'No sugar', (c) => ({
		prompt: `${c.p.name}: 'The doctor said no sugar. But tea without sugar is punishment.'`,
		options: [
			["Try it with a little more milk and ginger. Doctor's orders.", 3, "'Hmm. Not bad.' A healthier regular."],
			['One sugar will not kill you.', 0, 'Not your call. The doctor said no.'],
			['Then drink water.', 1, 'Short. Sad.'],
			['Try honey? Ask your doctor.', 2, 'Fair advice.']
		]
	}))
];

export default [...orders, ...stepCards, ...fixes, ...tills, ...crowds, ...teaReplies, ...moreFixes, ...moreTea] satisfies CardDef[];
