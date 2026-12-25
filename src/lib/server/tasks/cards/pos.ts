/**
 * POS agent cards (WORK-SPEC §3.3 row 2, §3.4; owner W). Job: `pos` at Ojuelegba, Lagos. Kinds: change, spot, reply;
 * first from L3 (pick two from L4). The reward is the customer's dash; in `first` it comes from the queue as a whole.
 * No bank, telecom or app is named: "the bank", "the network", "the app".
 */
import { shuffle } from '../rand.ts';
import { change, choice, fam, first, nobody, recall, spot, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('pos');
const NGN = (major: number) => Math.round(major * 100);
/** ₦100 per ₦5,000 or part of it (the board on the stand) */
const fee = (w: number) => 100 * Math.ceil(w / 5000);
const RECALL = { three: 'You gave me correct change last time. Do am again.', two: 'Last time was correct. Abeg, sharp sharp today.' };

/** the change reactions, with the customer's own pronoun */
const changeReact = (c: Ctx): React4 => [
	`${c.She} counts it twice and frowns. 'My guy, count am again.'`,
	`${c.She} smiles. You just dashed ${c.him} ₦10. Generous!`,
	`Correct, but ${c.she} is still counting your small notes.`,
	`'Correct! Na why I dey come here.'`
];

const changes: CardDef[] = [
	change(F({ id: 'pos.change.airtime' }), (c) => {
		const big = c.d.lvl >= 3;
		const a = big ? c.int('a', 21, 46) * 100 + c.one('b', [0, 50]) : c.int('a', 3, 19) * 100 + c.one('b', [0, 50]);
		const notes = big ? 5 : 2;
		return {
			title: 'Count the change', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} buys ${c.m(a)} of airtime${big ? ' and data' : ''} and pays with ${notes === 2 ? 'two' : 'five'} ₦1,000 notes.`,
			total: NGN(notes * 1000 - a), react: changeReact(c), recall: recall(c, RECALL)
		};
	}),
	change(F({ id: 'pos.change.withdraw' }), (c) => {
		const w = c.d.lvl >= 3 ? c.int('w', 3, 8) * 1000 : c.one('w', [1000, 1500, 2000, 2500]);
		const f = fee(w);
		const note = c.one('n', f === 100 ? [200, 500] : [500, 1000]);
		return {
			title: 'Count out the cash', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} withdraws ${c.m(w)}. The charge is ${c.m(f)} and ${c.she} pays it with a ${c.m(note)} note. Give the cash and the change.`,
			total: NGN(w + note - f), react: changeReact(c), recall: recall(c, RECALL)
		};
	}),
	change(F({ id: 'pos.change.deducted' }), (c) => {
		const w = c.d.lvl >= 3 ? c.int('w', 4, 10) * 1000 + c.one('h', [0, 500]) : c.int('w', 1, 2) * 1000 + c.one('h', [0, 500]);
		const f = fee(w);
		return {
			title: 'Count out the cash', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} withdraws ${c.m(w)}: 'Take your charge from inside am.' The charge is ${c.m(f)}.`,
			total: NGN(w - f), react: changeReact(c), recall: recall(c, RECALL)
		};
	}),
	change(F({ id: 'pos.change.transfer' }), (c) => {
		const who = c.one('to', ['brother', 'sister', 'landlord', 'tailor', 'mother in Ibadan', 'son at school']);
		const t = c.d.lvl >= 3 ? c.int('t', 30, 95) * 100 : c.int('t', 5, 18) * 100;
		const f = c.d.lvl >= 3 ? 100 : 50;
		const cash = Math.ceil((t + f + 10) / 1000) * 1000;
		return {
			title: 'Count the change', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} sends ${c.m(t)} to ${c.her} ${who}. Your transfer charge is ${c.m(f)}. ${c.She} gives you ${c.m(cash)} cash.`,
			total: NGN(cash - t - f), react: changeReact(c), recall: recall(c, RECALL)
		};
	}),
	change(F({ id: 'pos.change.token' }), (c) => {
		const b = c.d.lvl >= 3 ? c.int('b', 25, 85) * 100 : c.int('b', 5, 17) * 100;
		const f = 100;
		const cash = Math.ceil((b + f + 10) / 1000) * 1000;
		return {
			title: 'Count the change', who: whoOf(c, 'customer'),
			prompt: `A prepaid meter token for ${c.m(b)}, plus your ${c.m(f)} charge. ${c.p.name} pays ${c.m(cash)}: 'Before NEPA remembers me.'`,
			total: NGN(cash - b - f), react: changeReact(c), recall: recall(c, RECALL)
		};
	}),
	change(F({ id: 'pos.change.twoparts', minLevel: 3 }), (c) => {
		const w = c.int('w', 5, 9) * 1000;
		const a = c.int('a', 2, 9) * 100;
		const f = fee(w);
		return {
			title: 'Two things at once', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} withdraws ${c.m(w)}, buys ${c.m(a)} of airtime from it, and your ${c.m(f)} charge comes out of it too.`,
			total: NGN(w - a - f), react: changeReact(c), recall: recall(c, RECALL)
		};
	}),
	change(F({ id: 'pos.change.clean', minLevel: 4 }), (c) => {
		const w = c.int('w', 3, 9) * 1000 + 500;
		return {
			title: 'Clean notes only', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} withdraws ${c.m(w)}, charge already paid: 'Only ₦500 and ₦1,000 notes. I dey go Lekki, dem no dey collect rough money.'`,
			total: NGN(w), without: [NGN(200), NGN(100), NGN(50), NGN(20), NGN(10)], react: changeReact(c), recall: recall(c, RECALL)
		};
	})
];

