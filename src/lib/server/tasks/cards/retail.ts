/**
 * Retail abroad (WORK-SPEC §3.3 rows 42, 59; §3.4; owner W). Jobs: london:retail (the supermarket), houston:retail (the
 * grocery). Kinds: change, spot, reply; sort from L3. Ships with tasks off (O7). The reward is the store's team bonus: no
 * customer pays you (§5.2). No store or product brand. Alcohol: ID when unsure (UK stores ask anyone who looks under 25;
 * the legal age is 18 in the UK and 21 in Texas).
 */
import { change, choice, fam, nobody, recall, sort, spot, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('retail');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const uk = (c: Ctx) => c.d.city === 'london';
const TILL = () => nobody('Your till', '🛒', 'customer');

// ================================================================ change

const CHANGE_REACT = (c: Ctx): React4 => [`${c.She} counts it. 'Sorry, I think that's off?'`, `Over by ${uk(c) ? '5p' : 'a cent'}. ${c.She} hands it back, kindly.`, `Right, but ${c.she} now has a pocket full of coins.`, uk(c) ? "'Lovely, cheers!'" : "'Thank you, sugar!'"];
const till = (id: string, title: string, body: (c: Ctx) => { price: number; paid: number; what: string }): CardDef =>
	change(F({ id }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'customer'), prompt: `${b.what} ${c.m(b.price / 100)}. ${c.p.name} pays with a ${c.m(b.paid / 100)} note.`, total: b.paid - b.price, react: CHANGE_REACT(c), recall: recall(c) };
	});
/** a price in minor units, in 5p / 5¢ steps (so the change stays a handful of coins) */
const price = (c: Ctx, label: string, lo: number, hi: number) => 5 * c.int(label, lo * 20, hi * 20);
const note = (p: number) => [500, 1000, 2000].find((n) => n > p) ?? 2000;
const changes: CardDef[] = [
	till('retail.change.basket', 'Count the change', (c) => { const p = price(c, 'p', 3, 9); return { price: p, paid: note(p), what: 'A small basket:' }; }),
	till('retail.change.lunch', 'A lunch deal', (c) => { const p = price(c, 'p', 3, 6); return { price: p, paid: note(p), what: 'Sandwich, drink and crisps:' }; }),
	till('retail.change.big', 'A bigger shop', (c) => { const p = price(c, 'p', 11, 19); return { price: p, paid: 2000, what: 'A week\'s veg and rice:' }; }),
	till('retail.change.bread', 'Reduced bread', (c) => { const p = price(c, 'p', 1, 4); return { price: p, paid: note(p), what: uk(c) ? 'Two yellow-sticker loaves and milk:' : 'Day-old bread and milk:' }; }),
	till('retail.change.plantain', 'Plantain and pepper', (c) => { const p = price(c, 'p', 4, 9); return { price: p, paid: note(p), what: 'Plantain, scotch bonnets and tomatoes:' }; }),
	till('retail.change.flowers', 'Flowers', (c) => { const p = price(c, 'p', 6, 14); return { price: p, paid: 2000, what: 'A bunch of flowers and a card:' }; })
];

// ================================================================ spot

const SPOT_REACT: React4 = ['That was fine. The problem left the store.', 'Found on a second look.', 'Good catch.', 'Caught at the till. The supervisor nods.'];
const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const L = (c: Ctx, a: string, b: string, cc: string) => (c.d.lvl <= 2 ? a : c.d.lvl <= 4 ? b : cc);
const check = (id: string, title: string, body: (c: Ctx) => { prompt: string; ok: string[]; bad: string; why: string }): CardDef =>
	spot(F({ id }), (c) => {
		const b = body(c);
		const s = place(c, b.ok.slice(0, rowsFor(c) - 1), b.bad);
		return { title, who: TILL(), prompt: b.prompt, ...s, keep: true, react: SPOT_REACT, why: b.why };
	}, { useRegular: false });
