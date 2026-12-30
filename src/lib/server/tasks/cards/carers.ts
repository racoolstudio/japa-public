/**
 * Carers (WORK-SPEC §3.3 rows 40, 52, 61; §3.4; owner W). Jobs: london:care (FENNIMORE HOUSE, night shift),
 * toronto:psw (personal support worker, the hospital), houston:cna (nursing assistant, the medical center). Kinds:
 * first, reply, steps (first picks two from L4). Ships with tasks off (O7). The reward is the care manager's recognition
 * bonus: no resident or patient pays (§5.2).
 * §3.5.4, checked 13 Oct 2026: after a fall, don't lift alone, check for injury first (NHS falls guidance); choking:
 * up to five back blows, then up to five abdominal thrusts, call for help if still blocked (NHS); safe transfers: brakes
 * on, gait belt, stand together (CNA practice); hand hygiene before care (WHO); a person's right to refuse care is
 * respected, and offered again later.
 */
import { choice, fam, first, nobody, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('carers');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const uk = (c: Ctx) => c.d.city === 'london';
const word = (c: Ctx) => (uk(c) ? 'resident' : 'patient');
const BELLS = () => nobody('The call bells', '🛎️', 'resident');

// ================================================================ first (pick two from L4)

const FIRST_REACT = (c: Ctx): React4 => [`A colleague gets to the right ${word(c)} first. Nobody harmed.`, 'The second one was right.', 'Right first. The second was close.', 'Calm and right. The manager notices.'];
const triage = (id: string, rows: (c: Ctx, n: string[]) => [string, 0 | 1 | 2][]): CardDef =>
	first(F({ id }), (c) => {
		const names = c.others('bells', 4).map((p) => p.name);
		return { title: 'Who first?', who: BELLS(), prompt: `Four call bells at once. Who do you go to first?`, people: rows(c, names), react: FIRST_REACT(c) };
	}, { useRegular: false });
const firsts: CardDef[] = [
	triage('carers.first.floor', (c, n) => [[`${n[0]}: on the floor by the bed`, 1], [`${n[1]}: breathing fast, can't settle`, 2], [`${n[2]}: wants ${uk(c) ? 'a biscuit' : 'a cookie'}`, 0], [`${n[3]}'s daughter on the phone, for an update`, 0]]),
	triage('carers.first.choke', (c, n) => [[`${n[0]}: coughing hard while eating, can't speak`, 1], [`${n[1]}: says the chest feels heavy`, 2], [`${n[2]}: wants the TV louder`, 0], [`${n[3]}: lost the glasses again`, 0]]),
	triage('carers.first.wander', (c, n) => [[`${n[0]}: confused, heading for the fire exit`, 1], [`${n[1]}: needs the toilet, can't walk alone`, 2], [`${n[2]}: wants to talk about the weather`, 0], [`${n[3]}: wants another blanket`, 0]]),
	triage('carers.first.pain', (c, n) => [[`${n[0]}: a sudden bad headache, face drooping`, 1], [`${n[1]}: a high temperature, shivering`, 2], [`${n[2]}: wants a cup of tea`, 0], [`${n[3]}: asking what day it is`, 0]]),
	triage('carers.first.wet', (c, n) => [[`${n[0]}: trying to get up, water on the floor`, 1], [`${n[1]}: soaked bed, very cold`, 2], [`${n[2]}: wants the curtains open`, 0], [`${n[3]}: wants a chat`, 0]]),
	triage('carers.first.meds', (c, n) => [[`${n[0]}: has taken someone else's tablets`, 1], [`${n[1]}: in pain, asking for the nurse`, 2], [`${n[2]}: wants the radio on`, 0], [`${n[3]}: wants to know when breakfast is`, 0]])
];

// ================================================================ reply

const REACT = R4('That did not land. The manager will hear about it.', 'It will do.', 'Kind.', 'Kind and right. The manager nods.');
const talk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }, o: { regular?: string; cities?: CardDef['cities'] } = {}): CardDef =>
	choice(F({ id, kind: 'reply', ...(o.regular ? { regular: o.regular } : {}), ...(o.cities ? { cities: o.cities } : {}) }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, o.regular ? 'colleague' : word(c)), prompt: b.prompt, options: upto(c, b.options), react: REACT };
	}, o.regular ? {} : { useRegular: false });
