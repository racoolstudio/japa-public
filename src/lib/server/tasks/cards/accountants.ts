/**
 * Accountants (WORK-SPEC §3.3 rows 14, 25, 38, 46, 55, 64; §3.4; owner W). Jobs: accountant (Marina, the bank desk),
 * abjAccountant (CBD), phAccountant (GRA CHAMBERS), London (Canary Wharf), Toronto (Bay Street), Houston (Downtown).
 * Kinds: spot, sort, reply; change from L3. The reward is the firm's spot bonus. Honesty never loses (§3.5.5): the
 * honest answer is always the 3-star one, and no card rewards hiding money. No bank, firm or tax body is named; no tax
 * rate is stated (they change).
 */
import type { Currency } from '../../../game/types.ts';
import { change, choice, fam, nobody, recall, sort, spot, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('accountants');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
type Region = 'ng' | 'london' | 'toronto' | 'houston';
const region = (c: Ctx): Region => (c.ng ? 'ng' : (c.d.city as Region));
/** a round amount in the shift's currency for ledgers: naira in thousands, abroad in tens */
const amt = (c: Ctx, label: string, lo: number, hi: number) => (c.ng ? c.int(label, lo, hi) * 500 : c.int(label, lo, hi) * 5);
const BOOK = () => nobody('The ledger', '📒', 'client');

// ================================================================ spot (4 rows at L1-2, 5 at L3-4, 6 at L5)

const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
const SPOT_REACT: React4 = ['That line was fine. The problem is still in the book.', 'Found it on a second pass.', 'Good catch.', 'Caught. The partner initials it: nice work.'];
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}