const spots: CardDef[] = [
	check('retail.spot.bag', 'Bagging area', (c) => ({ prompt: "'Unexpected item in the bagging area.' Scanned: bread, milk, eggs. Which one is in the bag but not scanned?", ok: ['Bread', 'Milk', 'Eggs', 'The bag itself', 'The receipt'], bad: L(c, 'A bottle of wine', 'A pack of razors', 'A second pack of eggs'), why: 'Scanned, with a smile. No drama.' })),
	check('retail.spot.date', 'Check the dates', (c) => ({ prompt: `Today is 13 Oct. Which item comes off the shelf?`, ok: ['Yoghurt · use by 18 Oct', 'Milk · use by 16 Oct', 'Chicken · use by 15 Oct', 'Juice · best before Dec', 'Cheese · use by 20 Oct'], bad: L(c, 'Ham · use by 2 Oct', 'Salad · use by 12 Oct', 'Fish · use by 13 Oct, opened pack'), why: 'Off the shelf. Nobody gets ill.' })),
	check('retail.spot.price', 'The price', (c) => ({ prompt: 'Shelf labels against the till. Which one is not matching?', ok: [uk(c) ? 'Rice · shelf £4.50 · till £4.50' : 'Rice · shelf $4.50 · till $4.50', uk(c) ? 'Oil · shelf £3.20 · till £3.20' : 'Oil · shelf $3.20 · till $3.20', uk(c) ? 'Beans · shelf 85p · till 85p' : 'Beans · shelf 85¢ · till 85¢', uk(c) ? 'Bread · shelf £1.40 · till £1.40' : 'Bread · shelf $1.40 · till $1.40', uk(c) ? 'Eggs · shelf £2.10 · till £2.10' : 'Eggs · shelf $2.10 · till $2.10'], bad: L(c, uk(c) ? 'Tea · shelf £2.00 · till £20.00' : 'Tea · shelf $2.00 · till $20.00', uk(c) ? 'Tea · shelf £2.00 · till £2.50' : 'Tea · shelf $2.00 · till $2.50', uk(c) ? 'Tea · shelf £2.00 (offer ended Sunday) · till £2.40' : 'Tea · shelf $2.00 (sale ended Sunday) · till $2.40'), why: 'The customer pays the shelf price. The label gets fixed.' })),
	check('retail.spot.note', 'A fake note', (c) => ({ prompt: `Notes in the till. Which ${uk(c) ? '£20' : '$20'} do you call the supervisor about?`, ok: ['See-through window, clear', 'Hologram changes when tilted', 'Raised print under your thumb', 'Serial numbers match', 'Feels like the others'].map((x, k) => `Note ${k + 1}: ${x}`), bad: `Note 6: ${L(c, 'Feels like paper, no window', 'Hologram is a flat sticker', 'Serial numbers do not match')}`, why: 'Called the supervisor. Handled calmly.' })),
	check('retail.spot.coupon', 'The coupon', (c) => ({ prompt: 'Coupons at the till. Which one can\'t be used today, 13 Oct?', ok: ['10 % off rice · until 31 Oct', 'Free bag · until 30 Nov', `${uk(c) ? '50p' : '50¢'} off milk · until 20 Oct`, 'Two for one bread · until 15 Oct', 'Money off fruit · until 1 Nov'], bad: L(c, 'Money off fish · ended 1 Oct', 'Money off fish · starts 20 Oct', 'Money off fish · other stores only'), why: 'Explained kindly. The customer keeps it for later.' })),
	check('retail.spot.receipt', 'The receipt', (c) => ({ prompt: 'A customer says they were charged too much. Which line is wrong?', ok: ['Bread ×1', 'Milk ×1', 'Eggs ×1', 'Rice ×1', 'Apples ×1'], bad: L(c, 'Bananas ×10 (bought 1)', 'Milk ×2 (bought 1)', 'Apples ×1 at the full price (on offer)'), why: 'Refunded at once, with an apology.' }))
];

// ================================================================ reply

