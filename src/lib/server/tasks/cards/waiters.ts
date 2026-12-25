/**
 * Waiters (WORK-SPEC §3.3 rows 4, 23, 33; §3.4; owner W). Jobs: waiter (the hotel, Lagos), abjWaiter (Maitama lounge),
 * phWaiter (Rumuola lounge). Kinds: order, reply, first (pick two from L4). The reward is the guest's tip; in `first`
 * it comes from the tables as a whole (§5.2). No drink brand is named: "malt", "a cold beer", "palm wine".
 */
import { choice, fam, first, nobody, order, recall, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('waiters');
type Venue = 'waiter' | 'abjWaiter' | 'phWaiter';
const venue = (c: Ctx): Venue => (c.d.job === 'abjWaiter' || c.d.job === 'phWaiter' ? c.d.job : 'waiter');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];

// ================================================================ the menus

interface Dish { name: string; /** the "no X" version, shown as its own tile from L3 */ no?: string }
const MENU: Record<Venue, Dish[]> = {
	waiter: [
		{ name: 'Chapman', no: 'Chapman, no ice' }, { name: 'Zobo' }, { name: 'Palm wine' }, { name: 'Bottled water' },
		{ name: 'Small chops platter' }, { name: 'Suya', no: 'Suya, no onions' }, { name: 'Peppered snail' }, { name: 'Fried rice' },
		{ name: 'Jollof rice', no: 'Jollof, no plantain' }, { name: 'Asun' }, { name: 'Malt' }, { name: 'Fresh juice' }
	],
	abjWaiter: [
		{ name: 'Goat meat pepper soup', no: 'Pepper soup, mild' }, { name: 'Suya', no: 'Suya, no onions' }, { name: 'Kilishi' }, { name: 'Asun' },
		{ name: 'Chapman', no: 'Chapman, no ice' }, { name: 'Zobo' }, { name: 'Kunu' }, { name: 'Small chops platter' },
		{ name: 'Nkwobi' }, { name: 'Malt' }, { name: 'Bottled water' }, { name: 'Fresh juice' }
	],
	phWaiter: [
		{ name: 'Catfish pepper soup', no: 'Pepper soup, mild' }, { name: 'Bole and fish' }, { name: 'Nkwobi' }, { name: 'Isi ewu' },
		{ name: 'Chapman', no: 'Chapman, no ice' }, { name: 'Palm wine' }, { name: 'Malt' }, { name: 'Bottled water' },
		{ name: 'Suya', no: 'Suya, no onions' }, { name: 'Plantain chips' }, { name: 'Cold beer' }, { name: 'Zobo' }
	]
};

/**
 * Deals an order (§3.2 K2): L1-2 two items from 6 tiles; L3-4 three from 8, one of them a "no X"; L5 four from 9 with a
 * late swap. Returns the tiles, the want map (tile index → count) and the words of the order.
 */