const spots: CardDef[] = [
	spot(F({ id: 'acc.spot.petty' }), (c) => {
		const n = rowsFor(c);
		const open = c.ng ? c.one('o', [50000, 60000, 80000]) : c.one('o', [300, 400, 500]);
		const items = c.ng ? ['Fuel', 'Diesel', 'Refreshment for the auditors', 'Dispatch rider', 'Printer ink', 'Cleaning'] : ['Taxi', 'Stationery', 'Coffee for the auditors', 'Courier', 'Printer ink', 'Cleaning'];
		let bal = open;
		const odd = c.int('odd', 1, n - 1);
		const err = c.d.lvl >= 5 ? (c.ng ? 100 : 1) : c.ng ? 3000 : 20;
		const rows = Array.from({ length: n }, (_, k) => {
			const x = amt(c, 'x' + k, 2, c.ng ? 20 : 12);
			bal -= x;
			return `${items[k]} ${c.m(x)} · left ${c.m(k >= odd ? bal + err : bal)}`;
		});
		return { title: 'Petty cash book', who: BOOK(), prompt: `Petty cash opened at ${c.m(open)}. Each line takes off a payment. Which line is the first that does not add up?`, rows, odd, keep: true, react: SPOT_REACT, why: 'That line. Everything under it inherited the slip.' };
	}, { useRegular: false }),
	spot(F({ id: 'acc.spot.claim' }), (c) => {
		const n = rowsFor(c);
		const ok = c.ng
			? ['Taxi to the client, Ikoyi', 'Hotel, two nights, Abuja', 'Flight to Abuja, economy', 'Lunch with the client', 'Printing of the report', 'Data for the hotspot']
			: ['Train to the client', 'Hotel, two nights', 'Flight, economy', 'Lunch with the client', 'Printing of the report', 'Parking at the client'];
		const bad = c.d.lvl <= 2 ? (c.ng ? "Designer handbag, 'for the client meeting'" : "Designer handbag, 'for the client meeting'") : c.d.lvl <= 4 ? 'Lunch with the client (same receipt number again)' : 'Taxi home, dated the day before the trip';
		const s = place(c, ok.slice(0, n - 1).map((x) => `${x} · ${c.m(amt(c, x, 4, 40))}`), `${bad} · ${c.m(amt(c, 'bad', 10, 60))}`);
		return { title: 'Check the claim', who: whoOf(c, 'colleague'), prompt: `${c.p.name}'s travel expense claim. Which receipt do you send back?`, ...s, keep: true, react: SPOT_REACT, why: 'That one does not belong in a business claim. Sent back, politely.' };
	}, { useRegular: false }),
	spot(F({ id: 'acc.spot.invoice' }), (c) => {
		const n = rowsFor(c);
		const goods = ['Chairs', 'Desks', 'Fans', 'Laptops', 'Filing cabinets', 'Lamps'];
		const odd = c.int('odd', 0, n - 1);
		const rows = goods.slice(0, n).map((g, k) => {
			const q = c.int('q' + k, 2, 12), p = amt(c, 'p' + k, 4, 30);
			const t = q * p + (k === odd ? (c.d.lvl >= 5 ? (c.ng ? 500 : 5) : p) : 0);
			return `${g}: ${q} × ${c.m(p)} = ${c.m(t)}`;
		});
		return { title: 'Check the invoice', who: nobody("The supplier's invoice", '🧾', 'client'), prompt: 'A supplier invoice. Which line is multiplied out wrong?', rows, odd, mono: true, react: SPOT_REACT, why: 'That sum is off. The supplier sends a corrected invoice.' };
	}, { useRegular: false }),
	spot(F({ id: 'acc.spot.budget' }), (c) => {
		const n = rowsFor(c);
		const base = c.ng ? 100000 : 1000;
		const lines: [string, number][] = [['Rent', 60], ['Salaries', 180], ['Electricity', 12], ['Internet', 4], ['Cleaning', 3], ['Diesel', 15]];
		const bad: [string, number] = c.d.lvl <= 2 ? ['Stationery', 480] : c.d.lvl <= 4 ? ['Office plants', 90] : ['Staff training (no courses booked)', 40];
		const s = place(c, lines.slice(0, n - 1).map(([l, x]) => `${l}: ${c.m(x * base)}`), `${bad[0]}: ${c.m(bad[1] * base)}`);
		return { title: 'Query the budget', who: BOOK(), prompt: 'Next year\'s budget for a ten-person office. Which line needs a query?', ...s, keep: true, react: SPOT_REACT, why: 'Queried. The answer was very creative.' };
	}, { useRegular: false }),
	spot(F({ id: 'acc.spot.twice' }), (c) => {
		const n = rowsFor(c);
		const payees = c.ng ? ['Diesel supplier', 'Cleaning company', 'Internet provider', 'Security company', 'Printer repairs', 'Water vendor'] : ['Cleaning company', 'Internet provider', 'Security company', 'Printer repairs', 'Courier service', 'Office supplies'];
		const dup = c.int('dup', 0, n - 2);
		const pays = payees.slice(0, n - 1).map((p, k) => ({ p, a: amt(c, 'a' + k, 6, 60), d: 2 + k * 3 }));
		const rows = pays.map((x, k) => `${x.p} · ${c.m(x.a)} · day ${x.d} · ref ${410 + k * 7}`);
		const twin = `${pays[dup].p} · ${c.m(pays[dup].a)} · day ${pays[dup].d + (c.d.lvl >= 5 ? 1 : 0)} · ref ${470 + dup}`;
		const at = dup + 1;
		return { title: 'Paid twice?', who: BOOK(), prompt: "This month's payments. One supplier was paid twice for the same invoice. Which is the second payment?", rows: [...rows.slice(0, at), twin, ...rows.slice(at)], odd: at, keep: true, react: SPOT_REACT, why: 'The second payment. The supplier is asked to refund it.' };
	}, { useRegular: false }),
	spot(F({ id: 'acc.spot.ghost' }), (c) => {
		const n = rowsFor(c);
		const staff = Array.from({ length: n - 1 }, (_, k) => `${c.other('s' + k).name} · staff no. ${1040 + k * 3} · joined ${2016 + k}`);
		const ghost = c.d.lvl <= 2 ? `${c.other('g').name} · no staff number · nobody has met them` : c.d.lvl <= 4 ? `${c.other('g').name} · staff no. 1043, twice · joined 2019` : `${c.other('g').name} · staff no. 1061 · joined ${c.one('y', [2031, 2029])}`;
		const s = place(c, staff, ghost);
		return { title: 'The payroll', who: BOOK(), prompt: 'The payroll before it is paid. Which name do you query?', ...s, keep: true, react: SPOT_REACT, why: 'A ghost on the payroll. Their salary stays in the account.' };
	}, { useRegular: false })
];