// ---------------------------------------------------------------- spot

/** rows by level: 4 obvious, 5, 6 subtle (§3.2 K5) */
const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
const SPOT_REACT: React4 = ['Hmm. That one was fine. The other one is still sitting there.', 'Found it on the second look.', 'Good eye.', 'Sharp! Nobody fit fool you for this Ojuelegba.'];
/** puts `odd` at a seeded place among `rows` */
function place(c: Ctx, rows: string[], odd: string): { rows: string[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const acct = (c: Ctx, l: string) => String(c.int(l + 'a', 10, 99)).padStart(2, '0') + '******' + String(c.int(l + 'b', 10, 99));

const spots: CardDef[] = [
	spot(F({ id: 'pos.spot.alert' }), (c) => {
		const n = rowsFor(c);
		const mine = acct(c, 'mine');
		const amts = [3000, 5000, 7500, 10000, 12000, 15000, 20000];
		const real = Array.from({ length: n - 1 }, (_, k) => {
			const a = amts[(c.int('am' + k, 0, amts.length - 1) + k) % amts.length];
			return `Credit NGN${a.toLocaleString('en-NG')}.00 · Acct ${mine} · ${String(9 + k).padStart(2, '0')}:${String(c.int('mn' + k, 10, 59))}`;
		});
		const fake = c.d.lvl <= 2
			? 'Credit NGN15,000 · Bal NGN15,000,000,000 · Sent from phone'
			: c.d.lvl <= 4
				? `Credit NGN15,000.00 · Acct ${acct(c, 'other')} · 11:${String(c.int('fm', 10, 59))}`
				: `Credit NGN15,000.00 · Acct ${mine} · 31/09 · 11:${String(c.int('fm', 10, 59))}`;
		const s = place(c, real, fake);
		return {
			title: 'Spot the fake alert', who: whoOf(c, 'customer'),
			prompt: `'I don transfer, check again.' Your account ends ${mine.slice(-2)}. Which alert is not real?`,
			...s, mono: true, react: SPOT_REACT,
			why: c.d.lvl <= 2 ? "Fifteen billion naira balance? Na Ojuelegba POS you dey, not the central bank." : c.d.lvl <= 4 ? 'Not your account. The money went somewhere else, or nowhere.' : 'The 31st of September. Even the calendar does not believe it.'
		};
	}),
	spot(F({ id: 'pos.spot.nuban' }), (c) => {
		const n = rowsFor(c);
		const digits = (l: string, len: number) => Array.from({ length: len }, (_, k) => String(c.int(l + k, 0, 9))).join('');
		const people = Array.from({ length: n }, (_, k) => c.other('acct' + k).name);
		const real = people.slice(0, n - 1).map((who, k) => `${who}: ${digits('d' + k, 10)}`);
		const len = c.d.lvl <= 2 ? 7 : c.d.lvl <= 4 ? 9 : 11;
		const s = place(c, real, `${people[n - 1]}: ${digits('odd', len)}`);
		return {
			title: 'Check the numbers', who: nobody('Your notebook', '📒', 'customer'),
			prompt: 'Account numbers have 10 digits. Which number in your transfer book cannot be right?',
			...s, mono: true, react: SPOT_REACT, why: `That one has ${len} digits. Count again before you send money into the air.`
		};
	}),
	spot(F({ id: 'pos.spot.charge' }), (c) => {
		const n = rowsFor(c);
		const ws = [2000, 3000, 4000, 5000, 6000, 7500, 9000, 10000, 12000, 15000];
		const pickW = shuffle(c.r, 'ws', ws).slice(0, n);
		const rows = pickW.slice(0, n - 1).map((w) => `${c.m(w)} withdrawal · charge ${c.m(fee(w))}`);
		const wo = pickW[n - 1];
		const off = c.d.lvl >= 5 && wo % 5000 === 0 ? fee(wo) + 100 : fee(wo) - 100 > 0 ? fee(wo) - 100 : fee(wo) + 100;
		const s = place(c, rows, `${c.m(wo)} withdrawal · charge ${c.m(off)}`);
		return {
			title: 'Check the charges', who: nobody('Your notebook', '📒', 'customer'),
			prompt: "Your board says ₦100 for every ₦5,000 or part of it. Which charge in today's book is not right?",
			...s, keep: true, react: SPOT_REACT, why: `${c.m(wo)} is ${c.m(fee(wo))} by your own board.`
		};
	}),
	spot(F({ id: 'pos.spot.note' }), (c) => {
		const n = rowsFor(c);
		const real = ['The portrait watermark shows when held to the light', 'The thread in the paper shows as a dark line', 'The print feels raised under your thumb', 'Both serial numbers match', 'Crisp paper, bank smell and all', 'Faded, soft and old, but every mark is there'];
		const fake = c.d.lvl <= 2 ? 'No watermark at all, and it feels like newspaper' : c.d.lvl <= 4 ? 'The colours run when your thumb is damp' : 'The two serial numbers on it do not match';
		const s = place(c, real.slice(0, n - 1).map((x, k) => `Note ${k + 1}: ${x}`), `Note ${n}: ${fake}`);
		const rows = s.rows.map((x, k) => x.replace(/^Note \d+/, `Note ${k + 1}`));
		return {
			title: 'Which note is fake?', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} pays in with ${n} ₦1,000 notes. You check each one. Which one do you hand back?`,
			rows, odd: s.odd, keep: true, react: SPOT_REACT, why: 'That one goes back. Politely.'
		};
	}),
	spot(F({ id: 'pos.spot.receipt' }), (c) => {
		const n = rowsFor(c);
		const amts = [2000, 3000, 5000, 8000, 10000];
		const real = Array.from({ length: n - 1 }, (_, k) => `${c.m(amts[(k + c.int('s', 0, 4)) % amts.length])} · APPROVED · 10:${String(10 + k * 7)}`);
		const fake = c.d.lvl <= 2 ? `${c.m(5000)} · DECLINED · insufficient funds` : c.d.lvl <= 4 ? `${c.m(5000)} · PENDING · no cash out` : `${c.m(5000)} · APPROVED, then REVERSED · 10:58`;
		const s = place(c, real, fake);
		return {
			title: 'Check the receipts', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} says the ${c.m(5000)} went through. Which receipt in your tray says the money never came?`,
			...s, mono: true, react: SPOT_REACT, why: 'That one never paid. No cash for that one.'
		};
	}),
	spot(F({ id: 'pos.spot.ledger' }), (c) => {
		const n = rowsFor(c);
		const open = c.one('open', [50000, 60000, 80000]);
		const outs = Array.from({ length: n }, (_, k) => c.one('o' + k, [2000, 3000, 5000, 6000, 10000]));
		let bal = open;
		const odd = c.int('odd', 1, n - 1);
		const rows = outs.map((o, k) => {
			bal -= o;
			const shown = k >= odd ? bal + (c.d.lvl >= 5 ? 100 : 1000) : bal;
			return `Paid out ${c.m(o)} · cash left ${c.m(shown)}`;
		});
		return {
			title: 'Balance the book', who: nobody('Your notebook', '📒', 'customer'),
			prompt: `You opened with ${c.m(open)} cash. Each line takes off what you paid out. Which line is the first one that does not add up?`,
			rows, odd, keep: true, react: SPOT_REACT, why: 'That line. Every line under it inherited the mistake.'
		};
	}),
	spot(F({ id: 'pos.spot.name' }), (c) => {
		const n = rowsFor(c);
		const [sur, near] = c.one('sur', [['ADEYEMI', 'ADEYEMO'], ['BELLO', 'BELLA'], ['NWOSU', 'NWOSO'], ['OGUNLEYE', 'OGUNLEYI'], ['OKAFOR', 'OKAFO'], ['EZE', 'EZEH']] as const);
		const given = c.one('given', ['FOLAKE', 'CHIDINMA', 'AISHA', 'TOYIN', 'NNEKA', 'HALIMA']);
		const right = `${sur} ${given}`;
		const wrong = c.d.lvl >= 5 ? `${near} ${given}` : `${c.one('wsur', ['IBRAHIM', 'OKONKWO', 'DANJUMA'])} ${c.one('wgiv', ['TUNDE', 'EMEKA', 'SANI'])}`;
		const s = place(c, Array.from({ length: n - 1 }, () => `to ${right}`), `to ${wrong}`);
		return {
			title: 'Check the name', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} sends money to ${c.her} sister, ${right}, in ${n} parts. Which name on the screen do you stop?`,
			rows: s.rows.map((x, k) => `Part ${k + 1} · ${x}`), odd: s.odd, mono: true, react: SPOT_REACT,
			why: 'Not her sister. One name, one whole different person.'
		};
	})
];

// ---------------------------------------------------------------- reply

/** three options at L1-2, the fourth joins at L3 (§3.2 K3) */
const upto = (c: Ctx, opts: Opt[]): Opt[] => (c.d.lvl >= 3 ? opts : opts.slice(0, 3));

const replies: CardDef[] = [
	choice(F({ id: 'pos.reply.network', kind: 'reply' }), (c) => ({
		title: 'Network is down', who: nobody('The queue', '👥', 'customer'),
		prompt: 'The network is down and the queue is getting loud. Everybody is looking at you.',
		options: upto(c, [
			["Two minutes, I'm switching to the other network.", 3, 'The queue relaxes. Two minutes later, you are back.'],
			['Na God dey run network.', 1, "'Amen. But God no be network provider.'"],
			['Go to another POS.', 0, 'They go. The POS across the road waves at you.'],
			['Hold the POS up high and sing to it.', 1, 'The POS does not like your voice. The queue does.']
		]),
		react: ['They go. The POS across the road waves at you.', 'The queue laughs, then waits.', 'They wait, grumbling.', 'The queue relaxes. Two minutes later, you are back.']
	})),
	choice(F({ id: 'pos.reply.charge', kind: 'reply' }), (c) => ({
		title: 'The charge is robbery', who: whoOf(c, 'customer'),
		prompt: `${c.p.name} withdraws ₦10,000. 'Wetin be your charge? ₦200? Na robbery!'`,
		recall: recall(c),
		options: upto(c, [
			["It's ₦100 per ₦5,000, same as every stand on this road.", 3, `${c.She} reads the board, then pays. 'Okay. Fair.'`],
			['For you, my customer, ₦150.', 2, `${c.She} smiles. You lose ₦50 and gain a friend.`],
			['Then go and stand in the banking hall.', 0, `${c.She} goes. You will hear about it at the bus stop.`],
			['Robbery? Na my rent I dey pay with am.', 1, `${c.She} laughs. 'Your rent? Na my rent too.'`]
		]),
		react: ['They go.', 'A laugh, then the money.', 'A smile and the money.', 'Fair. Paid.']
	})),
	choice(F({ id: 'pos.reply.failed', kind: 'reply' }), (c) => ({
		title: 'Debited, no cash', who: whoOf(c, 'customer'),
		prompt: `The machine debited ${c.p.name}'s card, but no cash came out. 'Give me my money!'`,
		options: upto(c, [
			["It will reverse. Here's the slip with the reference.", 3, `${c.She} keeps the slip. The reversal lands the next morning.`],
			['Wait here, it will come back in five minutes.', 1, `Five minutes. Ten. ${c.She} is still waiting, and so are you.`],
			['Na your bank wahala, no be mine.', 0, `True. ${c.She} tells the whole bus stop anyway.`],
			['Let me call the bank line with you.', 2, 'Forty minutes of hold music. It works in the end.']
		]),
		react: ['A long, loud afternoon.', 'More waiting than help.', 'Slow, but sorted.', `${c.She} keeps the slip. The reversal lands the next morning.`]
	})),
	choice(F({ id: 'pos.reply.card', kind: 'reply' }), (c) => ({
		title: "Someone else's card", who: whoOf(c, 'customer'),
		prompt: `${c.p.name} wants ₦20,000: 'Na my ${c.p.g === 'f' ? 'husband' : 'wife'} card. The PIN na 1234.'`,
		options: upto(c, [
			[`Only the cardholder can use it. ${c.p.g === 'f' ? 'He' : 'She'} can transfer it to you.`, 3, `${c.She} calls home. The transfer lands in two minutes.`],
			['No wahala, put the PIN.', 0, 'PIN incorrect. Then 4321. Now the card is blocked.'],
			[`Bring ${c.p.g === 'f' ? 'him' : 'her'} here make I see the face.`, 2, 'Fair, but slow. The cardholder is at work in Ikeja.'],
			['Which card? You no fit marry the card.', 1, `${c.She} does not laugh. Then ${c.she} does.`]
		]),
		react: ['The card is blocked. Long day.', 'A laugh. No cash.', 'Fair, but slow.', 'Sorted, the right way.']
	})),
	choice(F({ id: 'pos.reply.count', kind: 'reply' }), (c) => ({
		title: 'Count it again', who: whoOf(c, 'customer'),
		prompt: `You count out ${c.m(c.one('w', [6000, 8000, 9000]))}. ${c.p.name}: 'Count am again for my front.'`,
		recall: recall(c),
		options: upto(c, [
			['Of course. One, two, three... every note.', 3, `${c.She} nods along with every note. Trust restored.`],
			['I don count am already o.', 1, `${c.She} counts it ${c.self}. Slowly. Very slowly.`],
			['Count am yourself, I get queue.', 0, `${c.She} counts it. Twice. The queue groans.`],
			["Make the whole queue count am with us.", 1, 'The whole queue counts out loud. It sounds like a choir.']
		]),
		react: ['The queue groans.', 'Slow, but done.', 'Done.', 'Trust restored.']
	})),
	choice(F({ id: 'pos.reply.bigcash', kind: 'reply' }), (c) => {
		const want = c.one('w', [200000, 300000, 500000]);
		const have = c.one('h', [60000, 80000, 90000]);
		return {
			title: 'A big withdrawal', who: whoOf(c, 'customer'),
			prompt: `${c.p.name} wants ${c.m(want)} cash. Your float is ${c.m(have)}.`,
			options: upto(c, [
				[`I can give ${c.m(have)} now. For the rest, the bank.`, 3, `${c.She} takes it. 'At least you no waste my time.'`],
				['Wait, let me run go collect money from my friend.', 1, 'Twenty minutes later you are back, with half of it.'],
				['Come back tomorrow morning, I go get more cash.', 2, `${c.She} comes back. You have it. Planning!`],
				[`${c.m(want)}? Na ransom you wan pay?`, 1, `${c.She} does not find it funny. The queue does.`]
			]),
			react: ['Nothing doing.', 'Slow and messy.', 'Sorted, tomorrow.', 'Honest and quick.']
		};
	}),
	choice(F({ id: 'pos.reply.credit', kind: 'reply' }), (c) => ({
		title: 'Cash now, pay later', who: whoOf(c, 'customer'),
		prompt: `${c.p.name}: 'Abeg give me ₦5,000 now. I go transfer am when my salary enter.'`,
		options: upto(c, [
			["Sorry, no credit. When the alert lands, I'll pay you out.", 3, `${c.She} nods. Salary lands on Friday. So does ${c.she}.`],
			['Okay, write your name for my book.', 1, 'The book is now thicker than your float.'],
			['Salary? Which salary?', 0, 'Ouch. The queue goes quiet.'],
			['Na only my pikin I dey give credit.', 2, `${c.She} laughs. 'Adopt me then.'`]
		]),
		react: ['Ouch.', 'Your float feels lighter.', 'A laugh, no credit.', 'Fair. Friday it is.']
	})),
	choice(F({ id: 'pos.reply.landlord', kind: 'reply', regular: 'iya' }), (c) => ({
		title: 'Send it to the landlord', who: whoOf(c, 'customer'),
		prompt: "Iya Basira: 'Send ₦15,000 to my landlord. If e no land today, na you I go give am.'",
		recall: recall(c, { three: 'Your last transfer land well. Do am like that again.' }),
		options: upto(c, [
			['Read me the number, ma. I go confirm the name first.', 3, "'LANDLORD ALHAJI KAREEM.' It's him. It lands."],
			['E go land sharp sharp, ma.', 2, 'It lands. She watches the screen like a hawk anyway.'],
			['Make your landlord come collect am here.', 0, "'Him? Come Ojuelegba? You don craze?'"],
			['Ma, you sure say na landlord, no be lover?', 1, "She laughs so hard the amala on her hand nearly falls."]
		]),
		react: ["'You don craze?'", 'She laughs.', 'It lands.', "It's him. It lands."]
	})),
	choice(F({ id: 'pos.reply.narration', kind: 'reply', regular: 'bros' }), (c) => ({
		title: 'Write it for love', who: whoOf(c, 'customer'),
		prompt: "Bros Emeka: 'Send ₦2,000 to my wife. For the narration, write \"for love\". Lagos no dey carry last.'",
		options: upto(c, [
			["Done. Narration: 'for love'. Confirm the name, sir?", 3, "He reads it twice. 'Philosophy and finance. Correct.'"],
			['Love na ₦2,000 now?', 1, "'Inflation, my friend. Love too dey feel am.'"],
			["I write 'urgent 2k' make she no vex.", 2, "'She go still vex. But thank you.'"],
			['Narration no dey this machine.', 0, "'Then where love go stay?' He looks wounded."]
		]),
		react: ["'Where love go stay?'", "'Inflation, my friend.'", "'Thank you.'", "'Philosophy and finance. Correct.'"]
	})),
	choice(F({ id: 'pos.reply.chairman', kind: 'reply', regular: 'chairman' }), (c) => ({
		title: 'The Chairman withdraws', who: whoOf(c, 'customer'),
		prompt: "The Chairman: 'Withdraw ₦10,000 for me. Charge? Me? I be Chairman.'",
		options: upto(c, [
			['₦200, Chairman. Same board, same charge for everybody.', 3, "He looks at the board. He pays. 'You get liver.'"],
			['No charge for you, sir.', 1, 'He nods. Tomorrow he brings his three brothers. Also no charge.'],
			['Chairman of where, sir?', 0, 'A long silence. Then a longer one.'],
			['Half charge, because you be Chairman.', 2, "'Okay. Respect na free, but half no bad.'"]
		]),
		react: ['A long silence.', 'Expensive respect.', "'Half no bad.'", "'You get liver.'"]
	}))
];

