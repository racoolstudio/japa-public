/**
 * Door and security (WORK-SPEC §3.3 rows 9, 32, 43, 51, 60; §3.4; owner W). Jobs: bouncer (Club Eko, Lagos),
 * phSecurity (Port Harcourt Mall), london:security (a Canary Wharf lobby), toronto:security (THE QUILLWOOD condo),
 * houston:security (a Midtown club door). Kinds: spot, reply, first (pick two from L4). Ships with tasks off (O7).
 * The reward is the manager's bonus: nobody you let in pays you (§5.2), and the only bribe options grade 0 and fail.
 * Ages: 18 to enter a Lagos club; 21 in Texas. "DJ Tunde" is the game's own NPC.
 */
import { choice, fam, first, nobody, spot, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('door');
type Post = 'club' | 'clubUS' | 'mall' | 'lobby' | 'condo';
const post = (c: Ctx): Post => ({ bouncer: 'club', 'houston:security': 'clubUS', phSecurity: 'mall', 'london:security': 'lobby', 'toronto:security': 'condo' } as Record<string, Post>)[c.d.job] ?? 'club';
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const DOOR = () => nobody('The door', '🚪', 'visitor');
type By<T> = Record<Post, T>;

// ================================================================ spot (4 rows at L1-2, 5 at L3-4, 6 at L5)

const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
const SPOT_REACT: React4 = ['That one was fine. The problem walked in.', 'Found on a second look.', 'Good catch.', 'Caught. The manager nods.'];
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
interface SpotDress { prompt: string; ok: string[]; bad: string; why: string }
const check = (id: string, title: string, by: (c: Ctx) => By<SpotDress>): CardDef =>
	spot(F({ id }), (c) => {
		const x = by(c)[post(c)];
		const s = place(c, x.ok.slice(0, rowsFor(c) - 1), x.bad);
		return { title, who: DOOR(), prompt: x.prompt, ...s, keep: true, react: SPOT_REACT, why: x.why };
	}, { useRegular: false });
const L = (c: Ctx, a: string, b: string, cc: string) => (c.d.lvl <= 2 ? a : c.d.lvl <= 4 ? b : cc);

const spots: CardDef[] = [
	check('door.spot.id', 'Check it', (c) => {
		const ids = (age: number): SpotDress => ({
			prompt: `IDs at the rope. Over ${age}s only, and today is 13 Oct 2026. Which ID do you refuse?`,
			ok: ['Born 4 Mar 1998, valid', 'Born 19 Jul 2001, valid', 'Born 2 Jan 1995, valid', 'Born 30 Nov 1999, valid', 'Born 11 Aug 2000, valid'],
			bad: L(c, 'Born 31 Feb 2003, valid', `Born 1 Jun ${2026 - age + 1}, valid`, 'Born 8 May 1997, expired 2024'),
			why: 'That one does not get in. Politely.'
		});
		return {
			club: ids(18),
			clubUS: ids(21),
			mall: { prompt: "Bag check at the cinema door. What can't go in?", ok: ['A phone charger', 'A Bible', 'Two bottles of water', 'A small umbrella', 'A packet of tissues'], bad: L(c, 'A live chicken named Sunday', 'A big kitchen knife', 'A bottle of petrol in a juice bottle'), why: 'That stays outside. Sunday is not a film fan.' },
			lobby: { prompt: 'Visitor passes at the barrier, today 13 Oct. Which pass do you stop?', ok: ['Pass V114, valid today', 'Pass V115, valid today', 'Pass V116, valid all week', 'Contractor pass, valid to Friday', 'Pass V117, valid today'], bad: L(c, 'Pass V090, ran out last month', 'Pass V113, ran out yesterday', 'Pass V118, valid, but for another building'), why: 'Not valid here today. Back to the desk to sign in.' },
			condo: { prompt: 'The fob log overnight. Fob 1142 was reported lost. Which entry do you check?', ok: ['Fob 0907 · 18:02 · lobby', 'Fob 2210 · 19:45 · garage', 'Fob 1701 · 21:15 · lobby', 'Fob 0310 · 23:30 · lobby', 'Fob 2602 · 00:40 · garage'], bad: L(c, 'Fob 1142 · 02:14 · lobby', 'Fob 1142 · 02:14 · garage', 'Fob 1124 · 02:14 · gym, closed at night'), why: 'Flagged, the fob blocked, the resident told.' }
		};
	}),
	check('door.spot.list', 'Check the list', (c) => {
		const names = c.others('list', 6).map((p) => p.name);
		const listed = names.slice(0, 5);
		const club: SpotDress = { prompt: `The list tonight: ${listed.slice(0, 3).join(', ')} and guests. Who is not on it?`, ok: listed.slice(0, 3).map((n) => `${n}, on the list`).concat(['A guest of ' + listed[0], 'A guest of ' + listed[1]]), bad: `${names[5]}: 'I'm with DJ Tunde'`, why: 'Everybody is with DJ Tunde. Not tonight.' };
		return {
			club, clubUS: { ...club, bad: `${names[5]}: 'I'm with the DJ'`, why: 'Not on the list. Not tonight.' },
			mall: { prompt: 'Staff only door. Who should not go through?', ok: ['A cleaner in uniform', 'A shop manager with a badge', 'A delivery man, signed in', 'An electrician with a work order', 'The cinema projectionist'], bad: L(c, 'A shopper looking for a toilet', 'A man with no badge, in a hurry', 'Someone with a borrowed badge'), why: 'Staff only. The shopper is shown the public toilet.' },
			lobby: { prompt: `Expected today: ${listed.slice(0, 3).join(', ')}. Who is not expected?`, ok: listed.slice(0, 3).map((n) => `${n}, for the 5th floor`).concat(['A courier, for the post room', 'A cleaner, staff badge']), bad: `${names[5]}, 'for a meeting'`, why: 'Not expected. You call up first.' },
			condo: { prompt: 'The building has 30 floors. Which delivery is not for here?', ok: ['Unit 1704', 'Unit 2201', 'Unit 905', 'Unit 3008', 'Unit 1210'], bad: L(c, 'Unit 4702', 'Unit 3101', 'Unit 1704, next building'), why: 'Not this building. Back to the courier.' }
		};
	}),
	check('door.spot.fire', 'Fire exits', (c) => {
		const ok = ['Exit 1: clear, sign lit', 'Exit 2: clear, door opens', 'Exit 4: clear, sign lit', 'Exit 5: clear, door opens', 'Exit 6: clear, sign lit'];
		const bad = L(c, 'Exit 3: chained shut', 'Exit 3: boxes stacked in front', 'Exit 3: sign light dead');
		const d: SpotDress = { prompt: 'Your fire exit round. Which exit fails?', ok, bad, why: 'Fixed before the doors open. That is the job.' };
		return { club: d, clubUS: d, mall: d, lobby: d, condo: d };
	}),
	check('door.spot.cctv', 'CCTV', (c) => {
		const ok = ['01:10 · car park · a car leaves', '01:45 · front · a cleaner arrives', '02:30 · lobby · empty', '03:05 · side gate · a cat', '03:40 · front · empty'];
		const bad = L(c, '03:12 · back door · a man with a crowbar', '03:12 · back door · opened, alarm off', '03:12 · camera 4 · blank screen');
		const d: SpotDress = { prompt: "The night's camera log. Which entry needs a look?", ok, bad, why: 'Checked. Reported. The morning shift thanks you.' };
		return { club: d, clubUS: d, mall: d, lobby: d, condo: d };
	}),
	check('door.spot.lost', 'Lost property', (c) => {
		const ok = ['A black bag, plain strap', 'A brown bag, red strap', 'A black wallet, red stripe', 'A black backpack', 'A red scarf'];
		const d: SpotDress = { prompt: "A guest lost 'a black bag with a red strap'. Which one is it?", ok, bad: L(c, 'A black bag, red strap', 'A black bag, red strap, a lipstick inside', 'A black bag, dark red strap, phone inside'), why: 'Returned. The guest nearly cries.' };
		return { club: d, clubUS: d, mall: d, lobby: d, condo: d };
	}),
	check('door.spot.rounds', 'The round sheet', (c) => {
		const ok = ['00:00 round · signed at 00:05', '01:00 round · signed at 01:04', '02:00 round · signed at 02:06', '03:00 round · signed at 03:02', '05:00 round · signed at 05:03'];
		const d: SpotDress = { prompt: 'The night round sheet. Which round was not done?', ok, bad: L(c, '04:00 round · not signed', '04:00 round · signed at 02:00', '04:00 round · signed at 04:01, by someone off duty'), why: 'That round never happened. A word with the night shift.' };
		return { club: d, clubUS: d, mall: d, lobby: d, condo: d };
	})
];

// ================================================================ reply (3 at L1-2, 4 from L3)

const REACT = R4('That will be on the manager\'s desk tomorrow.', 'It will do.', 'Good.', 'Firm and polite. The manager nods.');
const talk = (id: string, title: string, by: (c: Ctx) => By<{ prompt: string; options: Opt[] }>, o: { regular?: string; cities?: CardDef['cities'] } = {}): CardDef =>
	choice(F({ id, kind: 'reply', ...(o.regular ? { regular: o.regular } : {}), ...(o.cities ? { cities: o.cities } : {}) }), (c) => {
		const x = by(c)[post(c)];
		return { title, who: whoOf(c, 'visitor'), prompt: x.prompt, options: upto(c, x.options), react: REACT };
	}, o.regular ? {} : { useRegular: false });
const replies: CardDef[] = [
	talk('door.reply.who', 'Do you know who I am?', (c) => {
		const big: { prompt: string; options: Opt[] } = { prompt: `${c.p.name} at the rope: 'Do you know who I am?'`, options: [
			['No, sir, but the list might. What name is it under?', 3, 'Not on the list. He leaves, calm. Respect.'],
			['Everybody is somebody. Not tonight.', 2, 'Firm. A little cold.'],
			['Should I know you?', 1, 'He is very offended.'],
			['Oh! Sorry, sir, go in.', 0, 'He was nobody. Now he is inside.']
		] };
		return {
			club: big, clubUS: { prompt: `${c.p.name}, no ID: 'I'm 21, I swear.'`, options: [
				["No ID, no entry. Come back with it and you're in.", 3, 'He comes back with ID. He is 21. In.'],
				['You look 21.', 0, 'Looks are not ID.'],
				['Swear on what?', 1, 'A long oath. Still no ID.'],
				['Call someone to bring it.', 2, 'His friend brings it in twenty minutes.']
			] },
			mall: { prompt: `${c.p.name} at 9:05: 'Just one minute inside.' The mall closed at nine.`, options: [
				["Sorry, we're closed. We open at nine tomorrow.", 3, `${c.She} sighs. ${c.She} comes back at nine.`],
				['Okay, one minute.', 0, 'One minute became forty.'],
				['What do you need? I can ask the shop.', 2, 'Kind. Not really your job.'],
				['Closed means closed.', 1, 'True. Cold.']
			] },
			lobby: { prompt: `A courier: 'I just need to run it up to the 30th floor.' No pass.`, options: [
				["I'll call them down, or it goes to the post room.", 3, 'Collected in five minutes. Nobody went up unsigned.'],
				['Go on up, quick.', 0, 'Nobody goes up without a pass.'],
				['We only have twenty floors, mate.', 1, 'Different building, too. Still, rule kept.'],
				['Leave it with me.', 2, 'Fine, if the post room is open.']
			] },
			condo: { prompt: `A short-let guest with no fob: 'My host said you'd let me in.'`, options: [
				["Let me call your host to confirm, then I'll sort it.", 3, 'The host confirms. In, and safe.'],
				['Sure, come in.', 0, 'You have no idea who that is.'],
				['No fob, no entry, sorry.', 2, 'Firm. He calls the host himself.'],
				['Short-lets are not allowed, eh.', 1, 'Maybe. Still not helpful tonight.']
			] }
		};
	}),
	talk('door.reply.money', 'Something small', (c) => {
		const base = (cash: string): { prompt: string; options: Opt[] } => ({ prompt: `${c.p.name}, folding ${cash}: 'Take this and let us in.'`, options: [
			['No, thank you. The list decides. Have a good night.', 3, 'He tries the club next door. Your manager saw.'],
			['Okay, go in.', 0, 'The manager saw it. That was your last night on the door.', 'bribe'],
			["That's not how this works.", 2, 'Firm. He leaves.'],
			['Make it double.', 0, 'No. And the camera is on you.', 'bribe']
		] });
		return {
			club: base('₦5,000'), clubUS: base('fifty dollars'),
			mall: { prompt: `${c.p.name}, after closing, holds out ₦2,000: 'Let me just run to the shop.'`, options: [
				['No, thank you. We open at nine.', 3, `${c.She} goes. The rule holds.`],
				['Okay, quick.', 0, 'The shop is closed anyway. The camera saw.', 'bribe'],
				['Keep your money, madam.', 2, 'Firm and fair.'],
				["Is that all?", 0, 'No. Never.', 'bribe']
			] },
			lobby: { prompt: `${c.p.name}, holding out a twenty: 'Just let me up, I'll be quick.'`, options: [
				["No, thanks. Who are you seeing? I'll call them down.", 3, 'They come down. Rule kept.'],
				['Go on then.', 0, 'The camera saw. So did your manager.', 'bribe'],
				['Put that away, mate.', 2, 'Firm.'],
				['Make it fifty.', 0, 'No.', 'bribe']
			] },
			condo: { prompt: `${c.p.name} holds out fifty dollars: 'Let me into 2201. My ex has my stuff.'`, options: [
				["No, sorry. I'll call 2201 and ask them.", 3, '2201 brings the stuff down. Nobody gets hurt.'],
				['Sure, go up.', 0, 'Never. That is how people get hurt.', 'bribe'],
				["I can't let you up.", 2, 'Firm.'],
				['Make it a hundred.', 0, 'No.', 'bribe']
			] }
		};
	}),
	talk('door.reply.slippers', 'The dress code', (c) => {
		const club: { prompt: string; options: Opt[] } = { prompt: `${c.p.name} in slippers: 'Na designer slippers o!'`, options: [
			['Designer or not, no slippers inside. Shoes and you are in.', 3, 'He comes back in shoes. In.'],
			['Show me the label.', 1, 'He does. Still slippers.'],
			['Okay, designer is fine.', 0, 'Now everybody wants to come in slippers.'],
			['Change in the car?', 2, 'He has shoes in the car. In.']
		] };
		return {
			club, clubUS: { ...club, prompt: `${c.p.name} in flip-flops: 'They're designer, man!'` },
			mall: { prompt: `${c.p.name} wants to sell phone chargers inside the mall.`, options: [
				['No selling inside, sorry. Try the market by the gate.', 3, 'He goes. Rules kept, kindly.'],
				['Okay, quietly.', 0, 'Now there are six of them.'],
				['Buy one charger and go.', 1, 'You have a charger. He is still inside.'],
				['Out.', 2, 'Firm. Rude.']
			] },
			lobby: { prompt: `${c.p.name}, no pass: 'I work here. Fourth floor. I just forgot my pass.'`, options: [
				["No problem. I'll call your floor, then a day pass.", 3, 'Confirmed. Day pass. Done.'],
				['Go on up.', 0, 'Nobody goes up without a check.'],
				['Prove it.', 1, 'Rude. Fair, but rude.'],
				['Sign the visitor book.', 2, 'Fine. A bit slow.']
			] },
			condo: { prompt: `${c.p.name}, a resident's guest, wants the visitor parking all weekend.`, options: [
				['Visitor parking is four hours. I can book you two blocks.', 3, 'Booked. No tow truck.'],
				['Sure, all weekend.', 0, 'Another resident\'s guest now has nowhere to park.'],
				['Pay for the garage.', 2, 'Fair.'],
				['Rules are rules, eh.', 1, 'True. Unhelpful.']
			] }
		};
	}),
	talk('door.reply.angry', 'Calm it down', (c) => {
		const a = (who: string, line: string): { prompt: string; options: Opt[] } => ({ prompt: `${who}: '${line}'`, options: [
			["I hear you. Let's sort it out over here.", 3, 'Voices drop. It gets sorted.'],
			['Shout louder, I can\'t hear you.', 0, 'Now everybody is shouting.'],
			['Calm down!', 1, 'Nobody has ever calmed down after "calm down".'],
			['Let me get the manager.', 2, 'The manager sorts it. Slower.']
		] });
		return {
			club: a(c.p.name, 'Your people threw my friend out for nothing!'), clubUS: a(c.p.name, 'Y\'all threw my buddy out for nothing!'),
			mall: a(c.p.name, 'Why your people dey search my bag like thief?'),
			lobby: a(c.p.name, "I've been waiting twenty minutes for someone to come down!"),
			condo: a(c.p.name, 'The party in 1704 is still going at two a.m.!')
		};
	}),
	talk('door.reply.found', 'Something found', (c) => {
		const f: { prompt: string; options: Opt[] } = { prompt: `${c.p.name} hands you a phone: 'Found this on the floor.'`, options: [
			["Thank you. I'll log it and keep it safe for the owner.", 3, 'The owner comes back in an hour. Joy.'],
			['Keep it.', 0, 'No. It goes in the log.'],
			['Leave it on the counter.', 1, 'It is gone in ten minutes.'],
			['Call the last number in it.', 2, 'It works. A bit nosy.']
		] };
		return { club: f, clubUS: f, mall: f, lobby: f, condo: f };
	}),
	talk('door.reply.tunde', 'Five more friends', () => {
		const t: { prompt: string; options: Opt[] } = { prompt: "DJ Tunde, at the door: 'My cousin and four friends are coming. Let them in, no list.'", options: [
			["Text me their names and I'll put them on the list.", 3, "'Fair. Sending.' Done properly."],
			['Five people, no list? No.', 2, "'Hmm. Okay.'"],
			['For you, anything.', 0, 'Twelve people came. All "cousins".'],
			['Request? No. Vibes? Yes.', 1, 'He laughs at his own line. Still no list.']
		] };
		return { club: t, clubUS: t, mall: t, lobby: t, condo: t };
	}, { regular: 'djTunde', cities: ['lagos'] }),
	talk('door.reply.aba', 'Shoes for sale', () => {
		const t: { prompt: string; options: Opt[] } = { prompt: "Mama Aba, at the mall door with a bag of shoes: 'Original Aba. Let me sell small inside.'", options: [
			['No selling inside, ma. The shoe shop by the gate might buy.', 3, "'Hmm. Clever. I go try them.'"],
			['Okay, one hour.', 0, 'The shoe shop is furious.'],
			['Are they really better than the Italian?', 1, 'A long, proud answer.'],
			['Sell to me, then.', 2, 'You buy a pair. They are good.']
		] };
		return { club: t, clubUS: t, mall: t, lobby: t, condo: t };
	}, { regular: 'mamaAba', cities: ['ph'] }),
	talk('door.reply.dami', 'Dami forgot her pass', () => {
		const t: { prompt: string; options: Opt[] } = { prompt: "Dami: 'Forgot my pass again. Sprint planning is at nine. The sprint is me.'", options: [
			["I'll call your floor and print a day pass. Two minutes.", 3, "'Legend. Cheers.'"],
			["Go on, I know you.", 0, 'Everyone gets a check. Even friends.'],
			['Third time this week, Dami.', 2, "'I know. Sorry.'"],
			['The sprint can wait.', 1, "'It cannot.'"]
		] };
		return { club: t, clubUS: t, mall: t, lobby: t, condo: t };
	}, { regular: 'dami', cities: ['london'] }),
	talk('door.reply.seun', 'Seun\'s parcels', () => {
		const t: { prompt: string; options: Opt[] } = { prompt: "Seun: 'Any parcels for me? I ordered French books. Express Entry, abeg.'", options: [
			['Two parcels for you. Sign here, please.', 3, "'Merci! Thank you.'"],
			['Take whatever looks like yours.', 0, 'He takes his neighbour\'s too.'],
			['Come back later.', 1, 'They were right there.'],
			['Bonjour, Seun!', 2, "He laughs. 'Bonjour!'"]
		] };
		return { club: t, clubUS: t, mall: t, lobby: t, condo: t };
	}, { regular: 'seun', cities: ['toronto'] }),
	talk('door.reply.titi', 'Titi\'s crew', () => {
		const t: { prompt: string; options: Opt[] } = { prompt: "Titi with six friends in aso-ebi: 'Houston has more Nigerians than Ikeja. Let us in!'", options: [
			["IDs ready, everyone, and you're in.", 3, "IDs out. All 21+. In they go, singing."],
			['Nigerians, no ID needed.', 0, 'Everyone needs ID.'],
			['Six? It\'s full.', 1, "'Full? For us?'"],
			['Two at a time, please.', 2, 'Slow, but in.']
		] };
		return { club: t, clubUS: t, mall: t, lobby: t, condo: t };
	}, { regular: 'titi', cities: ['houston'] })
];

// ================================================================ first (pick two from L4)

const FIRST_REACT: React4 = ['A colleague handles the right one. Close call.', 'The second one was right.', 'Right first. The second was close.', 'Calm and quick. The manager nods.'];
interface FirstDress { prompt: string; people: [string, 0 | 1 | 2][] }
const triage = (id: string, by: By<FirstDress>): CardDef =>
	first(F({ id }), (c) => {
		const x = by[post(c)];
		return { title: 'What first?', who: DOOR(), prompt: x.prompt, people: x.people, react: FIRST_REACT };
	}, { useRegular: false });
const CLUB1: FirstDress = { prompt: 'Busy night. What first?', people: [['Smoke from the kitchen', 1], ['A guest who fainted, now sitting up', 2], ['A man arguing about the list', 0], ['A request to take a photo with you', 0]] };
const firsts: CardDef[] = [
	triage('door.first.smoke', {
		club: CLUB1, clubUS: CLUB1,
		mall: { prompt: 'Saturday at the mall. What first?', people: [['Smoke from the food court', 1], ['A shopper who fainted, now sitting up', 2], ['A car alarm in the car park', 0], ['A man asking for the toilet', 0]] },
		lobby: { prompt: 'Morning rush. What first?', people: [['Smoke from the bin store', 1], ['A visitor who fainted, now sitting up', 2], ['A courier at the wrong building', 0], ['A man asking where the coffee is', 0]] },
		condo: { prompt: 'Evening. What first?', people: [['Smoke from the garbage room', 1], ['A resident who fainted, now sitting up', 2], ['A parcel for the wrong unit', 0], ['A noise complaint about a dog', 0]] }
	}),
	triage('door.first.child', {
		club: { prompt: 'Closing time. What first?', people: [['A girl alone outside, too drunk to stand', 1], ['Two men pushing each other', 2], ['A man who lost his jacket', 0], ['A taxi driver honking', 0]] },
		clubUS: { prompt: 'Closing time. What first?', people: [['A girl alone outside, too drunk to stand', 1], ['Two guys pushing each other', 2], ['A man who lost his jacket', 0], ['A rideshare honking', 0]] },
		mall: { prompt: 'What first?', people: [['A lost child crying by the entrance', 1], ['A fight starting at the food court', 2], ['A car alarm', 0], ['A man asking for the toilet', 0]] },
		lobby: { prompt: 'What first?', people: [['Someone stuck in the lift', 1], ['A van blocking the entrance', 2], ['A visitor with no pen', 0], ['A man asking for the WiFi', 0]] },
		condo: { prompt: 'What first?', people: [['A resident stuck in the elevator', 1], ['Water leaking into the lobby', 2], ['A parcel left at the door', 0], ['A resident asking about the gym hours', 0]] }
	}),
	triage('door.first.blood', {
		club: { prompt: 'What first?', people: [['A man bleeding from the head after a fall', 1], ['Two women shouting at each other', 2], ['A guest who wants a better table', 0], ['A man selling chewing gum at the door', 0]] },
		clubUS: { prompt: 'What first?', people: [['A man bleeding from the head after a fall', 1], ['Two women shouting at each other', 2], ['A guest who wants a better table', 0], ['Someone vaping by the door', 0]] },
		mall: { prompt: 'What first?', people: [['An old man who fell on the escalator', 1], ['A shoplifter running out', 2], ['A shopper with too many bags', 0], ['A teenager taking selfies', 0]] },
		lobby: { prompt: 'What first?', people: [['A worker who fell on the stairs, bleeding', 1], ['A suspicious bag left by the lifts', 2], ['A courier asking for a signature', 0], ['A visitor asking for the toilet', 0]] },
		condo: { prompt: 'What first?', people: [['A resident who slipped on the ice, bleeding', 1], ['The garage door stuck open', 2], ['A delivery to sign for', 0], ['A complaint about the music in the lobby', 0]] }
	}),
	triage('door.first.exit', {
		club: { prompt: 'Before the doors open. What first?', people: [['The fire exit is chained', 1], ['The queue is spilling onto the road', 2], ['The guest list printer is jammed', 0], ['The DJ wants a cold drink', 0]] },
		clubUS: { prompt: 'Before the doors open. What first?', people: [['The fire exit is chained', 1], ['The line is spilling onto the street', 2], ['The wristband box is empty', 0], ['The DJ wants a cold drink', 0]] },
		mall: { prompt: 'Opening time. What first?', people: [['A fire door locked from inside', 1], ['A wet floor with no sign', 2], ['The music too loud', 0], ['A shop late to open', 0]] },
		lobby: { prompt: 'Opening time. What first?', people: [['A fire door wedged shut', 1], ['A wet floor with no sign', 2], ['The coffee machine broken', 0], ['A plant falling over', 0]] },
		condo: { prompt: 'Morning. What first?', people: [['A fire door propped open with a chair', 1], ['Ice on the front steps', 2], ['A burnt-out bulb in the gym', 0], ['A resident wants a parcel held', 0]] }
	}),
	triage('door.first.bag', {
		club: { prompt: 'What first?', people: [['An unattended bag by the bar', 1], ['A guest who lost a phone', 2], ['A man trying to bring in his own drinks', 0], ['A request for a song', 0]] },
		clubUS: { prompt: 'What first?', people: [['An unattended bag by the bar', 1], ['A guest who lost a phone', 2], ['A man trying to sneak in a drink', 0], ['A request for a song', 0]] },
		mall: { prompt: 'What first?', people: [['An unattended bag by the cinema', 1], ['A child who lost a parent\'s hand, now found', 2], ['A man parking badly', 0], ['A shop asking for change', 0]] },
		lobby: { prompt: 'What first?', people: [['An unattended bag by the lifts', 1], ['A visitor with no pass at the barrier', 2], ['A delivery of flowers', 0], ['A man asking for directions', 0]] },
		condo: { prompt: 'What first?', people: [['An unattended suitcase in the lobby', 1], ['A stranger following a resident in', 2], ['A parcel to sign for', 0], ['A resident asking about recycling', 0]] }
	}),
	triage('door.first.crowd', {
		club: { prompt: 'A celebrity just arrived. What first?', people: [['People crushing at the rope', 1], ['The celebrity\'s guard shouting at you', 2], ['Fans taking photos', 0], ['A guest asking who it is', 0]] },
		clubUS: { prompt: 'A celebrity just arrived. What first?', people: [['People crushing at the rope', 1], ['The celebrity\'s guard shouting at you', 2], ['Fans taking photos', 0], ['A guest asking who it is', 0]] },
		mall: { prompt: 'A sale opens at noon. What first?', people: [['People pushing at the doors', 1], ['An old woman knocked over', 2], ['People asking about prices', 0], ['A shop asking for more staff', 0]] },
		lobby: { prompt: 'A fire alarm test that went wrong. What first?', people: [['People crowding the main stairs', 1], ['A wheelchair user on the fifth floor', 2], ['A man finishing his phone call', 0], ['Coffee spilled in the rush', 0]] },
		condo: { prompt: 'A fire alarm at night. What first?', people: [['Residents crowding one stairwell', 1], ['An elderly resident on the 12th floor', 2], ['A resident asking if it\'s real', 0], ['A dog barking in 1704', 0]] }
	})
];

export default [...spots, ...replies, ...firsts] satisfies CardDef[];
