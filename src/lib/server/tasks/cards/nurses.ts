/**
 * Nurses (WORK-SPEC §3.3 rows 15, 26, 36, 45, 54, 63; §3.4; owner W). Jobs: nurse (General Hospital, Lagos), abjNurse
 * (Teaching Hospital), phNurse (UPTH), London (South London General), Toronto (the hospital), Houston (the medical
 * center). Kinds: first, steps, reply; spot from L3; `first` picks two from L4. The reward is Matron's (abroad the ward
 * manager's) recognition bonus: no patient ever pays (§5.2).
 *
 * §3.5.4: every 3-star answer follows standard practice, with no doses and no brand names. Checked 13 Oct 2026 against:
 * - triage by danger signs: WHO Emergency Triage Assessment and Treatment, https://www.who.int/publications/i/item/9789241510219
 *   (airway and breathing, circulation and shock, coma or convulsions, severe dehydration first);
 * - heart attack (chest pain with sweating), stroke (FAST), anaphylaxis, sepsis: NHS, https://www.nhs.uk/conditions/heart-attack/symptoms/,
 *   https://www.nhs.uk/conditions/stroke/symptoms/, https://www.nhs.uk/conditions/anaphylaxis/, https://www.nhs.uk/conditions/sepsis/;
 * - hand hygiene before touching a patient: WHO "My 5 Moments for Hand Hygiene";
 * - two identifiers (name and date of birth) before any medicine or sample: The Joint Commission, National Patient Safety Goal 01.01.01;
 * - the primary survey and the recovery position (danger, response, airway, breathing): St John Ambulance,
 *   https://www.sja.org.uk/get-advice/first-aid-advice/how-to/how-to-do-the-recovery-position/;
 * - after a fall, check for injury before moving, and never lift alone: NHS falls guidance;
 * - amoxicillin is a penicillin (a penicillin allergy rules it out): NHS, https://www.nhs.uk/medicines/amoxicillin/.
 */