// ---------------------------------------------------------------- first (L3+; pick two from L4)

const QUEUE = () => nobody('The queue', '👥', 'customer');
const FIRST_REACT: React4 = ['The queue has opinions. Loud ones.', "Not bad, but somebody's sighing at the back.", 'Good. The second pick was a close call.', 'The queue nods. Fair is fair.'];

const firsts: CardDef[] = [
	first(F({ id: 'pos.first.failed', minLevel: 3 }), (c) => {
		const [a, b] = [c.other('a'), c.other('b')];
		return {
			title: 'Who goes first?', who: QUEUE(),
			prompt: 'Four people at your stand. Who do you serve first?',
			people: [
				[`${a.name}: ${a.g === 'f' ? 'her' : 'his'} transfer failed twice; waiting 20 minutes`, 1],
				[`${b.name}: just arrived, shouting that ${b.g === 'f' ? 'she' : 'he'} is late`, 0, 'The shouting worked. Now the whole queue shouts.'],
				["A man with 'small something to buy', nothing to withdraw", 0, "He wanted to sell you perfume. He's still talking."],
				['A schoolboy with ₦200 for airtime: ten seconds', 2]
			],
			react: FIRST_REACT
		};
	}),
	first(F({ id: 'pos.first.sun', minLevel: 3 }), (c) => ({
		title: 'Who goes first?', who: QUEUE(),
		prompt: 'Rush hour, and the sun is hot. Who first?',
		people: [
			['A pregnant woman standing in the sun', 1],
			['A conductor who needs ₦2,000 in small notes, fast', 2],
			['A man withdrawing ₦100,000 for his shop', 0, 'Ten minutes of counting. The pregnant woman sits on the kerb.'],
			[`${c.other('cuz').name}, your cousin, who skipped the queue`, 0, 'The queue has opinions about your cousin.']
		],
		react: FIRST_REACT
	})),
	first(F({ id: 'pos.first.back', minLevel: 3 }), (c) => {
		const a = c.other('a');
		return {
			title: 'Network is back', who: QUEUE(),
			prompt: 'The network is back after an hour. Who do you serve first?',
			people: [
				[`${a.name}: debited, no cash, waiting since it went down`, 1],
				['An old man who has stood for forty minutes', 2],
				["Someone who wants to 'just ask a question'", 0, 'The question was about a loan. It took ten minutes.'],
				['A lady who arrived after the network came back', 0, 'She is happy. The forty-minute people are not.']
			],
			react: FIRST_REACT
		};
	}),
	first(F({ id: 'pos.first.closing', minLevel: 3 }), (c) => ({
		title: 'Five minutes to closing', who: QUEUE(),
		prompt: 'Five minutes to seven. You close at seven. Who first?',
		people: [
			[`${c.other('a').name}: needs cash for a hospital deposit tonight`, 1],
			['A girl who needs ₦500 transport money home', 2],
			["A trader paying in the whole day's sales: ₦180,000", 0, 'Counting ₦180,000 takes you past eight. Nobody else gets served.'],
			['A man who wants to know why his account is restricted', 0, "That's a question for his bank, and for tomorrow."]
		],
		react: FIRST_REACT
	})),
	first(F({ id: 'pos.first.elder', minLevel: 3 }), () => ({
		title: 'Who goes first?', who: QUEUE(),
		prompt: 'The queue is long. Who do you serve first?',
		people: [
			['An old man with a walking stick, at the back', 1],
			['A nurse in uniform, just off a night shift', 2],
			['A young man who says his boss is waiting in the car', 0, 'His boss waited. Everybody else waited more.'],
			["Someone who says 'I know the Chairman'", 0, 'The Chairman does not know him.']
		],
		react: FIRST_REACT
	})),
	first(F({ id: 'pos.first.rain', minLevel: 3 }), (c) => ({
		title: 'Rain is coming', who: QUEUE(),
		prompt: 'Dark clouds over the flyover. Rain in five minutes. Who first?',
		people: [
			['A mother with a baby on her back', 1],
			['A boy with a quick ₦300 airtime', 2],
			['A man who wants three transfers to three villages', 0, 'Three villages, three names, three spellings. The rain arrives first.'],
			['A woman haggling your charge before she starts', 0, "She is still haggling. It's raining now."]
		],
		react: FIRST_REACT
	}))
];

