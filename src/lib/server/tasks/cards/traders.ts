/**
 * Market traders (WORK-SPEC §3.3 rows 3, 19, 29; §3.4; owner W). Jobs: trader (Oja Nla, Lagos), abjTrader (Wuse, Abuja),
 * phTrader (Creek Road, Port Harcourt). Kinds: haggle, change, sort; first from L4 (always pick two). The reward is the
 * profit you kept on the sale (§5.2). Honesty never loses: the 3-star haggle is the best fair price under the going rate,
 * never a lie about quality. Prices are per yard, per piece or per cup, in 2026 naira.
 */
import { cap, change, fam, first, haggle, nobody, recall, sort, whoOf, type CardDef, type Ctx, type React4 } from './_kit.ts';

const F = fam('traders');
const NGN = (major: number) => Math.round(major * 100);
type Market = 'lagos' | 'abuja' | 'ph';
interface Good { name: string; per: string; cost: [number, number]; step: number }
/** each market's goods: cost price range in naira and the price step traders talk in */
const GOODS: Record<Market, Good[]> = {
	lagos: [
		{ name: 'Ankara', per: 'a yard', cost: [2400, 3400], step: 100 },
		{ name: 'lace', per: 'a yard', cost: [6000, 9000], step: 200 },
		{ name: 'aso-oke', per: 'a piece', cost: [8000, 14000], step: 500 },
		{ name: 'adire', per: 'a yard', cost: [2000, 3000], step: 100 },
		{ name: 'gele', per: 'one', cost: [4000, 7000], step: 200 },
		{ name: 'Swiss voile', per: 'a yard', cost: [5000, 8000], step: 200 }
	],
	abuja: [
		{ name: 'guinea brocade', per: 'a yard', cost: [3000, 4500], step: 100 },
		{ name: 'lace', per: 'a yard', cost: [6000, 9000], step: 200 },
		{ name: 'atampa wrapper', per: 'a piece', cost: [7000, 11000], step: 500 },
		{ name: 'shea butter', per: 'a tub', cost: [1500, 2500], step: 100 },
		{ name: 'perfume oil', per: 'a bottle', cost: [2000, 3500], step: 100 },
		{ name: 'kaftan cloth', per: 'a yard', cost: [3500, 5000], step: 100 }
	],
	ph: [
		{ name: 'periwinkle', per: 'a cup', cost: [1500, 2500], step: 100 },
		{ name: 'crayfish', per: 'a cup', cost: [2000, 3000], step: 100 },
		{ name: 'dried fish', per: 'one', cost: [3000, 5000], step: 200 },
		{ name: 'stockfish', per: 'a head', cost: [6000, 10000], step: 500 },
		{ name: 'fresh croaker', per: 'one', cost: [4000, 7000], step: 200 },
		{ name: 'prawns', per: 'a cup', cost: [3000, 4500], step: 100 }
	]
};
const PLACE: Record<Market, string> = { lagos: 'Oja Nla', abuja: 'Wuse', ph: 'Creek Road' };
const mk = (c: Ctx) => c.d.city as Market;
const roundTo = (x: number, s: number) => Math.round(x / s) * s;
/** 3,500 → "three-five", 12,000 → "twelve thousand": how the next stall's price is said at L3+ */
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
function spoken(n: number): string {
	const th = Math.floor(n / 1000), h = Math.round((n % 1000) / 100);
	if (th > 20) return n.toLocaleString('en-NG');
	if (!h) return `${WORDS[th]} thousand`;
	return `${WORDS[th]}-${WORDS[h]}`;
}

// ================================================================ haggle (every level; the hint gets subtler)

