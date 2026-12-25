/**
 * The stylist at Mama Tee's Salon (WORK-SPEC §3.3 row 6; §3.4; owner W). Kinds: steps, reply, fix; order from L3.
 * Ships with tasks off this round (O7); written so it can go live. The reward is the client's tip after the mirror.
 * Attachment colours are the trade's own codes ("1B natural black", "#30 auburn"), never a brand. Chemical steps follow
 * the usual relaxer instructions (protect the scalp, new growth only, rinse, neutralise).
 */
import { choice, fam, nobody, order, recall, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('stylist');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const byLevel = (lvl: number, s: string[]) => {
	const n = lvl <= 2 ? 3 : lvl <= 4 ? 4 : 5;
	return s.length <= n ? s : [...s.slice(0, n - 1), s[s.length - 1]];
};

// ================================================================ steps

const STEP_REACT = R4('Madam Kemi takes the comb, kindly. Watch and learn.', 'The first step was right. The rest, practice.', 'One swap. Nobody will ever know.', 'Textbook. The client cannot stop looking in the mirror.');
const style = (id: string, title: string, prompt: string, list: string[]): CardDef =>
	steps(F({ id }), (c) => ({ title, who: whoOf(c, 'client'), prompt: `${c.p.name}: ${prompt}`, steps: byLevel(c.d.lvl, list), react: STEP_REACT, recall: recall(c) }));
const stepCards: CardDef[] = [
	style('stylist.steps.knotless', 'Knotless braids', "'Knotless, waist length. Make it neat o.' In what order?", ['Wash and dry the hair', 'Part the section', 'Feed in the attachment', 'Braid down to the end', 'Dip the ends in hot water']),
	style('stylist.steps.cornrows', 'Cornrows', "'Straight back cornrows, abeg.' In what order?", ['Detangle the hair', 'Part the rows', 'Braid close to the scalp', 'Secure the ends', 'Oil the scalp']),
	style('stylist.steps.relaxer', 'Relaxer touch-up', "'Touch-up for the new growth only.' In what order?", ['Protect the scalp and edges', 'Apply to the new growth only', 'Time it carefully', 'Rinse it out completely', 'Neutralising shampoo']),
	style('stylist.steps.press', 'Silk press', "'Silk press, bone straight.' In what order?", ['Wash and condition', 'Apply heat protectant', 'Blow dry', 'Flat iron in small sections', 'Finish with light oil']),
	style('stylist.steps.gele', 'Tie the gele', "'Tie my gele for the wedding. Make it stand!' In what order?", ['Fold the gele lengthways', 'Wrap it round the head', 'Pleat the front', 'Tuck in the ends', 'Pin it firm']),
	style('stylist.steps.wash', 'Wash day', "'Just wash and set, I have a meeting.' In what order?", ['Detangle gently', 'Shampoo', 'Condition', 'Rinse well', 'Dry under the hood'])
];

// ================================================================ reply

const CLIENT_REACT = R4('She leaves with half a hairstyle and a story.', 'It will do.', 'Good.', 'Perfect. She books you for next month.');
const talk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }, regular?: string): CardDef =>
	choice(F({ id, kind: 'reply', ...(regular ? { regular } : {}) }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'client'), prompt: b.prompt, options: upto(c, b.options), react: CLIENT_REACT, recall: recall(c, { three: 'My hair last time was correct. Same hand, abeg.' }) };
	});
