/**
 * Tech (WORK-SPEC §3.3 rows 17, 27, 37, 44, 53, 62; §3.4; owner W). Jobs: techbro (Yaba hub), abjTech (Ventures Park),
 * phTech (PH hub), London (PEPPERMOTH LABS), Toronto (WRENFIELD TOWER), Houston (Downtown). Kinds: spot, reply, fix;
 * steps from L3. The reward is the firm's spot bonus. Code is short TypeScript-ish lines, at most 60 characters, one bug
 * a card; no product, cloud or company is named.
 */
import { choice, fam, nobody, recall, spot, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('tech');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
type Region = 'ng' | 'london' | 'toronto' | 'houston';
const region = (c: Ctx): Region => (c.ng ? 'ng' : (c.d.city as Region));
/** the money unit the code stores: kobo, pence, cents */
const minor = (c: Ctx) => ({ NGN: 'kobo', GBP: 'pence', CAD: 'cents', USD: 'cents' })[c.d.cur];

// ================================================================ spot: one bug in the code (4 rows at L1-2, 5 at L3-4, 6 at L5)

const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
const SPOT_REACT: React4 = ['That line is fine. The bug is still in there, laughing.', 'Found it on the second look.', 'Good catch.', 'Caught it before it shipped. Your lead reacts with a 🔥.'];
/** a code card: `lines` are the correct ones in order; the bug replaces the line at `at` (kept in order: code reads top down) */
function code(id: string, title: string, prompt: (c: Ctx) => string, lines: (c: Ctx) => string[], bug: (c: Ctx) => { at: number; line: string; why: string }): CardDef {
	return spot(F({ id }), (c) => {
		const all = lines(c);
		const n = rowsFor(c);
		const b = bug(c);
		// keep the bug's neighbourhood: a window of n lines that contains `at`
		const start = Math.max(0, Math.min(b.at - c.int('win', 0, n - 1), all.length - n));
		const win = all.slice(start, start + n);
		const odd = b.at - start;
		win[odd] = b.line;
		return { title, who: nobody('The code review', '💻', 'Oga'), prompt: prompt(c), rows: win, odd, mono: true, react: SPOT_REACT, why: b.why };
	}, { useRegular: false });
}

const spots: CardDef[] = [
	code('tech.spot.assign', 'Find the bug', () => 'Checkout lets people pay with an empty wallet. Which line is the bug?', () => [
		'function pay(user, total) {',
		'  if (!user) return false;',
		'  if (user.balance >= total) {',
		'    user.balance -= total;',
		'    return true;',
		'  }',
		'  return false;',
		'}'
	], (c) => ({ at: 2, line: c.d.lvl >= 5 ? '  if (user.balance >= total || total) {' : '  if (user.balance = total) {', why: c.d.lvl >= 5 ? '`|| total` lets any non-zero total through.' : 'One `=` assigns. Everybody is rich now.' })),
	code('tech.spot.loop', 'Find the bug', () => 'The last item of every order is charged twice. Which line?', () => [
		'let sum = 0;',
		'const items = order.items;',
		'for (let i = 0; i < items.length; i++) {',
		'  sum += items[i].price;',
		'}',
		'order.total = sum;',
		'return order;'
	], (c) => ({ at: 2, line: c.d.lvl >= 5 ? 'for (let i = 0; i < items.length + 1; i++) {' : 'for (let i = 0; i <= items.length; i++) {', why: 'One step too far. Off by one, the oldest bug in the book.' })),
	code('tech.spot.money', 'Find the bug', (c) => `Money is stored in ${minor(c)} (100 to one). Customers are charged a tenth of the price. Which line?`, (c) => [
		`// prices in ${minor(c)}`,
		'const qty = Number(form.qty);',
		'const unit = Number(form.price);',
		'const amount = Math.round(unit * 100);',
		'const total = amount * qty;',
		'charge(user, total);'
	], (c) => ({ at: 3, line: c.d.lvl >= 5 ? 'const amount = Math.round(unit * 100) / 10;' : 'const amount = Math.round(unit * 10);', why: 'Divided by ten. Accounting has noticed.' })),
	code('tech.spot.secret', 'Spot the leak', () => 'This file is about to go into the public repo. Which line must never be committed?', (c) => [
		"import { db } from './db';",
		"const PORT = process.env.PORT;",
		"const DB_URL = process.env.DB_URL;",
		"const PASSWORD = process.env.DB_PASS;",
		'db.connect(DB_URL, PASSWORD);',
		`app.listen(PORT);`,
		`// ${c.ng ? 'Abeg no touch' : 'Do not touch'}`
	], () => ({ at: 3, line: 'const PASSWORD = "Tunde1234";', why: 'A real password in the code. It goes in the environment, never the repo.' })),
	code('tech.spot.month', 'Find the bug', () => 'Every invoice is dated one month early. Which line is the bug?', () => [
		'const d = new Date(invoice.at);',
		'const day = d.getDate();',
		'const month = d.getMonth() + 1;',
		'const year = d.getFullYear();',
		'invoice.label = `${day}/${month}/${year}`;',
		'return invoice;'
	], (c) => ({ at: 2, line: c.d.lvl >= 5 ? 'const month = d.getMonth(); // 1 to 12' : 'const month = d.getMonth() - 1;', why: 'Months count from zero in JavaScript. Calendars do not.' })),
	code('tech.spot.sql', 'Spot the hole', () => 'Security review: which line lets anyone read any account?', () => [
		'const id = Number(req.params.id);',
		'if (!Number.isInteger(id)) return bad();',
		"const q = 'SELECT * FROM acct WHERE id = ?';",
		'const row = await db.get(q, [id]);',
		'if (row.owner !== req.user.id) return deny();',
		'return send(row);'
	], (c) => ({ at: c.d.lvl >= 5 ? 4 : 2, line: c.d.lvl >= 5 ? '// TODO: check the owner later' : "const q = 'SELECT * FROM acct WHERE id = ' + id;", why: c.d.lvl >= 5 ? 'No owner check. Anyone can read anyone.' : 'Text glued into SQL. Use the placeholder.' })),
	code('tech.spot.await', 'Find the bug', () => 'The welcome screen says "Hello, undefined". Which line?', () => [
		'async function welcome(id) {',
		'  const user = await users.find(id);',
		'  if (!user) return guest();',
		'  const name = user.firstName;',
		'  return `Hello, ${name}`;',
		'}'
	], () => ({ at: 1, line: '  const user = users.find(id);', why: 'No await: the user is still a promise when you read the name.' }))
];

// ================================================================ reply (3 at L1-2, 4 from L3)

const TECH_REACT = R4('Awkward silence on the call.', 'It will do.', 'Good answer.', 'Clear and honest. Your lead nods.');
function talk(id: string, title: string, role: string, body: (c: Ctx, r: Region) => { prompt: string; options: Opt[] }, o: { cities?: CardDef['cities']; regular?: string; react?: React4 } = {}): CardDef {
	return choice(F({ id, kind: 'reply', ...(o.cities ? { cities: o.cities } : {}), ...(o.regular ? { regular: o.regular } : {}) }), (c) => {
		const b = body(c, region(c));
		return { title, who: whoOf(c, role), prompt: b.prompt, options: upto(c, b.options), react: o.react ?? TECH_REACT, recall: recall(c) };
	}, o.regular ? {} : { useRegular: false });
}
const replies: CardDef[] = [
	talk('tech.reply.done', 'Is it done?', 'colleague', (c) => ({
		prompt: `${c.p.name}, the product manager, at standup: 'Is it done?'`,
		options: [
			["It's in review. Demo after lunch.", 3, "'Perfect.' The standup moves on."],
			['It works on my machine.', 1, "'Then we'll ship your machine.'"],
			["Define 'done'.", 0, 'A twenty-minute discussion about the word done.'],
			['Almost. One more bug.', 2, "'How many is one?'"]
		]
	})),
	talk('tech.reply.pop', 'Make it pop', 'client', (c) => ({
		prompt: `${c.p.name}, the client: 'I like it, but can you make it pop more?'`,
		options: [
			['Can you show me a design you like? Then I know.', 3, "They send three examples. Now you know."],
			['Make the logo bigger.', 1, "'Bigger. Yes. Also smaller.'"],
			['Pop is not a requirement.', 0, 'It is now.'],
			['More colour, then.', 2, "'Ooh. Not that much.'"]
		]
	})),
	talk('tech.reply.friday', 'Who pushed on Friday?', 'colleague', (c) => ({
		prompt: `${c.p.name}: 'Who pushed to main on Friday evening?' It was you.`,
		options: [
			["Me. I'm rolling it back and writing it up.", 3, 'Honest, fast and fixed. Respect.'],
			['Must be the intern.', 0, 'The intern was on leave. The log says you.'],
			['It works on my machine.', 1, 'Your machine is not production.'],
			['Me, sorry. Fixing it now.', 2, "'Okay. Thanks.'"]
		]
	})),
	talk('tech.reply.scope', 'One more thing', 'Oga', (c, r) => ({
		prompt: `${c.p.name}, your manager: '${r === 'london' ? 'Quick one: could you also pick up' : 'Can you also take'} the payments bug?' You're already on two tasks.`,
		options: [
			['Happy to. Which of my two should wait?', 3, "'Good question. Drop the export.'"],
			['Sure, all three by Friday.', 1, 'Friday came. One of three arrived.'],
			['No.', 0, 'A very quiet meeting.'],
			["I'll try.", 2, "'Shout if it's too much.'"]
		]
	})),
	talk('tech.reply.mute', 'You were on mute', 'colleague', (c, r) => ({
		prompt: r === 'toronto' ? `${c.p.name}: 'Sorry, sorry, you're on mute. Can you repeat that? Sorry.'` : `${c.p.name}: 'You're on mute.' You have been talking for two minutes.`,
		options: [
			['Sorry! Short version: the fix is in review.', 3, 'Two minutes became ten seconds. Everyone is grateful.'],
			['Repeat all two minutes, word for word.', 1, 'It was less interesting the second time.'],
			['Can everyone hear me now? Hello? Hello?', 2, 'Yes. Everyone can hear you now.'],
			['Leave the call and rejoin.', 0, 'You rejoin as the meeting ends.']
		]
	})),
	talk('tech.reply.intern', 'The intern', 'colleague', (c) => ({
		prompt: `${c.p.name}, the intern: 'I deleted the test database. Was that bad?'`,
		options: [
			["No panic. Let's restore last night's backup together.", 3, 'Restored in ten minutes. The intern will never forget.'],
			['Yes. Very bad.', 1, 'True. Now there are two problems: the database and the intern.'],
			['What test database?', 0, 'You find out. It was production.'],
			["It's fine, I'll do it.", 2, 'Fixed, but the intern learned nothing.']
		]
	})),
	talk('tech.reply.estimate', 'How long?', 'Oga', (c) => ({
		prompt: `${c.p.name}: 'How long for the new feature? The CEO wants a date.'`,
		options: [
			["About two weeks. I'll confirm after reading the code.", 3, "'Good. Two weeks it is.'"],
			['Two days.', 1, 'It took two weeks. Everyone remembers the two days.'],
			['Never.', 0, "'Okay, thank you, never.'"],
			['It depends.', 2, "'On what?' A fair question."]
		]
	})),
	talk('tech.reply.nepa', 'NEPA took light', 'colleague', (c) => ({
		prompt: `${c.p.name}: 'NEPA has taken light! Who has a power bank? My laptop is at 4 %.'`,
		options: [
			["Mine's at 80 %. Take it. Everybody, save your work.", 3, 'Work saved. The generator coughs on a minute later.'],
			['Na God dey run NEPA.', 1, "'Amen. Now the power bank.'"],
			['Use your phone hotspot.', 2, 'Hotspot is not electricity, but okay.'],
			['Should have bought an inverter.', 0, 'True, and not helpful.']
		]
	}), { cities: ['lagos', 'abuja', 'ph'] }),
	talk('tech.reply.cookout', 'The cookout', 'colleague', (c) => ({
		prompt: `${c.p.name}: 'Y'all coming to the team cookout Saturday? Bring something!'`,
		options: [
			["Count me in. I'm bringing jollof.", 3, "'Oh, we heard about the jollof. YES.'"],
			["What's a cookout?", 2, "'Oh, honey. Come and find out.'"],
			['I only eat Nigerian food.', 1, "'Then bring Nigerian food!'"],
			['No.', 0, 'A long silence on the team chat.']
		]
	}), { cities: ['houston'] }),
	talk('tech.reply.brew', 'Fancy a brew?', 'colleague', (c) => ({
		prompt: `${c.p.name}: 'Fancy a brew? I'm putting the kettle on.'`,
		options: [
			['Yes please, milk no sugar. Cheers!', 3, "'Coming right up.' Office friendship +1."],
			["I don't drink tea.", 1, 'A gasp from the next desk.'],
			['Only if there are biscuits.', 2, "'Obviously there are biscuits.'"],
			['Can we take this offline?', 0, 'It was a cup of tea.']
		]
	}), { cities: ['london'] }),
	talk('tech.reply.kelvin', 'The deck is fire', 'colleague', () => ({
		prompt: "Kelvin, three laptops open: 'My startup is pre-revenue. Pre-product too. But the deck is fire. Look at it?'",
		options: [
			['Sure. What problem does it solve, in one line?', 3, "'Okada for... hmm. Give me a day.'"],
			['Pre-product? So it is a deck.', 1, "'A fire deck.'"],
			['Invest in it, your money is safe.', 0, 'You have no money. Neither does Kelvin.'],
			['After work. Show me the numbers.', 2, "'There are no numbers. That is the beauty.'"]
		]
	}), { regular: 'kelvin', react: R4("'Hmm.'", "'Okay.'", "'Fair.'", "'Correct question.'") }),
	talk('tech.reply.sam', 'Another app', 'colleague', () => ({
		prompt: "Sam at Founders Lawn: 'We are building the app for okada. Again. Will you join as CTO? No salary yet.'",
		options: [
			["I'll help on weekends. Show me who will pay for it.", 3, "'Weekends! A start. Payers: coming soon.'"],
			['As CTO, for equity only.', 1, 'Equity in what, exactly?'],
			['Another one?', 0, "'This one is different.' It is not."],
			['Send me the plan first.', 2, "'Sending.' It is one slide."]
		]
	}), { regular: 'sam' }),
	talk('tech.reply.dami', 'Sprint planning', 'colleague', () => ({
		prompt: "Dami, the product manager: 'Sprint planning at nine. The sprint is me. Can you size these three tickets?'",
		options: [
			['Small, medium, and that last one needs splitting.', 3, "'Split it. Love that. Cheers.'"],
			['All of them are small.', 1, 'None of them were small.'],
			['Can we take this offline?', 0, "'We are offline. It's a coffee.'"],
			["I'll size them after a look at the code.", 2, "'By nine, please.'"]
		]
	}), { regular: 'dami' }),
	talk('tech.reply.seun', 'French and code', 'colleague', () => ({
		prompt: "Seun: 'Express Entry score went up again. Keep studying French, abeg. Can you review my pull request?'",
		options: [
			['Oui! Sending comments in ten minutes.', 3, "'Ha! Merci, my guy.'"],
			['Approve without reading.', 0, 'It had a bug. Now it has your name on it too.'],
			["After lunch, it's a big one.", 2, "'No wahala.'"],
			['Je ne sais pas.', 1, "'That is all the French you know?'"]
		]
	}), { regular: 'seun' }),
	talk('tech.reply.titi', 'The tech one', 'visitor', () => ({
		prompt: "Titi swings by Downtown: 'You're the tech one. My phone won't connect to anything. Fix it?'",
		options: [
			["Try turning it off and on. If not, after work, I'll look.", 3, "'It worked! You're a genius.'"],
			["I'm a software engineer, not a phone shop.", 1, "'Same thing.'"],
			['Buy a new phone.', 0, "'With your money?'"],
			['Give it here, quick look.', 2, 'You fix it. Your code waits.']
		]
	}), { regular: 'titi' })
];

// ================================================================ fix

const FIX_REACT = R4('Now there are two incidents.', 'Harmless, but it is still broken.', 'It works. It cost you.', 'Fixed, properly. Calm on the channel.');
function fixCard(id: string, title: string, prompt: (c: Ctx) => string, options: Opt[], cities?: CardDef['cities']): CardDef {
	return choice(F({ id, kind: 'fix', ...(cities ? { cities } : {}) }), (c) => ({ title, who: nobody('The on-call alert', '🚨', 'Oga'), prompt: prompt(c), options: upto(c, options), react: FIX_REACT }), { useRegular: false });
}
const fixes: CardDef[] = [
	fixCard('tech.fix.nepa', 'The demo is down', () => 'The demo server is down. NEPA took the light four minutes ago. Investors arrive at two.', [
		['Switch to the backup generator and restart', 3, 'Back in five minutes. The investors never knew.'],
		["Roll back last night's change", 1, 'The code was fine. The light was not.'],
		['Blame the intern', 0, 'The intern does not control NEPA.'],
		["Tell the investors it's a feature", 1, "'Offline mode.' They are not convinced."]
	], ['lagos', 'abuja', 'ph']),
	fixCard('tech.fix.disk', 'Disk is full', () => 'Production is down: the server disk is 100 % full of old logs.', [
		['Clear the old logs and set up log rotation', 3, 'Up again, and it will not happen next week.'],
		['Buy a bigger server', 2, 'Works. Costs. The logs will fill that one too.'],
		['Restart it', 1, 'It comes back for ten minutes. Still full.'],
		['Delete the database to make space', 0, 'There is space now. There is nothing else.']
	]),
	fixCard('tech.fix.slow', 'The page is slow', () => 'One page takes nine seconds. It runs 300 database queries, one per item.', [
		['Load all the items in one query', 3, 'Nine seconds to 0.3. Applause in the chat.'],
		['Add more servers', 2, 'Faster, and much more expensive.'],
		['Add a loading spinner', 1, 'It spins beautifully for nine seconds.'],
		['Remove the page', 0, 'It was the checkout page.']
	]),
	fixCard('tech.fix.leak', 'A password leaked', () => 'A database password was pushed to the public repo an hour ago.', [
		['Change the password now, then scrub it from history', 3, 'The old password is useless. Crisis over.'],
		['Scrub it from the history only', 2, 'Gone from view, but it was public for an hour.'],
		['Make the repo private', 1, 'The door is shut. The key is still copied.'],
		['Ignore it, nobody reads our repo', 0, 'Somebody reads every repo.']
	]),
	fixCard('tech.fix.friday', 'Checkout is broken', () => 'The 5 p.m. deploy on Friday broke checkout. Orders have stopped.', [
		['Roll back to the last good version', 3, 'Orders flow again. Fix it properly on Monday.'],
		['Debug it live on production', 2, 'Fixed in an hour. A long hour.'],
		['Hotfix without tests', 1, 'Fixed checkout. Broke login.'],
		['Wait till Monday', 0, 'A weekend of no orders.']
	]),
	fixCard('tech.fix.cert', 'Not secure', () => 'Users see "Not secure": the site certificate expired at midnight.', [
		['Renew it and turn on auto-renew', 3, 'Secure again, and next year too.'],
		['Renew it', 2, 'Fixed. See you next year, same problem.'],
		['Turn the site off until Monday', 1, 'Secure. Empty.'],
		["Tell users to click 'proceed anyway'", 0, 'Never teach users that.']
	]),
	fixCard('tech.fix.memory', 'Crashes on old phones', () => 'The app crashes on old phones with little memory. It loads full-size photos.', [
		['Load smaller images for small screens', 3, 'No more crashes. Faster too.'],
		['Tell users to buy new phones', 0, 'Most of your users have old phones.'],
		['Restart the app when it crashes', 1, 'It crashes, restarts, crashes. A loop.'],
		['Remove the photos', 2, 'No crashes. No photos either.']
	])
];

// ================================================================ steps (L3+: 4 steps at L3-4, 5 at L5)

const STEP_REACT = R4('Out of order. The pipeline is red.', 'The first step was right.', 'One swap. It still shipped.', 'Textbook. Green all the way.');
const flow = (id: string, title: string, prompt: string, list: string[]): CardDef =>
	steps(F({ id, minLevel: 3 }), (c) => {
		const n = c.d.lvl <= 4 ? 4 : 5;
		const s = list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]];
		return { title, who: nobody('Your lead', '🧑🏾‍💻', 'Oga'), prompt, steps: s, react: STEP_REACT };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	flow('tech.steps.ship', 'Ship a change', 'Your change is ready. In what order?', ['Run the tests', 'Open the pull request', 'Get a review', 'Merge it', 'Deploy and watch the logs']),
	flow('tech.steps.bug', 'Fix a bug', 'A user reports a bug. In what order?', ['Reproduce the bug', 'Write a test that fails', 'Fix the code', 'Run all the tests', 'Ship it']),
	flow('tech.steps.incident', 'An outage', 'The site is down at 3 a.m. In what order?', ['Acknowledge the alert', 'Check what changed', 'Roll back the change', 'Tell the users it is fixed', 'Write up what happened']),
	flow('tech.steps.onboard', 'First day', 'Your first day on a new team. In what order?', ['Get your laptop and access', 'Clone the code', 'Install and run it', 'Run the tests', 'Make one small change']),
	flow('tech.steps.release', 'Release day', 'The mobile app release. In what order?', ['Freeze new changes', 'Test the release build', 'Tag the version', 'Publish it', 'Announce it to users']),
	flow('tech.steps.review', 'Review a change', "A colleague's pull request. In what order?", ['Read the description', 'Run it on your machine', 'Read the code', 'Leave your comments', 'Approve or ask for changes'])
];