// ================================================================ sort (3 items, 2 places at L1-2; 4 and 3 at L3-4; 5 and 3 at L5)

const SORT_REACT: React4 = ['The files are all over the place. Coffee, then again.', 'Two in the other box. Moved by lunch.', 'One in the other box, quickly moved.', 'Everything filed. The partner is impressed.'];
function filing(id: string, title: string, prompt: (c: Ctx) => string, places: [string, string, string], items: (c: Ctx) => [string, number][]): CardDef {
	return sort(F({ id }), (c) => {
		const all = items(c);
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		const p = c.d.lvl <= 2 ? 2 : 3;
		const use = all.filter((x) => x[1] < p);
		const first = Array.from({ length: p }, (_, k) => use.find((x) => x[1] === k)!);
		const chosen = [...first, ...use.filter((x) => !first.includes(x))].slice(0, n);
		return { title, who: BOOK(), prompt: prompt(c), places: places.slice(0, p), items: chosen, react: SORT_REACT };
	}, { useRegular: false });
}
const sorts: CardDef[] = [
	filing('acc.sort.receipts', 'Code the receipts', () => 'Receipts from the bag. Code each one.', ['Transport', 'Fuel', 'Staff welfare'], (c) => c.ng
		? [['Taxi to the client', 0], ['Generator diesel', 1], ['Biscuits for the meeting', 2], ['Danfo for the dispatch rider', 0], ['Petrol for the office car', 1], ['Staff end-of-year party', 2]]
		: [['Taxi to the client', 0], ['Petrol for the pool car', 1], ['Biscuits for the meeting', 2], ['Train ticket to the site', 0], ['Diesel for the van', 1], ['Team birthday cake', 2]]),
	filing('acc.sort.assets', 'Asset or expense?', () => 'Is it something the firm owns, a cost, or something it owes?', ['Asset', 'Expense', 'Liability'], (c) => [
		['A new laptop', 0], ['The electricity bill', 1], ['A loan from the bank', 2], ['Printer paper', 1], [c.ng ? 'A new generator' : 'A company van', 0], ['Tax owed, not yet paid', 2]
	]),
	filing('acc.sort.inout', 'Ours or not?', () => 'Items in the company account this month. Where does each go?', ['Income', 'Expense', 'Needs a query'], (c) => [
		['A client paid an invoice', 0], ['Office rent', 1], ["The MD's family holiday", 2], ['Interest from the bank', 0], ['Staff salaries', 1], [c.ng ? "A 'consultancy fee' to the MD's cousin" : 'A gym membership for the CFO\'s dog', 2]
	]),
	filing('acc.sort.aging', 'Who owes us?', () => 'Unpaid invoices. Sort them by how long they have been waiting.', ['Under 30 days', '30 to 90 days', 'Over 90 days'], () => [
		['Sent 12 days ago', 0], ['Sent 45 days ago', 1], ['Sent 120 days ago', 2], ['Sent 3 days ago', 0], ['Sent 80 days ago', 1], ['Sent last year', 2]
	]),
	filing('acc.sort.files', 'File the papers', () => 'Papers on your desk. Which file?', ['Payroll', 'Tax', 'Suppliers'], (c) => [
		['Staff salary list', 0], [c.ng ? 'VAT return' : 'Sales tax return', 1], ['Diesel supplier invoice', 2], ['Pension schedule', 0], ['Tax payment receipt', 1], ['Cleaning company contract', 2]
	]),
	filing('acc.sort.approve', 'Who signs?', (c) => `Up to ${c.m(c.ng ? 50000 : 500)} you approve; up to ${c.m(c.ng ? 1000000 : 10000)} the manager; above that the board.`, ['You', 'The manager', 'The board'], (c) => [
		[`Courier bill, ${c.m(c.ng ? 12000 : 120)}`, 0], [`New printer, ${c.m(c.ng ? 450000 : 4500)}`, 1], [`New office lease, ${c.m(c.ng ? 25000000 : 250000)}`, 2], [`Team lunch, ${c.m(c.ng ? 40000 : 400)}`, 0], [`Laptops for the team, ${c.m(c.ng ? 900000 : 9000)}`, 1], [`Buying a company, ${c.m(c.ng ? 900000000 : 9000000)}`, 2]
	])
];