function dealOrder(c: Ctx, o: { twice?: boolean } = {}): { tiles: string[]; want: Record<number, 1 | 2>; words: string; swap?: string } {
	const menu = MENU[venue(c)];
	const nTiles = c.d.lvl <= 2 ? 6 : c.d.lvl <= 4 ? 8 : 9;
	const nWant = c.d.lvl <= 2 ? 2 : c.d.lvl <= 4 ? 3 : 4;
	// pick the wanted dishes first, then fill the tiles
	const start = c.int('start', 0, menu.length - 1);
	const picked = Array.from({ length: nWant }, (_, k) => menu[(start + k * 5) % menu.length]);
	const withNo = c.d.lvl >= 3 ? picked.find((d) => d.no) : undefined;
	const tilesSet: string[] = [];
	const add = (t: string) => { if (!tilesSet.includes(t)) tilesSet.push(t); };
	for (const d of picked) { add(d.name); if (d.no && c.d.lvl >= 3) add(d.no); }
	for (let k = 0; tilesSet.length < nTiles && k < menu.length * 2; k++) add(menu[(start + 3 + k * 7) % menu.length].name);
	const tiles = tilesSet.slice(0, nTiles);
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
		// the late swap: the last item becomes another dish already on the tiles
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
	`The table looks at the food. 'Is this our order?' Back to the kitchen.`,
	`Two things off. ${c.She} sighs, kindly.`,
	`One small slip, quickly swapped.`,
	`Exactly what they asked for. 'Ah, you sabi this work!'`
];
function orderCard(id: string, title: string, prompt: (c: Ctx, o: ReturnType<typeof dealOrder>) => string, opts: { twice?: boolean; regular?: string; cities?: CardDef['cities'] } = {}): CardDef {
	return order(F({ id, ...(opts.regular ? { regular: opts.regular } : {}), ...(opts.cities ? { cities: opts.cities } : {}) }), (c) => {
		const o = dealOrder(c, { twice: opts.twice });
		return { title, who: whoOf(c, 'guest'), prompt: prompt(c, o), tiles: o.tiles, want: o.want, react: ORDER_REACT(c), recall: recall(c, { three: 'You brought it correct last time. Same again.', two: 'Last time was correct. Sharp sharp today.' }) };
	});
}
const orders: CardDef[] = [
	orderCard('waiters.order.table', 'Take the order', (c, o) => `Table ${c.int('t', 2, 9)}: ${o.words}.${o.swap ? ' ' + o.swap : ''}`),
	orderCard('waiters.order.guest', 'Take the order', (c, o) => `${c.p.name}: '${o.words}, please.'${o.swap ? ' ' + o.swap : ''}`),
	orderCard('waiters.order.couple', 'A table for two', (c, o) => `A couple by the window: ${o.words}.${o.swap ? ' ' + o.swap : ''}`),
	orderCard('waiters.order.party', 'Birthday table', (c, o) => `Birthday table, two of each: ${o.words}.${o.swap ? ' ' + o.swap : ''}`, { twice: true }),
	orderCard('waiters.order.rush', 'A quick lunch', (c, o) => `${c.p.name}, on a lunch break: '${o.words}.'${o.swap ? ' ' + o.swap : ''}`),
	orderCard('waiters.order.again', 'Same again', (c, o) => `${c.p.name}, round two: '${o.words}.'${o.swap ? ' ' + o.swap : ''}`),
	orderCard('waiters.order.best', 'Bring the best', (c, o) => `The Honourable: 'Bring the best: ${o.words}.'${o.swap ? ' ' + o.swap : ''}`, { regular: 'honourable', cities: ['abuja'] })
];

// ================================================================ reply (3 at L1-2, 4 from L3)

