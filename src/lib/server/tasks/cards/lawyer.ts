/**
 * The lawyer at the High Court, Lagos (WORK-SPEC §3.3 row 16; §3.4; owner W). Kinds: reply, spot, steps. Ships with
 * tasks off (O7). The reward is the chambers' bonus. Suit numbers and names are fictional; courtroom forms of address
 * ("My Lord", "learned friend") are the Nigerian bar's own. No firm, judge or real case named.
 */
import { choice, fam, nobody, spot, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('lawyer');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const BENCH = () => nobody('The court', '⚖️', 'client');

// ================================================================ reply

const REACT = R4('The court is not impressed.', 'It will do.', 'Most obliged.', 'The judge nods. Your senior smiles.');
const talk = (id: string, title: string, who: (c: Ctx) => { name: string; emoji: string; role: string }, body: (c: Ctx) => { prompt: string; options: Opt[] }): CardDef =>
	choice(F({ id, kind: 'reply' }), (c) => {
		const b = body(c);
		return { title, who: who(c), prompt: b.prompt, options: upto(c, b.options), react: REACT };
	}, { useRegular: false });
const JUDGE = () => ({ name: 'The judge', emoji: '👨🏾‍⚖️', role: 'Oga' });
const CLIENT = (c: Ctx) => whoOf(c, 'client');
const replies: CardDef[] = [
	talk('lawyer.reply.witness', 'The witness', JUDGE, () => ({
		prompt: "The judge: 'Counsel, is your witness in court?' He is not.",
		options: [
			['My Lord, I seek a short adjournment to produce the witness.', 3, "'Granted. Two weeks.' Saved."],
			['He is on Third Mainland, My Lord.', 2, 'The court laughs. Granted, barely.'],
			['He dey come.', 0, "'Counsel, this is a court.'"],
			['He is in court in spirit, My Lord.', 1, 'The judge does not smile.']
		]
	})),
	talk('lawyer.reply.end', 'When will it end?', CLIENT, (c) => ({
		prompt: `${c.p.name}: 'Lawyer, when will this case end? It has been three years.'`,
		options: [
			["I can't promise a date. Here is where we are, and next.", 3, `${c.She} understands. ${c.She} trusts you more.`],
			['Next month, surely.', 0, 'It was not next month.'],
			['Only God knows.', 1, 'Affectionate. Not helpful.'],
			['Courts are slow everywhere.', 2, 'True. Little comfort.']
		]
	})),
	talk('lawyer.reply.win', 'Will we win?', CLIENT, (c) => ({
		prompt: `${c.p.name}: 'Promise me we will win.'`,
		options: [
			['I can promise my best work. Our evidence is strong.', 3, 'Honest. Reassuring.'],
			['We will win, 100 %.', 0, 'Never promise a judgment.'],
			['Maybe.', 1, 'Not reassuring.'],
			['If the witness turns up, yes.', 2, 'Honest-ish.']
		]
	})),
	talk('lawyer.reply.lie', 'Change the story', CLIENT, (c) => ({
		prompt: `${c.p.name}: 'Tell the court I was in Abuja that day. Nobody will check.'`,
		options: [
			["I can't tell the court a lie. Let's use what we have.", 3, `${c.She} sighs. The honest case is still a good one.`],
			['Okay, Abuja it is.', 0, 'That is how lawyers lose their wigs.'],
			['Were you in Abuja?', 2, `'No.' Then no.`],
			['Abuja, Kano, anywhere you like.', 0, 'Never.']
		]
	})),
	talk('lawyer.reply.objection', 'An objection', JUDGE, () => ({
		prompt: "Opposing counsel is asking your witness a leading question.",
		options: [
			['Objection, My Lord: counsel is leading the witness.', 3, "'Sustained. Rephrase, counsel.'"],
			['Shout over him.', 0, "'Counsel! Sit down.'"],
			['Say nothing.', 1, 'The witness says something unhelpful.'],
			['Raise your hand.', 2, "'Yes, counsel?' You get to object."]
		]
	})),
	talk('lawyer.reply.press', 'The press', (c) => whoOf(c, 'visitor'), (c) => ({
		prompt: `${c.p.name}, a reporter at the court door: 'Is your client guilty?'`,
		options: [
			['My client will have their day in court. No comment.', 3, 'Calm. Professional. On the evening news.'],
			['Of course not!', 1, 'A headline you did not want.'],
			['Get out of my face.', 0, 'That is the headline now.'],
			['No comment.', 2, 'Fine.']
		]
	}))
];

// ================================================================ spot

const SPOT_REACT: React4 = ['That line is fine. The problem slipped past.', 'Found on a second look.', 'Good eye.', 'Caught. Your senior is impressed.'];
const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const check = (id: string, title: string, prompt: string, ok: string[], bad: (l: number) => string, why: string): CardDef =>
	spot(F({ id }), (c) => {
		const s = place(c, ok.slice(0, rowsFor(c) - 1), bad(c.d.lvl));
		return { title, who: BENCH(), prompt, ...s, keep: true, react: SPOT_REACT, why };
	}, { useRegular: false });
const spots: CardDef[] = [
	check('lawyer.spot.statement', 'The statement', 'A witness statement. Which line contradicts the others?', ['I left the shop at 8 p.m.', 'The street was dark', 'I heard a shout behind me', 'I turned and saw a red car', 'I called my brother'], (l) => (l <= 2 ? 'It was broad daylight' : l <= 4 ? 'I saw it clearly from my house in Ikeja' : 'The car was blue, I am sure'), 'That line breaks the story. The other side will use it.'),
	check('lawyer.spot.dates', 'The dates', 'Dates in your brief. Which one cannot be right?', ['Contract signed: 3 Mar 2024', 'Goods delivered: 10 Mar 2024', 'Invoice sent: 12 Mar 2024', 'First reminder: 12 Apr 2024', 'Suit filed: 1 Jun 2024'], (l) => (l <= 2 ? 'Payment due: 31 Feb 2024' : l <= 4 ? 'Goods paid for: 1 Mar 2024' : 'Final reminder: 5 Apr 2024'), 'That date is impossible or out of order. Fixed before filing.'),
	check('lawyer.spot.suit', 'The suit number', 'Your matter is LD/1432/2026. Which cause list entry is yours?', ['LD/1423/2026 · Adeyemi v. Okafor', 'LD/1342/2026 · Bello v. Bello', 'LD/1432/2025 · Eze v. Danjuma', 'LD/1234/2026 · Nwosu v. Ogunleye', 'LD/4132/2026 · Ibrahim v. Akpan'], () => 'LD/1432/2026 · your client v. the bank', 'Found. You will not miss your matter.'),
	check('lawyer.spot.contract', 'The contract', 'A tenancy agreement. Which clause do you advise your client to query?', ['Rent: paid yearly', 'Repairs: shared', 'Notice: three months', 'Use: residential only', 'Deposit: refundable'], (l) => (l <= 2 ? 'The landlord may enter any time, no notice' : l <= 4 ? 'Rent may rise any month, any amount' : 'Deposit refundable "at the landlord\'s pleasure"'), 'Queried and changed before signing.'),
	check('lawyer.spot.exhibit', 'The exhibits', 'Exhibits A to F. Which one is not what the list says?', ['A: the contract', 'B: the invoice', 'C: the bank statement', 'D: the email', 'E: the photograph'], (l) => (l <= 2 ? "F: a recipe for jollof" : l <= 4 ? 'F: the invoice again, a copy' : 'F: the contract, a different version'), 'Swapped for the right document before court.'),
	check('lawyer.spot.cite', 'The authorities', 'Cases cited in your brief. Which one is not a real reference?', ['(2019) 4 Law Rep., page 210', '(2015) 11 Law Rep., page 1', '(2021) 2 Law Rep., page 333', '(2008) 7 Law Rep., page 88', '(2012) 9 Law Rep., page 450'], (l) => (l <= 2 ? '(2031) 4 Law Rep., page 210' : l <= 4 ? '(2019) 44 Law Rep., page 210' : '(2019) 4 Law Rep., page 0'), 'Not a real reference. Checked against the reports. Removed.')
];

// ================================================================ steps

const STEP_REACT = R4('Out of order. Your senior steps in.', 'The first step was right.', 'One swap. No harm done.', 'Textbook. The court registry is impressed.');
const flow = (id: string, title: string, prompt: string, list: string[]): CardDef =>
	steps(F({ id }), (c) => {
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		return { title, who: BENCH(), prompt, steps: list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]], react: STEP_REACT };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	flow('lawyer.steps.file', 'File a motion', 'A motion for your client. In what order?', ['Draft it', 'Sign it', 'Pay the filing fee at the registry', 'Serve the other side', 'Appear on the date']),
	flow('lawyer.steps.appear', 'Your matter is called', 'Your matter is called. In what order?', ['Stand up', 'Announce your appearance', 'State where the matter stands', 'Make your application', 'Thank the court']),
	flow('lawyer.steps.client', 'A new client', 'A new client walks in. In what order?', ['Listen to the whole story', 'Ask for the documents', 'Check for a conflict of interest', 'Agree the fee in writing', 'Open the file']),
	flow('lawyer.steps.witness', 'Prepare a witness', 'Preparing your witness. In what order?', ['Read their statement with them', 'Explain how court works', 'Tell them to tell the truth', 'Practise calm answers', 'Confirm the date and time']),
	flow('lawyer.steps.morning', 'Court morning', 'A court morning. In what order?', ['Check the cause list', 'Collect the files', 'Robe up', 'Sit and wait for your matter', 'Note the next date']),
	flow('lawyer.steps.letter', 'A demand letter', 'A demand letter for unpaid rent. In what order?', ['Check the tenancy and the arrears', 'State the amount owed', 'Give a deadline', 'Say what happens next', 'Sign and send'])
];

export default [...replies, ...spots, ...stepCards] satisfies CardDef[];
