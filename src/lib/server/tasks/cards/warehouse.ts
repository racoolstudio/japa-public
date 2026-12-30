/**
 * Warehouses (WORK-SPEC §3.3 rows 39, 48, 57; §3.4; owner W). Jobs: london:warehouse (the fulfilment centre, Tilbury),
 * toronto:warehouse (Brampton), houston:warehouse (the fulfillment center). Kinds: sort, spot, steps. Ships with tasks off
 * (O7). The reward is the site's team bonus. No pick rate, no ranking, no store named. Safe lifting and forklift
 * crossings follow ordinary manual-handling advice (HSE, OSHA).
 */
import { fam, nobody, sort, spot, steps, whoOf, type CardDef, type Ctx, type React4 } from './_kit.ts';

const F = fam('warehouse');
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
type City = 'london' | 'toronto' | 'houston';
const city = (c: Ctx) => c.d.city as City;
const W = (c: Ctx, w: Record<City, string>) => w[city(c)];
const FLOOR = () => nobody('The pick floor', '📦', 'Oga');

// ================================================================ sort (3 and 2 at L1-2, 4 and 3 at L3-4, 5 and 3 at L5)

const SORT_REACT: React4 = ['The team lead re-sorts the totes with you.', 'Two in the other tote. Fixed at the pack desk.', 'One in the other tote, quickly moved.', 'Every item in the right tote. Clean shift.'];
const totes = (id: string, title: string, body: (c: Ctx) => { prompt: string; places: [string, string, string]; items: [string, number][] }): CardDef =>
	sort(F({ id }), (c) => {
		const b = body(c);
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		const p = c.d.lvl <= 2 ? 2 : 3;
		const use = b.items.filter((x) => x[1] < p);
		const firsts = Array.from({ length: p }, (_, k) => use.find((x) => x[1] === k)!);
		return { title, who: FLOOR(), prompt: b.prompt, places: b.places.slice(0, p), items: [...firsts, ...use.filter((x) => !firsts.includes(x))].slice(0, n), react: SORT_REACT };
	}, { useRegular: false });
const sorts: CardDef[] = [
	totes('wh.sort.zones', 'Totes and zones', (c) => ({
		prompt: 'Tote A is Zone 3, Tote B is Zone 7, Tote C is Zone 9. Each item shows its zone.',
		places: ['Tote A · Zone 3', 'Tote B · Zone 7', 'Tote C · Zone 9'],
		items: [['A kettle (Z3)', 0], ['A phone case (Z7)', 1], ['A lamp (Z9)', 2], [W(c, { london: 'Trainers (Z3)', toronto: 'Sneakers (Z3)', houston: 'Sneakers (Z3)' }), 0], ['A toaster (Z7)', 1], ['A rug (Z9)', 2]]
	})),
	totes('wh.sort.returns', 'Returns', () => ({
		prompt: 'The returns bench. Where does each item go?',
		places: ['Back on the shelf', 'Repair', 'Recycle'],
		items: [['Unopened, perfect', 0], ['A kettle with a loose handle', 1], ['A smashed phone screen', 2], ['A jumper, tags still on', 0], ['A lamp missing its plug', 1], ['A broken plastic chair', 2]]
	})),
	totes('wh.sort.special', 'Special handling', () => ({
		prompt: 'Some items need special handling. Where does each go?',
		places: ['Normal belt', 'Fragile', 'Batteries cage'],
		items: [['A T-shirt', 0], ['Wine glasses', 1], ['A box of lithium batteries', 2], ['A book', 0], ['A mirror', 1], ['A power bank', 2]]
	})),
	totes('wh.sort.size', 'Box sizes', () => ({
		prompt: 'Choose the right box for each item.',
		places: ['Small box', 'Medium box', 'Large box'],
		items: [['A phone case', 0], ['A pair of boots', 1], ['A microwave', 2], ['A watch', 0], ['A kettle', 1], ['A desk chair', 2]]
	})),
	totes('wh.sort.speed', 'Delivery speed', () => ({
		prompt: 'Orders on the screen. Which lane?',
		places: ['Next day', 'Standard', 'Hold: payment check'],
		items: [['Paid, next day', 0], ['Paid, standard', 1], ['Payment pending', 2], ['Paid, next day, gift wrap', 0], ['Paid, standard, two items', 1], ['Card declined', 2]]
	})),
	totes('wh.sort.damage', 'Damaged stock', () => ({
		prompt: 'Stock check at the rack. Where does each go?',
		places: ['Keep on the rack', 'Damaged bay', 'Ask the team lead'],
		items: [['Box perfect, seal intact', 0], ['Box crushed, item broken', 1], ['Box wet, item unknown', 2], ['Small scuff on the box', 0], ['Torn box, pieces missing', 1], ['Label you cannot read', 2]]
	}))
];

// ================================================================ spot (4 rows at L1-2, 5 at L3-4, 6 at L5)