interface Deal { g: Good; cost: number; offer: number; best: number; rate: number; over: number }
/** cost < offer < best < rate ≤ over, all on the good's price step; the gaps narrow with the level */
function deal(c: Ctx, label: string): Deal {
	const g = c.one(label, GOODS[mk(c)]);
	const s = g.step;
	const cost = roundTo(c.int(label + 'c', g.cost[0], g.cost[1]), s);
	const markup = c.d.lvl <= 2 ? 0.4 : c.d.lvl <= 4 ? 0.3 : 0.22;
	const rate = roundTo(cost * (1 + markup), s);
	const best = rate - s;
	const offer = roundTo(cost + (best - cost) * (0.35 + 0.3 * c.r(label + 'o')), s);
	const o = Math.min(Math.max(offer, cost + s), best - s);
	return { g, cost, offer: o, best, rate, over: c.d.lvl <= 2 ? rate + 3 * s : rate };
}
/** the going rate, plainly at L1-2, as market talk from L3 */
function hint(c: Ctx, d: Deal): string {
	if (c.d.lvl <= 2) return `The next stall sells it at ${c.m(d.rate)}.`;
	const by = c.one('hint', ['two stalls down', 'by the gate', 'opposite you']);
	return c.d.lvl <= 4 ? `The woman ${by} sells it at ${spoken(d.rate)}.` : `The boy ${by}: '${spoken(d.rate)}, last price.'`;
}
const HAGGLE_REACT = (c: Ctx, d: Deal): React4 => [
	`${c.She} walks to the next stall. You can hear ${c.him} paying ${c.m(d.rate)} there.`,
	`Sold at cost. ${c.She} is delighted. Your landlord is not.`,
	`${c.She} pays. Small profit, happy customer.`,
	`${c.She} pays.`
];
const PAID = (c: Ctx): [string, string] => [`${c.She} pays, grumbling: 'You people sef.'`, `${c.She} pays and smiles: 'Na correct price.'`];
const say = (c: Ctx): [string, string, string, string] => [`'carry am, my ${c.p.g === 'f' ? 'sister' : 'brother'}'`, "'take am'", '', ''];
/** "five yards of lace", "five cups of crayfish", "five croakers" */
const five = (g: Good) => (g.per === 'one' ? `five ${g.name}${g.name.endsWith('s') ? '' : 's'}` : `five ${g.per.replace(/^an? /, '')}s of ${g.name}`);

function hag(id: string, title: string, prompt: (c: Ctx, d: Deal) => string, o: { regular?: string; cities?: Market[] } = {}): CardDef {
	return haggle(F({ id, ...(o.regular ? { regular: o.regular } : {}), ...(o.cities ? { cities: o.cities } : {}) }), (c) => {
		const d = deal(c, 'g');
		return {
			title, who: whoOf(c, 'customer'), prompt: prompt(c, d),
			cost: d.cost, offer: d.offer, rate: d.rate, best: d.best, over: d.over, say: say(c),
			react: HAGGLE_REACT(c, d), paid: PAID(c), recall: recall(c, { three: 'Your price was fair last time. I come back.', two: 'Last time you treat me well. Do am again.' })
		};
	});
}
const haggles: CardDef[] = [
	hag('traders.haggle.touch', 'Name your price', (c, d) => `${c.p.name} offers ${c.m(d.offer)} for the ${d.g.name} you bought at ${c.m(d.cost)}. ${hint(c, d)} ${c.She} keeps touching it.`),
	hag('traders.haggle.cheaper', 'Name your price', (c, d) => `${c.p.name}: '${c.m(d.offer)}. They sell it cheaper in ${c.ng && mk(c) === 'abuja' ? 'Kano' : 'the other market'}.' You paid ${c.m(d.cost)}. ${hint(c, d)}`),
	hag('traders.haggle.bulk', 'A big buyer', (c, d) => `${c.p.name} wants ${five(d.g)}: '${c.m(d.offer)} each, I dey buy plenty.' Cost ${c.m(d.cost)}. ${hint(c, d)}`),
	hag('traders.haggle.closing', 'Closing time', (c, d) => `It is nearly six. ${c.p.name} offers ${c.m(d.offer)} for the ${d.g.name}. You paid ${c.m(d.cost)}. ${hint(c, d)}`),
	hag('traders.haggle.first', 'First sale of the day', (c, d) => `Your first customer of the day: ${c.p.name} offers ${c.m(d.offer)} for the ${d.g.name}. Cost ${c.m(d.cost)}. ${hint(c, d)}`),
	hag('traders.haggle.wedding', 'For a wedding', (c, d) => `${c.p.name}: 'Na for my sister wedding. ${c.m(d.offer)}.' The ${d.g.name} cost you ${c.m(d.cost)}. ${hint(c, d)}`),
	hag('traders.haggle.chioma', 'Chioma is pricing', (c, d) => `Chioma: 'Ankara is a lifestyle. ${c.m(d.offer)} for this one.' Cost ${c.m(d.cost)}. ${hint(c, d)}`, { regular: 'chioma', cities: ['lagos'] }),
	hag('traders.haggle.hajia', 'Hajia is pricing', (c, d) => `Hajia Zainab: 'Oja Nla is cheaper.' Oja Nla is in Lagos. She offers ${c.m(d.offer)}. Cost ${c.m(d.cost)}. ${hint(c, d)}`, { regular: 'hajia', cities: ['abuja'] }),
	hag('traders.haggle.dede', 'Dede is pricing', (c, d) => `Dede: 'Last week price, ${c.m(d.offer)}.' You paid ${c.m(d.cost)} for the ${d.g.name}. ${hint(c, d)}`, { regular: 'dede', cities: ['ph'] })
];