import type { Level } from '../../../game/tasks.ts';
import { choice, fam, first, nobody, recall, spot, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('nurses');
/** the nurses' regulars (Dr Isa, Shola, Uche) are colleagues, not patients: patient cards never use them */
const NOREG = { useRegular: false } as const;
type Region = 'ng' | 'london' | 'toronto' | 'houston';
const region = (c: Ctx): Region => (c.ng ? 'ng' : (c.d.city as Region));
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
/** the boss whose nod is the reward: Matron at home, the ward manager abroad */
const boss = (c: Ctx) => (c.ng ? 'Matron' : 'The ward manager');

// ================================================================ first: triage (pick two from L4)

const WAITING = () => nobody('The waiting area', '🪑', 'patient');
const firstReact = (c: Ctx): React4 => [
	`${boss(c)} quietly moves the queue around. Nobody comes to harm.`,
	'The right patient was second in your head. Close.',
	'Right first. The second was a close call.',
	`${boss(c)} nods. Danger signs first, every time.`
];
/** one triage card: [label, rank] rows; the first two ranks are the danger order */
const triage = (id: string, prompt: (c: Ctx) => string, rows: (c: Ctx) => [string, 0 | 1 | 2][]): CardDef =>
	first(F({ id }), (c) => ({ title: 'Who do you see first?', who: WAITING(), prompt: prompt(c), people: rows(c), react: firstReact(c) }));
/** a sick-note ask in the city's own words */
const note = (c: Ctx) => ({ ng: 'a sick note for his office', london: 'a fit note for work', toronto: "a doctor's note for work", houston: 'a work excuse note' })[region(c)];

const firsts: CardDef[] = [
	triage('nurses.first.chest', () => 'Four people at the triage window. Who do you see first?', (c) => [
		['A woman with chest pain, quiet and sweating', 1],
		['An older man who fainted this morning, alert now', 2],
		['A child with a fever of 38.5, playing with a phone', 0],
		[`A man who wants ${note(c)}`, 0]
	]),
	triage('nurses.first.face', () => 'Who goes in first?', () => [
		['A man whose face droops on one side; his speech is slurred', 1],
		['A woman with a bad headache since yesterday', 2],
		['A teenager with a twisted ankle', 0],
		['A man who wants his blood pressure checked, just because', 0]
	]),
	triage('nurses.first.breath', () => 'The benches are full. Who first?', (c) => [
		['A child breathing fast, ribs pulling in, very quiet', 1],
		['A woman vomiting since morning, able to sip water', 2],
		['A man with an itchy rash, no swelling', 0],
		[c.ng ? 'A student who wants a medical report for school' : 'A student who needs a form signed', 0]
	]),
	triage('nurses.first.lips', () => 'Who do you see first?', (c) => [
		[`A man with swollen lips and wheezing after eating ${c.ng ? 'groundnuts' : 'peanuts'}`, 1],
		['A woman with a broken wrist in a sling', 2],
		['A boy whose nosebleed has stopped', 0],
		['A lady who wants a repeat prescription', 0]
	]),
	triage('nurses.first.bleed', () => 'Who do you see first?', () => [
		['A man bleeding heavily from a leg wound, pale and cold', 1],
		['A woman with a deep cut on her hand, bleeding held', 2],
		['A man with an itchy eye', 0],
		["A man who wants to see 'the big doctor' only", 0]
	]),
	triage('nurses.first.fit', (c) => (c.ng ? 'Morning queue, and the benches are full. Who first?' : 'Who do you see first?'), (c) => [
		['A child who had a fit at home and is now very drowsy', 1],
		['A man with a high fever and shivering', 2],
		['A woman with back pain from carrying water', 0],
		[c.ng ? "A man asking for 'drip' to feel strong" : 'A man who wants a drip for his hangover', 0]
	]),
	triage('nurses.first.confused', () => 'Who do you see first?', () => [
		['An old woman, newly confused, hot and breathing fast', 1],
		['A man with burning when he passes water', 2],
		['A young man with a cold for two days', 0],
		['A woman who wants her ears syringed', 0]
	])
];

// ================================================================ steps (3 at L1-2, 4 at L3-4, 5 at L5)

const STEP_REACT = (c: Ctx): React4 => [
	`${boss(c)} stops you, kindly, and walks you through it again.`,
	'The first step was right. The rest needs practice.',
	'One swap. No harm done; better next time.',
	`Textbook. ${boss(c)} would not change a thing.`
];
/** keep the first and the last; drop from the middle by level */
const byLevel = (lvl: Level, s: string[]) => {
	const n = lvl <= 2 ? 3 : lvl <= 4 ? 4 : 5;
	return s.length <= n ? s : [...s.slice(0, n - 1), s[s.length - 1]];
};
const procedure = (id: string, title: string, prompt: (c: Ctx) => string, list: (c: Ctx) => string[]): CardDef =>
	steps(F({ id }), (c) => ({ title, who: whoOf(c, 'patient'), prompt: prompt(c), steps: byLevel(c.d.lvl, list(c)), react: STEP_REACT(c) }), NOREG);

const stepCards: CardDef[] = [
	procedure('nurses.steps.meds', 'Medicine round', (c) => `${c.p.name} is due a tablet. In what order?`, () => [
		'Wash your hands', 'Check the name band', 'Check the chart', 'Give the medicine', 'Write it down'
	]),
	procedure('nurses.steps.bp', 'Blood pressure', (c) => `Time for ${c.p.name}'s blood pressure. In what order?`, () => [
		'Wash your hands', 'Explain what you will do', 'Put the cuff on the arm', 'Take the reading', 'Write it on the chart'
	]),
	procedure('nurses.steps.wound', 'Dress a wound', (c) => `${c.p.name}'s wound needs a fresh dressing. In what order?`, () => [
		'Wash your hands', 'Put on clean gloves', 'Take off the old dressing', 'Clean the wound', 'Put on the new dressing'
	]),
	procedure('nurses.steps.fall', 'A fall', (c) => `${c.p.name} is on the floor beside the bed. In what order?`, () => [
		'Check they respond and are breathing', 'Call for help', 'Check for injuries', 'Lift with the team and the equipment', 'Tell the doctor and write it up'
	]),
	procedure('nurses.steps.admit', 'Admit a patient', (c) => `${c.p.name} is being admitted to the ward. In what order?`, () => [
		'Introduce yourself', 'Confirm name and date of birth', 'Put on the name band', 'Ask about allergies', 'Record it all in the notes'
	]),
	procedure('nurses.steps.collapse', 'Someone collapses', () => 'A visitor collapses in the corridor. In what order?', () => [
		'Check the area is safe', 'Check if they respond', 'Shout for help', 'Open the airway, check breathing', 'Recovery position, and stay with them'
	]),
	procedure('nurses.steps.sample', 'Take a blood sample', (c) => `The doctor wants a blood sample from ${c.p.name}. In what order?`, () => [
		'Wash your hands, gloves on', 'Confirm name and date of birth', 'Take the sample', 'Label the tube at the bedside', 'Send it to the lab'
	])
];

// ================================================================ reply (3 at L1-2, 4 from L3)

type Dressed = { prompt: string; options: Opt[] };
const NURSE_REACT = R4('Hmm. That did not land.', 'It will do.', 'Good.', 'Kind and clear. Textbook.');
function talk(id: string, title: string, by: (c: Ctx, r: Region) => Dressed, react: React4 = NURSE_REACT): CardDef {
	return choice(F({ id, kind: 'reply' }), (c) => {
		const x = by(c, region(c));
		return { title, who: whoOf(c, 'patient'), prompt: x.prompt, options: upto(c, x.options), react };
	}, NOREG);
}
const replies: CardDef[] = [
	talk('nurses.reply.doctor', 'Is the doctor coming?', (c, r) => ({
		prompt: r === 'ng' ? `${c.p.name}: 'Nurse, abeg, doctor go come today?'` : `${c.p.name}: 'Are you the doctor?'`,
		options: [
			[r === 'ng' ? "The doctor's round is at ten. Let me check your BP first." : "I'm your nurse. The doctor comes at ten. BP first?", 3, `${c.She} relaxes and rolls up a sleeve.`],
			[r === 'ng' ? 'Doctor go come when e come.' : 'No. Next question?', 1, 'Technically an answer.'],
			[r === 'ng' ? 'Only God knows.' : 'Who knows, honestly.', 1, `${c.She} looks at the ceiling. Then at you.`],
			[r === 'ng' ? 'Go to a private hospital if you are in a hurry.' : 'You could try another hospital.', 0, `${c.She} does not try another hospital. ${c.She} complains.`]
		]
	})),
	talk('nurses.reply.wait', 'How long is the wait?', (c, r) => ({
		prompt: r === 'ng' ? `A relative: 'My mother has been here since six o'clock. Is she next?'` : r === 'london' ? `${c.p.name}: 'Is it a long wait, love?'` : r === 'toronto' ? `${c.p.name}: 'Sorry, how long is the wait, eh?'` : `${c.p.name}: 'How much longer, hon?'`,
		options: [
			["Sorry, about two hours. Sickest first. I'll keep you posted.", 3, 'A sigh, but a calm one. Honesty helps.'],
			['Not long now.', 1, 'It was long. They noticed.'],
			['As long as it takes.', 0, 'True. Not helpful.'],
			['I can check where you are on the list.', 2, 'Third. Better to know.']
		]
	})),
	talk('nurses.reply.card', 'No card', (c, r) => ({
		prompt: r === 'ng' ? `${c.p.name}: 'I forget my hospital card for house.'` : r === 'london' ? `${c.p.name}: 'I've left all my letters at home.'` : r === 'toronto' ? `${c.p.name}: 'Sorry, I don't have my health card with me.'` : `${c.p.name}: 'I don't have my insurance card on me.'`,
		options: [
			["No problem. We'll find you by name and date of birth.", 3, `Found in a minute. ${c.She} is so relieved.`],
			['Then go home and bring it.', 0, `${c.She} goes. ${c.She} does not come back today.`],
			['Registration can sort it after you are seen.', 2, 'Fine. A bit of paperwork later.'],
			["You don't know your own card?", 1, 'They did know they forgot it.']
		]
	})),
	talk('nurses.reply.needle', 'Will it hurt?', (c, r) => ({
		prompt: r === 'ng' ? `${c.p.name}, eyes shut: 'This injection go pain me?'` : `${c.p.name}, eyes shut: 'Will it hurt?'`,
		options: [
			['A small sharp scratch, then it is done. Look at the window.', 3, 'Done before the window got interesting.'],
			[r === 'ng' ? 'E no go pain at all.' : "You won't feel a thing.", 1, 'They felt a thing.'],
			[r === 'ng' ? 'Na small thing, stop shouting.' : "It's tiny, don't be dramatic.", 0, 'Now they are anxious and annoyed.'],
			['It might sting. Squeeze my hand if you like.', 2, 'A firm squeeze, and it is over.']
		]
	})),
	talk('nurses.reply.young', 'Too young', (c, r) => ({
		prompt: r === 'ng' ? `${c.p.name}: 'Ah, you too young to be nurse. Where Matron?'` : `${c.p.name}: 'You look very young. Are you a real nurse?'`,
		options: [
			["I'm fully trained. Let me check your temperature.", 3, `${c.She} nods. Your thermometer is very convincing.`],
			[r === 'ng' ? 'Na my mama be Matron.' : 'Everyone says that.', 1, 'A laugh. Some doubt remains.'],
			['Then wait for an old one.', 0, `${c.She} waits. For an hour.`],
			["Thank you! I'm your nurse today.", 2, `${c.She} smiles. Fine.`]
		]
	})),
	talk('nurses.reply.leave', 'Going home now', (c, r) => ({
		prompt: `${c.p.name}, half-dressed: '${r === 'ng' ? 'I dey go house. I don feel better.' : "I'm off home. I feel fine now."}' The drip is half done.`,
		options: [
			['Let me call the doctor to talk with you first.', 3, 'The doctor explains. They stay for the other half.'],
			['Okay, bye.', 0, 'They go. They come back tonight, worse.'],
			['You cannot leave. Sit down.', 1, 'They can leave. They are now cross and leaving.'],
			['Can you wait until the drip is done?', 2, 'Grumbling, they wait.']
		]
	})),
	talk('nurses.reply.phone', 'On the phone', (c, r) => ({
		prompt: `A caller on the ward phone: 'I'm ${c.p.name}'s son. Read me ${c.her} test results.'`,
		options: [
			[`I can't share results by phone. Come in and ask with ${c.him}.`, 3, 'He understands. He comes in at visiting time.'],
			['Read him the results.', 0, 'You have no idea who that was.'],
			["Sorry, I can't help.", 1, 'Correct, but he is still worried.'],
			[`I'll tell ${c.him} you called.`, 2, 'Kind. A bit thin.']
		]
	})),
	talk('nurses.reply.matron', 'The rounds', (c, r) => ({
		prompt: r === 'ng' ? "Matron, walking past: 'Who left this trolley here?' It is yours." : `${boss(c)}: 'Whose trolley is blocking the fire door?' It is yours.`,
		options: [
			["Mine. Moving it now. Sorry.", 3, `${boss(c)} nods. 'Thank you.'`],
			['Not mine.', 0, 'It is labelled with your name.'],
			['I was just about to move it.', 2, 'Sure you were. It moves.'],
			['The porter left it.', 1, 'The porter is on holiday.']
		]
	}), R4('Awkward.', 'Hmm.', 'Moved.', 'Honest and quick.'))
];

// ================================================================ spot (L3+): 5 rows at L3-4, 6 at L5

const SPOT_REACT = (c: Ctx): React4 => [`${boss(c)} points at the one you passed.`, 'Found on a second look.', 'Good catch.', `Caught. ${boss(c)} notices.`];
const rowsFor = (c: Ctx) => (c.d.lvl <= 4 ? 5 : 6);
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const dob = (c: Ctx, l: string) => `${String(c.int(l + 'd', 1, 28)).padStart(2, '0')}/${String(c.int(l + 'm', 1, 12)).padStart(2, '0')}/${c.int(l + 'y', 1948, 2004)}`;
/** two different surnames for the city: the patient's and another patient's */
const surnames = (c: Ctx): [string, string] => {
	const list = c.ng ? ['ADEBAYO', 'OKAFOR', 'BELLO', 'NWOSU', 'IBRAHIM', 'AMADI', 'DAGOGO'] : ['WALSH', 'OKOYE', 'KHAN', 'NGUYEN', 'GARCIA', 'MENSAH', 'BROWN'];
	const i = c.int('sur', 0, list.length - 1);
	return [list[i], list[(i + 1 + c.int('sur2', 0, list.length - 2)) % list.length]];
};

const spots: CardDef[] = [
	spot(F({ id: 'nurses.spot.band', minLevel: 3 }), (c) => {
		const n = rowsFor(c);
		const [sur, other] = surnames(c);
		const titled = /^(Mr|Mrs|Ms|Miss|Aunty|Mama|Iya|Sister|Hajia|Alhaji|Oga|Bros|Baba|Uncle|Chief|Mallam|Pa) /.test(c.p.name) || c.p.name.includes('-');
		const given = (titled ? c.one('giv', c.ng ? ['TOYIN', 'CHIDI', 'AISHA', 'EMEKA', 'BOMA', 'HALIMA'] : ['GRACE', 'DAVID', 'AMINA', 'JAMES', 'PRIYA', 'MARIA']) : c.p.name.split(' ').pop()!).toUpperCase();
		const d = dob(c, 'dob');
		const what = ['Drip bag', 'Blood tube', 'Medicine pot', 'Wristband', 'Notes folder', 'Meal card'];
		const right = Array.from({ length: n - 1 }, (_, k) => `${what[k]}: ${sur}, ${given} · ${d}`);
		const bad = c.d.lvl >= 5 ? `${what[n - 1]}: ${sur}, ${given} · ${d.slice(0, 6)}${Number(d.slice(6)) + 1}` : `${what[n - 1]}: ${other}, ${given} · ${d}`;
		const s = place(c, right, bad);
		return { title: 'Check the labels', who: whoOf(c, 'patient'), prompt: `The name band says ${sur}, ${given} · ${d}. Which label do you stop?`, ...s, mono: true, react: SPOT_REACT(c), why: 'Different patient on that one. Stopped before it reached the arm.' };
	}, NOREG),
	spot(F({ id: 'nurses.spot.obs', minLevel: 3 }), (c) => {
		const n = rowsFor(c);
		const normal = ['Temperature 36.9 °C', 'Pulse 78 a minute', 'Blood pressure 124/78', 'Breathing 16 a minute', 'Oxygen 97 %', 'Alert and talking'];
		const bad = c.one('bad', c.d.lvl >= 5 ? ['Oxygen 89 %', 'Pulse 128 a minute', 'Breathing 26 a minute'] : ['Breathing 32 a minute', 'Temperature 40.1 °C', 'Blood pressure 82/50']);
		const key = bad.split(' ')[0];
		const s = place(c, normal.filter((x) => !x.startsWith(key)).slice(0, n - 1), bad);
		return { title: 'Read the chart', who: whoOf(c, 'patient'), prompt: `${c.p.name}'s observations. Normal: 36-37.5 °C, pulse 60-100, breathing 12-20, oxygen 95 % or more. Which do you report now?`, ...s, keep: true, react: SPOT_REACT(c), why: 'Out of range. Reported, and the doctor came quickly.' };
	}, NOREG),
	spot(F({ id: 'nurses.spot.allergy', minLevel: 3 }), (c) => {
		const n = rowsFor(c);
		const fine = [c.ng || c.d.city === 'london' ? 'Paracetamol' : 'Acetaminophen', 'Metronidazole', 'Omeprazole', 'Ibuprofen', 'Cetirizine', 'Folic acid'];
		const bad = c.d.lvl >= 5 ? 'Amoxicillin' : 'Penicillin V';
		const s = place(c, fine.slice(0, n - 1), bad);
		return { title: 'Check the allergy', who: whoOf(c, 'patient'), prompt: `${c.p.name}'s band says ALLERGY: PENICILLIN. Which medicine on the new chart do you query with the doctor?`, ...s, keep: true, react: SPOT_REACT(c), why: c.d.lvl >= 5 ? 'Amoxicillin is a penicillin. Queried, and changed.' : 'Penicillin, for a penicillin allergy. Queried, and changed.' };
	}, NOREG),
	spot(F({ id: 'nurses.spot.times', minLevel: 3 }), (c) => {
		const n = rowsFor(c);
		const days = ['Mon', 'Tue', 'Wed'];
		const odd = c.int('slot', 1, n - 1);
		const rows = Array.from({ length: n }, (_, k) => {
			const day = days[Math.floor(k / 2)], time = k % 2 ? '20:00' : '08:00';
			if (k !== odd) return `${day} ${time} · given · signed`;
			return c.d.lvl >= 5 ? `${day} ${time} · given · not signed` : `${day} 14:00 · given · signed`;
		});
		return { title: 'The medicine chart', who: whoOf(c, 'patient'), prompt: `${c.p.name}'s tablet is twice a day, at 08:00 and 20:00, signed every time. Which entry is out of place?`, rows, odd, keep: true, react: SPOT_REACT(c), why: 'That one. Checked with the nurse who gave it, and written up.' };
	}, NOREG),
	spot(F({ id: 'nurses.spot.handover', minLevel: 3 }), (c) => {
		const n = rowsFor(c);
		const right = ['day 2 after surgery, walking with a frame', 'eating and drinking well', 'drip running, checked hourly', 'waiting for an X-ray', 'going home tomorrow', 'asleep since the night round'];
		const bad = c.d.lvl >= 5 ? 'nil by mouth for surgery · had breakfast at 8' : 'went home at 9 a.m. · had lunch in bed at 1';
		const s = place(c, right.slice(0, n - 1), bad);
		return { title: 'The handover sheet', who: nobody('The night nurse', '📋', 'patient'), prompt: 'The night shift hands over. Which line cannot be right?', rows: s.rows.map((x, k) => `Bed ${k + 1}: ${x}`), odd: s.odd, keep: true, react: SPOT_REACT(c), why: 'That line contradicts itself. Asked the night nurse before she left.' };
	}, NOREG),
	spot(F({ id: 'nurses.spot.fluids', minLevel: 3 }), (c) => {
		const n = rowsFor(c);
		const vols = [100, 150, 200, 250, 300];
		const rows = Array.from({ length: n }, (_, k) => {
			const a = vols[c.int('a' + k, 0, 4)], b = vols[c.int('b' + k, 0, 4)];
			return { a, b };
		});
		const odd = c.int('odd', 0, n - 1);
		const lab = rows.map(({ a, b }, k) => `${String(6 + 2 * k).padStart(2, '0')}:00 · drink ${a} ml + drip ${b} ml = ${a + b + (k === odd ? (c.d.lvl >= 5 ? 50 : 100) : 0)} ml`);
		return { title: 'Fluid chart', who: whoOf(c, 'patient'), prompt: `${c.p.name}'s fluid chart. Which line is added up wrong?`, rows: lab, odd, mono: true, react: SPOT_REACT(c), why: 'The sum on that line is off. Fixed before the doctor reads it.' };
	}, NOREG)
];

// ================================================================ the regulars: colleagues on the ward

const colleague = (id: string, regular: string, city: 'abuja' | 'london' | 'houston', title: string, prompt: string, options: Opt[], react: React4): CardDef =>
	choice(F({ id, kind: 'reply', cities: [city], regular }), (c) => ({
		title, who: whoOf(c, 'colleague'), prompt, options: upto(c, options), react,
		recall: recall(c, city === 'abuja' ? { three: 'Last time your triage was correct. Again today?', two: 'Your triage was good last time. Sharp today too.' } : { three: 'You were brilliant on my last shift. Same again?', two: 'Thanks for last time. Quick one?' })
	}));
const regulars: CardDef[] = [
	colleague('nurses.reply.isa', 'drIsa', 'abuja', 'The ward round', "Dr Isa, on his round: 'Nurse, who did you see first this morning, and why?'", [
		['The child breathing fast: danger signs come first.', 3, "'Correct. Drink water, sleep, and keep doing that.'"],
		['Whoever came first in the queue.', 1, "'The queue is not a diagnosis.'"],
		['The man who shouted loudest.', 0, "'Shouting is not a vital sign.'"],
		['Whoever looked sickest to me.', 2, "'Good instinct. Now say why, out loud.'"]
	], R4("'Hmm.'", "'Next time, danger signs.'", "'Good.'", "'Correct.'")),
	colleague('nurses.reply.shola', 'shola', 'london', 'Cover my bay', "Shola, at the nurses' station: 'Cover my bay while I do the drug round? Bed 9 might need the loo.'", [
		["Course. I'll check bed 9 first.", 3, "'You're a star. Jollof on me after.'"],
		["I'm swamped, sorry.", 1, "'No worries, I'll ask someone else.'"],
		["Bed 9 can wait.", 0, 'Bed 9 could not wait.'],
		['Yes, after I finish this chart.', 2, "'Ta. Quick as you can.'"]
	], R4('Hmm.', 'Fair enough.', 'Cheers.', "'You're a star.'")),
	colleague('nurses.reply.uche', 'uche', 'houston', 'The monitor alarm', "Uche, the med tech: 'Room 4's monitor keeps alarming. Probably the lead. Can you look at the patient first?'", [
		['Checking the patient first, then the lead.', 3, "'Patient fine, lead loose. Textbook, my dear.'"],
		['Just silence the alarm.', 0, "'Never silence it without looking. Never.'"],
		["It's always the lead.", 1, "'Usually. Not always. That's the point.'"],
		['Let me call the doctor.', 2, "'Sure, but look at the patient first.'"]
	], R4('Hmm.', 'Okay.', 'Good.', 'Textbook.'))
];

// ================================================================ more (variety)

const moreReplies: CardDef[] = [
	talk('nurses.reply.herbs', 'From home', (c, r) => ({
		prompt: r === 'ng' ? `${c.p.name}: 'My mother brought agbo. Can I drink it with the drip?'` : `${c.p.name}: 'My mum sent herbal tea from home. Can I have it?'`,
		options: [
			["Let me ask the doctor first. Some herbs clash with drugs.", 3, `The doctor says wait until after. ${c.She} agrees.`],
			['Drink it, it will help.', 0, 'Never mix without asking.'],
			['Herbs are rubbish.', 1, `${c.She} is hurt. ${c.Her} mother more so.`],
			['Not now, maybe later.', 2, 'Fine. Why?']
		]
	})),
	talk('nurses.reply.scared', 'Scared', (c) => ({
		prompt: `${c.p.name}, the night before surgery: 'I'm scared. What if I don't wake up?'`,
		options: [
			["That fear is normal. Shall the doctor explain it again?", 3, `The doctor comes. ${c.She} sleeps a little.`],
			['Stop worrying.', 1, 'Easier said than done.'],
			['People die every day.', 0, 'No.'],
			['I\'ll sit with you a minute.', 2, 'Kind. It helps.']
		]
	}))
];
const moreFirsts: CardDef[] = [
	triage('nurses.first.burn', () => 'Who do you see first?', () => [
		['A child with a burn from boiling water, screaming', 1],
		['A man with a sprained wrist', 2],
		['A woman who wants her blood sugar checked, no symptoms', 0],
		['A man who wants a letter for his landlord', 0]
	]),
	triage('nurses.first.bee', () => 'Who do you see first?', () => [
		['A man stung by a bee, now struggling to breathe', 1],
		['A woman with a deep cut, bleeding held', 2],
		['A teenager with a headache since this morning', 0],
		['A man who wants his ears checked', 0]
	])
];

export default [...firsts, ...stepCards, ...replies, ...spots, ...regulars, ...moreReplies, ...moreFirsts] satisfies CardDef[];