const replies: CardDef[] = [
	talk('carers.reply.where', 'Where are you from?', (c) => ({
		prompt: `${c.p.name}: '${uk(c) ? "Where are you really from, dear?" : c.d.city === 'toronto' ? "Where are you from, dear? Originally, eh?" : "Where y'all from, honey? Not here, I can tell."}'`,
		options: [
			[uk(c) ? 'Peckham, by way of Lagos. Shall I bring your tea?' : 'Lagos, Nigeria. Shall I get you some water?', 3, `${c.She} smiles. A long chat about Lagos.`],
			['Lagos. Have you heard of jollof?', 2, 'A lovely, confused conversation.'],
			['Why do you ask?', 1, `${c.She} meant well. Awkward.`],
			["Here. I'm from here.", 0, 'Polite silence.']
		]
	})),
	talk('carers.reply.help', "I don't need help", (c) => ({
		prompt: `${c.p.name}, trying to stand alone: 'In my day we didn't need help.'`,
		options: [
			["Of course. I'll just walk beside you, in case.", 3, `${c.She} stands. You are there. No fall.`],
			['Sit down, you will fall.', 1, `${c.She} sits, grumbling.`],
			['Okay, go on then.', 0, 'Never leave someone unsteady alone.'],
			["Let's do it together, nice and slow.", 2, 'Fine. A bit bossy.']
		]
	})),
	talk('carers.reply.wash', 'Not today', (c) => ({
		prompt: `${c.p.name}: 'I don't want a wash today. Leave me be.'`,
		options: [
			["That's fine. I'll ask again after breakfast.", 3, `After breakfast, ${c.she} says yes.`],
			["It's the rules, you must.", 0, 'Care is never forced.'],
			['Just your face and hands?', 2, 'A good compromise.'],
			["Okay, I'll write that you refused.", 1, 'True. Cold.']
		]
	})),
	talk('carers.reply.home', 'I want to go home', (c) => ({
		prompt: `${c.p.name}, confused, at 3 a.m.: 'I need to go home. My mother is waiting.'`,
		options: [
			["Tell me about your mother. Shall we have a warm drink first?", 3, `${c.She} talks about ${c.her} mother and settles.`],
			['Your mother died years ago.', 0, 'Grief, fresh, at 3 a.m.'],
			["You can't go anywhere.", 1, 'Now upset and frightened.'],
			["It's the middle of the night. Morning, maybe?", 2, `${c.She} settles a little.`]
		]
	})),
	talk('carers.reply.family', 'The family', (c) => ({
		prompt: `${c.p.name}'s son, cross: 'Why is my ${c.p.g === 'f' ? 'mother' : 'father'} still in pyjamas at eleven?'`,
		options: [
			[`${c.She} chose to rest. I'll help ${c.him} dress now, if ${c.she} likes.`, 3, `He calms down. ${c.p.name} chooses the blue ${c.p.g === 'f' ? 'dress' : 'shirt'}.`],
			["We're short-staffed.", 1, 'True. Not reassuring.'],
			['Ask the manager.', 0, 'He does. Loudly.'],
			[`Sorry. Let me ask ${c.him} what ${c.she}'d like.`, 2, 'Good.']
		]
	})),
	talk('carers.reply.ice', 'More ice', (c) => ({
		prompt: `${c.p.name}: '${c.d.city === 'houston' ? 'Can I get more ice, sugar?' : uk(c) ? 'Could I have another cup of tea, love?' : 'Could I get some more water, eh?'}'`,
		options: [
			['Of course, coming right up.', 3, `${c.She} beams. Small things are big here.`],
			['After my round.', 1, 'An hour later.'],
			['You had some already.', 0, 'Thirsty and told off.'],
			["Let me finish this, then I'm yours.", 2, 'Fair.']
		]
	})),
	talk('carers.reply.shola', 'The handover', () => ({
		prompt: "Shola, finishing her day shift: 'Night shift again for you? Room 4 had a fall at six. Keep an eye.'",
		options: [
			['Thanks. I\'ll check room 4 first and every hour.', 3, "'Star. Send me the jollof from Peckham.'"],
			['Noted.', 2, "'Ta.'"],
			['Room 4 always falls.', 1, "'Which is why you watch.'"],
			['Why didn\'t you stop it?', 0, 'She is very tired. That was unkind.']
		]
	}), { regular: 'shola', cities: ['london'] }),
	talk('carers.reply.uche', 'Low blood sugar', () => ({
		prompt: "Uche, the med tech: 'Room 9's blood sugar is low. Can you get him juice while I call the nurse?'",
		options: [
			['Juice now, and I\'ll stay with him till the nurse comes.', 3, "'Correct. You be family.'"],
			['After this patient.', 1, 'Low sugar does not wait.'],
			['Not my job.', 0, 'It is everybody\'s job.'],
			['On it.', 2, "'Thanks.'"]
		]
	}), { regular: 'uche', cities: ['houston'] })
];

// ================================================================ steps

const STEP_REACT = (c: Ctx): React4 => [`A senior carer steps in and shows you again.`, 'The first step was right.', 'One swap. Nobody hurt.', `Textbook. The ${word(c)} felt safe all the way.`];
const care = (id: string, title: string, prompt: (c: Ctx) => string, list: (c: Ctx) => string[]): CardDef =>
	steps(F({ id }), (c) => {
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		const l = list(c);
		return { title, who: whoOf(c, word(c)), prompt: prompt(c), steps: l.length <= n ? l : [...l.slice(0, n - 1), l[l.length - 1]], react: STEP_REACT(c) };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	care('carers.steps.stand', 'Help to stand', (c) => `${c.p.name} wants to stand. In what order?`, () => ['Brakes on the chair', 'Feet flat on the floor', 'Gait belt on', 'Count to three', 'Stand together']),
	care('carers.steps.transfer', 'Bed to chair', (c) => `Moving ${c.p.name} from the bed. In what order?`, () => ['Lock the bed wheels', 'Raise the head of the bed', 'Sit them on the edge', 'Stand with the gait belt', 'Pivot to the chair']),
	care('carers.steps.meal', 'Help with a meal', (c) => `Lunch for ${c.p.name}. In what order?`, () => ['Wash your hands', 'Sit them up', 'Check the meal plan', 'Help them eat, slowly', 'Write down what they ate']),
	care('carers.steps.turn', 'Reposition', (c) => `${c.p.name} needs turning. In what order?`, () => ['Explain what you will do', 'Bed at a safe height', 'Roll them towards you', 'Pillows behind and between the knees', 'Check the skin']),
	care('carers.steps.choke', 'Choking', (c) => `${c.p.name} is choking and can't cough. In what order?`, () => ['Call for help', 'Up to five back blows', 'Up to five abdominal thrusts', 'Call emergency if still blocked', 'Keep going until help comes']),
	care('carers.steps.fall', 'After a fall', (c) => `${c.p.name} is on the floor. In what order?`, () => ['Stay calm, call for help', 'Check they respond and breathe', 'Check for injuries', 'Use the hoist with a colleague', 'Report it and write it up'])
];

export default [...firsts, ...replies, ...stepCards] satisfies CardDef[];