// ---------------------------------------------------------------- more (variety)

const moreReplies: CardDef[] = [
	choice(F({ id: 'pos.reply.wrongacct', kind: 'reply' }), (c) => ({
		title: 'Sent to the wrong account', who: whoOf(c, 'customer'),
		prompt: `${c.p.name}: 'I gave you one wrong number. The money went to a stranger!'`,
		options: upto(c, [
			["Call your bank now with the receipt. They can trace it.", 3, `${c.She} calls with the receipt. The bank starts a recall.`],
			['Na your number, na your wahala.', 0, 'True. Now the whole bus stop is involved.'],
			['Maybe the stranger will send it back.', 1, 'Maybe. Hope is not a plan.'],
			["Let me message the account name and ask.", 2, 'A polite stranger. Half of it comes back.']
		]),
		react: ['The bus stop is involved now.', 'Hope, not a plan.', 'Half came back.', 'The recall starts. Calm restored.']
	})),
	choice(F({ id: 'pos.reply.coins', kind: 'reply' }), (c) => ({
		title: 'A bag of coins', who: whoOf(c, 'customer'),
		prompt: `${c.p.name} pours a bag of coins and small notes on your table: 'Transfer all of it to my son.'`,
		options: upto(c, [
			["Okay, let's count it together first.", 3, `Counted together: ₦4,870. Sent. ${c.She} smiles.`],
			['I no dey collect coins.', 1, `${c.She} packs them up slowly. Sadly.`],
			["Guess it's ₦5,000.", 0, 'It was ₦4,870. Somebody loses.'],
			["Bring them tomorrow, counted.", 2, 'Fair. A little slow.']
		]),
		react: ['Somebody lost money there.', 'A sad customer.', 'Fair.', 'Counted and sent. Happy.']
	})),
	choice(F({ id: 'pos.reply.sleep', kind: 'reply' }), (c) => ({
		title: 'Are you open?', who: whoOf(c, 'customer'),
		prompt: `9 p.m. You are packing up. ${c.p.name} runs up: 'Abeg, one quick withdrawal! My pikin dey sick.'`,
		options: upto(c, [
			["Okay, quickly. Let me switch the POS back on.", 3, `Two minutes. ${c.She} runs to the pharmacy.`],
			["We're closed.", 1, 'True. Hard.'],
			['Double charge after closing.', 0, 'Unkind, on a sick child.'],
			['The POS by the junction is open.', 2, 'Helpful. A long walk.']
		]),
		react: ['Unkind.', 'Hard, but true.', 'Helpful.', 'Kind and quick.']
	}))
];
const moreFirsts: CardDef[] = [
	first(F({ id: 'pos.first.fraud', minLevel: 3 }), (c) => ({
		title: 'Who goes first?', who: QUEUE(),
		prompt: 'Four people at your stand. Who first?',
		people: [
			[`${c.other('a').name}: ${c.her} account is being emptied right now`, 1],
			['A woman paying her shop rent before noon', 2],
			['A man who wants to change ₦1,000 into coins', 0],
			['A boy asking for the WiFi password', 0]
		],
		react: FIRST_REACT
	})),
	first(F({ id: 'pos.first.blind', minLevel: 3 }), () => ({
		title: 'Who goes first?', who: QUEUE(),
		prompt: 'The queue after the rain. Who first?',
		people: [
			['A blind man being led by his son', 1],
			['A woman whose card was just swallowed elsewhere', 2],
			['A man who wants to argue about yesterday', 0],
			['A trader with ₦200,000 to pay in', 0]
		],
		react: FIRST_REACT
	}))
];

export default [...changes, ...spots, ...replies, ...firsts, ...moreReplies, ...moreFirsts] satisfies CardDef[];