// ================================================================ more (variety)

const moreReplies: CardDef[] = [
	talk('tech.reply.weekend', 'Weekend work', 'Oga', (c) => ({
		prompt: `${c.p.name}, your manager, on Friday at 6: 'Can you work this weekend? The client moved the deadline.'`,
		options: [
			["I can do Saturday morning. Which part matters most?", 3, "'The login. Thank you.' A fair deal."],
			['Sure, the whole weekend.', 1, 'Monday you are a ghost.'],
			['No.', 0, 'A very long Monday meeting.'],
			["Can we push the deadline instead?", 2, "'Let me ask.' They push it a day."]
		]
	})),
	talk('tech.reply.mentor', 'A junior asks', 'colleague', (c) => ({
		prompt: `${c.p.name}, the new junior: 'I'm stuck. Sorry. I've been stuck for two hours.'`,
		options: [
			["Never wait two hours. Show me, and let's look together.", 3, 'Fixed in ten minutes. A junior who asks next time.'],
			['Search it online.', 1, 'They already did. For two hours.'],
			['Two hours? Ah.', 0, 'Now they will never ask again.'],
			['After my meeting.', 2, 'Fair. An hour later.']
		]
	}))
];
const moreFixes: CardDef[] = [
	fixCard('tech.fix.data', 'Running out of data', () => 'The office internet is down. Your hotspot is on its last 200 MB and you need to deploy.', [
		['Pause updates and deploy from the hotspot, nothing else', 3, 'Deployed with 40 MB to spare.'],
		['Wait for the internet to come back', 2, 'It came back at five.'],
		['Stream music while you wait', 0, 'No data left. No deploy.'],
		['Restart the router again and again', 1, 'The router is not the problem.']
	]),
	fixCard('tech.fix.email', 'A suspicious email', () => "An email 'from the CEO' asks finance to pay a new supplier today.", [
		['Call the CEO on a known number to check', 3, 'It was fake. The money stayed.'],
		['Reply to the email to ask', 1, 'The scammer replies. Of course it is real.'],
		['Pay it, the CEO said so', 0, 'The money is gone.'],
		['Forward it to the security team', 2, 'Good. Slower.']
	])
];

export default [...spots, ...replies, ...fixes, ...stepCards, ...moreReplies, ...moreFixes] satisfies CardDef[];
