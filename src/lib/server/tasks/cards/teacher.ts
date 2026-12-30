/**
 * The lecturer at UNILAG (WORK-SPEC §3.3 row 7; §3.4; owner W). Kinds: reply, spot, first; crowd from L3. Ships with
 * tasks off this round (O7). The reward is the department's marking allowance. Marks come from the script: the only
 * bribe option grades 0 and fails.
 */
import { choice, fam, first, nobody, spot, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('teacher');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const HALL = () => nobody('The lecture hall', '🎓', 'student');

// ================================================================ reply

const CLASS_REACT = R4('The hall goes very, very quiet.', 'It will do.', 'Good.', 'The class nods. Someone actually takes notes.');
const talk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }): CardDef =>
	choice(F({ id, kind: 'reply' }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'student'), prompt: b.prompt, options: upto(c, b.options), react: CLASS_REACT };
	}, { useRegular: false });
const replies: CardDef[] = [
	talk('teacher.reply.exam', 'Will it come out?', (c) => ({
		prompt: `${c.p.name}: 'Sir, will this be on the exam?'`,
		options: [
			['Read chapter 4 and you will be fine.', 3, 'Everyone writes down "chapter 4".'],
			['Everything I say is on the exam.', 2, 'A groan. Fair.'],
			['Maybe.', 1, 'Panic in the back row.'],
			['Ask your father.', 0, 'His father is a professor. In this department.']
		]
	})),
	talk('teacher.reply.late', 'Late submission', (c) => ({
		prompt: `${c.p.name}: 'Sir, can I submit late? NEPA took light and my laptop died.'`,
		options: [
			['Bring it by Monday, handwritten if you must.', 3, 'Monday, handwritten, very neat.'],
			['No extensions. Ever.', 1, 'Rules are rules. A sad student.'],
			['NEPA did my homework too.', 0, 'A laugh from the hall. Not from him.'],
			['Email it tonight if light comes back.', 2, 'It came back at 2 a.m. So did the email.']
		]
	})),
	talk('teacher.reply.small', 'Something small', (c) => ({
		prompt: `${c.p.name}, after class: 'Sir, I brought something small for you. For my marks.'`,
		options: [
			['Marks come from the script. Come to office hours instead.', 3, 'He comes to office hours. His next script is better.'],
			['Thank you. Put it on the desk.', 0, 'Marks are not for sale. It goes back, and it gets reported.', 'bribe'],
			['What is it?', 1, 'It is a bag of oranges and a request. No.'],
			['Study harder.', 2, 'True. Short.']
		]
	})),
	talk('teacher.reply.filming', 'Phones down', (c) => ({
		prompt: `${c.p.name} is filming you on a phone, for a skit.`,
		options: [
			['Phones down, please. You can film the notes after.', 3, 'Phone down. Notes up.'],
			['Wave at the camera.', 1, 'You are now a skit. Millions of views.'],
			['Confiscate the phone.', 2, 'Back at the end of class. Fair.'],
			['Throw the chalk.', 0, 'No.']
		]
	})),
	talk('teacher.reply.married', 'A personal question', (c) => ({
		prompt: `${c.p.name}, hand up: 'Sir, are you married?' The hall giggles.`,
		options: [
			['Married to this syllabus. Next question about the topic?', 3, 'A laugh, then a real question.'],
			['Yes. Next.', 2, 'Fine.'],
			["Why, you get sister?", 1, 'The hall explodes. The lecture is over.'],
			['Get out of my class.', 0, 'Too much. A complaint to the department.']
		]
	})),
	talk('teacher.reply.parent', 'A parent calls', () => ({
		prompt: "A parent on the phone: 'My son must pass your course. I am a big man in this town.'",
		options: [
			['He passes if his scripts pass. Office hours can help.', 3, 'The son comes to office hours. He passes. Honestly.'],
			['Which big man?', 1, 'A long list. Still no extra marks.'],
			['Okay, sir.', 0, 'You cannot. You will not.'],
			['Tell him to see me.', 2, 'He comes. Good start.']
		]
	}))
];

// ================================================================ spot: marking (4 rows at L1-2, 5 at L3-4, 6 at L5)

