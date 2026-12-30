/**
 * E's template for W's card files (WORK-SPEC §6.3). NOT dealt: cards/index.ts never imports this file; task-rules deals it
 * to test the builders. Copy the shapes, not the words.
 *
 * A family file is `src/lib/server/tasks/cards/<family>.ts`:
 *
 *     import type { CardDef } from '../types.ts';
 *     import { choice, change, ... } from '../gen/index.ts';
 *     export default [ ...cards ] satisfies CardDef[];
 *
 * Rules the deal layer and task-rules enforce (so a card need not):
 * - `id` is stable, never reused, ≤ 32 characters of [a-z0-9.]; bump `v` whenever a card's words or numbers change.
 * - Everything a card draws comes from `r(label)` with fixed labels (never Math.random, never Date.now): the answer
 *   re-deals the card from the same stream and must get the same view.
 * - `who`: use `whoFor(r, d, role)`. It returns the dealt regular (d.regular: name, emoji, npc key) when one was chosen for
 *   this task (about 1 in 4, an NPC who haunts the place and is around at the local hour), else a customer from names.ts.
 *   A card written for one NPC sets `regular: '<npcKey>'` and deals only when that NPC is chosen; a generic card (no
 *   `regular`) takes whoever whoFor returns. A card that must be a stranger may ignore d.regular: act.ts then keeps no
 *   regular for the task.
 * - Recall (§4.4) is the card's: `extra: { recall: recallFor(d, { 3: '…', 2: '…' }) }` (undefined after 0 or 1 star).
 *   deal.ts strips a recall in every other case.
 * - Lengths: title ≤ 28, prompt ≤ 160, option ≤ 60, reaction ≤ 90. Reactions never say "wrong", "failed" or "missed".
 * - A bribe option: `stars: 0`, `tag: 'bribe'`, and a reaction that shows it failing. A prayer option is 1 star.
 * - Money: minor units of d.cur everywhere (`money(d.cur, v)` to print). Change owed must be makeable from the buttons.
 * - Customer-given rewards in `first` come from the queue (act.ts words it); write no thanks from the person put first.
 */
import type { CardDef } from '../types.ts';
import { change, choice, first, haggle, money, order, payNote, priceIn, recallFor, sort, spot, steps, whoFor, drawOrder, type MenuItem } from '../gen/index.ts';

const BUKA_MENU: MenuItem[] = [
	{ key: 'amala', label: 'Amala', emoji: '🍲' },
	{ key: 'ewedu', label: 'Ewedu', emoji: '🥬' },
	{ key: 'gbegiri', label: 'Gbegiri', emoji: '🥣' },
	{ key: 'shaki', label: 'Shaki', emoji: '🥩' },
	{ key: 'ponmo', label: 'Ponmo', emoji: '🍖' },
	{ key: 'eba', label: 'Eba', emoji: '🍚' },
	{ key: 'water', label: 'Sachet water', emoji: '💧' },
	{ key: 'stew', label: 'Extra stew', emoji: '🍅' },
	{ key: 'fish', label: 'Fried fish', emoji: '🐟' }
];