// ================================================================ reply (3 at L1-2, 4 from L3)

const ACC_REACT = R4('That will come back at audit time.', 'It will do.', 'Good answer.', 'Clear and honest. The partner nods.');
function talk(id: string, title: string, role: string, body: (c: Ctx, r: Region) => { prompt: string; options: Opt[] }, o: { cities?: CardDef['cities']; regular?: string; client?: true } = {}): CardDef {
	return choice(F({ id, kind: 'reply', ...(o.cities ? { cities: o.cities } : {}), ...(o.regular ? { regular: o.regular } : {}) }), (c) => {
		const b = body(c, region(c));
		return { title, who: whoOf(c, role), prompt: b.prompt, options: upto(c, b.options), react: ACC_REACT, recall: recall(c, { three: c.ng ? 'Last time my books were correct. Do am again.' : 'You sorted my books last time. Same again?' }) };
	}, o.regular || o.client ? {} : { useRegular: false });
}
const replies: CardDef[] = [
	talk('acc.reply.small', 'Make it look small', 'client', (c, r) => ({
		prompt: r === 'ng' ? `${c.p.name}: 'Just make the profit look small for tax, abeg.'` : `${c.p.name}: 'Can we make the profit look a bit smaller for tax?'`,
		options: [
			["I'll claim every legal relief. I won't hide profit.", 3, `${c.She} sighs. The reliefs save more than ${c.she} expected.`],
			['Okay, small small.', 0, 'That is fraud, and your name is on it. No.'],
			['That one is jail.', 1, `${c.She} laughs nervously. True, though.`],
			['Let me see what allowances apply.', 2, 'Good. Legal savings found.']
		]
	}), { client: true }),
	talk('acc.reply.bag', 'A bag of receipts', 'client', (c, r) => ({
		prompt: r === 'ng' ? `${c.p.name} drops a Ghana-Must-Go bag on your desk: 'Na all my receipts for 2025 be this.'` : `${c.p.name} drops a carrier bag on your desk: 'All my receipts for the year. Sorry.'`,
		options: [
			["Thank you. I'll sort them by month and call with questions.", 3, `${c.She} is relieved. You find a refund in there.`],
			['Next year, use a folder.', 2, `Fair. ${c.She} buys a folder.`],
			['Haba!', 1, `${c.She} looks wounded. The receipts look worse.`],
			['Burn them.', 0, 'You will need them for the audit.']
		]
	}), { client: true }),
	talk('acc.reply.missing', 'The missing book', 'Oga', (c) => ({
		prompt: `Your manager, ${c.p.name}: 'The auditors want the petty cash book Friday. Can we say it is missing?'`,
		options: [
			["No. Let's get it up to date by Thursday. I'll help.", 3, 'Done by Thursday. The audit is boring. Perfect.'],
			['Yes, it is missing.', 0, 'The auditors find it in the drawer.'],
			["I didn't hear that.", 1, 'Neither did the auditors, yet.'],
			['Ask the auditors for one more week.', 2, 'They give you three days.']
		]
	})),
	talk('acc.reply.end', 'End of play', 'Oga', (c, r) => ({
		prompt: r === 'london' ? `${c.p.name}: 'Can you send me the reconciliations by end of play?'` : r === 'toronto' ? `${c.p.name}: 'Sorry, could I get the reconciliations by end of day, eh?'` : r === 'houston' ? `${c.p.name}: 'Y'all, the audit's Monday. Reconciliations by end of day?'` : `${c.p.name}: 'I need the bank reconciliations before close of work.'`,
		options: [
			["Two done. The third needs a statement; chasing it now.", 3, "'Perfect, thanks for the heads-up.'"],
			['Yes, all done.', 1, 'Two were done. Monday was awkward.'],
			['Which reconciliations?', 0, 'A long pause. The month-end ones.'],
			["I'll try.", 2, "'Let me know if anything's stuck.'"]
		]
	})),
	talk('acc.reply.lend', 'Borrow from the account', 'relative', (c, r) => ({
		prompt: r === 'ng' ? `Your cousin ${c.p.name}: 'You be accountant. Lend me small from the company account, I go return am.'` : `Your cousin ${c.p.name} calls: 'You do the company accounts, right? Could you lend me a bit from there?'`,
		options: [
			["No, that's company money. I'll help you budget.", 3, `${c.She} grumbles, then asks about the budget.`],
			['Just this once.', 0, 'There is no just this once with company money.'],
			['Ask my boss.', 1, `${c.She} will not ask your boss.`],
			['I can lend you from my own pocket, a little.', 2, 'Kind, and clean.']
		]
	})),
	talk('acc.reply.salary', 'Salary never enter', 'colleague', (c, r) => ({
		prompt: r === 'ng' ? `${c.p.name} from the front desk: 'My salary never enter. Na you?'` : `${c.p.name} from reception: 'My pay hasn't come in. Is that you?'`,
		options: [
			["Let me check the payroll run and tell you by noon.", 3, 'An account number with two digits swapped. Fixed by noon.'],
			['Not me.', 1, 'True. Not helpful.'],
			['Be patient, it will come.', 0, 'It does not come. Two digits of the account were swapped.'],
			["I'll ask the bank.", 2, 'They say it is your file. You check. It is.']
		]
	})),
	talk('acc.reply.cash', 'Cash only', 'client', (c, r) => ({
		prompt: r === 'ng' ? `${c.p.name}: 'All my sales na cash. No receipts. Write any number.'` : `${c.p.name}: 'My side business is all cash. Just put any number?'`,
		options: [
			["Let's rebuild it from bank and stock, then keep a book.", 3, 'It takes a week. It is real.'],
			['Any number it is.', 0, 'Any number becomes a very specific problem later.'],
			['Then I cannot help you.', 1, 'Honest, but now nobody helps.'],
			['Start keeping receipts today.', 2, 'Good advice. The past is still a mess.']
		]
	}), { client: true }),
	talk('acc.reply.taxseason', 'Tax season', 'Oga', (c) => ({
		prompt: `${c.p.name}: 'Tax season, eh. Sorry. Can you take three more clients this week?'`,
		options: [
			['Two, yes. Three would hurt the quality.', 3, "'Fair. Two it is. Thanks, eh.'"],
			['Three, sure.', 1, 'Three, late, with mistakes.'],
			['No.', 0, "'Sorry, okay.' Very Canadian. Very cold."],
			['One more, maybe.', 2, "'Okay, one. Thanks.'"]
		]
	}), { cities: ['toronto'] }),
	talk('acc.reply.sam', 'Audited accounts', 'client', () => ({
		prompt: "Sam: 'We are pre-revenue, but the investors want audited accounts by Friday. Can you do magic?'",
		options: [
			["No magic. Clean accounts, yes; an audit takes weeks.", 3, "'Okay. Weeks. I'll tell them weeks.'"],
			['Magic, yes.', 0, 'There is no audit by Friday. There never was.'],
			['Pre-revenue means no accounts.', 1, "'It means small accounts!'"],
			['I can start today.', 2, "'Start! Thank you!'"]
		]
	}), { regular: 'sam', cities: ['abuja'] }),
	talk('acc.reply.tamuno', 'Two weeks on', 'client', () => ({
		prompt: "Engr. Tamuno: 'Two weeks on, two weeks off. I have no time. Do my personal tax return?'",
		options: [
			["Yes. Send your pay slips and I'll list what else I need.", 3, "'Correct. Engineer to accountant, I like this.'"],
			["I'll guess your income.", 0, 'He does not want your guess on a tax return.'],
			['Do it on your off weeks.', 1, "'My off weeks are for sleeping.'"],
			['After this month-end, yes.', 2, "'No wahala. After.'"]
		]
	}), { regular: 'engrT', cities: ['ph'] }),
	talk('acc.reply.dami', 'Budget for the sprint', 'colleague', () => ({
		prompt: "Dami: 'Sprint planning is at nine. The sprint is me. Is there budget for one more contractor?'",
		options: [
			["Room for one, for three months. Sending numbers.", 3, "'Legend. Cheers.'"],
			['There is always budget.', 0, 'There is not always budget.'],
			['Ask finance.', 1, "'You are finance.'"],
			["Let me check and tell you by noon.", 2, "'Ta.'"]
		]
	}), { regular: 'dami', cities: ['london'] }),
	talk('acc.reply.seun', 'Is it tax-free?', 'client', () => ({
		prompt: "Seun: 'If I put money in the registered plan, is it tax-free, abeg? Express Entry wants proof of funds too.'",
		options: [
["Let's check your account's rules together. Keep statements.", 3, "'Correct. Statements, statements. Thank you.'"],
			['Everything is tax-free in Canada.', 0, 'It is not.'],
			['Ask your bank.', 1, "'The bank said ask an accountant.'"],
			['Some of it. Send me the details.', 2, "'Sending, eh.'"]
		]
	}), { regular: 'seun', cities: ['toronto'] }),
	talk('acc.reply.titi', 'The owambe receipts', 'client', () => ({
		prompt: "Titi: 'Can I put my birthday owambe on my business expenses? I did network there.'",
		options: [
			["A party isn't a business cost. Real client meals might be.", 3, "'Hmm. Okay. Not the aso-ebi then.'"],
			['Yes, network is business.', 0, 'That is how audits start.'],
			['Put the cake on it.', 1, "'Just the cake?' Still no."],
			['Show me what was business and what was party.', 2, "'All of it was both.'"]
		]
	}), { regular: 'titi', cities: ['houston'] })
];