const replies: CardDef[] = [
	talk('stylist.reply.picture', 'Like the picture', (c) => ({
		prompt: `${c.p.name} shows a photo: 'I want it like the picture, but longer. And shorter.'`,
		options: [
			['Longer at the back, shorter at the front?', 3, `'Yes! Exactly that.' ${c.She} is delighted.`],
			['Which one, longer or shorter?', 2, `'Both.' You work it out.`],
			['That photo is a filter.', 1, 'True. Not helpful.'],
			['Na impossible.', 0, `${c.She} goes to the salon across the road.`]
		]
	})),
	talk('stylist.reply.tight', 'Too tight', (c) => ({
		prompt: `${c.p.name}, wincing: 'No pull am too tight, my head!'`,
		options: [
			["Sorry! I'll loosen the front rows. Tell me if it hurts.", 3, `${c.She} relaxes. Neat and comfortable.`],
			['Madam, beauty na pain.', 1, `${c.She} laughs. ${c.Her} head still hurts.`],
			['It will loosen in a week.', 0, 'Tight braids can damage the hairline. Loosen them now.'],
			["I'll go softer on the next rows.", 2, 'Better. The front is still tight.']
		]
	})),
	talk('stylist.reply.time', 'How long?', (c) => ({
		prompt: `${c.p.name}: 'How long e go take? Na wedding I dey go tomorrow.'`,
		options: [
			["About five hours. We'll finish tonight. Sit well.", 3, 'Done by nine. Wedding ready.'],
			['Two hours, max.', 1, 'It took five. The promise did not.'],
			['Come back next week.', 0, 'The wedding is tomorrow.'],
			["Long, but I'll put two hands on it.", 2, 'Your assistant joins. Done by eight.']
		]
	})),
	talk('stylist.reply.gist', 'The gist', (c) => ({
		prompt: `${c.p.name}: 'Did you hear wetin happen for that wedding? Tell me everything.'`,
		options: [
			["I heard small. But the bride looked lovely.", 3, 'Kind gist. Everybody stays friends.'],
			['Tell her everything, with names.', 1, 'Very entertaining. The bride is your next client.'],
			['I no dey gossip.', 2, `'You? Since when?' A laugh.`],
			['Make up a better story.', 0, 'Now the story is in three salons. It is not true.']
		]
	})),
	talk('stylist.reply.price', 'The price', (c) => ({
		prompt: `${c.p.name}: 'Your price don go up again? Last month na ₦15,000.'`,
		options: [
			['Attachment prices doubled. Same work, same care.', 3, `${c.She} nods. ${c.She} pays.`],
			['Everything has gone up, my dear.', 2, 'True. A sigh.'],
			['Go to the cheap salon, then.', 0, `${c.She} does.`],
			['For you, last month price.', 1, 'Generous. Your supplier is not.']
		]
	})),
	talk('stylist.reply.kemi', 'Who did your hair?', () => ({
		prompt: "Madam Kemi, sitting down: 'Who did your hair? Sit down, let me fix it.' She means yours.",
		options: [
			["After your braids, ma. Then you can fix mine.", 3, "'Hmm. Clever girl. Start.'"],
			['Nobody, I did it myself.', 2, "'I can see.'"],
			["My hair is fine, ma.", 1, "'If you say so.'"],
			['Fix your own first.', 0, 'A long, dangerous silence.']
		]
	}), 'madamK')
];

// ================================================================ fix

const FIX_REACT = R4('Now it is worse. Madam Kemi sighs.', 'Harmless, but still a problem.', 'It works. It cost you.', 'Fixed. The client never noticed.');
const fixCard = (id: string, title: string, prompt: string, options: Opt[]): CardDef =>
	choice(F({ id, kind: 'fix' }), (c) => ({ title, who: nobody('The salon', '💇🏾‍♀️', 'client'), prompt, options: upto(c, options), react: FIX_REACT }), { useRegular: false });