// ================================================================ change (every level)

const CHANGE_REACT = (c: Ctx): React4 => [
	`${c.She} counts it twice. 'Abeg, check am again.'`,
	`${c.She} smiles. You dashed ${c.him} ₦10.`,
	`Correct, but ${c.she} is still counting your ₦20 notes.`,
	"'Correct! I go come back.'"
];
function sale(id: string, title: string, body: (c: Ctx, g: Good, unit: number) => { prompt: string; total: number }): CardDef {
	return change(F({ id }), (c) => {
		const g = c.one('good', GOODS[mk(c)].filter((x) => x.cost[1] <= 5000));
		const unit = roundTo(c.int('u', g.cost[0], g.cost[1]) * 1.3, 50);
		const b = body(c, g, unit);
		return { title, who: whoOf(c, 'customer'), prompt: b.prompt, total: NGN(b.total), react: CHANGE_REACT(c), recall: recall(c) };
	});
}
const notesOver = (x: number) => Math.ceil((x + 10) / 1000) * 1000;
/** "a yard of Ankara", "one croaker"; with a count, "two cups of crayfish", "three croakers" */
const qty = (g: Good, q: number) => {
	const word = ['', 'one', 'two', 'three', 'four', 'five'][q] ?? String(q);
	if (g.per === 'one') return `${word} ${g.name}${q > 1 && !g.name.endsWith('s') ? 's' : ''}`;
	const unit = g.per.replace(/^an? /, '');
	return q === 1 ? `${g.per} of ${g.name}` : `${word} ${unit}s of ${g.name}`;
};
const changes: CardDef[] = [
	sale('traders.change.one', 'Count the change', (c, g, unit) => {
		const paid = notesOver(unit);
		return { prompt: `${c.p.name} buys ${qty(g, 1)} at ${c.m(unit)} and pays ${c.m(paid)}.`, total: paid - unit };
	}),
	sale('traders.change.few', 'Count the change', (c, g, unit) => {
		const q = c.d.lvl >= 3 ? 3 : 2;
		const u = roundTo(unit * 0.6, 50);
		const paid = notesOver(q * u);
		return { prompt: `${c.p.name} buys ${qty(g, q)} at ${c.m(u)} each and pays ${c.m(paid)}.`, total: paid - q * u };
	}),
	sale('traders.change.nylon', 'Count the change', (c, g, unit) => {
		const bag = 50;
		const paid = notesOver(unit + bag);
		return { prompt: `${cap(qty(g, 1))} at ${c.m(unit)}, plus ${c.m(bag)} for the nylon bag. ${c.p.name} pays ${c.m(paid)}.`, total: paid - unit - bag };
	}),
	sale('traders.change.discount', 'After the discount', (c, g, unit) => {
		const off = c.d.lvl >= 3 ? 150 : 100;
		const paid = notesOver(unit - off);
		return { prompt: `${c.p.name} gets ${c.m(off)} off ${qty(g, 1)} at ${c.m(unit)} because ${c.she} is your customer. ${c.She} pays ${c.m(paid)}.`, total: paid - unit + off };
	}),
	sale('traders.change.two', 'Two things', (c, g, unit) => {
		const g2 = c.one('g2', GOODS[mk(c)].filter((x) => x.name !== g.name && x.cost[1] <= 5000));
		const u2 = roundTo(g2.cost[0] * 1.3, 50);
		const paid = notesOver(unit + u2);
		return { prompt: `${c.p.name} takes ${qty(g, 1)} at ${c.m(unit)} and ${qty(g2, 1)} at ${c.m(u2)}. ${c.She} pays ${c.m(paid)}.`, total: paid - unit - u2 };
	}),
	sale('traders.change.balance', 'Paid in part', (c, g, unit) => {
		const before = roundTo(unit / 2, 100);
		const paid = notesOver(unit - before);
		return { prompt: `${c.p.name} paid ${c.m(before)} yesterday for ${qty(g, 1)} at ${c.m(unit)}. Today ${c.she} brings ${c.m(paid)} for the rest.`, total: paid - (unit - before) };
	})
];