// ================================================================ change (L3+): counting the petty cash

const CHANGE_REACT = (c: Ctx): React4 => [
	'It does not match the book. Count it again.',
	`Over by the smallest coin. ${c.ng ? 'Small dash.' : 'Generous.'}`,
	'Correct, but that is a lot of small change.',
	'It matches the book to the last coin.'
];
/** amounts are rounded so the cash takes at most a dozen notes and coins: ₦50 steps at home, 5p / 5¢ abroad */
const UNIT: Record<Currency, number> = { NGN: 5000, GBP: 5, CAD: 5, USD: 5 };
/** an amount in minor units, a multiple of the currency's step, in [lo, hi] major units */
const money = (c: Ctx, label: string, lo: number, hi: number) => {
	const step = UNIT[c.d.cur];
	const lo100 = lo * 100, hi100 = hi * 100;
	return Math.max(step, Math.round((lo100 + Math.floor(c.r(label) * (hi100 - lo100))) / step) * step);
};
const fmt = (c: Ctx, minor: number) => c.m(minor / 100);
/** a petty-cash sum: ₦1,000 to ₦5,000 at home, 8 to 40 abroad */
const range = (c: Ctx): [number, number] => (c.ng ? [1000, 5000] : [8, 40]);
const changes: CardDef[] = [
	change(F({ id: 'acc.change.handover', minLevel: 3 }), (c) => {
		const [lo, hi] = range(c);
		const x = money(c, 'x', lo, hi);
		return { title: 'Hand over the float', who: whoOf(c, 'colleague'), prompt: `${c.p.name} takes over petty cash. The book says ${fmt(c, x)} should be in the box. Count it out to ${c.him}.`, total: x, react: CHANGE_REACT(c) };
	}, { useRegular: false }),
	change(F({ id: 'acc.change.advance', minLevel: 3 }), (c) => {
		const [lo, hi] = range(c);
		const adv = money(c, 'a', hi / 2, hi);
		const spent = money(c, 's', lo / 2, hi / 2 - 1);
		return { title: 'Return the advance', who: whoOf(c, 'colleague'), prompt: `${c.p.name} had a ${fmt(c, adv)} travel advance and has receipts for ${fmt(c, spent)}. Count the balance ${c.she} hands back into the box.`, total: adv - spent, react: CHANGE_REACT(c) };
	}, { useRegular: false }),
	change(F({ id: 'acc.change.refund', minLevel: 3 }), (c) => {
		const [lo, hi] = range(c);
		const x = money(c, 'x', lo, hi);
		return { title: 'Pay a claim', who: whoOf(c, 'colleague'), prompt: `${c.p.name}'s receipts for the client visit total ${fmt(c, x)}. Pay ${c.him} from petty cash.`, total: x, react: CHANGE_REACT(c) };
	}, { useRegular: false }),
	change(F({ id: 'acc.change.topup', minLevel: 3 }), (c) => {
		const [lo, hi] = range(c);
		const target = c.ng ? 5000 * 100 : 50 * 100;
		const have = money(c, 'h', lo / 3, hi / 3);
		return { title: 'Top up the float', who: BOOK(), prompt: `The float should be ${fmt(c, target)}. There is ${fmt(c, have)} in the box. Count in the top-up.`, total: target - have, react: CHANGE_REACT(c) };
	}, { useRegular: false }),
	change(F({ id: 'acc.change.fee', minLevel: 3 }), (c) => {
		const fee = c.ng ? c.int('f', 12, 45) * 10000 : money(c, 'f', 6, 18);
		const note = c.ng ? 500000 : 2000;
		const paid = c.ng ? 'five ₦1,000 notes' : `a ${fmt(c, note)} note`;
		return { title: 'A filing fee', who: whoOf(c, 'client'), prompt: `${c.p.name} pays the ${fmt(c, fee)} filing fee in cash with ${paid}. Give the change.`, total: note - fee, react: CHANGE_REACT(c), recall: recall(c) };
	}),
	change(F({ id: 'acc.change.split', minLevel: 3 }), (c) => {
		const share = c.ng ? c.int('s', 15, 50) * 10000 : money(c, 's', 5, 25);
		return { title: 'Split the refund', who: whoOf(c, 'colleague'), prompt: `The caterer refunds ${fmt(c, share * 3)} for a cancelled lunch, shared by three teams. Count out one team's share.`, total: share, react: CHANGE_REACT(c) };
	}, { useRegular: false })
];