const fixes: CardDef[] = [
	fixCard('stylist.fix.nepa', 'The dryer is dead', 'NEPA took the light. The dryer is dead and the bride sits in two hours.', [
		['Put on the gen', 3, 'Dryer on. Bride happy.'],
		['Sit her under the fan', 1, 'Dry by next week.'],
		['Pray', 1, 'Amen. Now put on the gen. God is not a generator.'],
		['Blow on it', 0, 'You are now very tired. The hair is still wet.']
	]),
	fixCard('stylist.fix.short', 'Not enough attachment', 'Halfway through, the attachment runs out. Two packs short.', [
		['Send the assistant to the market now', 3, 'Back in twenty minutes. Same colour.'],
		['Use a different colour', 1, 'Now it is a two-tone style. Not on purpose.'],
		['Make the rest of the braids thinner', 2, 'It works. The back is very thin.'],
		['Stop and send her home', 0, 'Half a hairstyle walks down the street.']
	]),
	fixCard('stylist.fix.itch', 'An itchy scalp', 'An hour after braiding, the client\'s scalp is itching and red.', [
		['Take out the itchy braids, rinse with cool water', 3, 'Calmer. Next time you soak the attachment first.'],
		['Spray more oil on it', 1, 'Still itching, now shiny.'],
		['Tell her it will stop', 0, 'It did not stop.'],
		['Cool water spray for now', 2, 'It helps. For an hour.']
	]),
	fixCard('stylist.fix.smell', 'A burning smell', 'A burning smell from the hood dryer.', [
		['Switch it off at the wall and unplug it', 3, 'A melted wire. Caught in time.'],
		['Open the window', 1, 'Fresh air. The dryer is still burning.'],
		['Spray perfume', 0, 'Now it smells of burning perfume.'],
		['Turn it to low', 2, 'Less smell. Still dangerous.']
	]),
	fixCard('stylist.fix.bored', 'A restless client', 'Four hours in, the client keeps moving her head to look at her phone.', [
		['Put a film on the small TV', 3, 'She watches. She does not move. Perfect rows.'],
		['Take her phone away', 0, 'She takes her head away too.'],
		['Ask her to keep still, nicely', 2, 'She tries. For ten minutes.'],
		['Braid faster', 1, 'Crooked rows.']
	]),
	fixCard('stylist.fix.ends', 'The ends are coming loose', 'The braid ends keep unravelling.', [
		['Dip them in hot water to seal', 3, 'Sealed. Neat ends.'],
		['Tie each end with thread', 2, 'It holds. It took an hour.'],
		['Glue them', 0, 'Glue in hair. Never.'],
		['Leave them, it is the style', 1, 'It is not the style.']
	])
];

// ================================================================ order (L3+): attachment and products

const TILES = ['1B natural black', '#2 dark brown', '#30 auburn', '#27 honey blonde', '#613 blonde', 'Burgundy', 'Edge gel', 'Mousse', 'Hair net', 'Beads'];
const ORDER_REACT = R4('These colours together? The style will look like a rainbow.', 'Two things off. Back to the shelf.', 'One small slip, quickly swapped.', 'Exactly right. The braids will be perfect.');
const packs = (id: string, title: string, prompt: (c: Ctx, words: string) => string): CardDef =>
	order(F({ id, minLevel: 3 }), (c) => {
		const nTiles = c.d.lvl <= 4 ? 8 : 9;
		const start = c.int('s', 0, TILES.length - 1);
		const tiles = Array.from({ length: nTiles }, (_, k) => TILES[(start + k * 3) % TILES.length]);
		const want: Record<number, 1 | 2> = { 0: 2, 2: 1, 4: 1 };
		if (c.d.lvl >= 5) want[6] = 1;
		const words = Object.entries(want).map(([i, n]) => `${tiles[+i]}${n === 2 ? ' ×2' : ''}`).join('; ');
		return { title, who: whoOf(c, 'client'), prompt: prompt(c, words), tiles, want, react: ORDER_REACT, recall: recall(c) };
	});
const orders: CardDef[] = [
	packs('stylist.order.packs', 'Get the packs', (c, w) => `${c.p.name}'s style needs: ${w}. Bring them from the shelf.`),
	packs('stylist.order.ombre', 'An ombré', (c, w) => `An ombré for ${c.p.name}, dark to light: ${w}.`),
	packs('stylist.order.bride', 'The bride', (c, w) => `The bride's list, written by her mother: ${w}.`),
	packs('stylist.order.phone', 'A phone booking', (c, w) => `${c.p.name} booked by phone: 'Have everything ready: ${w}.'`),
	packs('stylist.order.kids', 'Kids\' braids', (c, w) => `${c.p.name}'s daughter, for school: ${w}.`),
	packs('stylist.order.market', 'Market list', (c, w) => `Your assistant is going to the market. Give her the list: ${w}.`)
];

export default [...stepCards, ...replies, ...fixes, ...orders] satisfies CardDef[];