const REACT = R4('That will be a complaint card.', 'It will do.', 'Good.', 'Friendly and right. The supervisor nods.');
const talk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }, o: { regular?: string; cities?: CardDef['cities'] } = {}): CardDef =>
	choice(F({ id, kind: 'reply', ...(o.regular ? { regular: o.regular } : {}), ...(o.cities ? { cities: o.cities } : {}) }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'customer'), prompt: b.prompt, options: upto(c, b.options), react: REACT };
	}, o.regular ? {} : { useRegular: false });
const replies: CardDef[] = [
	talk('retail.reply.id', 'The wine', (c) => ({
		prompt: `A man buying wine. He looks ${uk(c) ? 'nineteen' : 'twenty'}, or thirty.`,
		options: [
			['Do you have ID, please?', 3, 'He shows it. He is thirty-one. Everyone laughs.'],
			['Sell it, he looks fine.', 0, 'He was seventeen. The store is fined.'],
			['Are you old enough?', 1, "'Yes.' That proves nothing."],
			['Ask the supervisor.', 2, 'The supervisor asks for ID.']
		]
	})),
	talk('retail.reply.reduced', 'The reduced bread', (c) => ({
		prompt: uk(c) ? `${c.p.name}: 'Have you got any more of the yellow-sticker bread?'` : `${c.p.name}: 'Y'all have the brisket on sale?'`,
		options: [
			[uk(c) ? 'Reductions go out at seven. Let me check the back.' : 'The deli has it on special. Let me show you.', 3, `${c.She} is delighted.`],
			['No.', 1, 'True. Short.'],
			['Come back tomorrow.', 2, 'Fair.'],
			["That's for staff only.", 0, 'It is not. Now they want the manager.']
		]
	})),
	talk('retail.reply.reach', 'Top shelf', (c) => ({
		prompt: `An older customer, ${c.p.name}, can't reach the rice on the top shelf.`,
		options: [
			["Let me get that for you. One bag or two?", 3, `'Two, please. Bless you.'`],
			['Use the step stool.', 1, 'Unsafe for them.'],
			['I am on the till.', 0, 'You were not busy.'],
			['A colleague will come.', 2, 'They come, in five minutes.']
		]
	})),
	talk('retail.reply.price', 'Too expensive', (c) => ({
		prompt: `${c.p.name}: 'Why is everything so expensive now?'`,
		options: [
			["It's up everywhere. Our own-label rice is cheaper.", 3, `${c.She} saves money. Happy.`],
			['Not my fault.', 1, 'True. Cold.'],
			['Shop somewhere else, then.', 0, 'A complaint card.'],
			['I know. Same for us.', 2, 'A shared sigh.']
		]
	})),
	talk('retail.reply.bag', 'A bag', (c) => ({
		prompt: uk(c) ? `${c.p.name}: 'Do I need a bag? How much?'` : `${c.p.name}: 'Paper or plastic? Which is better, honestly?'`,
		options: [
			[uk(c) ? "It's 10p, or a stronger one for 70p." : 'Paper holds heavy cans better. Either is fine.', 3, 'Helpful. Done.'],
			['Whatever.', 0, 'Not great service.'],
			[uk(c) ? 'Just carry it.' : 'Plastic.', 1, 'Fine.'],
			["You can bring your own next time.", 2, 'Fair.']
		]
	})),
	talk('retail.reply.plantain', 'Plantain', (c) => ({
		prompt: `${c.p.name}: 'Do you sell plantain? Proper ripe ones?'`,
		options: [
			["World foods, aisle seven. I'll show you the ripest.", 3, 'Perfect ones. A regular is born.'],
			['What is plantain?', 1, 'You know what plantain is.'],
			['Only green ones.', 2, 'True. They buy them anyway.'],
			['Go to the African store.', 0, 'They do. They stay there.']
		]
	})),
	talk('retail.reply.patel', 'The price of a meal deal', () => ({
		prompt: "Mr Patel: 'Meal deal is £3.60 now? Everything is more. In my shop I keep it fair.'",
		options: [
			["It's up, Mr Patel. The soup and roll is better value.", 3, "'Ah, sensible. Good lad.'"],
			['Go to your own shop, then.', 0, "He does. He tells everyone."],
			['I know, it is daylight robbery.', 1, 'The supervisor heard that.'],
			['Prices are set by head office.', 2, "'Of course they are.'"]
		]
	}), { regular: 'mrPatel', cities: ['london'] }),
	talk('retail.reply.bola', 'Fresh egusi', () => ({
		prompt: "Bola: 'Fresh egusi came to my store on Tuesday. Why don't y'all stock it here?'",
		options: [
			["Good idea. I'll tell the manager, and send folks to you.", 3, "'Ah, you are my person!'"],
			['Nobody buys egusi here.', 1, "'Everybody buys egusi. You just don't sell it.'"],
			['We have pumpkin seeds.', 2, "'Close. Not the same.'"],
			["Shop at your own store, then.", 0, "'I will.'"]
		]
	}), { regular: 'bola', cities: ['houston'] })
];