const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
const SPOT_REACT: React4 = ['That one was fine. The mistake got a mark.', 'Found on a second look.', 'Good marking.', 'Sharp marking. The external examiner would approve.'];
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const spots: CardDef[] = [
	spot(F({ id: 'teacher.spot.percent' }), (c) => {
		const n = rowsFor(c);
		const base = c.one('b', [2000, 4000, 6000, 8000]);
		const pct = c.one('p', [10, 15, 20, 25]);
		const v = (base * pct) / 100;
		const right = [c.m(v), `${c.m(v)}.00`, `${v.toLocaleString('en-NG')} naira`, `NGN ${v.toLocaleString('en-NG')}`, `${c.m(v)} only`];
		const wrong = c.d.lvl <= 2 ? c.m(v / 10) : c.m(v + (c.d.lvl >= 5 ? 50 : 100));
		const s = place(c, right.slice(0, n - 1), wrong);
		return { title: 'Mark the answers', who: HALL(), prompt: `${pct} % of ${c.m(base)}. Which student's answer is wrong?`, ...s, keep: true, react: SPOT_REACT, why: `${pct} % of ${c.m(base)} is ${c.m(v)}. That one is not.` };
	}),
	spot(F({ id: 'teacher.spot.copied' }), (c) => {
		const n = rowsFor(c);
		const ans = ['Answer: 42, shown fully', 'Answer: 42, a different method', 'Answer: 40, one slip', 'Answer: 42, short and neat', 'Answer: 41, nearly'];
		const copy = c.d.lvl <= 2 ? 'Answer: 37, word for word like script 2' : 'Answer: 37, same odd mistake as script 2';
		const rows = ans.slice(0, n - 1);
		rows[1] = 'Answer: 37, odd mistake in line 3';
		const s = place(c, rows, copy);
		return { title: 'Who copied?', who: HALL(), prompt: 'Scripts on your desk. Which one looks copied?', rows: s.rows.map((x, k) => `Script ${k + 1}: ${x.replace('script 2', 'another script')}`), odd: s.odd, keep: true, react: SPOT_REACT, why: 'Same unusual mistake, same words. A talk with both students.' };
	}),
	spot(F({ id: 'teacher.spot.total' }), (c) => {
		const n = rowsFor(c);
		const odd = c.int('odd', 0, n - 1);
		const ppl = c.others('tot', n);
		const rows = Array.from({ length: n }, (_, k) => {
			const a = c.int('a' + k, 8, 30), b = c.int('b' + k, 20, 60);
			return `${ppl[k].name.split(' ').pop()}: ${a} + ${b} = ${a + b + (k === odd ? (c.d.lvl >= 5 ? 1 : 10) : 0)}`;
		});
		return { title: 'Add up the marks', who: HALL(), prompt: 'Coursework + exam = total. Which total is added up wrong?', rows, odd, mono: true, react: SPOT_REACT, why: 'Re-added. The student would have been robbed, or gifted.' };
	}),
	spot(F({ id: 'teacher.spot.date' }), (c) => {
		const n = rowsFor(c);
		const facts = ['Nigeria became independent in 1960', 'Lagos was the capital until 1991', 'Abuja is the capital now', 'Lagoon University is in Akoka', 'The Niger meets the Benue at Lokoja', 'Nigeria has 36 states'];
		const bad = c.d.lvl <= 2 ? 'Nigeria became independent in 2060' : c.d.lvl <= 4 ? 'Nigeria has 63 states' : 'The Niger meets the Benue at Onitsha';
		const s = place(c, facts.slice(0, n - 1), bad);
		return { title: 'Check the essay', who: HALL(), prompt: 'Lines from a first-year essay. Which one is wrong?', ...s, keep: true, react: SPOT_REACT, why: 'Corrected in red. Kindly.' };
	}),
	spot(F({ id: 'teacher.spot.register' }), (c) => {
		const n = rowsFor(c);
		const ppl = c.others('reg', n);
		const rows = ppl.slice(0, n - 1).map((p) => `${p.name} · signed once`);
		const bad = c.d.lvl <= 2 ? `${ppl[n - 1].name} · signed twice, two handwritings` : `Matric 200${c.int('m', 1, 9)}1234 · signed (graduated last year)`;
		const s = place(c, rows, bad);
		return { title: 'The attendance list', who: HALL(), prompt: 'The attendance list after the lecture. Which entry is not right?', ...s, keep: true, react: SPOT_REACT, why: 'Somebody signed for somebody. A word at the next class.' };
	}),
	spot(F({ id: 'teacher.spot.units' }), (c) => {
		const n = rowsFor(c);
		const rows = ['Speed: 60 km per hour', 'Mass: 70 kg', 'Time: 3 seconds', 'Distance: 5 km', 'Area: 20 square metres', 'Temperature: 31 °C'];
		const bad = c.d.lvl <= 2 ? 'Speed: 60 kg per hour' : c.d.lvl <= 4 ? 'Area: 20 metres' : 'Volume: 2 square metres';
		const s = place(c, rows.slice(0, n - 1), bad);
		return { title: 'Check the units', who: HALL(), prompt: 'A physics script. Which answer has the wrong unit?', ...s, keep: true, react: SPOT_REACT, why: 'Right number, odd unit. Half marks.' };
	})
];

// ================================================================ first (pick two from L4)