const SPOT_REACT: React4 = ['That one was fine. The problem went down the belt.', 'Found on a second look.', 'Good catch.', 'Caught at the pack desk. Clean.'];
const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const check = (id: string, title: string, body: (c: Ctx) => { prompt: string; ok: string[]; bad: string; why: string }): CardDef =>
	spot(F({ id }), (c) => {
		const b = body(c);
		const s = place(c, b.ok.slice(0, rowsFor(c) - 1), b.bad);
		// numbered rows ("Parcel 3: ...") are renumbered top to bottom after the odd one is placed
		const rows = s.rows.every((x) => /^\w+ \d+: /.test(x)) ? s.rows.map((x, k) => x.replace(/^(\w+) \d+: /, `$1 ${k + 1}: `)) : s.rows;
		return { title, who: FLOOR(), prompt: b.prompt, rows, odd: s.odd, keep: true, react: SPOT_REACT, why: b.why };
	}, { useRegular: false });
const L = (c: Ctx, a: string, b: string, cc: string) => (c.d.lvl <= 2 ? a : c.d.lvl <= 4 ? b : cc);
const spots: CardDef[] = [
	check('wh.spot.label', 'Check the label', (c) => {
		const [a, b] = W(c, { london: 'Leeds|Luton', toronto: 'Ottawa|Oshawa', houston: 'Austin|Boston' }).split('|');
		return { prompt: `Parcels for ${a} on this belt. Which one do you pull?`, ok: [`Label: ${a} · screen: ${a}`, `Label: ${a} · screen: ${a}`, `Label: ${a} · screen: ${a}`, `Label: ${a} · screen: ${a}`, `Label: ${a} · screen: ${a}`].map((x, k) => `Parcel ${k + 1}: ${x}`), bad: `Parcel 6: Label: ${L(c, b, b, a)} · screen: ${L(c, a, a, b)}`, why: 'The label and the screen disagree. Pulled and checked.' };
	}),
	check('wh.spot.weight', 'Too heavy', (c) => ({ prompt: `One person may lift up to 23 kg. Which box needs a team lift?`, ok: ['Box A: 6 kg', 'Box B: 12 kg', 'Box C: 3 kg', 'Box D: 18 kg', 'Box E: 9 kg'], bad: L(c, 'Box F: 40 kg', 'Box F: 26 kg', 'Box F: 22 kg + a 4 kg box taped on'), why: 'Team lift. Nobody hurts their back.' })),
	check('wh.spot.address', 'The address', (c) => ({ prompt: 'Addresses on the outgoing parcels. Which one is incomplete?', ok: W(c, { london: '12 Rye Lane, SE15 4ST|4 Bow Road, E3 2AA|9 Mill Lane, NW6 1NT|20 High St, CR0 1NA|7 Park Rd, SE25 6HS', toronto: '120 King St, M5H 1J9|45 Bay St, M5J 2R8|8 Queen St, M5C 2M6|300 Front St, M5V 3B6|17 Yonge St, M5E 1Z4', houston: '1200 Main St, 77002|45 Bell St, 77002|800 Bagby St, 77002|900 Smith St, 77002|3 Fannin St, 77030' }).split('|'), bad: L(c, W(c, { london: '12 Rye Lane (no postcode)', toronto: '120 King St (no postal code)', houston: '1200 Main St (no ZIP)' }), W(c, { london: 'Flat ?, 4 Bow Road, E3 2AA', toronto: 'Unit ?, 45 Bay St, M5J 2R8', houston: 'Apt ?, 45 Bell St, 77002' }), W(c, { london: '4 Bow Road, E3 2A', toronto: '45 Bay St, M5J 2R', houston: '45 Bell St, 7700' })), why: 'Held back. Customer service will call.' })),
	check('wh.spot.stack', 'The pallet', (c) => ({ prompt: 'Pallets waiting for the truck. Which one is unsafe?', ok: ['Heavy at the bottom, wrapped', 'Even stack, wrapped', 'Two layers, wrapped', 'Light boxes, wrapped', 'Even stack, corners taped'].map((x, k) => `Pallet ${k + 1}: ${x}`), bad: `Pallet 6: ${L(c, 'Heavy boxes on top of light ones', 'Leaning to one side', 'Not wrapped, boxes overhanging')}`, why: 'Restacked before it toppled.' })),
	check('wh.spot.item', 'The right item', (c) => ({ prompt: 'Order #4471 says: blue mug, size L. Which pick does not match?', ok: ['Blue mug · L · SKU 4471-B', 'Blue mug · L · SKU 4471-B', 'Blue mug · L · SKU 4471-B', 'Blue mug · L · SKU 4471-B', 'Blue mug · L · SKU 4471-B'].map((x, k) => `Pick ${k + 1}: ${x}`), bad: `Pick 6: ${L(c, 'Red mug · L · SKU 4471-R', 'Blue mug · S · SKU 4471-B', 'Blue mug · L · SKU 4417-B')}`, why: 'Swapped for the right one before it shipped.' })),
	check('wh.spot.safety', 'The walkway', (c) => ({ prompt: 'Your walk to the racks. Which one do you report?', ok: ['Walkway clear', 'Fire exit clear', 'Rack labels readable', 'Lights working', 'Floor dry'], bad: L(c, 'A pallet blocking the fire exit', 'Oil on the floor by aisle 12', 'A rack bent near the bottom'), why: 'Reported and fixed. That is the job.' }))
];