// ================================================================ sort (L3+: 4 and 3 at L3-4, 5 and 3 at L5)

const SORT_REACT: React4 = ['The shelves look like a jumble sale.', 'Two in the other spot. Moved by lunch.', 'One in the other spot, quickly moved.', 'Shelves look perfect. The manager takes a photo.'];
const stock = (id: string, title: string, prompt: string, places: [string, string, string], items: [string, number][]): CardDef =>
	sort(F({ id, minLevel: 3 }), (c) => {
		const n = c.d.lvl <= 4 ? 4 : 5;
		const firsts = [0, 1, 2].map((k) => items.find((x) => x[1] === k)!);
		return { title, who: TILL(), prompt, places, items: [...firsts, ...items.filter((x) => !firsts.includes(x))].slice(0, n), react: SORT_REACT };
	}, { useRegular: false });
const sorts: CardDef[] = [
	stock('retail.sort.cold', 'Put it away', 'A delivery came in. Where does each go?', ['Chiller', 'Freezer', 'Shelf'], [['Milk', 0], ['Ice cream', 1], ['Rice', 2], ['Yoghurt', 0], ['Frozen peas', 1], ['Tinned tomatoes', 2]]),
	stock('retail.sort.bag', 'Pack the bags', 'Packing for a customer. Where does each go?', ['Bottom of the bag', 'Middle', 'On top'], [['Tins of beans', 0], ['A bag of rice', 1], ['Eggs', 2], ['Bottles of water', 0], ['Pasta', 1], ['Bread', 2]]),
	stock('retail.sort.reduce', 'Reductions', 'End of day. What happens to each?', ['Reduce it', 'Keep at full price', 'Take it off sale'], [['Bread dated today', 0], ['Rice, best before next year', 1], ['Ham, use by yesterday', 2], ['Salad dated today', 0], ['Tinned fish', 1], ['Milk past its date', 2]]),
	stock('retail.sort.returns', 'Returns', 'At the returns desk. What happens to each?', ['Refund', 'Exchange', 'Kindly refuse'], [['Unopened, receipt', 0], ['Wrong size, receipt', 1], ['Half eaten, "did not like it"', 2], ['Faulty kettle, receipt', 0], ['Wrong colour, receipt', 1], ['Bought somewhere else', 2]]),
	stock('retail.sort.aisles', 'Which aisle?', 'Customers asking. Which aisle?', ['World foods', 'Bakery', 'Household'], [['Plantain', 0], ['Bread rolls', 1], ['Washing powder', 2], ['Scotch bonnets', 0], ['Cakes', 1], ['Bin bags', 2]]),
	stock('retail.sort.recycle', 'Recycling', 'Cardboard and waste out the back. Where does each go?', ['Cardboard', 'Plastic', 'General waste'], [['Flattened boxes', 0], ['Plastic wrap', 1], ['Dirty food packaging', 2], ['Egg trays', 0], ['Bottles', 1], ['Broken mop head', 2]])
];

export default [...changes, ...spots, ...replies, ...sorts] satisfies CardDef[];