const GUEST_REACT = R4('A frosty table.', 'It will do.', 'Good.', 'Smooth. Five-star service.');
function talk(id: string, title: string, body: (c: Ctx, v: Venue) => { prompt: string; options: Opt[] }, o: { regular?: string; cities?: CardDef['cities'] } = {}): CardDef {
	return choice(F({ id, kind: 'reply', ...(o.regular ? { regular: o.regular } : {}), ...(o.cities ? { cities: o.cities } : {}) }), (c) => {
		const b = body(c, venue(c));
		return { title, who: whoOf(c, 'guest'), prompt: b.prompt, options: upto(c, b.options), react: GUEST_REACT, recall: recall(c) };
	});
}
const replies: CardDef[] = [
	talk('waiters.reply.jollof', 'Party or hotel?', (c, v) => ({
		prompt: v === 'waiter' ? `${c.p.name}: 'Is this jollof party jollof or hotel jollof?'` : `${c.p.name}: 'This pepper soup, is it pepper soup or just soup?'`,
		options: [
			[v === 'waiter' ? 'Hotel kitchen, party smoke. Try a spoon first?' : 'Proper pepper soup. Shall I bring a small bowl to taste?', 3, `${c.She} tastes. ${c.She} orders two.`],
			["It's the best in Nigeria.", 2, `'We'll see.' ${c.She} orders it anyway.`],
			['I no know, I no dey chop am.', 0, `${c.She} orders bread.`],
			['Party jollof is overrated.', 1, 'A long debate. No order yet.']
		]
	})),
	talk('waiters.reply.prices', 'The menu with prices', (c) => ({
		prompt: `${c.p.name}: 'Bring the menu wey get price. Not the fine one.'`,
		options: [
			["Here you are. Prices on the right, and today's specials.", 3, `${c.She} smiles. No surprises at the end.`],
			['All our menus have prices.', 2, 'True. Slightly frosty.'],
			['If you ask the price, you cannot afford it.', 0, `${c.She} leaves. With friends.`],
			['The price is on your face, ma.', 1, 'Nobody knows what that means.']
		]
	})),
	talk('waiters.reply.split', 'Split the bill', (c, v) => ({
		prompt: v === 'phWaiter' ? `The oil-company table wants the bill split six ways. One of them only had water.` : `A table of six wants the bill split. One of them only had water.`,
		options: [
			['Of course. Shall I split it by what each person had?', 3, 'Everyone pays for their own. The water man is very grateful.'],
			['Six equal parts.', 1, 'The water man pays for five pepper soups. He is quiet.'],
			['We only do one bill.', 0, 'A long, loud argument about who pays.'],
			['Let me bring six bills.', 2, 'Fine, if slow.']
		]
	})),
	talk('waiters.reply.hot', 'Too hot!', (c, v) => ({
		prompt: `${c.p.name}, eyes watering: 'This ${v === 'waiter' ? 'suya' : 'pepper soup'} is too hot!'`,
		options: [
			["So sorry. Cold water now, and I'll bring a milder one.", 3, `${c.She} recovers. 'Thank you. You saved my life.'`],
			['Na so e dey be.', 1, 'True. Not helpful.'],
			['Drink palm wine, it helps.', 2, 'It sort of helps.'],
			["Hot? That's the mild one.", 0, `${c.She} does not order a second one.`]
		]
	})),
	talk('waiters.reply.chops', 'Where the small chops?', (c) => ({
		prompt: `${c.p.name}: 'My guy, where the small chops? We order since.'`,
		options: [
			["Let me check the kitchen now. Two minutes, sir.", 3, "You check. It's ready. It arrives hot."],
			['Coming right up, sir.', 2, 'It came up. Eventually.'],
			['The kitchen is slow today.', 1, 'True. Now everyone is grumpy.'],
			['Have you tried patience?', 0, 'They try the restaurant next door.']
		]
	})),
	talk('waiters.reply.vip', 'I am with the Commissioner', (c) => ({
		prompt: `A man at the door: 'I'm with the Commissioner. Seat us now.' Two tables are waiting.`,
		options: [
			["Welcome, sir. You're next after these two tables.", 3, 'He waits. The Commissioner never comes.'],
			['Yes sir! Right this way!', 0, 'The two tables leave. Loudly.'],
			['Which Commissioner?', 1, 'A long list of names. Still no table.'],
			['Can I get you a drink while you wait?', 2, 'He accepts. He waits, holding a Chapman.']
		]
	})),
	talk('waiters.reply.best', 'Best at cheapest', (c, v) => ({
		prompt: `${c.p.name}: 'Bring your best ${v === 'phWaiter' ? 'pepper soup' : 'wine'} at your cheapest price.'`,
		options: [
			["Our house one is the best value. Shall I bring it?", 3, `${c.She} tastes. 'Correct. Bring two.'`],
			['The best is the most expensive, sir.', 1, 'True. He orders water.'],
			['Cheapest and best? Pick one.', 0, 'He picks the door.'],
			['Let me ask the chef what is good today.', 2, 'The chef recommends. Good choice.']
		]
	})),
	talk('waiters.reply.photo', 'One photo', (c) => ({
		prompt: `${c.p.name}: 'Abeg, snap us. Make the lighting give.' You have three trays waiting.`,
		options: [
			['One quick photo, then your food is coming!', 3, 'Great photo. The food arrives warm.'],
			['Ten photos, from every angle.', 1, 'Great photos. Cold food at three tables.'],
			["I'm busy.", 0, 'They take a selfie. With a frown.'],
			['After I serve these trays?', 2, 'Fair. They wait.']
		]
	})),
	talk('waiters.reply.ronke', 'Put it on your account', () => ({
		prompt: "Madam Ronke: 'You have a kind face. Put my bill on your account. I'll send it tomorrow.'",
		options: [
			["Sorry, ma. Bills are paid at the table. Card or transfer?", 3, "She pays. 'Hmm. You're wiser than you look.'"],
			['Yes ma, no wahala.', 0, "Her number now belongs to a POS line in Ogba."],
			['My face is kind, but my account is empty.', 2, 'She laughs. She pays.'],
			['Tomorrow? Which tomorrow?', 1, 'She does not answer that.']
		]
	}), { regular: 'madamRonke', cities: ['lagos'] }),
	talk('waiters.reply.jide', 'Agent Jide', () => ({
		prompt: "\"Agent\" Jide, between sips: 'Canada visa in two weeks. No interview. Just bring passport and ₦1.2m. You want?'",
		options: [
			['No thank you, sir. Your Chapman is coming.', 3, "'Your loss.' It is not."],
			['Two weeks? Give me your number.', 0, 'You lose ₦1.2m. And a passport.'],
			['Which embassy works in two weeks?', 2, "'My own embassy.' Exactly."],
			['Can I pay in small chops?', 1, 'He considers it.']
		]
	}), { regular: 'agentJ', cities: ['lagos'] }),
	talk('waiters.reply.honourable', 'The Honourable', () => ({
		prompt: "The Honourable: 'Clear that table. My people are coming.' Four guests are still eating there.",
		options: [
			["They're finishing, sir. Your window table is next.", 3, "'Hmm. Okay. Window is fine.'"],
			['Yes sir, clearing now.', 0, 'Four guests with forks in the air. They leave no tip, and a review.'],
			["Do you have a booking, sir?", 1, "'Do I need one?' You both know the answer."],
			["Give me ten minutes, sir.", 2, "'Five.'"]
		]
	}), { regular: 'honourable', cities: ['abuja'] }),
	talk('waiters.reply.ngozi', 'Ngozi has opinions', () => ({
		prompt: "Ngozi, the bole queen: 'Your catfish pepper soup is sweet. But my bole is sweeter. Tell your chef.'",
		options: [
			["I'll tell him. Maybe a bole night here, with you?", 3, "'Now you're talking. Garden City business!'"],
			['Our chef is the best in PH.', 1, "'Then let him come and fight me.'"],
			['Nobody asked you.', 0, 'She asks for the manager.'],
			["I'll pass it on.", 2, "'Make sure.'"]
		]
	}), { regular: 'ngozi', cities: ['ph'] })
];

