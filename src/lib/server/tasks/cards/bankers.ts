/**
 * Bankers (WORK-SPEC §3.3 rows 12, 24; §3.4; owner W). Jobs: banker (Marina, Lagos), abjBanker (CBD, Abuja).
 * Kinds: first, reply, spot; change from L2 (the teller). `first` picks two from L4. The reward is the branch's spot
 * bonus: no customer pays you (§5.2). No bank, card scheme or app is named; "the bank", "the app". The only bribe
 * option grades 0 and fails. Cheques: stale after six months (the usual rule); figures and words must agree.
 */
import { cap, change, choice, fam, first, nobody, recall, spot, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('bankers');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const NGN = (major: number) => Math.round(major * 100);
const HALL = () => nobody('The banking hall', '🏦', 'customer');

// ================================================================ first: the hall (pick two from L4)

const FIRST_REACT: React4 = ['The hall grumbles. The manager raises an eyebrow.', 'The second call was right. The first one waited.', 'Right first. The second was close.', 'The hall runs smoothly. Your manager nods.'];
const firsts: CardDef[] = [
	first(F({ id: 'bankers.first.wheel' }), () => ({ title: 'Who goes first?', who: HALL(), prompt: 'The ticket screen is stuck. Who do you call first?', people: [
		['Ticket 043, in a wheelchair', 1],
		['Ticket 041, waiting since 8 a.m.', 2],
		['Ticket 042', 0],
		["A man with no ticket: 'I'm with the Honourable'", 0, 'He can join the queue.']
	], react: FIRST_REACT })),
	first(F({ id: 'bankers.first.faint' }), () => ({ title: 'Who first?', who: HALL(), prompt: 'Month-end rush. Who first?', people: [
		['An old man who fainted in the queue', 1],
		["A woman whose card the machine just swallowed", 2],
		['A man who wants the manager about a loan, unbooked', 0],
		["Someone skipping the queue with 'just one question'", 0]
	], react: FIRST_REACT })),
	first(F({ id: 'bankers.first.scam' }), (c) => ({ title: 'Who first?', who: HALL(), prompt: 'Who do you deal with first?', people: [
		[`A woman about to send ${c.m(2000000)} to an online 'visa agent'`, 1],
		['A trader depositing the day\'s sales', 2],
		['A student asking about the new app', 0],
		['A man complaining the AC is too cold', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'bankers.first.salary' }), () => ({ title: 'Salary day', who: HALL(), prompt: 'It is the 25th. Who first?', people: [
		["A nurse whose salary landed in the wrong account", 1],
		['A pensioner who needs help with the form', 2],
		['A man who wants new notes for his wedding spray', 0],
		['A man asking why the bank charges ₦50 for alerts', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'bankers.first.fraud' }), () => ({ title: 'Who first?', who: HALL(), prompt: 'Four people at the customer care desk. Who first?', people: [
		["A man whose account is being emptied right now", 1],
		['A woman who forgot her PIN', 2],
		['A man who wants a calendar from last year', 0],
		['A man who wants to know who owns the bank', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'bankers.first.close' }), () => ({ title: 'Closing time', who: HALL(), prompt: 'Ten minutes to closing. Who first?', people: [
		['A trader who needs to deposit cash before the hall shuts', 1],
		['A student who needs a statement for school fees', 2],
		['A man who came to charge his phone', 0],
		['A man who wants to argue about last year\'s charges', 0]
	], react: FIRST_REACT }))
];

// ================================================================ reply (3 at L1-2, 4 from L3)

const BANK_REACT = R4('A complaint letter is coming.', 'It will do.', 'Good.', 'Clear and kind. Your manager nods.');
function talk(id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }, o: { regular?: string; cities?: CardDef['cities'] } = {}): CardDef {
	return choice(F({ id, kind: 'reply', ...(o.regular ? { regular: o.regular } : {}), ...(o.cities ? { cities: o.cities } : {}) }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'customer'), prompt: b.prompt, options: upto(c, b.options), react: BANK_REACT, recall: recall(c, { three: 'You sorted me well last time. I come back to you.' }) };
	});
}
const replies: CardDef[] = [
	talk('bankers.reply.visa', 'Statement for the visa', (c) => ({
		prompt: `${c.p.name}: 'I need six months' statement for my visa. The embassy wants stamp on every page.'`,
		options: [
			["I'll print it now and stamp every page.", 3, `${c.She} counts the stamps. Every page. Perfect.`],
			['Come back tomorrow.', 1, `${c.She} comes back tomorrow. ${c.She} is not pleased.`],
			['Download it from the app.', 2, "'The app one has no stamp!'"],
			['Which embassy? They all reject.', 0, 'A long, hurt silence.']
		]
	})),
	talk('bankers.reply.card', 'Card swallowed', (c) => ({
		prompt: `${c.p.name}: 'Your machine swallowed my card!'`,
		options: [
			["Let's block it now. Collect it in two days with your ID.", 3, `${c.She} breathes. 'Thank you.'`],
			['The machine is always hungry.', 1, 'A tired laugh. Still no card.'],
			['Order a new card in the app.', 2, 'Fine, if slow.'],
			['That is not my department.', 0, `${c.She} asks for your department's manager.`]
		]
	})),
	talk('bankers.reply.restricted', 'Account restricted', (c) => ({
		prompt: `${c.p.name}: 'Why is my account restricted? I can't even buy airtime!'`,
		options: [
			["Your ID details need an update. Let me check what's missing.", 3, 'One ID number missing. Fixed in ten minutes.'],
			["It's the policy.", 1, "'Which policy?' Nobody knows."],
			['Fill this form and wait a week.', 2, 'It works. Slowly.'],
			['Maybe you did something.', 0, `${c.She} did nothing. ${c.She} is now furious.`]
		]
	})),
	talk('bankers.reply.queue', 'Since morning', (c) => ({
		prompt: `${c.p.name}: 'I've been on this queue since morning!'`,
		options: [
			["Sorry. What do you need? I may help at my desk.", 3, 'It was a two-minute job. Done.'],
			['Everybody has been here since morning.', 1, 'True. Unhelpful.'],
			['Come early tomorrow.', 0, 'There will be a tomorrow. There will be a complaint.'],
			['Take a seat, I will call you.', 2, 'Fair. A short wait.']
		]
	})),
	talk('bankers.reply.hold', 'On hold since nine', (c) => ({
		prompt: `${c.p.name} walks in: 'Your call is important to us' did not help. ${c.She} has been on hold since 9.`,
		options: [
			["I'm sorry for the wait. I'm here now. What happened?", 3, `${c.She} explains. You fix it.`],
			['The line is busy today.', 1, `'Every day is busy today.'`],
			['Did you press 9?', 0, `${c.She} pressed 9. ${c.She} pressed everything.`],
			['Let me get you a ticket.', 2, 'Another queue. But a shorter one.']
		]
	})),
	talk('bankers.reply.noid', 'No ID', (c) => ({
		prompt: `${c.p.name} wants to open an account: 'I don't have ID. But everybody knows me for this area.'`,
		options: [
			['I need one ID. A voter\'s card or national ID slip works.', 3, `${c.She} comes back with the slip. Account opened.`],
			['Everybody knows you? Okay.', 0, 'No ID, no account. The system says no.'],
			['Bring your pastor.', 1, 'The pastor is not a form of ID.'],
			['Come back with any ID.', 2, 'Fair. Short.']
		]
	})),
	talk('bankers.reply.settle', 'I will settle you', (c) => ({
		prompt: `${c.p.name}: 'Increase my loan limit. I will settle you after.'`,
		options: [
			["Loans are decided on the papers. Let's look at yours.", 3, 'His papers are fine. A fair limit, honestly.'],
			['Okay. Settle me.', 0, 'The loan committee does not take settlement. Neither does audit.', 'bribe'],
			['That is a crime.', 1, 'True. He goes red.'],
			['I can show you how the limit is set.', 2, 'He listens. He leaves with a plan.']
		]
	})),
	talk('bankers.reply.new', 'New notes', (c) => ({
		prompt: `${c.p.name}: 'I want crisp new notes for my sister's wedding. To spray.'`,
		options: [
			["We have some new ₦500s. How many bundles?", 3, "'You're a lifesaver!'"],
			['Spraying money is not allowed.', 1, "'I go spray am well well.' Okay."],
			['Iron the old ones.', 2, 'An auntie trick. It works.'],
			['Use the app.', 0, "'You cannot spray an app.'"]
		]
	})),
	talk('bankers.reply.sam', 'A big loan', () => ({
		prompt: "Sam: 'We are pre-revenue. Can the bank give us a ₦50m loan? The deck is fire.'",
		options: [
			["Let's start with a business account and your cash flow.", 3, "'A start. I respect that.'"],
			['₦50m for a deck?', 1, "'A fire deck.'"],
			['Sure, sign here.', 0, 'There is no such form. Audit has questions.'],
			['Bring your investors with you.', 2, "'They are also pre-revenue.'"]
		]
	}), { regular: 'sam', cities: ['abuja'] })
];

// ================================================================ spot (4 rows at L1-2, 5 at L3-4, 6 at L5)

const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
const SPOT_REACT: React4 = ['That one was fine. The problem slipped through.', 'Found on a second look.', 'Good catch.', 'Caught. The branch manager initials it.'];
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const WORDS: Record<number, string> = { 5000: 'five thousand', 10000: 'ten thousand', 15000: 'fifteen thousand', 20000: 'twenty thousand', 25000: 'twenty-five thousand', 50000: 'fifty thousand', 75000: 'seventy-five thousand', 100000: 'one hundred thousand', 150000: 'one hundred and fifty thousand', 200000: 'two hundred thousand' };
const spots: CardDef[] = [
	spot(F({ id: 'bankers.spot.cheque' }), (c) => {
		const n = rowsFor(c);
		const keys = Object.keys(WORDS).map(Number);
		const pick = keys.slice(0).sort((a, b) => ((a * 7 + c.int('s', 0, 99)) % 11) - ((b * 7 + c.int('s', 0, 99)) % 11)).slice(0, n);
		const rows = pick.slice(0, n - 1).map((v) => `${cap(WORDS[v])} · ${c.m(v)}`);
		const v = pick[n - 1];
		const off = c.d.lvl <= 2 ? v * 10 : c.d.lvl <= 4 ? v + 5000 : v + 500;
		const s = place(c, rows, `${cap(WORDS[v])} · ${c.m(off)}`);
		return { title: 'Which cheque bounces?', who: HALL(), prompt: 'Cheques at the counter: amount in words · in figures. Which one do you refuse?', ...s, keep: true, react: SPOT_REACT, why: 'Words and figures disagree. Back to the drawer.' };
	}, { useRegular: false }),
	spot(F({ id: 'bankers.spot.stale' }), (c) => {
		const n = rowsFor(c);
		const ok = ['12 Oct 2026', '30 Sep 2026', '2 Aug 2026', '15 Jun 2026', '20 May 2026', '1 Jul 2026'];
		const bad = c.d.lvl <= 2 ? '3 Jan 2025' : c.d.lvl <= 4 ? '10 Mar 2026' : '1 Dec 2026';
		const s = place(c, ok.slice(0, n - 1).map((d) => `Cheque dated ${d}`), `Cheque dated ${bad}`);
		return { title: 'Check the dates', who: HALL(), prompt: 'Today is 13 October 2026. A cheque is good for six months, and never before its date. Which one can you not pay?', ...s, keep: true, react: SPOT_REACT, why: c.d.lvl >= 5 ? 'Dated in December: not yet. Post-dated.' : 'Older than six months: stale.' };
	}, { useRegular: false }),
	spot(F({ id: 'bankers.spot.form' }), (c) => {
		const n = rowsFor(c);
		const name = c.one('n', ['ADEYEMI FOLAKE', 'OKAFOR CHIDI', 'BELLO AMINA', 'NWOSU EMEKA', 'DANJUMA HAUWA']);
		const acct = `${c.int('a1', 10, 99)}${c.int('a2', 100, 999)}${c.int('a3', 10000, 99999)}`;
		const right = [`Name: ${name}`, `Account: ${acct}`, `Amount: ${c.m(50000)}`, 'Words: fifty thousand naira', 'Signed: yes', 'Date: 13 Oct 2026'];
		const wrong = c.d.lvl <= 2 ? 'Signed: no' : c.d.lvl <= 4 ? 'Words: five thousand naira' : `Account: ${acct.slice(0, 9)}`;
		const k = right.findIndex((x) => x.split(':')[0] === wrong.split(':')[0]);
		const rows = right.slice(0, n);
		const at = k < n ? k : n - 1;
		rows[at] = wrong;
		return { title: 'Check the slip', who: whoOf(c, 'customer'), prompt: `${c.p.name}'s withdrawal slip. Which line stops it?`, rows, odd: at, keep: true, react: SPOT_REACT, why: 'That line. The slip goes back to be redone.' };
	}),
	spot(F({ id: 'bankers.spot.fraud' }), (c) => {
		const n = rowsFor(c);
		const ok = ['08:12 · salary in · ₦180,000', '09:30 · transfer to landlord · ₦60,000', '12:05 · airtime · ₦1,000', '14:40 · supermarket · ₦12,500', '18:20 · transfer to mum · ₦20,000', '19:10 · fuel · ₦15,000'];
		const bad = c.d.lvl <= 2 ? '03:14 · transfer to unknown · ₦950,000' : c.d.lvl <= 4 ? '03:14 · ₦1 test to a new account' : '03:15 · new device logged in';
		const s = place(c, ok.slice(0, n - 1), bad);
		return { title: 'Odd on the statement', who: whoOf(c, 'customer'), prompt: `${c.p.name} thinks something is wrong on the statement. Which line do you flag?`, ...s, mono: true, react: SPOT_REACT, why: 'That one. Account frozen, money saved.' };
	}),
	spot(F({ id: 'bankers.spot.twice' }), (c) => {
		const n = rowsFor(c);
		const fees = ['Card fee · ₦1,000', 'SMS alerts · ₦200', 'Transfer fee · ₦50', 'Stamp duty · ₦50', 'Account fee · ₦500', 'Cheque book · ₦2,500'];
		const at = c.int('at', 0, n - 2);
		const rows = fees.slice(0, n - 1).map((f, k) => `Day ${3 + 4 * k} · ${f} · ref ${210 + 9 * k}`);
		const twin = `Day ${3 + 4 * at + (c.d.lvl >= 5 ? 1 : 0)} · ${fees[at]} · ref ${290 + at}`;
		return { title: 'Charged twice', who: whoOf(c, 'customer'), prompt: `${c.p.name}: 'You charged me twice!' Which line is the second charge?`, rows: [...rows.slice(0, at + 1), twin, ...rows.slice(at + 1)], odd: at + 1, keep: true, react: SPOT_REACT, why: 'Charged twice. Refunded today.' };
	}),
	spot(F({ id: 'bankers.spot.note' }), (c) => {
		const n = rowsFor(c);
		const real = ['Watermark shows against the light', 'The thread shows as a dark line', 'Raised print under your thumb', 'Both serial numbers match', 'Crisp, every mark there', 'Old and soft, every mark there'];
		const fake = c.d.lvl <= 2 ? 'No watermark, feels like newspaper' : c.d.lvl <= 4 ? 'The colour runs when damp' : 'The two serial numbers differ';
		const s = place(c, real.slice(0, n - 1), fake);
		return { title: 'Check the deposit', who: whoOf(c, 'customer'), prompt: `${c.p.name} deposits a bundle of ₦1,000 notes. You check ${n}. Which one do you hold back?`, rows: s.rows.map((x, k) => `Note ${k + 1}: ${x}`), odd: s.odd, keep: true, react: SPOT_REACT, why: 'That one is held back and reported. Politely.' };
	})
];

// ================================================================ change (L2+: the teller)

const CHANGE_REACT = (c: Ctx): React4 => [
	`${c.She} counts it. Twice. 'Count am again, abeg.'`,
	`${c.She} smiles. Over by ₦10.`,
	`Correct, but ${c.she} is still counting your small notes.`,
	"'Correct! Thank you.'"
];
function teller(id: string, title: string, body: (c: Ctx) => { prompt: string; total: number; without?: number[] }): CardDef {
	return change(F({ id, minLevel: 2 }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'customer'), prompt: b.prompt, total: NGN(b.total), ...(b.without ? { without: b.without } : {}), react: CHANGE_REACT(c), recall: recall(c) };
	});
}
const tellers: CardDef[] = [
	teller('bankers.change.withdraw', 'Pay out a withdrawal', (c) => {
		const w = c.int('w', 3, 9) * 1000 + c.one('h', [0, 500]);
		return { prompt: `${c.p.name} withdraws ${c.m(w)} over the counter. Count it out.`, total: w };
	}),
	teller('bankers.change.pension', 'Pension day', (c) => {
		const w = c.int('w', 4, 8) * 1000 + c.one('h', [250, 450, 750]);
		return { prompt: `${c.p.name} collects ${c.her} pension: ${c.m(w)}. Count it out.`, total: w };
	}),
	teller('bankers.change.small', 'Change for a trader', (c) => {
		const w = c.int('w', 2, 5) * 1000;
		return { prompt: `${c.p.name}, a trader, swaps ${c.m(w)} for small notes: 'No ₦1,000, abeg. ₦500 and smaller.'`, total: w, without: [NGN(1000)] };
	}),
	teller('bankers.change.fee', 'Pay a fee', (c) => {
		const fee = c.one('f', [1250, 2350, 3450, 4650]);
		const paid = Math.ceil((fee + 10) / 1000) * 1000;
		return { prompt: `${c.p.name} pays a ${c.m(fee)} cheque book fee in cash with ${c.m(paid)}. Give the change.`, total: paid - fee };
	}),
	teller('bankers.change.split', 'Two withdrawals', (c) => {
		const a = c.int('a', 1, 4) * 1000 + 500, b = c.int('b', 1, 4) * 1000;
		return { prompt: `${c.p.name} withdraws ${c.m(a)} from savings and ${c.m(b)} from current. Pay out both together.`, total: a + b };
	}),
	teller('bankers.change.school', 'School fees balance', (c) => {
		const fees = c.int('f', 30, 60) * 1000;
		const have = fees - c.int('g', 2, 8) * 1000 - c.one('h', [0, 500]);
		return { prompt: `School fees are ${c.m(fees)}. ${c.p.name} has ${c.m(have)} in the account and asks for the difference in cash from ${c.her} savings.`, total: fees - have };
	})
];

// ================================================================ more (variety)

const moreReplies: CardDef[] = [
	talk('bankers.reply.pin', 'My PIN', (c) => ({
		prompt: `${c.p.name}: 'I forgot my PIN. Just tell me what it is.'`,
		options: [
			["I can't see your PIN. Let's reset it with your ID.", 3, 'Reset in five minutes. Safe.'],
			["It's probably your birthday.", 0, 'Never guess for a customer.'],
			['Try 1234.', 0, 'Card blocked.'],
			['Reset it in the app.', 2, `${c.She} does. Fine.`]
		]
	})),
	talk('bankers.reply.loan', 'A small loan', (c) => ({
		prompt: `${c.p.name}, a trader: 'I need ₦300,000 to buy stock before December. What do you need from me?'`,
		options: [
			["Six months' statements, ID and a guarantor. Let's start.", 3, 'Form started. Clear and calm.'],
			['We do not lend to traders.', 0, 'You do. Now she banks elsewhere.'],
			['Come back with your husband.', 0, 'She does not need her husband. Complaint filed.'],
			['Talk to the loans desk.', 2, 'Fine. Another queue.']
		]
	})),
	talk('bankers.reply.scamcall', 'A strange call', (c) => ({
		prompt: `${c.p.name}: 'Somebody from "the bank" called and asked for my BVN and OTP. I gave them.'`,
		options: [
			["Block it now, change it all. We never ask for OTPs.", 3, 'Blocked in time. Nothing lost.'],
			["Why would you do that?", 1, `${c.She} is already scared. Now ashamed too.`],
			['It is probably fine.', 0, 'It was not fine.'],
			['Call the help line.', 2, 'Slower. Some money moved first.']
		]
	}))
];
const moreFirsts: CardDef[] = [
	first(F({ id: 'bankers.first.alarm' }), () => ({ title: 'What first?', who: HALL(), prompt: 'The smoke alarm goes off in the hall. What first?', people: [
		['Get everyone out calmly by the main door', 1],
		['Close the tills and lock the cash', 2],
		['Finish the customer at your window', 0],
		['Find out who burnt the toast', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'bankers.first.child' }), () => ({ title: 'Who first?', who: HALL(), prompt: 'Who do you help first?', people: [
		['A lost child crying by the door', 1],
		['A pregnant woman standing in the queue', 2],
		['A man asking for a free pen', 0],
		["A man who wants to 'see the big oga'", 0]
	], react: FIRST_REACT }))
];

export default [...firsts, ...replies, ...spots, ...tellers, ...moreReplies, ...moreFirsts] satisfies CardDef[];