const FIRST_REACT: React4 = ['The hall notices. Not in a good way.', 'The second one was right.', 'Right first. The second was close.', 'Calm and fair. The class settles.'];
const firsts: CardDef[] = [
	first(F({ id: 'teacher.first.hands' }), () => ({ title: 'Three hands up', who: HALL(), prompt: 'Three hands up at once. Who first?', people: [
		['A student with a question about the topic', 1],
		['A student who looks unwell', 2],
		["'Sir, can I go out?' (third time today)", 0],
		["'Sir, are you married?'", 0]
	], react: FIRST_REACT })),
	first(F({ id: 'teacher.first.faint' }), () => ({ title: 'What first?', who: HALL(), prompt: 'Mid-lecture. What do you deal with first?', people: [
		['A student has fainted in row five', 1],
		['The projector has died', 2],
		['Two students arguing over a seat', 0],
		['A phone ringing loudly', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'teacher.first.office' }), () => ({ title: 'Office hours', who: HALL(), prompt: 'Four students at your office door. Who first?', people: [
		['A student whose exam clashes with another tomorrow', 1],
		['A student who failed the test and wants help', 2],
		['A student asking for your phone number', 0],
		['A student selling perfume', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'teacher.first.smoke' }), () => ({ title: 'What first?', who: HALL(), prompt: 'Smoke from the back corridor. What first?', people: [
		['Calmly lead the class out of the nearest exit', 1],
		['Call the fire service', 2],
		['Save your lecture notes', 0],
		['Finish the sentence you were on', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'teacher.first.marks' }), () => ({ title: 'Results week', who: HALL(), prompt: 'Results week. Who do you see first?', people: [
		['A student whose score is missing from the list', 1],
		['A student whose total was added up wrong', 2],
		['A student who wants a higher grade "because"', 0],
		['A student asking when the party is', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'teacher.first.deadline' }), () => ({ title: 'Deadline day', who: HALL(), prompt: 'Deadline day. Who first?', people: [
		['A student whose mother is in hospital', 1],
		["A student whose laptop died this morning", 2],
		['A student who just forgot', 0],
		['A student who wants the deadline moved for everyone', 0]
	], react: FIRST_REACT }))
];

// ================================================================ crowd (L3+)

const CROWD_REACT = R4('The hall falls asleep. Somebody snores.', 'A few smiles.', 'The hall wakes up.', 'The whole hall is with you. Even the back row.');
const crowd = (id: string, prompt: string, options: Opt[]): CardDef =>
	choice(F({ id, kind: 'crowd', minLevel: 3 }), () => ({ title: 'Read the room', who: HALL(), prompt, options, react: CROWD_REACT }), { useRegular: false });
const crowds: CardDef[] = [
	crowd('teacher.crowd.asleep', '2 p.m. and half the hall is asleep after lunch. Pick your example for supply and demand.', [
		['Why jollof costs more in December', 3, 'Everybody wakes up. Everybody has an opinion.'],
		['A graph from the textbook', 1, 'More sleep.'],
		['A story about your own school days', 2, 'A few laughs.'],
		['Silence until they wake up', 0, 'They do not wake up.']
	]),
	crowd('teacher.crowd.monday', 'Monday, 8 a.m. Everybody came through traffic. How do you open?', [
		['A quick question about the weekend\'s news, tied to the topic', 3, 'Hands up. A good start.'],
		['Straight into the equations', 1, 'Blank faces.'],
		['Complain about the traffic with them', 2, 'Bonding. Then work.'],
		['A surprise test', 0, 'Pure terror.']
	]),
	crowd('teacher.crowd.exam', 'The week before exams. The hall is anxious. What do you do?', [
		['Go over past questions together', 3, 'Relief. Real revision.'],
		['New material, chapter 12', 0, 'Panic.'],
		['A pep talk', 2, 'Nice. Still anxious.'],
		['Cancel class', 1, 'Happy, unprepared.']
	]),
	crowd('teacher.crowd.visitors', 'Visitors from another university are watching your lecture. Pick your style.', [
		['Your usual style, with lots of questions to the class', 3, 'Lively. The visitors take notes.'],
		['Read from the slides', 1, 'The visitors check their phones.'],
		['A show-off lecture with long words', 0, 'Nobody understood. Including you.'],
		['Let a strong student present', 2, 'Brave. It works.']
	]),
	crowd('teacher.crowd.rain', 'Heavy rain on the roof. You can barely hear yourself. What now?', [
		['Group work at the desks until it eases', 3, 'Busy, happy noise.'],
		['Shout louder', 1, 'Your voice is gone by noon.'],
		['Write everything on the board', 2, 'Quiet, slow, fine.'],
		['End the class', 0, 'They leave into the storm.']
	]),
	crowd('teacher.crowd.first', 'The first lecture of the year. A room of nervous first-years. How do you open?', [
		['Welcome them, and tell them how to reach you', 3, 'Shoulders drop. They will come to office hours.'],
		['Tell them half of them will fail', 0, 'A very quiet, very scared room.'],
		['Start the syllabus at once', 1, 'Efficient. Cold.'],
		['A joke about the first-year hostels', 2, 'A laugh. Good.']
	])
];

export default [...replies, ...spots, ...firsts, ...crowds] satisfies CardDef[];