// ================================================================ sort: arrange the stall (3 and 2 at L1-2, 4 and 3 at L3-4, 5 and 3 at L5)

const SORT_REACT: React4 = ['The stall looks like a jumble sale. Again.', 'Two things in odd places. Fixed by noon.', 'One out of place, quickly moved.', 'The stall is beautiful. Customers stop to look.'];
function arrange(id: string, title: string, by: Record<Market, { prompt: string; places: [string, string, string]; items: [string, number][] }>): CardDef {
	return sort(F({ id }), (c) => {
		const b = by[mk(c)];
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		const p = c.d.lvl <= 2 ? 2 : 3;
		const use = b.items.filter((x) => x[1] < p);
		const firsts = Array.from({ length: p }, (_, k) => use.find((x) => x[1] === k)!);
		const items = [...firsts, ...use.filter((x) => !firsts.includes(x))].slice(0, n);
		return { title, who: nobody('Your stall', '🧺', 'customer'), prompt: b.prompt, places: b.places.slice(0, p), items, react: SORT_REACT };
	}, { useRegular: false });
}
const sorts: CardDef[] = [
	arrange('traders.sort.stall', 'Arrange the stall', {
		lagos: { prompt: 'Morning at Oja Nla. Put each one where it sells best.', places: ['Lace shelf', 'Ankara shelf', 'Front, for show'], items: [['Blue lace', 0], ['Ankara, peacock print', 1], ['Aso-oke for a wedding', 2], ['Cord lace', 0], ['Ankara, fish print', 1], ['A gele, folded high', 2]] },
		abuja: { prompt: 'Morning at Wuse. Put each one in its place.', places: ['Fabrics', 'Oils and creams', 'Front, for show'], items: [['Guinea brocade', 0], ['Shea butter tub', 1], ['Kaftan cloth, embroidered', 2], ['Atampa wrapper', 0], ['Perfume oil', 1], ['The best lace', 2]] },
		ph: { prompt: 'Morning at Creek Road. Put each one in its place.', places: ['Fresh, on ice', 'Dried and smoked', 'Front, for show'], items: [['Croaker, caught today', 0], ['Dried fish', 1], ['Big prawns, very fresh', 2], ['Periwinkle in water', 0], ['Stockfish', 1], ['The biggest crab', 2]] }
	}),
	arrange('traders.sort.money', 'Sort the money', {
		lagos: { prompt: "Closing time. Sort the day's money.", places: ['Today\'s sales', 'For the supplier', 'Keep aside'], items: [['Cash from the lace sale', 0], ['Money owed to the Onitsha supplier', 1], ["Your child's school fees", 2], ['Transfer for the Ankara', 0], ['Balance for the aso-oke weaver', 1], ['Rent savings', 2]] },
		abuja: { prompt: "Closing time. Sort the day's money.", places: ["Today's sales", 'For the supplier', 'Keep aside'], items: [['Cash from the brocade sale', 0], ['Money owed to the Kano supplier', 1], ['School fees', 2], ['Transfer for the wrappers', 0], ['Balance for the shea butter', 1], ['Rent savings', 2]] },
		ph: { prompt: "Closing time. Sort the day's money.", places: ["Today's sales", 'For the fishermen', 'Keep aside'], items: [['Cash from the prawns', 0], ['Money owed to the boat from Bonny', 1], ['School fees', 2], ['Transfer for the crayfish', 0], ['Balance for the stockfish', 1], ['Rent savings', 2]] }
	}),
	arrange('traders.sort.rain', 'Rain is coming', {
		lagos: { prompt: 'Dark clouds over Oja Nla. Where does each go?', places: ['Under the tarpaulin', 'Into the shop', 'Leave it out'], items: [['Lace bales', 0], ['The best aso-oke', 1], ['The plastic display stand', 2], ['Ankara rolls', 0], ['Your cash box', 1], ['The empty crates', 2]] },
		abuja: { prompt: 'Dark clouds over Wuse. Where does each go?', places: ['Under the tarpaulin', 'Into the shop', 'Leave it out'], items: [['Brocade bales', 0], ['The best lace', 1], ['The metal display stand', 2], ['Wrapper rolls', 0], ['Your cash box', 1], ['The empty cartons', 2]] },
		ph: { prompt: 'Rain is coming over Creek Road. Where does each go?', places: ['Under the tarpaulin', 'Into the cooler', 'Leave it out'], items: [['Dried fish', 0], ['Fresh croaker', 1], ['The water basins', 2], ['Crayfish bags', 0], ['Prawns', 1], ['The empty buckets', 2]] }
	}),
	arrange('traders.sort.order', 'Pack the orders', {
		lagos: { prompt: 'Three customers ordered by phone. Pack each item for the right person.', places: ['Mama Bisi', 'Aunty Funmi', 'Sister Ada'], items: [['Blue lace, 5 yards (Mama Bisi)', 0], ['Ankara, 6 yards (Aunty Funmi)', 1], ['Gele (Sister Ada)', 2], ['Matching lining (Mama Bisi)', 0], ['Headtie for the Ankara (Aunty Funmi)', 1], ['Aso-oke (Sister Ada)', 2]] },
		abuja: { prompt: 'Three customers ordered by phone. Pack each item for the right person.', places: ['Hajia Halima', 'Mrs Okoye', 'Comfort'], items: [['Brocade, 5 yards (Hajia Halima)', 0], ['Lace, 5 yards (Mrs Okoye)', 1], ['Shea butter (Comfort)', 2], ['Perfume oil (Hajia Halima)', 0], ['Lining (Mrs Okoye)', 1], ['Wrapper (Comfort)', 2]] },
		ph: { prompt: 'Three customers ordered by phone. Pack each item for the right person.', places: ['Mrs Amadi', 'Ibiba', 'Mama Tari'], items: [['Two croakers (Mrs Amadi)', 0], ['A cup of periwinkle (Ibiba)', 1], ['Stockfish (Mama Tari)', 2], ['Crayfish (Mrs Amadi)', 0], ['Prawns (Ibiba)', 1], ['Dried fish (Mama Tari)', 2]] }
	}),
	arrange('traders.sort.stock', 'Count the stock', {
		lagos: { prompt: 'Stock-taking. Where does each go?', places: ['Sell first: old stock', 'Sell later: new stock', 'Return to supplier'], items: [['Ankara from last year', 0], ['Lace that came yesterday', 1], ['A bale with a tear in it', 2], ['Faded gele', 0], ['New aso-oke', 1], ['Lace in the wrong colour', 2]] },
		abuja: { prompt: 'Stock-taking. Where does each go?', places: ['Sell first: old stock', 'Sell later: new stock', 'Return to supplier'], items: [['Brocade from last year', 0], ['Lace that came yesterday', 1], ['A wrapper with a tear in it', 2], ['Shea butter near its date', 0], ['New kaftan cloth', 1], ['Perfume oil with broken seals', 2]] },
		ph: { prompt: 'Stock-taking. Where does each go?', places: ['Sell today', 'Keep for the week', 'Do not sell'], items: [['Fresh croaker', 0], ['Stockfish', 1], ['Fish that smells off', 2], ['Prawns', 0], ['Dried fish', 1], ['Periwinkle left out all night', 2]] }
	}),
	arrange('traders.sort.helpers', 'Give out the jobs', {
		lagos: { prompt: 'Your apprentices are waiting. Who does what?', places: ['Call customers', 'Carry from the store', 'Mind the till'], items: [['Tunde: loud and friendly', 0], ['Musa: strong, quiet', 1], ['Ada: careful with money', 2], ['Kemi: knows every customer', 0], ['Obi: fast on the stairs', 1], ['Funke: counts twice', 2]] },
		abuja: { prompt: 'Your apprentices are waiting. Who does what?', places: ['Call customers', 'Carry from the store', 'Mind the till'], items: [['Yakubu: loud and friendly', 0], ['Garba: strong, quiet', 1], ['Aisha: careful with money', 2], ['Ene: knows every customer', 0], ['Usman: fast on his feet', 1], ['Hauwa: counts twice', 2]] },
		ph: { prompt: 'Your helpers are waiting. Who does what?', places: ['Call customers', 'Carry from the boats', 'Mind the till'], items: [['Tonye: loud and friendly', 0], ['Perebo: strong, quiet', 1], ['Ibiye: careful with money', 2], ['Boma: knows every customer', 0], ['Tari: fast on the jetty', 1], ['Nimi: counts twice', 2]] }
	})
];