// ================================================================ more (variety)

const moreReplies: CardDef[] = [
	talk('acc.reply.round', 'Round it up', 'client', (c) => ({
		prompt: `${c.p.name}: 'Just round everything to the nearest thousand. Who will check?'`,
		options: [
			["Exact figures, please. Rounding hides mistakes.", 3, `${c.She} sighs. The exact figures find a refund.`],
			['Okay, rounded.', 0, 'The auditors check. Of course they do.'],
			['Only the small ones.', 1, 'Still rounded. Still a problem.'],
			['Let me see what the receipts say.', 2, 'Fair start.']
		]
	}), { client: true }),
	talk('acc.reply.friday', 'Friday at five', 'Oga', (c) => ({
		prompt: `${c.p.name}, the partner, at 4:55 on Friday: 'The client wants the accounts on Monday morning.'`,
		options: [
			["I'll draft it tonight; can someone review it Monday at 8?", 3, "'Yes. Thank you.' A plan, not a panic."],
			['Impossible.', 1, "'Make it possible.'"],
			["I'll work all weekend.", 2, 'Done. You are a ghost on Monday.'],
			['Tell the client no.', 0, 'The client is the client.']
		]
	}))
];

export default [...spots, ...sorts, ...replies, ...changes, ...moreReplies] satisfies CardDef[];
