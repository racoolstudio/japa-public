/**
 * The contract chaser at the Federal Secretariat, Abuja (WORK-SPEC §3.3 row 22; §3.4; owner W). Kinds: reply, haggle,
 * first (pick two from L4). Ships with tasks off (O7). The reward is the Chairman's dash (your own boss). No money is
 * ever shown going to an official: every "something for the boys" option grades 0, pays nothing and fails.
 */
import { choice, fam, first, haggle, nobody, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('contract');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const LOBBY = () => nobody('The Secretariat', '🏛️', 'Oga');

// ================================================================ reply

const REACT = R4('The file did not move. Neither did your blood pressure.', 'Slow, but a step.', 'The file moved a little.', 'The file moved. Miracles happen.');
const talk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }, regular?: string): CardDef =>
	choice(F({ id, kind: 'reply', ...(regular ? { regular } : {}) }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'Oga'), prompt: b.prompt, options: upto(c, b.options), react: REACT };
	}, regular ? {} : { useRegular: false });
const replies: CardDef[] = [
	talk('contract.reply.seat', 'Not on seat', (c) => ({
		prompt: `${c.p.name}, the PA: 'Oga is not on seat. Come back tomorrow.'`,
		options: [
			['Leave your card and a short, polite note', 3, 'The file moved. Miracles happen.'],
			['Wait six hours in the lobby', 2, 'He came at five. He signed. You are very tired.'],
			["'Something for the boys'", 0, 'You have funded three sets of boys. The file did not move.', 'bribe'],
			["'Do you know who I am?'", 0, 'The PA does not know. The PA does not care.']
		]
	})),
	talk('contract.reply.meeting', 'After the meeting', (c) => ({
		prompt: `A director, ${c.p.name}, walking fast: 'See me after the meeting.'`,
		options: [
			["I'll wait by the meeting room, sir. Two minutes only.", 3, 'Two minutes after the meeting: a signature.'],
			['Which meeting?', 1, 'He is gone.'],
			['Follow him into the meeting.', 0, 'Security follows you out.'],
			['Leave a note on his desk.', 2, 'He reads it. Next week.']
		]
	})),
	talk('contract.reply.tax', 'The certificate', (c) => ({
		prompt: `${c.p.name}, the procurement officer: 'Your bid has no tax clearance certificate.'`,
		options: [
			["I'll get it from the tax office and bring it by Friday.", 3, 'Friday: the bid is complete. Considered.'],
			['Can you overlook it?', 0, 'No. And now they remember your name.'],
			["Someone can 'arrange' one.", 0, 'A fake certificate is a crime. No.', 'bribe'],
			['Can I have one more week?', 2, 'Granted. Barely.']
		]
	})),
	talk('contract.reply.rival', 'A helpful rival', (c) => ({
		prompt: `${c.p.name}, a rival contractor: 'I know the Director. Give me ten per cent and your file moves.'`,
		options: [
			['No, thank you. My file moves on its own papers.', 3, 'Your file moves in its turn. His does not move at all.'],
			['Five per cent?', 0, 'He takes it. Your file still waits.', 'bribe'],
			['Who are you?', 1, 'A long story. All lies.'],
			['Report him to the Chairman.', 2, 'The Chairman laughs. Then nods.']
		]
	})),
	talk('contract.reply.boy', 'The follow-up boy', (c) => ({
		prompt: `${c.p.name}, your follow-up boy: 'Oga, I don tire. Every day na "come back Monday".'`,
		options: [
			["You're doing well. Today, we try Room 14 and the registry.", 3, 'Room 14 had the file. Progress!'],
			['Go home.', 1, 'He goes. The file stays where it is.'],
			['Na so life be.', 2, 'True. Small comfort.'],
			["If the file no move, you're fired.", 0, 'He quits. The file stays.']
		]
	})),
	talk('contract.reply.chairman', 'Did it move?', () => ({
		prompt: "Your Chairman on the phone: 'Has the borehole file moved?' It has not.",
		options: [
			["Not yet. It's in procurement; I meet the officer tomorrow.", 3, "'Good. Keep me posted.'"],
			['Yes, it moved!', 0, 'It did not. He finds out tomorrow.'],
			['These people are wicked.', 1, "'I didn't ask about them.'"],
			['Almost, sir.', 2, "'Almost is not moved.'"]
		]
	})),
	talk('contract.reply.honourable', 'The Honourable', () => ({
		prompt: "The Honourable: 'The contract is 60-40. The 40 is for the boys.'",
		options: [
			["Sir, we'll take it on clean terms, or not at all.", 3, "'Hmm. Clean. Rare. Okay, we'll talk.'"],
			['60-40, done.', 0, 'That is not a contract. That is a crime. No.', 'bribe'],
			['Which boys, sir?', 1, 'A long, dangerous silence.'],
			["Let me speak to my Chairman.", 2, "'Speak.'"]
		]
	}), 'honourable')
];

