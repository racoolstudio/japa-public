/**
 * The civil servant at the Federal Secretariat, Abuja (WORK-SPEC §3.3 row 21; §3.4; owner W). Kinds: first, sort, spot,
 * reply (first picks two from L4). Ships with tasks off (O7). The reward is the department's duty allowance. Satire of
 * the waiting, never of a faith or a people; every bribe option grades 0 and fails; no ministry or agency is named.
 */
import { choice, fam, first, nobody, sort, spot, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('civil');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const DESK = () => nobody('Your desk', '📁', 'visitor');

// ================================================================ first (pick two from L4)

const FIRST_REACT: React4 = ['The Director asks why that file jumped the queue.', 'The second one was right.', 'Right first. The second was close.', 'Fair and in order. The Director nods.'];
const firsts: CardDef[] = [
	first(F({ id: 'civil.first.minutes' }), () => ({ title: 'Which file first?', who: DESK(), prompt: 'Files on your desk. Which do you treat first?', people: [
		["Minuted 'Treat urgently' by the Director", 1],
		["Minuted 'Treat', no name, waiting since March", 2],
		["'Kindly treat', from a friend in another office", 0],
		['A file with a ₦1,000 note clipped inside', 0, 'The note goes back to its owner. The file waits its turn.']
	], react: FIRST_REACT })),
	first(F({ id: 'civil.first.pension' }), () => ({ title: 'Which file first?', who: DESK(), prompt: 'Which file first?', people: [
		["A retired nurse's gratuity, waiting two years", 1],
		["A memo the Minister needs by four o'clock", 2],
		['A request for new office chairs', 0],
		["A colleague's leave form for next year", 0]
	], react: FIRST_REACT })),
	first(F({ id: 'civil.first.visitors' }), () => ({ title: 'Who first?', who: DESK(), prompt: 'Visitors at your desk. Who first?', people: [
		['An old man who travelled from Kogi, first in the queue', 1],
		['A woman whose file you promised for today', 2],
		["A man who says 'I'm from the Honourable's office'", 0],
		['A man selling recharge cards', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'civil.first.leak' }), () => ({ title: 'What first?', who: DESK(), prompt: 'Rain is coming through the ceiling. What first?', people: [
		['Move the files away from the leak', 1],
		['Report it to maintenance', 2],
		['Finish your tea', 0],
		['Take a photo for your status', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'civil.first.budget' }), () => ({ title: 'Which first?', who: DESK(), prompt: 'Budget week. Which first?', people: [
		['Salaries for staff unpaid since last month', 1],
		['The audit query due on Friday', 2],
		['A new car for the Director', 0],
		['A retreat at a resort for the committee', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'civil.first.letters' }), () => ({ title: 'Which letter first?', who: DESK(), prompt: 'Letters in your tray. Which first?', people: [
		['A court order with a deadline tomorrow', 1],
		["A citizen's complaint, waiting six weeks", 2],
		['An invitation to a launch', 0],
		['A newsletter from another office', 0]
	], react: FIRST_REACT }))
];

// ================================================================ sort (3 items and 2 places at L1-2; 4 and 3 at L3-4; 5 and 3 at L5)

const SORT_REACT: React4 = ['Files everywhere. They will be lost for years.', 'Two in the other tray. Moved by lunch.', 'One in the other tray, quickly moved.', 'Every file in its place. The registry is amazed.'];
const filing = (id: string, title: string, prompt: string, places: [string, string, string], items: [string, number][]): CardDef =>
	sort(F({ id }), (c) => {
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		const p = c.d.lvl <= 2 ? 2 : 3;
		const use = items.filter((x) => x[1] < p);
		const firsts = Array.from({ length: p }, (_, k) => use.find((x) => x[1] === k)!);
		return { title, who: DESK(), prompt, places: places.slice(0, p), items: [...firsts, ...use.filter((x) => !firsts.includes(x))].slice(0, n), react: SORT_REACT };
	}, { useRegular: false });
const sorts: CardDef[] = [
	filing('civil.sort.depts', 'Send the files', 'New files. Which department?', ['Admin', 'Finance', 'Legal'], [['A leave request', 0], ['A payment voucher', 1], ['A contract dispute', 2], ['A transfer request', 0], ['A budget query', 1], ['A court letter', 2]]),
	filing('civil.sort.trays', 'Your trays', 'Sort your desk into trays.', ['Act today', 'This week', 'File away'], [['A memo due at four', 0], ['A report due Friday', 1], ['Last year\'s circular', 2], ['A visitor waiting outside', 0], ['A meeting next Tuesday', 1], ['A signed, closed file', 2]]),
	filing('civil.sort.minutes', 'Read the minutes', 'Minutes on files. Where does each go?', ['To the Director', 'Back to the officer', 'To the registry'], [["'Seen. For your approval, sir.'", 0], ["'Please correct the figures.'", 1], ["'Treated. File away.'", 2], ["'Kindly approve.'", 0], ["'Attach the receipts.'", 1], ["'Closed.'", 2]]),
	filing('civil.sort.post', 'The post', "This morning's post. Where does each go?", ['Your desk', 'Another office', 'The registry'], [['A letter addressed to you', 0], ['A letter for the Finance office', 1], ['Old files coming back', 2], ['A memo with your name on it', 0], ['A parcel for the Director', 1], ['A box of closed files', 2]]),
	filing('civil.sort.leave', 'Leave forms', 'Leave forms on your desk. What do you do with each?', ['Approve', 'Ask for more', 'Refuse kindly'], [['Annual leave, dates clear', 0], ['Sick leave, no doctor\'s note', 1], ['Leave during the audit week', 2], ['Maternity leave, all papers in', 0], ['Study leave, no admission letter', 1], ['Three months to "rest"', 2]]),
	filing('civil.sort.complaints', 'Complaints', 'Complaints from the public. Where does each go?', ['Answer today', 'Investigate', 'Pass to the right office'], [['A simple question about a form', 0], ['A claim that a fee was charged twice', 1], ['A question about a road (another ministry)', 2], ['When does the office open?', 0], ['A missing file report', 1], ['A water bill complaint', 2]])
];

// ================================================================ spot

const SPOT_REACT: React4 = ['That one was fine. The problem went to the Director.', 'Found on a second look.', 'Good eye.', 'Caught. The audit will never know.'];
const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const check = (id: string, title: string, prompt: string, ok: string[], bad: (l: number) => string, why: string): CardDef =>
	spot(F({ id }), (c) => {
		const s = place(c, ok.slice(0, rowsFor(c) - 1), bad(c.d.lvl));
		return { title, who: DESK(), prompt, ...s, keep: true, react: SPOT_REACT, why };
	}, { useRegular: false });
const spots: CardDef[] = [
	check('civil.spot.ref', 'Reference numbers', 'Memos this week use ADM/2026/0xx. Which reference is wrong?', ['ADM/2026/014', 'ADM/2026/015', 'ADM/2026/016', 'ADM/2026/017', 'ADM/2026/018'], (l) => (l <= 2 ? 'ADM/1996/019' : l <= 4 ? 'FIN/2026/019' : 'ADM/2026/19'), 'Fixed before it confused the registry for a decade.'),
	check('civil.spot.signed', 'Signatures', 'Payment vouchers. Which one stops?', ['Signed by the officer and the Director', 'Signed by the officer and the Director', 'Signed, stamped, dated', 'Signed, stamped, dated', 'Signed by both, receipts attached'].map((x, k) => `Voucher ${k + 1}: ${x}`), (l) => (l <= 2 ? 'Voucher 6: not signed at all' : l <= 4 ? 'Voucher 6: signed by the officer only' : 'Voucher 6: signed by a Director who retired'), 'Stopped. Sent back for a proper signature.'),
	check('civil.spot.staff', 'The staff list', 'The staff list for the new year. Which entry do you query?', ['Grade 8 · joined 2015', 'Grade 9 · joined 2012', 'Grade 10 · joined 2010', 'Grade 7 · joined 2019', 'Grade 12 · joined 2004'], (l) => (l <= 2 ? 'Grade 8 · joined 2031' : l <= 4 ? 'Grade 8 · nobody has met this person' : 'Grade 8 · same bank account as another'), 'A ghost worker. Queried and removed.'),
	check('civil.spot.memo', 'The memo', 'A memo to the Minister. Which line is wrong?', ['To: The Honourable Minister', 'From: The Director', 'Date: 13 October 2026', 'Subject: Office repairs', 'Ref: ADM/2026/014'], (l) => (l <= 2 ? 'Date: 13 October 1926' : l <= 4 ? 'Subject: Office repairs (attached: nothing)' : 'From: The Director (on leave this month)'), 'Corrected before it went up.'),
	check('civil.spot.form', 'A citizen\'s form', 'A citizen\'s application. Which line needs a correction?', ['Name: complete', 'Address: complete', 'Phone: eleven digits', 'Photo: attached', 'Signature: present'], (l) => (l <= 2 ? 'Phone: four digits' : l <= 4 ? 'Date of birth: 2030' : 'Signature: not the same name'), 'You help them correct it on the spot.'),
	check('civil.spot.budget', 'The budget', 'A ten-person office budget. Which line needs a query?', ['Stationery: ₦480,000', 'Diesel: ₦1,200,000', 'Cleaning: ₦300,000', 'Internet: ₦400,000', 'Repairs: ₦600,000'], (l) => (l <= 2 ? 'Stationery (again): ₦4,800,000' : l <= 4 ? 'Refreshment for meetings: ₦9,000,000' : 'Consultancy, no name: ₦2,000,000'), 'Queried. The answer was very creative.')
];

// ================================================================ reply

const REACT = R4('That will come up at the next meeting. Not kindly.', 'It will do.', 'Good.', 'Helpful and correct. The Director nods.');
const talk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }, regular?: string): CardDef =>
	choice(F({ id, kind: 'reply', ...(regular ? { regular } : {}) }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, regular ? 'visitor' : 'visitor'), prompt: b.prompt, options: upto(c, b.options), react: REACT };
	}, regular ? {} : { useRegular: false });
const replies: CardDef[] = [
	talk('civil.reply.file', 'My file', (c) => ({
		prompt: `${c.p.name}: 'I came about my file. Third time this month.'`,
		options: [
			["Let me check the register and tell you exactly where it is.", 3, 'It is on the Director\'s desk. Now they know.'],
			['Oga is not on seat. Come back Monday.', 1, 'The oldest line in the building.'],
			['Files take time.', 2, 'True. Not helpful.'],
			['Which file?', 0, 'They have told you three times.']
		]
	})),
	talk('civil.reply.speed', 'Speed it up', (c) => ({
		prompt: `${c.p.name}, quietly: 'I can do something small for you, if you push my file.'`,
		options: [
			['No, thank you. Files move in order. I will check yours.', 3, 'Their file moves in its turn. It was nearly there anyway.'],
			['How small?', 0, 'Not small enough to be legal. No.', 'bribe'],
			['Put it in the file.', 0, 'The note goes back, and gets reported. The file waits.', 'bribe'],
			["I didn't hear that.", 2, 'Firm, in a way.']
		]
	})),
	talk('civil.reply.today', 'Today, today', () => ({
		prompt: "The Director's PA: 'Oga wants the memo today. Not tomorrow. Today.'",
		options: [
			["It will be on his desk by four, with the figures checked.", 3, 'On his desk at 3:50. Correct.'],
			['Today is almost over.', 1, 'True. Not the answer.'],
			['Tell Oga to wait.', 0, 'Oga does not wait.'],
			["I'll try.", 2, "'Try harder.'"]
		]
	})),
	talk('civil.reply.arrears', 'The arrears', (c) => ({
		prompt: `${c.p.name}, a colleague: 'Have they paid the arrears? You people in Admin know everything.'`,
		options: [
			["Not yet. I'll share the circular as soon as it comes.", 3, 'Honest, and the colleague is grateful.'],
			['Next week, surely.', 0, 'It was not next week.'],
			['Ask Finance.', 2, 'Fair.'],
			['Arrears? Which arrears?', 1, 'A tired laugh.']
		]
	})),
	talk('civil.reply.jumuah', "Jumu'ah", (c) => ({
		prompt: `${c.p.name}: 'It's almost time for Jumu'ah. Can you hold my visitors for an hour?'`,
		options: [
			["Of course, go. I'll look after the desk.", 3, 'Back in an hour, grateful. You are covered next time too.'],
			['Only if you bring me suya.', 1, 'A joke. Fine.'],
			["I'm busy too.", 0, 'Unkind. They go anyway.'],
			['Sure, leave me the list.', 2, 'Good.']
		]
	})),
	talk('civil.reply.honourable', "The Honourable's office", () => ({
		prompt: "The Honourable: 'I'm from the National Assembly. My file must move today.'",
		options: [
			["Welcome, sir. Let me check where it is in the queue.", 3, "'Hmm. Thank you.' The queue holds, politely."],
			['Yes sir! Today, sir!', 0, 'Twenty files jump the queue behind him.'],
			['Everybody\'s file must move today.', 1, 'True. Risky.'],
			["I'll tell the Director you came.", 2, 'Fine.']
		]
	}), 'honourable')
];

export default [...firsts, ...sorts, ...spots, ...replies] satisfies CardDef[];