// ================================================================ steps

const STEP_REACT = R4('Out of order. The team lead walks you through it.', 'The first step was right.', 'One swap. It still shipped.', 'Smooth and safe, start to finish.');
const flow = (id: string, title: string, prompt: (c: Ctx) => string, list: (c: Ctx) => string[]): CardDef =>
	steps(F({ id }), (c) => {
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		const l = list(c);
		return { title, who: FLOOR(), prompt: prompt(c), steps: l.length <= n ? l : [...l.slice(0, n - 1), l[l.length - 1]], react: STEP_REACT };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	flow('wh.steps.pack', 'Pack an order', () => 'An order at the pack desk. In what order?', () => ['Scan the item', 'Choose the box', 'Box it with padding', 'Tape it', 'Label it']),
	flow('wh.steps.lift', 'Lift a box', () => 'A heavy box from the bottom shelf. In what order?', () => ['Feet apart', 'Bend your knees', 'Get a firm grip', 'Lift with your legs', 'Keep it close as you walk']),
	flow('wh.steps.forklift', 'Forklift crossing', () => 'A forklift is coming at the crossing. In what order?', () => ['Stop at the line', 'Look both ways', "Catch the driver's eye", 'Wait for the wave', 'Cross']),
	flow('wh.steps.pick', 'Pick an item', () => 'A pick on your scanner. In what order?', () => ['Walk to the location', 'Scan the bin', 'Pick the item', 'Scan the item', 'Into the tote']),
	flow('wh.steps.heat', 'A hot day', (c) => W(c, { london: 'A very hot day on the floor. In what order?', toronto: 'A heatwave in the bay. In what order?', houston: "It's a hundred in the trailer. In what order?" }), () => ['Drink water before you start', 'Take your breaks in the shade', 'Refill your bottle', 'Watch your teammates', 'Tell the lead if you feel dizzy']),
	flow('wh.steps.end', 'End of shift', () => 'End of your shift. In what order?', () => ['Finish the tote you are on', 'Put the scanner on charge', 'Clear your pack desk', 'Hand over to the next shift', 'Clock out'])
];

// ================================================================ the regulars: Jamal (Houston lead), Ola and Pastor Dele (Brampton)

const regulars: CardDef[] = [
	sort(F({ id: 'wh.sort.jamal', regular: 'jamal', cities: ['houston'] }), (c) => {
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		const p = c.d.lvl <= 2 ? 2 : 3;
		const items: [string, number][] = [['Ice packs', 0], ['Water cases', 1], ['Dented cans', 2], ['Frozen pizza', 0], ['Sports drinks', 1], ['A leaking jug', 2]];
		const use = items.filter((x) => x[1] < p);
		const firsts = Array.from({ length: p }, (_, k) => use.find((x) => x[1] === k)!);
		return { title: "Jamal's trailer", who: whoOf(c, 'Oga'), prompt: "Jamal: 'Overtime is where the money is. Sort this trailer before the heat gets in.'", places: ['Freezer', 'Shelf', 'Damaged bay'].slice(0, p), items: [...firsts, ...use.filter((x) => !firsts.includes(x))].slice(0, n), react: SORT_REACT };
	}),
	steps(F({ id: 'wh.steps.ola', regular: 'ola', cities: ['toronto'] }), (c) => {
		const list = ['Scan the bin', 'Pick the item', 'Scan the item', 'Into the tote', 'Next location'];
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		return { title: "Ola's shortcut", who: whoOf(c, 'colleague'), prompt: "Ola, on his third side gig: 'Snow is not an excuse. Show me your pick, quick, eh.' In what order?", steps: list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]], react: STEP_REACT };
	}),
	steps(F({ id: 'wh.steps.dele', regular: 'pastorD', cities: ['toronto'] }), (c) => {
		const list = ['Feet apart', 'Bend your knees', 'Get a firm grip', 'Lift with your legs', 'Keep it close as you walk'];
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		return { title: 'Pastor Dele lifts', who: whoOf(c, 'colleague'), prompt: "Pastor Dele, on his weekend shift: 'Brother, lift with your knees. You only get one back.' In what order?", steps: list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]], react: STEP_REACT };
	})
];

export default [...sorts, ...spots, ...stepCards, ...regulars] satisfies CardDef[];