// ================================================================ haggle: the bid

const HAGGLE_REACT = (c: Ctx): React4 => [
	'The ministry gives the job to the other bidder.',
	'You win it at cost. Your Chairman sighs.',
	'You win it. A thin margin.',
	'You win it.'
];
const PAID: [string, string] = ["'Hmm. Okay. Sign here.' They grumble.", "'Fair. Sign here.' They smile."];
const SAY: [string, string, string, string] = ['(cost)', '(their offer)', '', ''];
const bid = (id: string, title: string, job: string): CardDef =>
	haggle(F({ id }), (c) => {
		const unit = 50000;
		const cost = Math.round(c.int('c', 30, 60) / 1) * unit;
		const markup = c.d.lvl <= 2 ? 0.4 : c.d.lvl <= 4 ? 0.3 : 0.22;
		const rate = Math.round((cost * (1 + markup)) / unit) * unit;
		const best = rate - unit;
		const offer = Math.min(best - unit, Math.max(cost + unit, Math.round((cost + (best - cost) * 0.45) / unit) * unit));
		return {
			title, who: LOBBY(), prompt: `${job}: it costs you ${c.m(cost)}. The ministry offers ${c.m(offer)}. The other bidder quoted ${c.m(rate)}.`,
			cost, offer, rate, best, over: c.d.lvl <= 2 ? rate + 2 * unit : rate, say: SAY, react: HAGGLE_REACT(c), paid: PAID, lossReact: 'You win it under cost. You will pay to do the job.'
		};
	}, { useRegular: false });
const haggles: CardDef[] = [
	bid('contract.haggle.borehole', 'The borehole bid', 'A borehole for a school'),
	bid('contract.haggle.road', 'The road bid', 'Fixing a culvert on a village road'),
	bid('contract.haggle.chairs', 'The furniture bid', 'Two hundred desks for a school'),
	bid('contract.haggle.paint', 'The painting bid', 'Painting a clinic'),
	bid('contract.haggle.solar', 'The solar bid', 'Solar street lights for one street'),
	bid('contract.haggle.toilets', 'The toilets bid', 'Toilets for a market')
];

// ================================================================ first (pick two from L4)

const FIRST_REACT: React4 = ['A long day, and the file did not move.', 'The second office was right.', 'Right first. The second was close.', 'Exactly the right doors. The file moves.'];
const firsts: CardDef[] = [
	first(F({ id: 'contract.first.offices' }), () => ({ title: 'Which office first?', who: LOBBY(), prompt: 'Your file needs approvals. Which office first?', people: [
		['Procurement, where the file is now', 1],
		['Treasury, who pay after procurement', 2],
		["The Honourable's PA", 0],
		["The gateman who 'knows the way'", 0, "He knows the way to the canteen."]
	], react: FIRST_REACT })),
	first(F({ id: 'contract.first.deadline' }), () => ({ title: 'What first?', who: LOBBY(), prompt: 'A busy Monday. What first?', people: [
		['The tender that closes at noon today', 1],
		['Signing the contract you won last week', 2],
		['Chasing a payment from last year', 0],
		['Lunch with a "big man"', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'contract.first.site' }), () => ({ title: 'What first?', who: LOBBY(), prompt: 'A call from the site. What first?', people: [
		['A worker hurt on site', 1],
		['The cement has not arrived', 2],
		['The ministry wants photos', 0],
		['A rival is visiting the site', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'contract.first.papers' }), () => ({ title: 'Which paper first?', who: LOBBY(), prompt: 'Your bid is due Friday. Which paper first?', people: [
		['The tax clearance certificate', 1],
		["The company's registration papers", 2],
		['A glossy brochure', 0],
		['A letter from a "big man"', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'contract.first.calls' }), () => ({ title: 'Which call first?', who: LOBBY(), prompt: 'Four calls came in while you were out. Which first?', people: [
		['The procurement officer, about your bid', 1],
		['Your site engineer', 2],
		['A man offering to "arrange" things', 0],
		['Your cousin asking for a loan', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'contract.first.payment' }), () => ({ title: 'What first?', who: LOBBY(), prompt: 'Payment finally came. What first?', people: [
		["Your workers' wages, two months late", 1],
		['The cement supplier you owe', 2],
		['A new car for the Chairman', 0],
		['A party to celebrate', 0]
	], react: FIRST_REACT }))
];

export default [...replies, ...haggles, ...firsts] satisfies CardDef[];
