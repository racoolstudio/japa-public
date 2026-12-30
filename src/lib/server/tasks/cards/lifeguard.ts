/**
 * The lifeguard at Elegushi Beach (WORK-SPEC §3.3 row 8; §3.4; owner W). Kinds: first, spot, reply; steps from L3.
 * Ships with tasks off this round (O7). The reward is the beach owner's dash.
 * §3.5.4, checked 13 Oct 2026: real drowning is quiet (the instinctive drowning response: head low, mouth at the water,
 * no waving or shouting; US Coast Guard / United States Lifesaving Association advice); a rip current looks like a calm,
 * darker gap between breaking waves, and you swim parallel to the shore to escape it (RNLI, NOAA); reach or throw before
 * you go (RNLI "Float to Live"); clear the water at the first thunder; jellyfish stings: rinse with sea water, never fresh
 * (NHS); heat exhaustion: shade, water, cool the skin (NHS).
 */
import { choice, fam, first, nobody, spot, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('lifeguard');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const BEACH = () => nobody('The beach', '🏖️', 'guest');

// ================================================================ first (pick two from L4)

const FIRST_REACT: React4 = ['Another lifeguard reaches the right one. Close call.', 'The second one was right. The first one waited.', 'Right first. The second was close.', 'Exactly right. The owner saw it.'];
const firsts: CardDef[] = [
	first(F({ id: 'lifeguard.first.quiet' }), () => ({ title: 'Who do you go to?', who: BEACH(), prompt: 'Four people in the water. Who do you go to first?', people: [
		['A man, silent, head back, mouth at the water', 1],
		['A small child alone at the water\'s edge', 2],
		["Two boys splashing and shouting 'help!', laughing", 0],
		['A woman far out on a float, waving at friends', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'lifeguard.first.rip' }), () => ({ title: 'Who first?', who: BEACH(), prompt: 'Who first?', people: [
		['A swimmer pulled out, swimming hard against the current', 1],
		['An old man asleep in the full sun, very red', 2],
		['A vendor selling coconut in the shallows', 0],
		['A couple taking photos at the edge', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'lifeguard.first.child' }), () => ({ title: 'Who first?', who: BEACH(), prompt: 'A mother shouts. Who first?', people: [
		['Her child has been missing for five minutes', 1],
		['A man stung by a jellyfish, in pain', 2],
		['A group asking where to buy suya', 0],
		['A boy who lost his slippers', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'lifeguard.first.sand' }), () => ({ title: 'What first?', who: BEACH(), prompt: 'What do you deal with first?', people: [
		['Someone lying still on the sand, not answering', 1],
		['Broken glass where children play', 2],
		['A horse rider asking for directions', 0],
		['A guest who wants a better umbrella', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'lifeguard.first.flag' }), () => ({ title: 'What first?', who: BEACH(), prompt: 'The red flag is up. What first?', people: [
		['Swimmers past the red flag', 1],
		['A child paddling alone at the edge', 2],
		['A man arguing about the chair price', 0],
		['A photographer who wants a shot with you', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'lifeguard.first.storm' }), () => ({ title: 'Thunder', who: BEACH(), prompt: 'Thunder over the sea. What first?', people: [
		['Clear everyone out of the water', 1],
		['Bring down the tall umbrellas', 2],
		['Collect the chair money', 0],
		['Finish your drink', 0]
	], react: FIRST_REACT }))
];

// ================================================================ spot (4 rows at L1-2, 5 at L3-4, 6 at L5)

const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
const SPOT_REACT: React4 = ['That one was fine. The danger is still there.', 'Found it on a second look.', 'Good eye.', 'Spotted before anyone got hurt.'];
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const scan = (id: string, title: string, prompt: string, ok: string[], bad: (lvl: number) => string, why: string): CardDef =>
	spot(F({ id }), (c) => {
		const s = place(c, ok.slice(0, rowsFor(c) - 1), bad(c.d.lvl));
		return { title, who: BEACH(), prompt, ...s, keep: true, react: SPOT_REACT, why };
	}, { useRegular: false });
const spots: CardDef[] = [
	scan('lifeguard.spot.water', 'Read the water', 'You scan the sea. Which one is the danger?', ['Waves breaking evenly', 'Swimmers in the shallows', 'A boat far out', 'Seaweed near the rocks', 'Kids jumping small waves', 'A float near the shore'], (l) => (l <= 2 ? 'A swimmer far out, not moving' : l <= 4 ? 'Brown, churning water heading out' : 'A calm, darker gap between the waves'), 'A rip current. Flag it and keep swimmers away.'),
	scan('lifeguard.spot.sand', 'Check the sand', 'Your morning walk. Which do you deal with?', ['Footprints', 'Shells', 'A sandcastle', 'Seaweed', 'An empty chair', 'A dog with its owner'], (l) => (l <= 2 ? 'A broken bottle, glass up' : l <= 4 ? 'A rusty nail in a plank' : 'A half-buried tent peg'), 'Picked up before a child stepped on it.'),
	scan('lifeguard.spot.kit', 'Check the kit', 'Morning kit check. Which one fails?', ['Rescue float: no cracks', 'Whistle: loud', 'First aid box: full', 'Radio: charged', 'Flags: red and yellow', 'Binoculars: clear'], (l) => (l <= 2 ? 'Rescue float: split in two' : l <= 4 ? 'First aid box: empty' : 'Radio: battery at 5 %'), 'Fixed before the beach opened.'),
	scan('lifeguard.spot.flags', 'Read the flags', 'The flags along the beach. Which one is wrong for today\'s rough sea?', ['Red flag at the deep end', 'Warning sign by the rocks', 'Red flag by the current', 'No swimming sign at the jetty', 'Rescue point marker', 'Flag by the lifeguard post'], (l) => (l <= 2 ? "'Safe to swim' sign at the rip" : l <= 4 ? 'No flag at the strong current' : 'A green flag left up from yesterday'), 'Changed at once. The sign matches the sea.'),
	scan('lifeguard.spot.swimmers', 'Watch the swimmers', 'Which swimmer do you watch most closely?', ['A strong swimmer doing laps', 'Kids with a parent', 'A couple floating, chatting', 'A man bodysurfing', 'A girl with goggles', 'Teenagers in the shallows'], (l) => (l <= 2 ? 'A man who just ate and drank, wading out' : l <= 4 ? 'A child far from any adult' : 'A swimmer bobbing, not kicking, eyes glassy'), 'Watched closely, and called in early.'),
	scan('lifeguard.spot.weather', 'Check the sky', 'Weather check before noon. Which one means trouble?', ['Light breeze', 'Sunny, clear', 'A few white clouds', 'Calm tide', 'Warm water', 'Gulls on the sand'], (l) => (l <= 2 ? 'Thunder in the distance' : l <= 4 ? 'Dark clouds building fast' : 'A sudden cold wind from the sea'), 'A storm on the way. You clear the water early.')
];

// ================================================================ reply

const GUEST_REACT = R4('The guest is unimpressed.', 'It will do.', 'Good.', 'Safe and friendly. The owner nods.');
const talk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }, regular?: string): CardDef =>
	choice(F({ id, kind: 'reply', ...(regular ? { regular } : {}) }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'guest'), prompt: b.prompt, options: upto(c, b.options), react: GUEST_REACT };
	}, regular ? {} : { useRegular: false });
const replies: CardDef[] = [
	talk('lifeguard.reply.night', 'A night swim', (c) => ({
		prompt: `${c.p.name}, at sunset: 'I want a night swim. I'm a strong swimmer.'`,
		options: [
			['No swimming after dark here. Come back at nine.', 3, 'Grumbling, but alive and well tomorrow.'],
			['Okay, but stay close.', 0, 'Never. Nobody can see you at night.'],
			['Strong swimmers drown too.', 2, 'True, if blunt.'],
			['The sea does not know you.', 1, 'A good line. Did it land?']
		]
	})),
	talk('lifeguard.reply.watch', 'Watch my children', (c) => ({
		prompt: `${c.p.name}: 'Watch my children for me. I'm going to buy suya.'`,
		options: [
			['I watch the whole beach. Please take them with you.', 3, 'They go together. Suya for all.'],
			['Okay, go.', 0, 'You have a whole beach. You cannot.'],
			['Bring me suya too.', 1, 'Funny. Still no.'],
			['Quickly, and come straight back.', 2, 'Back in five minutes. Lucky.']
		]
	})),
	talk('lifeguard.reply.drink', 'One more drink', (c) => ({
		prompt: `${c.p.name}, after many drinks: 'Na time to swim!'`,
		options: [
			['Not after drinking. Water and shade first.', 3, 'He sits. He sleeps. He is safe.'],
			['Okay, the shallow part only.', 1, 'Shallow is still the sea.'],
			['Swim, but slowly.', 0, 'No. Drink and sea do not mix.'],
			['Let me get your friends.', 2, 'His friends sit on him. Gently.']
		]
	})),
	talk('lifeguard.reply.photo', 'Snap us', (c) => ({
		prompt: `${c.p.name}: 'Lifeguard, abeg snap us.' Your eyes should be on the water.`,
		options: [
			["Quick one, from here. Eyes on the water.", 3, 'A nice photo, and the sea is still watched.'],
			['Ten photos, every angle.', 0, 'Nobody was watching the water.'],
			['Ask the chair boy, he snaps well.', 2, 'He does.'],
			['After my shift.', 1, 'They are gone by then.']
		]
	})),
	talk('lifeguard.reply.flag', 'The red flag', (c) => ({
		prompt: `${c.p.name}: 'Why red flag today? The sea looks fine.'`,
		options: [
			['Strong currents under the surface. Swim by the flags.', 3, `${c.She} nods and stays in the shallows.`],
			["Rules are rules.", 1, 'True. Not convincing.'],
			['The sea is lying to you.', 2, `${c.She} laughs. ${c.She} stays out.`],
			['Swim if you like.', 0, 'Never.']
		]
	})),
	talk('lifeguard.reply.coach', 'Time me!', () => ({
		prompt: "Coach Bayo: 'Time me! Swim to the buoy and back. One more rep!'",
		options: [
			["Not past the flag today, Coach. Laps along the shore?", 3, "'Fine. The embassy likes a strong neck, not a drowned one.'"],
			['Go, I\'ll time you.', 0, 'The current today says no.'],
			['Do push-ups on the sand instead.', 2, "'Ah. Fifty.'"],
			['You are too old for the buoy.', 1, 'He is very offended.']
		]
	}), 'coachB'),
	talk('lifeguard.reply.chioma', 'Swimming in Ankara', () => ({
		prompt: "Chioma, in Ankara by the water: 'Ankara is not a trend, it is a lifestyle. Can I swim in it?'",
		options: [
			['Change into swimwear first. Wet fabric drags you down.', 3, "'Hmm. Fine. But the photo first.'"],
			['Swim in it, it is beautiful.', 0, 'Wet fabric is heavy. Not in this sea.'],
			['Paddle at the edge only.', 2, "'Okay. Snap me.'"],
			['Who sewed that?', 1, 'A long story about a tailor.']
		]
	}), 'chioma'),
	talk('lifeguard.reply.nkechi', 'Nkechi films', () => ({
		prompt: "Nkechi: 'Say \"content\" and look away. I need a shot of you running into the waves.'",
		options: [
			['After my shift. Right now my eyes stay on the water.', 3, "'Lifestyle AND safety. I respect it.'"],
			['One quick run.', 0, 'Nobody watched the water for that minute.'],
			['Film me from the chair, I keep watching.', 2, 'A good shot. Water watched.'],
			['Content? Na wetin?', 1, 'She explains for ten minutes.']
		]
	}), 'nkechi')
];

// ================================================================ steps (L3+)

const STEP_REACT = R4('Out of order. Another lifeguard steps in.', 'The first step was right.', 'One swap. Everyone is safe.', 'Textbook. Calm and safe.');
const drill = (id: string, title: string, prompt: string, list: string[]): CardDef =>
	steps(F({ id, minLevel: 3 }), (c) => {
		const n = c.d.lvl <= 4 ? 4 : 5;
		return { title, who: BEACH(), prompt, steps: list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]], react: STEP_REACT };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	drill('lifeguard.steps.rescue', 'A rescue', 'A tired swimmer near the rocks. In what order?', ['Blow the whistle for backup', 'Take the rescue float', 'Reach him, float first', 'Bring him in to shore', 'Check his breathing']),
	drill('lifeguard.steps.rip', 'Caught in a rip', 'Teach a guest what to do in a rip current. In what order?', ['Stay calm', "Don't swim against it", 'Swim along the beach', 'Out of the pull, swim in', 'Tell the lifeguard']),
	drill('lifeguard.steps.sting', 'A jellyfish sting', 'A guest is stung by a jellyfish. In what order?', ['Get out of the water', 'Rinse with sea water, not fresh', 'Lift off tentacles with a card', 'Soak in hot water', 'Get help if breathing changes']),
	drill('lifeguard.steps.open', 'Open the beach', 'Morning. Open the beach. In what order?', ['Check the weather and tide', 'Put up the flags', 'Clear glass from the sand', 'Set out the rescue float', 'Open the beach']),
	drill('lifeguard.steps.lost', 'A lost child', 'A child is missing. In what order?', ['Get a description', 'Tell every lifeguard', 'Check the water\'s edge first', 'Search the sand and stalls', 'Reunite and write it up']),
	drill('lifeguard.steps.heat', 'Too much sun', 'A guest is dizzy from the heat. In what order?', ['Move them into shade', 'Lie them down', 'Give them water to sip', 'Cool their skin with water', 'Get help if no better'])
];

export default [...firsts, ...spots, ...replies, ...stepCards] satisfies CardDef[];