// ================================================================ first (L4+: line chairman and up; pick two)

const LINE = () => nobody('Your line', '🧺', 'customer');
const FIRST_REACT: React4 = ['The line has opinions about your choices.', 'The second one was right. The first one waited.', 'Right first. The second was a close call.', 'The line runs smoothly. Nobody even noticed the trouble.'];
const firsts: CardDef[] = [
	first(F({ id: 'traders.first.smoke', minLevel: 4 }), () => ({ title: 'Trouble in the line', who: LINE(), prompt: 'You chair this line of stalls. What do you deal with first, then second?', people: [
		['Smoke from a stall: a stove left on under the cloth', 1],
		['A small child crying, lost, near the gate', 2],
		['Two traders quarrelling over a customer', 0],
		['A supplier wants to talk about prices', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'traders.first.child', minLevel: 4 }), () => ({ title: 'Who first?', who: LINE(), prompt: 'Saturday rush. What first, then second?', people: [
		['A lost child at the gate', 1],
		['A customer who fainted in the heat', 2],
		['A trader whose stall is blocking the walkway', 0],
		['A man selling phone chargers from a bag', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'traders.first.truck', minLevel: 4 }), () => ({ title: 'Morning at the market', who: LINE(), prompt: 'Morning at the line. What first, then second?', people: [
		["A delivery truck blocking the market's fire lane", 1],
		["A bale that fell and split open on the walkway", 2],
		['A trader asking to borrow your umbrella', 0],
		['A customer asking for directions to the bank', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'traders.first.dispute', minLevel: 4 }), () => ({ title: 'The quarrel', who: LINE(), prompt: 'Two of your traders are shouting. What first, then second?', people: [
		['Separate them before somebody gets hurt', 1],
		['Calm the customer they were fighting over', 2],
		['Find out who sold first', 0],
		['Call their husbands', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'traders.first.rain', minLevel: 4 }), () => ({ title: 'The storm', who: LINE(), prompt: 'A storm is coming fast. What first, then second?', people: [
		['The old trader who cannot lift her bales', 1],
		['Tarpaulins over the line', 2],
		['Your own stall', 0],
		['Collecting the day\'s dues', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'traders.first.fake', minLevel: 4 }), () => ({ title: 'A complaint', who: LINE(), prompt: 'Complaints at the chairman\'s chair. What first, then second?', people: [
		['A customer says a trader sold her fake gold', 1],
		['A trader says her neighbour moved her table', 2],
		['A trader wants a bigger umbrella', 0],
		['Someone wants to know when the market opens on Sunday', 0]
	], react: FIRST_REACT }))
];

const moreFirsts: CardDef[] = [
	first(F({ id: 'traders.first.thief', minLevel: 4 }), () => ({ title: 'A shout', who: LINE(), prompt: "Someone shouts 'Thief!' What first, then second?", people: [
		['Stop the crowd from beating the boy', 1],
		['Find out what was taken', 2],
		['Join the shouting', 0],
		['Lock your own stall and hide', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'traders.first.water', minLevel: 4 }), () => ({ title: 'Flood', who: LINE(), prompt: 'Rain water is pouring into the line. What first, then second?', people: [
		['Clear the drain at the end of the line', 1],
		['Lift the goods off the floor', 2],
		['Complain to the market office', 0],
		['Count the day\'s money', 0]
	], react: FIRST_REACT }))
];

export default [...haggles, ...changes, ...sorts, ...firsts, ...moreFirsts] satisfies CardDef[];