// ================================================================ first (pick two from L4)

const FLOOR = () => nobody('The floor', '🍽️', 'guest');
const FIRST_REACT: React4 = ['The floor sulks. Three tables wave at once.', 'The second call was right. The first one waited.', 'Right first. The second was close.', 'The floor runs like clockwork.'];
const firsts: CardDef[] = [
	first(F({ id: 'waiters.first.tables' }), (c) => ({ title: 'Which table first?', who: FLOOR(), prompt: 'Four tables want you. Which first?', people: [
		[`Table ${c.int('a', 2, 3)}: waiting twenty minutes for food`, 1],
		[`Table ${c.int('b', 7, 9)}: wants the bill to go`, 2],
		["Table 5: 'I'm with the Commissioner', just sat down", 0],
		['Table 6: wants more napkins', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'waiters.first.glass' }), () => ({ title: 'What first?', who: FLOOR(), prompt: 'It is busy. What do you deal with first?', people: [
		['A broken glass on the floor where people walk', 1],
		['A table whose food is ready at the kitchen pass', 2],
		['A guest asking for the WiFi password', 0],
		['A guest who wants a photo with you', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'waiters.first.nuts' }), (c) => ({ title: 'What first?', who: FLOOR(), prompt: 'Four calls at once. Which first?', people: [
		[`A guest says the sauce has ${c.ng ? 'groundnuts' : 'nuts'}, and she is allergic`, 1],
		['A table waiting ten minutes to order', 2],
		['A man who wants the music louder', 0],
		['A table asking for toothpicks', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'waiters.first.elder' }), () => ({ title: 'Who first?', who: FLOOR(), prompt: 'Who do you help first?', people: [
		['An elderly guest struggling with the steps', 1],
		["A table whose drinks you promised five minutes ago", 2],
		['A guest who wants to change tables for the view', 0],
		['A guest asking for the manager to complain about the AC', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'waiters.first.spill' }), () => ({ title: 'What first?', who: FLOOR(), prompt: 'Chaos at the bar. What first?', people: [
		['Hot soup spilled on a guest', 1],
		['The kitchen calling: two plates going cold', 2],
		["A guest asking if the chef is single", 0],
		['A guest wants the menu in a bigger font', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'waiters.first.close' }), () => ({ title: 'Closing time', who: FLOOR(), prompt: 'Thirty minutes to closing. What first?', people: [
		['A guest who has been waiting for the bill for ten minutes', 1],
		['A table that ordered dessert just now', 2],
		['Stacking the chairs on the empty tables', 0],
		['Counting your tips', 0]
	], react: FIRST_REACT }))
];

// ================================================================ more (variety)

const moreReplies: CardDef[] = [
	talk('waiters.reply.cold', 'It is cold', (c) => ({
		prompt: `${c.p.name}: 'This food is cold.'`,
		options: [
			["So sorry. I'll take it back and bring it hot, quickly.", 3, `Hot food, five minutes. ${c.She} is happy.`],
			['It was hot when it left the kitchen.', 1, 'It is cold now.'],
			['Cold food is good for the heat.', 0, 'Nobody believes that.'],
			['Let me heat it in the kitchen.', 2, 'Fine. Slower.']
		]
	})),
	talk('waiters.reply.allergy', 'An allergy', (c) => ({
		prompt: `${c.p.name}: 'I'm allergic to ${c.ng ? 'groundnuts' : 'nuts'}. Is there any in the sauce?'`,
		options: [
			["Let me ask the chef and check the recipe before you order.", 3, 'There was. A safe dish instead.'],
			['I think no.', 0, 'Never guess an allergy.'],
			['Just eat around it.', 0, 'No.'],
			['Order the grilled fish, it is plain.', 2, 'Probably safe. Checking is safer.']
		]
	})),
	talk('waiters.reply.birthday', 'A surprise', (c) => ({
		prompt: `${c.p.name} whispers: 'It's my wife's birthday. Can you do something special?'`,
		options: [
			['A small cake with a candle, and we sing. Ten minutes?', 3, 'The whole lounge sings. She cries. Happy tears.'],
			['Special costs extra.', 1, 'True. Mood-killer.'],
			['We don\'t do that.', 0, 'A flat evening.'],
			["I'll tell the band to play something.", 2, 'Sweet.']
		]
	}))
];
const moreFirsts: CardDef[] = [
	first(F({ id: 'waiters.first.choke' }), () => ({ title: 'What first?', who: FLOOR(), prompt: 'Four calls. Which first?', people: [
		['A guest coughing hard and holding their throat', 1],
		['A table whose bill is wrong', 2],
		['A guest asking for a phone charger', 0],
		['A guest who wants the AC colder', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'waiters.first.rain' }), () => ({ title: 'Rain!', who: FLOOR(), prompt: 'Sudden rain on the outdoor tables. What first?', people: [
		['The table with an old couple and a baby', 1],
		['The table with phones and laptops out', 2],
		['The empty tables', 0],
		['Folding the umbrellas', 0]
	], react: FIRST_REACT }))
];

export default [...orders, ...replies, ...firsts, ...moreReplies, ...moreFirsts] satisfies CardDef[];