export default [
	// K1 change: the generated part is the price; the note she pays with follows from it
	{
		id: 'example.change.airtime', v: 1, family: 'pos', kind: 'change', minLevel: 1, maxLevel: 2,
		deal(r, d) {
			const who = whoFor(r, d, 'customer');
			const price = priceIn(r, 'airtime', d.cur, 30_000, 190_000);
			// a note above the price, so there is always change to give
			const paid = payNote(d.cur, price + 1);
			return change(r, d, {
				title: 'Count the change', who,
				prompt: `"${money(d.cur, paid)} for ${money(d.cur, price)} of airtime, my dear."`,
				owed: paid - price,
				react: ['"Count it again, abeg."', '"You dashed me? God bless you."', '"Correct. But why all these small notes?"', '"Correct! Thank you o."'],
				extra: { recall: recallFor(d, { 3: '"You gave me correct change last time. Do am again."', 2: '"Last time was correct. Abeg, sharp sharp today."' }) }
			});
		}
	},
	// K3 reply: per-option stars; a 4th option from L3; one option with its own reaction
	{
		id: 'example.reply.network', v: 1, family: 'pos', kind: 'reply', minLevel: 1,
		deal(r, d) {
			return choice(r, d, {
				title: 'Network is down', who: whoFor(r, d, 'customer'),
				prompt: 'The network is down and the queue is getting loud.',
				options: [
					{ label: '"Two minutes, I am switching to the other network."', stars: 3 },
					{ label: '"Na God dey run network."', stars: 1, react: 'The queue laughs. Nobody moves.' },
					{ label: '"Go to another POS."', stars: 0 },
					{ label: '"Write your number, I will call you when it is back."', stars: 2, from: 3 }
				],
				react: ['She goes to the next stand.', 'She sighs and waits.', '"Okay, I will wait small."', '"Ehen. Two minutes."']
			});
		}
	},
	// K5 spot: rows kept in order (a ledger); exactly one odd row
	{
		id: 'example.spot.alert', v: 1, family: 'pos', kind: 'spot', minLevel: 1,
		deal(r, d) {
			const amt = priceIn(r, 'amt', d.cur, 500_000, 2_000_000);
			const who = whoFor(r, d, 'customer');
			return spot(r, d, {
				title: 'Which alert is fake?', who,
				prompt: `"I don transfer, check again." ${who.name} shows the alerts on the phone. Which one is fake?`,
				rows: [
					{ label: `Credit ${money(d.cur, amt)} · Ref 8812 · 09:41`, mono: true },
					{ label: `Credit ${money(d.cur, amt)} · Bal: ₦15,000,000,000 · Sent from my phone`, mono: true, odd: true },
					{ label: `Credit ${money(d.cur, amt)} · Ref 3307 · 09:12`, mono: true },
					{ label: `Debit ${money(d.cur, 5_000)} · SMS fee · 08:00`, mono: true },
					{ label: `Credit ${money(d.cur, 20_000)} · Ref 1190 · 07:55`, mono: true },
					{ label: `Credit ${money(d.cur, 50_000)} · Ref 4420 · 07:30`, mono: true }
				],
				keepOrder: true,
				react: ['"Ah, you no see am?"', '"Na that one. Thank God."', '"Na that one."', '"Sharp eyes. Na that one."']
			});
		}
	},
	// K9 first: ranks; from L4 pickTwo by default
	{
		id: 'example.first.queue', v: 1, family: 'pos', kind: 'first', minLevel: 3,
		deal(r, d) {
			return first(r, d, {
				title: 'Who goes first?', who: { name: 'The queue', emoji: '👥', role: 'customer' },
				prompt: 'Four people, one machine.',
				people: [
					{ label: 'The woman whose transfer failed twice', rank: 1 },
					{ label: 'A schoolboy with ₦200', rank: 2 },
					{ label: 'The man who just arrived shouting', stars: 0 },
					{ label: 'Bros with "small something to buy"', stars: 0 }
				],
				react: ['The queue grumbles.', 'The queue shrugs.', 'The queue nods.', '"Fair is fair."']
			});
		}
	},
	// K11 haggle: cost, her offer and the going rate are on the screen; the limit stays on the server
	{
		id: 'example.haggle.ankara', v: 1, family: 'traders', kind: 'haggle', minLevel: 1,
		deal(r, d) {
			const cost = priceIn(r, 'cost', d.cur, 200_000, 300_000);
			const rate = cost + 90_000;
			const offer = cost + 40_000;
			return haggle(r, d, {
				title: 'Name your price', who: whoFor(r, d, 'customer'),
				prompt: `She offers ${money(d.cur, offer)} for the Ankara you bought at ${money(d.cur, cost)}. The next stall sells it at ${money(d.cur, rate)}.`,
				cost, offer, rate,
				react: ['She went next door. You can hear her paying there.', '"Carry am, my sister." Sold at cost.', '"Take am." A small profit.', 'She pays, grumbling.'],
				smile: 'She pays and smiles.'
			});
		}
	},
	// K2 order: the generated part is the order itself
	{
		id: 'example.order.buka', v: 1, family: 'cooks', kind: 'order', minLevel: 1,
		deal(r, d) {
			const want = drawOrder(r, d, BUKA_MENU);
			const say = Object.entries(want).map(([k, n]) => `${n === 2 ? 'two ' : ''}${BUKA_MENU.find((m) => m.key === k)!.label.toLowerCase()}`).join(', ');
			return order(r, d, {
				title: 'Serve the order', who: whoFor(r, d, 'customer'),
				prompt: `"Abeg give me ${say}."`, menu: BUKA_MENU, want,
				react: ['"This one no be my order o."', '"Almost. Where my shaki?"', '"Close enough. Thank you."', '"Your food sweet!"']
			});
		}
	},
	// K4 steps: the list in the right order; act.ts shuffles
	{
		id: 'example.steps.dose', v: 1, family: 'nurses', kind: 'steps', minLevel: 1,
		deal(r, d) {
			const all = ['Wash your hands', 'Check the name band', 'Check the chart', 'Give the dose', 'Write it down'];
			return steps(r, d, {
				title: 'Steps in order', who: whoFor(r, d, 'patient'),
				prompt: 'Medicine round. Put the steps in order.',
				steps: d.lvl < 3 ? [all[0], all[1], all[3]] : d.lvl < 5 ? all.slice(0, 4) : all,
				react: ['Matron takes over, kindly.', 'Matron fixes the order with you.', 'Nearly. Matron nods.', 'Matron nods. Textbook.']
			});
		}
	},
	// K10 sort: items drawn from a pool, places fixed
	{
		id: 'example.sort.zones', v: 1, family: 'warehouse', kind: 'sort', minLevel: 1,
		deal(r, d) {
			return sort(r, d, {
				title: 'Put it in its place', who: { name: 'Team lead', emoji: '🦺', role: 'Oga' },
				prompt: 'Tote A is Zone 3, Tote B is Zone 7.',
				places: [{ key: 'a', label: 'Tote A · Zone 3' }, { key: 'b', label: 'Tote B · Zone 7' }],
				items: [{ label: 'Phone case (Z7)', place: 'b' }, { label: 'Kettle (Z3)', place: 'a' }, { label: 'Trainers (Z7)', place: 'b' }, { label: 'Lamp (Z3)', place: 'a' }, { label: 'Socks (Z7)', place: 'b' }],
				react: ['The scanner beeps a lot.', 'Two totes to redo.', 'One to redo.', 'Clean pick.']
			});
		}
	}
] satisfies CardDef[];
