/**
 * Riders and drivers (WORK-SPEC §3.3 rows 1, 18, 41, 50, 58; §3.4; owner W).
 * Jobs and kinds (tasks.ts TASK_JOBS):
 * - okada (Lagos): route L1-4 (stops at L3, the danfo), change, reply; L5 Fleet owner: fix, sort, change, reply.
 * - abjKeke (Gwagwalada): route, change, reply; fix from L3, sort from L4. From L3 you run the park, not a keke.
 * - london:delivery (Peckham Rye, a moped): route, reply, steps.
 * - toronto:uber (food delivery by car, Downtown): route, reply, steps.
 * - houston:uber (rideshare, Downtown): route, reply, fix.
 * The reward is the passenger's dash at home and a tip in the app abroad. No app, brand or agency is named ("the app",
 * "traffic officers"); no card rewards dodging an officer; the only bribe option grades 0 and fails.
 * Safety cards follow standard advice (helmets, brakes before riding, never into flood water: the US National Weather
 * Service and the UK Highway Code say the same).
 */
import type { City } from '../../../game/types.ts';
import { change, choice, fam, nobody, recall, sort, steps, whoOf, withPron, type CardDef, type Ctx, type Opt, type React4, type Who } from './_kit.ts';
const F = fam('riders');
const NGN = (major: number) => Math.round(major * 100);

/** do you drive at this level, or run the park? (§2.15: okada drives L1-4, the Abuja keke L1-2, everyone abroad) */
const drives = (c: Ctx) => (c.d.job === 'okada' ? c.d.lvl <= 4 : c.d.job === 'abjKeke' ? c.d.lvl <= 2 : true);
/** what you drive in Lagos by level, the Abuja keke, abroad */
const ride = (c: Ctx) => (c.d.job === 'okada' ? (['okada', 'okada', 'keke', 'danfo', 'car', 'okada'] as const)[c.d.lvl] : c.d.job === 'abjKeke' ? 'keke' : c.d.city === 'london' ? 'moped' : 'car');
/** 3 options at L1-2, 4 from L3 (§3.2 K3, K6, K7) */
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
type Abroad = 'london' | 'toronto' | 'houston';

// ================================================================ route (by choice): every city

/** one city's dressing of a route card: the prompt and the options, best first (3, 2, 1, 0 as written) */
type RouteDress = (c: Ctx) => { prompt: string; options: Opt[] };
const ROUTE_REACT: React4 = ['You met the problem face to face. It did not move.', 'Slow, but you got there.', 'A little long, but smooth.', 'Smooth. Right on time.'];

function route(id: string, title: string, by: Partial<Record<City, RouteDress>>): CardDef {
	return choice(F({ id, kind: 'route', cities: Object.keys(by) as City[] }), (c) => {
		const x = by[c.d.city]!(c);
		const role = c.d.job === 'toronto:uber' || c.d.job === 'london:delivery' ? 'customer' : drives(c) ? 'passenger' : 'rider';
		return { title, who: drives(c) ? whoOf(c, role) : RIDER(), prompt: x.prompt, options: upto(c, x.options), react: ROUTE_REACT };
	});
}
/** Abuja from L3: you run the park, so a rider phones in with the passenger's ask */
const ask = (c: Ctx, quote: string) => (drives(c) ? quote : `Your rider ${c.other('rider').name} calls in: ${quote}`);

const routes: CardDef[] = [
	route('riders.route.blocked', 'Which way?', {
		lagos: (c) => ({
			prompt: `${c.p.name}: 'Ojuelegba to Yaba, quick quick.' Ikorodu Road is locked: a tanker has fallen at Jibowu.`,
			options: [
				['The back street by the mosque: clear', 3, 'Ten minutes, two goats, no tanker. Yaba!'],
				['Round by Herbert Macaulay Way: crawling', 2, 'Long, but moving. You get there.'],
				['Wait on Ikorodu Road, it will clear', 1, 'It did not clear. You had a lovely view of the tanker.'],
				['Straight past Jibowu', 0, 'Into the tanker queue. You learn every hawker by name.']
			]
		}),
		abuja: (c) => ({
			prompt: ask(c, `'Market, abeg, I don late.' A lorry has broken down on the main road by Timber Shed.`),
			options: [
				['Round through Ungwan Dodo', 3, 'Small roads, no lorry. Market in ten minutes.'],
				['The long way by the Kutunku road', 2, 'Potholes, but moving.'],
				['Wait behind the lorry', 1, 'The lorry driver is also waiting. For a mechanic. From Lokoja.'],
				['Squeeze past on the shoulder', 0, 'The shoulder is a ditch. The keke now lives there.']
			]
		}),
		london: (c) => ({
			prompt: `Pickup on Rye Lane for ${c.p.name} in East Dulwich. Lordship Lane is shut for roadworks.`,
			options: [
				['Down Bellenden Road and round', 3, 'Quiet roads. Still hot on arrival.'],
				['Round through Camberwell, the long way', 2, 'Long way, but moving.'],
				['Wait at the roadworks', 1, 'The roadworks are not in a hurry. Neither, now, are you.'],
				['Lordship Lane anyway', 0, 'Barriers, cones and a man with a sign that says STOP.']
			]
		}),
		toronto: (c) => ({
			prompt: `Pickup on Spadina for ${c.p.name} at CityPlace. A streetcar is stuck on King.`,
			options: [
				['Down to Front Street and along', 3, 'Clear run. Food still steaming.'],
				['Up to Queen and round, a bit longer', 2, 'A bit longer, but moving.'],
				['Sit behind the streetcar', 1, 'You and the streetcar have bonded.'],
				['Straight along King', 0, 'Cars must turn off King at every block. Also, the streetcar.']
			]
		}),
		houston: (c) => ({
			prompt: `${c.p.name}: 'Midtown to the Med Center.' Storm warning: the underpass by the freeway is flooding.`,
			options: [
				['Up Fannin Street, above the water', 3, 'Dry roads, happy rider.'],
				['The long loop round on the freeway', 2, 'Longer, but dry.'],
				['Wait it out in a parking lot', 1, 'The storm took its time. So did you.'],
				['Through the underpass', 0, 'You turn back at the water. Never drive into a flood.']
			]
		})
	}),
	route('riders.route.rush', 'Rush hour', {
		lagos: (c) => ({
			prompt: `6 p.m. ${c.p.name}: 'Surulere, abeg.' The whole of Lagos is going home at once.`,
			options: [
				['The inner streets behind the stadium', 3, 'Small roads, big win. Surulere!'],
				['Western Avenue with everybody', 2, 'Slow, but it moves.'],
				['Wait for the traffic to ease', 1, 'It eased at 9 p.m.'],
				['Against the traffic on the shoulder', 0, 'Face to face with a trailer. You reverse. Slowly.']
			]
		}),
		abuja: (c) => ({
			prompt: ask(c, `'University, abeg.' 5 p.m.: everybody is coming home from the city on the expressway.`),
			options: [
				['The service lane, away from the trailers', 3, 'Clear lane. University gate in good time.'],
				['The expressway with the buses', 2, 'Slow, but you get there.'],
				['Wait at the park for it to clear', 1, 'It cleared after dark.'],
				['Through the market', 0, 'Market day. You are now part of a stall.']
			]
		}),
		london: (c) => ({
			prompt: `5 p.m. Peckham High Street is solid. Drop-off for ${c.p.name} in Nunhead.`,
			options: [
				['Back streets round the park', 3, 'Quiet roads. Hot food.'],
				['Old Kent Road and round, also busy', 2, 'Long, but moving.'],
				['Sit on the High Street', 1, 'You learn every bus number by heart.'],
				['Up the pavement', 0, 'A pensioner with a shopping trolley blocks you. She is right.']
			]
		}),
		toronto: (c) => ({
			prompt: `5 p.m. The Gardiner is a parking lot. Drop-off for ${c.p.name} in Liberty Village.`,
			options: [
				['Queen Street west, then down Strachan', 3, 'Smooth enough. Liberty Village, done.'],
				['Lake Shore and round, also slow', 2, 'Slow, but moving.'],
				['The Gardiner anyway', 1, 'You and the Gardiner, together forever.'],
				['Along the lakeside bike path', 0, 'Cyclists. Many cyclists. All of them shouting.']
			]
		}),
		houston: (c) => ({
			prompt: `5 p.m. I-45 north is solid. ${c.p.name} is going from Downtown to the Heights.`,
			options: [
				['Up Houston Avenue', 3, 'Surface streets win. The Heights, done.'],
				['The I-10 loop round', 2, 'Longer, but moving.'],
				['I-45 anyway', 1, 'Brake lights as far as the eye can see.'],
				['Down the shoulder', 0, 'A highway patrol car is also on the shoulder. Waiting.']
			]
		})
	}),
	route('riders.route.party', 'The road is closed', {
		lagos: (c) => ({
			prompt: `${c.p.name} is going to Adeniran Ogunsanya. An owambe has taken the street: canopies wall to wall.`,
			options: [
				['The next street over', 3, 'Around the party, on time.'],
				['The long way round by the stadium', 2, 'Long, but no canopies.'],
				['Ask them to move one canopy', 1, 'They moved it. After the cake.'],
				['Through the party', 0, 'You are now a guest. Somebody has given you jollof.']
			]
		}),
		abuja: (c) => ({
			prompt: ask(c, `'Dagiri, abeg.' A wedding has closed the road by the market: canopies across it.`),
			options: [
				['Round by Madam Mercy Road', 3, 'Round the wedding, on time.'],
				['The long way past the abattoir', 2, 'Smelly, but moving.'],
				['Ask them to shift a canopy', 1, 'They shifted it. After the speeches.'],
				['Straight through the wedding', 0, 'The DJ has given you a shout-out. You are not moving.']
			]
		}),
		london: (c) => ({
			prompt: `Rye Lane is closed for a street market. ${c.p.name}'s order is ready at the other end.`,
			options: [
				['Round the back by the station', 3, 'In and out. Food still hot.'],
				['The long way via Queen\'s Road', 2, 'Long, but clear.'],
				['Wait for the market to pack up', 1, 'It packs up at six. It is two.'],
				['Push the moped through the stalls', 0, 'You now own a mango and a lecture.']
			]
		}),
		toronto: (c) => ({
			prompt: `Spadina is closed for a street festival. ${c.p.name} is in the Annex.`,
			options: [
				['Up Bathurst instead', 3, 'Clear run north. Food still hot.'],
				['Round by University Avenue', 2, 'Long, but moving.'],
				['Wait for the festival to end', 1, 'It ends Sunday. It is Friday.'],
				['Through the barriers', 0, 'A very polite officer turns you round.']
			]
		}),
		houston: (c) => ({
			prompt: `Downtown streets are closed for a parade. ${c.p.name} needs to get to the stadium side.`,
			options: [
				['Round the edge on the frontage road', 3, 'Round the parade. On time.'],
				['The freeway loop', 2, 'Long, but moving.'],
				['Wait for the parade to pass', 1, 'It is a long parade. There are horses.'],
				['Straight down the parade route', 0, 'You are now a float.']
			]
		})
	}),
	route('riders.route.night', 'A late run', {
		lagos: (c) => ({
			prompt: `11 p.m. ${c.p.name}: 'Pass the dark road under the bridge, e short pass.'`,
			options: [
				['The lit main road, a little longer', 3, 'Light, people, and a safe drop-off.'],
				['The main road, quick quick', 2, 'Safe, if a bit fast.'],
				['Tell him to find another ride', 1, 'He finds one. You lose the fare.'],
				['The dark road under the bridge', 0, 'No light and a pothole the size of a swimming pool. You walk.']
			]
		}),
		abuja: (c) => ({
			prompt: ask(c, `'Take the bush path to Phase 3, e short pass.' It is 10 p.m.`),
			options: [
				['The tarred road with street lights', 3, 'Light all the way. Safe drop-off.'],
				['The tarred road, quickly', 2, 'Safe, if a bit fast.'],
				['Tell them to wait till morning', 1, 'They do not wait. They find another keke.'],
				['The bush path in the dark', 0, 'The path ends in a stream. The keke does not swim.']
			]
		}),
		london: (c) => ({
			prompt: `11 p.m. drop-off for ${c.p.name}. The map's shortcut goes through the park.`,
			options: [
				['The lit road round the park', 3, 'Lit roads, happy customer.'],
				['The side streets, half of them unlit', 2, 'You get there. Some of it was very dark.'],
				['Call to say it will be late', 1, 'Polite, but the food is cooling.'],
				['Through the park', 0, 'The park gates are locked at night. You meet the gate.']
			]
		}),
		toronto: (c) => ({
			prompt: `Late drop-off for ${c.p.name}. The shortcut is a laneway covered in ice.`,
			options: [
				['The cleared main street', 3, 'Salted roads. Safe delivery.'],
				['The side street, slowly', 2, 'Slippy, but fine.'],
				['Wait for the plough', 1, 'The plough has other plans.'],
				['The icy laneway', 0, 'The car does a slow, graceful spin. Nobody is hurt.']
			]
		}),
		houston: (c) => ({
			prompt: `1 a.m. ${c.p.name} is half asleep. The GPS wants a dark road with no shoulder.`,
			options: [
				['Stay on the lit main road', 3, 'Safe, smooth, home.'],
				['The freeway, a few minutes longer', 2, 'Lit and fine.'],
				['Wake the rider to ask', 1, 'Groggy, but agrees.'],
				['Follow the GPS into the dark', 0, 'Dead end at a closed gate. You turn round.']
			]
		})
	}),
	route('riders.route.fuel', 'Running on empty', {
		lagos: (c) => ({
			prompt: `The fuel light is on and ${c.p.name} is going to Yaba.`,
			options: [
				['Stop at the filling station on the way', 3, 'Two minutes, full tank, then Yaba.'],
				['Drop first, then find fuel', 1, 'You pushed it the last 300 metres.'],
				["Buy a bottle from the roadside", 0, 'Half of it was water. The engine is coughing.'],
				['Ask the passenger to share fuel money', 2, 'She agrees, grumbling. Fair enough.']
			]
		}),
		abuja: (c) => ({
			prompt: ask(c, `'Zuba junction, abeg.' The fuel light is on.`),
			options: [
				['Fuel at the station on the way', 3, 'Full tank, then Zuba.'],
				['Go first, fuel later', 1, 'The keke stopped two poles from Zuba.'],
				['Roadside fuel in a jerrycan', 0, 'Water and fuel. Mostly water.'],
				['Take a short fare first, then fuel', 2, 'It works. Just about.']
			]
		}),
		london: (c) => ({
			prompt: `The moped's fuel light is on. ${c.p.name}'s order is ready.`,
			options: [
				['Fuel on the way to the pickup', 3, 'Two minutes. Order collected, tank full.'],
				['Deliver first, fuel after', 1, 'You pushed it up the last hill.'],
				['Ignore it, it always says that', 0, 'It did not always mean it. Now it does.'],
				['Tell the customer it might be late', 2, 'Honest. Late, but honest.']
			]
		}),
		toronto: (c) => ({
			prompt: `Gas light on, minus fifteen outside. ${c.p.name}'s order is ready.`,
			options: [
				['Gas up on the way to the pickup', 3, 'Full tank, warm car, hot food.'],
				['Deliver first, gas after', 1, 'You coasted into the station on fumes.'],
				['Run it till it stops', 0, 'It stopped. In the cold. With the food.'],
				['Message the customer it may be late', 2, 'Late, but polite.']
			]
		}),
		houston: (c) => ({
			prompt: `Gas light on. ${c.p.name} just got in: 'Airport, please.'`,
			options: [
				['Quick stop at the gas station on the way', 3, 'Two minutes, full tank, on time.'],
				["Go, there's always gas near the airport", 1, 'There was. You arrived on fumes.'],
				['Run it till it stops', 0, 'It stopped. On the freeway. Hazard lights on.'],
				['Ask if they mind a short stop', 2, 'They do not mind. They buy a snack.']
			]
		})
	}),
	route('riders.route.insist', 'My way or yours?', {
		lagos: (c) => ({
			prompt: `${c.p.name}: 'Follow Ikorodu Road, my oga said so.' Ikorodu Road is solid; Western Avenue is moving.`,
			options: [
				['Explain, and take Western Avenue', 3, "'Ah, you sabi road!' Early."],
				['Ikorodu Road, the passenger is always right', 1, 'The passenger was not right.'],
				['Western Avenue, without saying anything', 2, 'Early, but he complained all the way.'],
				['Argue the whole way there', 0, 'You were right. Nobody enjoyed it.']
			]
		}),
		abuja: (c) => ({
			prompt: ask(c, `'Go through the market road, abeg.' It is flooded; the Kuje road is clear.`),
			options: [
				['Explain, and take the Kuje road', 3, "'Thank you, you sabi this place.'"],
				['The market road, as asked', 1, 'The keke is now a canoe.'],
				['The Kuje road, without explaining', 2, 'Dry, but confused.'],
				['Argue until the rain stops', 0, 'The rain did not stop. Neither did the argument.']
			]
		}),
		london: (c) => ({
			prompt: `${c.p.name} messages: 'Come via Queen's Road, it's quicker.' The app shows it closed.`,
			options: [
				['Reply that it is closed; take the open road', 3, "'Oh! Cheers for that.'"],
				["Try Queen's Road anyway", 1, 'Closed. As promised.'],
				['Take the open road, say nothing', 2, 'Fine, but a confused message later.'],
				['Reply with a long essay on roads', 0, 'The food went cold while you typed.']
			]
		}),
		toronto: (c) => ({
			prompt: `${c.p.name} messages: 'Take the Gardiner, eh?' The Gardiner is closed for repairs tonight.`,
			options: [
				['Tell them it is closed; take Lake Shore', 3, "'Oh, sorry! Thanks!'"],
				['Try the Gardiner anyway', 1, 'Closed. Detour. Cold food.'],
				['Lake Shore, without replying', 2, 'Fine, but they kept asking.'],
				['Debate the Gardiner', 0, 'Nobody wins a Gardiner debate.']
			]
		}),
		houston: (c) => ({
			prompt: `${c.p.name}: 'Take I-10, it's faster.' I-10 has a crash; the surface streets are clear.`,
			options: [
				['Show the crash on the map; take the surface streets', 3, "'Well, look at that. Thank you!'"],
				['I-10, as asked', 1, 'Thirty minutes behind a crash.'],
				['Surface streets, without saying why', 2, 'On time, but a raised eyebrow.'],
				['Argue about it', 0, 'You were right. The rating was not.']
			]
		})
	})
];

// ================================================================ stops: the danfo (okada L3)

/** the conductor has lost his voice: the route board is in the prompt; call the next three in order */
const STOPS: { board: string[]; at: number }[] = [
	{ board: ['Oshodi', 'Mushin', 'Idi-Araba', 'Ojuelegba', 'Yaba'], at: 0 },
	{ board: ['Yaba', 'Jibowu', 'Fadeyi', 'Onipanu', 'Palmgrove', 'Maryland'], at: 1 },
	{ board: ['Ojuelegba', 'Stadium', 'Alaka', 'Costain', 'Eko Bridge', 'CMS'], at: 1 },
	{ board: ['Ojuelegba', 'Yaba', 'Sabo', 'Oyingbo', 'Otto'], at: 0 }
];
const stops: CardDef[] = STOPS.map((s, k) =>
	steps(F({ id: `riders.stops.${k}`, kind: 'route', minLevel: 3, maxLevel: 3, jobs: ['okada'] }), (c) => {
		const next = s.board.slice(s.at + 1, s.at + 4);
		return {
			title: 'Call the next stops', who: nobody('Your conductor', '🗣️', 'passenger'),
			prompt: `Your conductor has lost his voice. Board: ${s.board.join(' – ')}. You just left ${s.board[s.at]}. Call the next three stops.`,
			steps: next, decoys: [s.board[s.at]],
			react: ['Everybody gets off at somebody else\'s stop. Nobody is amused.', 'Close enough. Only one passenger walks back.', 'One mix-up, quickly fixed.', '"Owa o!" Everybody gets off at the right stop.']
		};
	})
);

// ================================================================ change: Nigeria (fares; at fleet levels, remittances)

const CHANGE_REACT = (c: Ctx, w: Pick<Who, 'She' | 'she' | 'him'> = c): React4 => [
	`${w.She} counts it and looks at you. 'Check am again.'`,
	`${w.She} smiles. You dashed ${w.him} ₦10.`,
	`Correct, but ${w.she} is still counting your ₦20 notes.`,
	drives(c) ? "'Correct change! God bless you.'" : "'Correct, Oga. Na why we like you.'"
];
/** at fleet levels the person is one of your riders, never a regular customer */
const rider = (c: Ctx): Who => withPron(c.other('rider'));
const RIDER = () => nobody('Your rider', '🏍️', 'rider');
const boss = (c: Ctx) => !drives(c);
/** a fare in naira for this ride and level: okada and keke hops, the danfo, the car */
const fare = (c: Ctx, label: string) => {
	const v = ride(c);
	return v === 'car' ? c.int(label, 25, 60) * 100 + c.one(label + 'h', [0, 50]) : v === 'danfo' ? c.int(label, 3, 9) * 100 : v === 'keke' ? c.int(label, 3, 8) * 100 : c.int(label, 6, 15) * 100;
};
const notesFor = (x: number) => Math.ceil((x + 10) / 1000) * 1000;

const changes: CardDef[] = [
	change(F({ id: 'riders.change.fare', cities: ['lagos', 'abuja'] }), (c) => {
		if (boss(c)) {
			const w = rider(c);
			const due = c.one('due', [4000, 5000, 6000]);
			const paid = due + c.one('x', [500, 1000, 1500]) + 1000;
			return { title: 'Daily remittance', who: RIDER(), prompt: `${w.name} remits for the day. The deal is ${c.m(due)}. ${w.She} hands you ${c.m(paid)}. Give the change.`, total: NGN(paid - due), react: CHANGE_REACT(c, w) };
		}
		const f = fare(c, 'f');
		const paid = notesFor(f);
		return { title: 'Count the change', who: whoOf(c, 'passenger'), prompt: `The fare is ${c.m(f)}. ${c.p.name} gives you ${c.m(paid)}.`, total: NGN(paid - f), react: CHANGE_REACT(c), recall: recall(c) };
	}),
	change(F({ id: 'riders.change.bench', cities: ['lagos', 'abuja'] }), (c) => {
		if (boss(c)) {
			const w = rider(c);
			const n = c.int('n', 3, 6);
			const levy = c.one('l', [200, 300, 500]);
			const paid = notesFor(n * levy);
			return { title: 'Park dues', who: RIDER(), prompt: `${w.name} pays the park's daily dues for ${n} riders, ${c.m(levy)} each, with ${c.m(paid)}.`, total: NGN(paid - n * levy), react: CHANGE_REACT(c, w) };
		}
		const n = c.int('n', 2, 3);
		const f = c.int('f', 3, 6) * 100;
		const paid = notesFor(n * f);
		return { title: 'One pays for all', who: whoOf(c, 'passenger'), prompt: `${n} passengers, ${c.m(f)} each. ${c.p.name} pays for all of them with ${c.m(paid)}.`, total: NGN(paid - n * f), react: CHANGE_REACT(c), recall: recall(c) };
	}),
	change(F({ id: 'riders.change.bargain', cities: ['lagos', 'abuja'] }), (c) => {
		if (boss(c)) {
			const w = rider(c);
			const part = c.one('p', [1500, 2500, 3500]);
			const paid = notesFor(part);
			return { title: 'Spare parts money', who: RIDER(), prompt: `${w.name} bought a new chain for ${c.m(part)} from ${w.her} own pocket. You owe ${w.him} that. You have ₦1,000 notes and small change. Pay ${w.him}.`, total: NGN(part), react: CHANGE_REACT(c, w) };
		}
		const asked = fare(c, 'a') + 200;
		const agreed = asked - c.one('d', [100, 200]);
		const paid = notesFor(agreed);
		return { title: 'After the haggle', who: whoOf(c, 'passenger'), prompt: `You said ${c.m(asked)}. After small talk, ${c.m(agreed)}. ${c.p.name} pays ${c.m(paid)}.`, total: NGN(paid - agreed), react: CHANGE_REACT(c), recall: recall(c) };
	}),
	change(F({ id: 'riders.change.split', cities: ['lagos', 'abuja'] }), (c) => {
		if (boss(c)) {
			const w = rider(c);
			const fuel = c.one('f', [3000, 4000, 4500]);
			const paid = fuel + c.one('x', [500, 1000, 2000]);
			return { title: 'Fuel for the fleet', who: RIDER(), prompt: `You sent ${w.name} with ${c.m(paid)} to buy fuel. It cost ${c.m(fuel)}. ${w.She} says ${w.she} has your change. Count what ${w.she} should give back.`, total: NGN(paid - fuel), react: CHANGE_REACT(c, w) };
		}
		const f = fare(c, 'f');
		const coins = c.one('c', [100, 200, 300]);
		const paid = notesFor(f) + coins;
		return { title: 'Odd money', who: whoOf(c, 'passenger'), prompt: `The fare is ${c.m(f)}. ${c.p.name} gives you ${c.m(paid)}: 'So you go give me round change.'`, total: NGN(paid - f), react: CHANGE_REACT(c), recall: recall(c) };
	}),
	change(F({ id: 'riders.change.return', cities: ['lagos', 'abuja'] }), (c) => {
		if (boss(c)) {
			const w = rider(c);
			const hire = c.one('h', [5000, 6000, 7000]);
			const days = c.int('d', 2, 3);
			const paid = notesFor(hire * days);
			return { title: 'Hire purchase', who: RIDER(), prompt: `${w.name} pays ${days} days of bike hire at ${c.m(hire)} a day with ${c.m(paid)}.`, total: NGN(paid - hire * days), react: CHANGE_REACT(c, w) };
		}
		const f = fare(c, 'f');
		const back = f - c.one('b', [100, 200]);
		const paid = notesFor(f + back);
		return { title: 'There and back', who: whoOf(c, 'passenger'), prompt: `${c.p.name} goes and comes back: ${c.m(f)} there, ${c.m(back)} back. ${c.She} pays both with ${c.m(paid)}.`, total: NGN(paid - f - back), react: CHANGE_REACT(c), recall: recall(c) };
	}),
	change(F({ id: 'riders.change.load', cities: ['lagos', 'abuja'] }), (c) => {
		if (boss(c)) {
			const w = rider(c);
			const fine = c.one('f', [1500, 2000, 2500]);
			const paid = notesFor(fine);
			return { title: 'Repairs, paid back', who: RIDER(), prompt: `${w.name} pays back the ${c.m(fine)} you spent on ${w.her} broken mirror, with ${c.m(paid)}.`, total: NGN(paid - fine), react: CHANGE_REACT(c, w) };
		}
		const f = fare(c, 'f');
		const bag = c.one('b', [100, 200, 300]);
		const paid = notesFor(f + bag);
		return { title: 'Fare and a load', who: whoOf(c, 'passenger'), prompt: `The fare is ${c.m(f)} plus ${c.m(bag)} for ${c.her} bag of rice. ${c.p.name} pays ${c.m(paid)}.`, total: NGN(paid - f - bag), react: CHANGE_REACT(c), recall: recall(c) };
	})
];

// ================================================================ reply: Nigeria, driving (okada L1-4, the Abuja keke L1-2)

/** registers one passenger card twice: Lagos (okada, L1-4) and Abuja (keke, L1-2) */
function ng(id: string, body: (c: Ctx, abj: boolean) => { title: string; prompt: string; options: Opt[]; react: React4 }, o: { minLevel?: 1 | 2 | 3 | 4; maxLevel?: 1 | 2 | 3 | 4; lagosOnly?: true } = {}): CardDef[] {
	const make = (abj: boolean) =>
		choice(F({ id: `${id}.${abj ? 'abj' : 'lag'}`, kind: 'reply', jobs: [abj ? 'abjKeke' : 'okada'], minLevel: o.minLevel ?? 1, maxLevel: abj ? 2 : (o.maxLevel ?? 4) }), (c) => {
			const b = body(c, abj);
			return { title: b.title, who: whoOf(c, 'passenger'), prompt: b.prompt, options: upto(c, b.options), react: b.react, recall: recall(c) };
		});
	return o.lagosOnly ? [make(false)] : [make(false), make(true)];
}
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];

const ngReplies: CardDef[] = [
	...ng('riders.reply.price', (c, abj) => {
		const usual = abj ? 300 : 500, now = abj ? 500 : 800;
		return {
			title: 'The price is the price', prompt: `${c.p.name}: '${abj ? 'Park to market' : 'Ojuelegba to Yaba'} na ${c.m(usual)}. Every day na ${c.m(usual)}.' Fuel went up last week.`,
			options: [
				[`Fuel has gone up, ${c.p.g === 'f' ? 'my sister' : 'my brother'}. ${c.m(now)}, like everybody.`, 3, `${c.She} sighs, and climbs on. 'This country.'`],
				[`Okay, ${c.m(usual)}, enter.`, 1, 'You arrive. Your fuel gauge sighs.'],
				[`Na ${c.m(now * 2)} or trek.`, 0, `${c.She} treks. Very fast. Out of spite.`],
				[`${c.m(now - 100)}, because you be my customer.`, 2, `${c.She} smiles. You lose small, you keep a customer.`]
			],
			react: R4('They walk.', 'Cheap ride.', 'A deal.', 'Fair price, no wahala.')
		};
	}),
	...ng('riders.reply.slow', (c) => ({
		title: 'Not so fast', prompt: `${c.p.name}: 'Abeg no fast o, I get pikin for house.'`,
		options: [
			["No wahala, I'll drive gently. We'll get there.", 3, `${c.She} relaxes. 'God bless you, my driver.'`],
			['Hold tight, we dey fly!', 0, `${c.She} holds tight. ${c.She} also prays. Loudly.`],
			['If you want slow, take a bus.', 1, `${c.She} does not take a bus. ${c.She} takes offence.`],
			['Slow? I be the slowest driver for Lagos.', 2, "A laugh. Then a calm ride."]
		],
		react: R4('A tense ride.', 'Grumbling all the way.', 'A calm ride.', 'Calm and safe.')
	})),
	...ng('riders.reply.later', (c) => ({
		title: 'Pay when we reach', prompt: `${c.p.name}: 'I go pay when we reach. My money dey my sister hand.'`,
		options: [
			['Okay, but call her to wait outside for us.', 3, "The sister is waiting with the money. Smooth."],
			['Pay first or come down.', 2, `${c.She} finds the money in ${c.her} other pocket. Hmm.`],
			['Free ride today, I be Father Christmas.', 1, 'Very generous. Your landlord is not Father Christmas.'],
			['Oya, come down for this junction.', 0, `${c.She} comes down. In the middle of the road.`]
		],
		react: R4('Awkward.', 'A free ride.', 'Paid.', 'Paid, on the dot.')
	})),
	...ng('riders.reply.goat', (c) => ({
		title: 'Will it all fit?', prompt: `${c.p.name} has a bag of rice, three bags of shopping and one goat. 'E go fit.'`,
		options: [
			['The rice can come, small extra. The goat cannot.', 3, `${c.She} agrees. The goat takes a separate ride.`],
			['Everything go fit, enter!', 0, 'The goat disagrees. Loudly. In traffic.'],
			['Na goat be passenger now?', 1, "'Na my sister's goat!' That explains nothing."],
			['Take a bus with your goat.', 2, 'Fair. The goat is not offended.']
		],
		react: R4('The goat won.', 'A laugh, no ride.', 'Fair enough.', 'Safe and sorted.')
	})),
	...ng('riders.reply.where', (c) => ({
		title: 'Where are we going?', prompt: `${c.p.name} climbs on, already on the phone: 'I'm almost there!' ${c.She} has not said where.`,
		options: [
			[`Excuse me, ${c.p.g === 'f' ? 'ma' : 'sir'}, where exactly are we going?`, 3, `'Oh! Sorry. Second gate.' Easy.`],
			['Tell them you are almost there.', 1, "You are not almost there. You don't know where there is."],
			['Na lie you dey tell am.', 0, `${c.She} hangs up on them and glares at you.`],
			['Start riding and hope.', 2, `${c.She} points eventually. You get there.`]
		],
		react: R4('Awkward ride.', 'Lost a bit.', 'Got there.', 'Straight there.')
	})),
	...ng('riders.reply.helmet', (c) => ({
		title: 'Wear the helmet', prompt: `${c.p.name} pushes away the spare helmet: 'E go scatter my hair. I just make am.'`,
		options: [
			['Your hair go survive. Your head no get spare.', 3, `${c.She} laughs and puts it on. Hair survives.`],
			['Okay, no helmet. Hold tight.', 0, 'No helmet. Every pothole feels personal.'],
			['I get hairnet inside the helmet.', 2, `${c.She} considers it. ${c.She} wears it.`],
			['Na your head, na your choice.', 1, `${c.She} wears it, but ${c.she} is not happy.`]
		],
		react: R4('A risky ride.', 'Helmet on, grumbling.', 'Helmet on.', 'Helmet on, hair fine.')
	}), { maxLevel: 1, lagosOnly: true }),
	...ng('riders.reply.rain', (c) => ({
		title: 'Rain is falling', prompt: `Heavy rain starts mid-ride. ${c.p.name}: 'Abeg, cover me!'`,
		options: [
			['We go stop under the bridge until it eases.', 3, 'Ten dry minutes, then a smooth ride.'],
			['Keep riding, rain no dey kill.', 0, 'Rain does not kill. Potholes full of rain might.'],
			['Use your bag as umbrella.', 1, `The bag is soaked. So is ${c.she}.`],
			['Slow down and keep going carefully.', 2, 'Wet, but safe.']
		],
		react: R4('Soaked and shaken.', 'Wet.', 'Wet, but safe.', 'Dry and safe.')
	}), { maxLevel: 2 }),
	...ng('riders.reply.app', (c) => ({
		title: 'Follow the app', prompt: `${c.p.name}: 'Oga, follow the app, no follow your mind.' The app wants Third Mainland. It is solid.`,
		options: [
			['Show her the traffic and ask which she prefers.', 3, `'Ah, okay. Your way.' Early.`],
			['Trust me, I sabi road.', 1, `${c.She} does not trust you. ${c.She} does arrive.`],
			['Okay, Third Mainland.', 2, 'Slow, but no argument.'],
			['My mind never miss road.', 0, 'Your mind took the long way. Very long.']
		],
		react: R4('Long ride.', 'Arrived, unhappy.', 'Slow, no wahala.', 'Early and agreed.')
	}), { minLevel: 4, lagosOnly: true }),
	...ng('riders.reply.ac', (c) => ({
		title: 'Can you on the AC?', prompt: `${c.p.name}: 'Can you on the AC?' The AC died in 2019.`,
		options: [
			['Sorry, the AC is down. Let me wind the windows.', 3, `${c.She} appreciates the honesty, and the breeze.`],
			['AC dey, na natural AC.', 1, `${c.She} laughs. ${c.She} is still hot.`],
			['Pay extra make I fix am now.', 0, `${c.She} does not pay extra.`],
			['I go on the fan for you.', 2, 'There is no fan. There is a hand fan. It helps.']
		],
		react: R4('Hot and cross.', 'Hot, but laughing.', 'Cooler.', 'Honest and breezy.')
	}), { minLevel: 4, lagosOnly: true })
];

// ================================================================ reply: Nigeria, running the park (okada L5, the Abuja keke L3-5)

function bossCard(id: string, body: (c: Ctx, abj: boolean) => { title: string; prompt: string; options: Opt[]; react: React4 }): CardDef[] {
	return (['lagos', 'abuja'] as const).map((city) =>
		choice(F({ id: `${id}.${city === 'abuja' ? 'abj' : 'lag'}`, kind: 'reply', jobs: [city === 'abuja' ? 'abjKeke' : 'okada'], minLevel: city === 'abuja' ? 3 : 5 }), (c) => {
			const b = body(c, city === 'abuja');
			return { title: b.title, who: whoOf(c, 'rider'), prompt: b.prompt, options: b.options, react: b.react };
		}, { useRegular: false })
	);
}
const bossReplies: CardDef[] = [
	...bossCard('riders.reply.short', (c, abj) => ({
		title: 'A slow day', prompt: `${c.p.name}: 'Oga, today slow, na ${c.m(3000)} I get.' The deal is ${c.m(5000)} a day.`,
		options: [
			[`Pay ${c.m(3000)} today. We sort the rest this week.`, 3, `'Thank you, Oga.' ${c.She} pays it all by Friday.`],
			[`${c.m(5000)} or park the ${abj ? 'keke' : 'bike'}.`, 1, `${c.She} pays. ${c.She} also starts looking for another boss.`],
			['Forget the rest.', 2, 'Kind, but the loan on the fleet does not forget.'],
			['Turn your pocket. Show me.', 0, 'A pocket full of receipts and a sad biscuit.']
		],
		react: R4('Bad blood.', 'Paid, resentfully.', 'Kind, costly.', 'Fair and sorted.')
	})),
	...bossCard('riders.reply.quarrel', (c, abj) => ({
		title: 'Two riders, one fare', prompt: `Two of your riders are shouting over one passenger at the ${abj ? 'park' : 'junction'}.`,
		options: [
			['The passenger chooses. The next fare goes to the other one.', 3, 'Quiet returns. The passenger is relieved.'],
			['Both of you, park for today.', 1, 'Quiet, and no money for anybody.'],
			['Whoever shouts louder wins.', 0, 'The whole junction joins in. Now it is a concert.'],
			['Toss a coin.', 2, 'Fair. Weird, but fair.']
		],
		react: R4('Chaos.', 'Quiet and poor.', 'Fair.', 'Peace.')
	})),
	...bossCard('riders.reply.baby', (c) => ({
		title: 'A new baby', prompt: `${c.p.name}: 'Oga, my wife don born! I need two days.'`,
		options: [
			['Congratulations! Take two days. Bring the photo.', 3, 'Two days later: the photo, and a loyal rider.'],
			['One day. The bike no dey rest.', 1, 'He takes two anyway.'],
			['Who go ride the bike?', 0, 'He looks at you like you are the bike.'],
			['Take two days; I find somebody for the bike.', 2, 'Kind and practical.']
		],
		react: R4('Cold.', 'Grudging.', 'Kind.', 'A loyal rider for life.')
	})),
	...bossCard('riders.reply.taskforce', (c, abj) => ({
		title: 'The task force came', prompt: `${c.p.name}: '${abj ? 'Chairman' : 'Oga'}, the task force came again. They took ${abj ? 'one keke' : 'two bikes'}.'`,
		options: [
			['What did they ask for? Let us get our papers in order.', 3, 'Papers sorted. Everything comes back, with a receipt.'],
			['Settle them.', 0, 'You settled them on Monday. They came back on Tuesday.', 'bribe'],
			['Na who send them?', 1, 'Nobody knows. They are still gone.'],
			['Stay off the roads they are closing.', 2, 'Fewer fares, no more seizures.']
		],
		react: R4('Gone again.', 'Still gone.', 'Safer.', 'Sorted, properly.')
	})),
	...bossCard('riders.reply.new', (c, abj) => ({
		title: 'A new rider', prompt: `${c.p.name} wants a ${abj ? 'keke' : 'bike'} on hire: 'I go pay ${c.m(6000)} every day. I sabi ride well well.'`,
		options: [
			['Show me your licence, then a test ride.', 3, 'The licence is real. The test ride is smooth. Welcome.'],
			['Collect the key, go.', 1, `${c.She} goes. You will see the ${abj ? 'keke' : 'bike'} again. Probably.`],
			['Bring a guarantor first.', 2, 'Sensible. Slow, but sensible.'],
			['No new riders. The road is full.', 0, 'He works for the park across the road now.']
		],
		react: R4('Lost a rider.', 'Risky.', 'Careful.', 'Good hire.')
	})),
	...bossCard('riders.reply.scrape', (c) => ({
		title: 'A scrape at the junction', prompt: `${c.p.name} scraped a car at the junction. The car owner is shouting.`,
		options: [
			['First, are you hurt? Then we talk calmly with the owner.', 3, 'Nobody hurt. A fair price for the scratch.'],
			['Run, I go handle am.', 0, 'The owner has his plate number. And a cousin.'],
			['Shout back louder.', 0, 'Now there are two problems.'],
			['Offer to pay for the scratch.', 2, 'Fair, but nobody checked the rider.']
		],
		react: R4('Worse.', 'Messy.', 'Sorted.', 'Calm and sorted.')
	}))
];

// ================================================================ reply: abroad

function abroad(city: Abroad, id: string, role: string, body: (c: Ctx) => { title: string; prompt: string; options: Opt[]; react: React4 }, regular?: string): CardDef {
	return choice(F({ id, kind: 'reply', cities: [city], ...(regular ? { regular } : {}) }), (c) => {
		const b = body(c);
		return { title: b.title, who: whoOf(c, role), prompt: b.prompt, options: upto(c, b.options), react: b.react, recall: recall(c) };
	});
}
const UK_REACT = R4('Ouch. One star.', 'Fair enough.', 'Cheers.', 'Lovely, cheers!');
const CA_REACT = R4('Sorry. That was rough.', 'Okay, sorry, thanks.', 'Thanks!', 'Thanks so much!');
const US_REACT = R4('Yikes.', 'Alright then.', 'Thanks!', 'You made my day.');

const londonReplies: CardDef[] = [
	abroad('london', 'riders.reply.uk.camera', 'customer', (c) => ({
		title: 'Leave it outside', prompt: `${c.p.name} at the door intercom: 'I said leave it outside. I'm watching you on the doorbell camera.'`,
		options: [
			['Leaving it on the step now. Enjoy your meal!', 3, "'Cheers.' A thumbs up through the camera."],
			['Wave at the camera.', 2, 'The camera waves back. Sort of.'],
			['Eat one chip, for the camera.', 0, 'The camera saw. The camera remembers.'],
			['Ring the bell again to be sure.', 1, "'I SAID LEAVE IT OUTSIDE.'"]
		],
		react: UK_REACT
	})),
	abroad('london', 'riders.reply.uk.back', 'customer', (c) => ({
		title: 'Come round the back', prompt: `${c.p.name} on the phone: 'The buzzer's broken, come round the back.' There is no back.`,
		options: [
			['Ask where exactly to meet them.', 3, "'Oh, the side gate! Sorry, love.'"],
			['Look for the back for ten minutes.', 1, 'There is still no back.'],
			['Leave it by the front door.', 2, 'They found it. Eventually.'],
			['Climb the fence.', 0, 'The neighbour has questions. And a dog.']
		],
		react: UK_REACT
	})),
	abroad('london', 'riders.reply.uk.flat', 'customer', (c) => ({
		title: 'Flat 4B?', prompt: `A neighbour opens the door: 'Flat 4B? There is no Flat 4B.' The order says 4B.`,
		options: [
			['Call the customer to check the address.', 3, "'Sorry! It's 4D. The B is a D.'"],
			['Leave it with the neighbour.', 1, 'The neighbour enjoys the curry very much.'],
			['Knock on every door.', 2, 'You find them on the third floor.'],
			['Leave it on the stairs.', 0, 'Somebody on the stairs enjoys it.']
		],
		react: UK_REACT
	})),
	abroad('london', 'riders.reply.uk.mayo', 'customer', (c) => ({
		title: 'Extra garlic mayo', prompt: `${c.p.name}: 'Where's my extra garlic mayo?' It was not on the order.`,
		options: [
			["Sorry, it wasn't on the order. The app can sort it.", 3, "'Ah. My mistake. Cheers.'"],
			['The mayo is in your heart.', 1, 'They do not want the mayo in their heart.'],
			["That's the restaurant, not me.", 2, 'True, but chilly.'],
			['Shrug and leave.', 0, 'One star, and a long review.']
		],
		react: UK_REACT
	})),
	abroad('london', 'riders.reply.uk.bins', 'customer', (c) => ({
		title: 'One small favour', prompt: `${c.p.name}: 'While you're here, could you take my bins out?'`,
		options: [
			['Sorry, three more drops tonight. Have a good one!', 3, "'Fair enough! Cheers.'"],
			['Take the bins out.', 1, 'Very kind. The next order is now cold.'],
			['Laugh and walk off.', 0, 'One star. They were serious.'],
			['Only if you tip in bins.', 2, 'They laugh. They tip in pounds.']
		],
		react: UK_REACT
	})),
	abroad('london', 'riders.reply.uk.funke', 'customer', (c) => ({
		title: 'Did you eat?', prompt: "Aunty Funke opens the door: 'You are delivering food? Did you eat? Come in, take jollof.'",
		options: [
			['Thank you, Aunty! Two more drops. Save me some?', 3, "'I will save you a plate. And call your mother.'"],
			['Come in and eat.', 1, 'Lovely jollof. Two very cold deliveries.'],
			['No thank you, ma.', 2, "'Hmm. Too skinny.'"],
			['Is it party jollof?', 0, "'You came to my house to ask that?'"]
		],
		react: R4("'Hmm.'", "'Okay.'", "'God bless you.'", "'God bless you, my dear.'")
	}), 'auntyF'),
	abroad('london', 'riders.reply.uk.shola', 'customer', (c) => ({
		title: 'After a night shift', prompt: "Shola, in scrubs, at the door: 'Please tell me that is jollof. I've been on since seven.'",
		options: [
			["It is. Hot and complete. Rest well!", 3, "'You're an angel. Peckham's finest.'"],
			['It might be jollof.', 1, "'MIGHT?'"],
			['It is pizza.', 0, 'She looks at the bag. She looks at you. It is jollof.'],
			['Long shift? Same here.', 2, "'Respect. Go home soon.'"]
		],
		react: UK_REACT
	}), 'shola')
];

const torontoReplies: CardDef[] = [
	abroad('toronto', 'riders.reply.ca.buzzer', 'customer', (c) => ({
		title: 'Just come up', prompt: `Buzzer 1402 doesn't work. ${c.p.name} texts: 'Just come up.' The door is locked.`,
		options: [
			['Can you meet me in the lobby? The door is locked.', 3, "'Oh, sorry! Coming down!'"],
			['Wait for someone to open the door.', 1, 'Twenty minutes. A dog walker lets you in.'],
			['Leave it outside the main door.', 2, 'They find it. It is a bit cold.'],
			['Climb in a window.', 0, 'No.']
		],
		react: CA_REACT
	})),
	abroad('toronto', 'riders.reply.ca.fob', 'customer', (c) => ({
		title: 'Bring it up to 3204', prompt: `${c.p.name}: 'Sorry, can you bring it up to 3204?' The elevator needs a fob.`,
		options: [
			["The elevator needs a fob. I'll wait by the elevators.", 3, "'Sorry! On my way!'"],
			['Take the stairs to floor 32.', 1, 'You arrive. You need a moment. And a cardio plan.'],
			['Leave it with the concierge.', 2, 'Sensible. A bit slower for them.'],
			['Follow a resident in.', 0, 'The concierge has questions.']
		],
		react: CA_REACT
	})),
	abroad('toronto', 'riders.reply.ca.cold', 'customer', (c) => ({
		title: 'Is it cold?', prompt: `${c.p.name}: 'Sorry, is it cold?' It's minus twenty-five. The food rode in the insulated bag.`,
		options: [
			['Still hot. The bag works harder than me.', 3, "'Ha! Thanks so much!'"],
			['Everything is cold. It is Canada.', 1, 'True. Unhelpful, but true.'],
			["I don't know, I didn't check.", 0, 'They check. It is fine. They are unsure.'],
			['It should be fine, it was sealed.', 2, "'Okay, thanks!'"]
		],
		react: CA_REACT
	})),
	abroad('toronto', 'riders.reply.ca.rush', 'customer', (c) => ({
		title: 'Ten minutes or else', prompt: `${c.p.name} messages: 'Five stars if it's here in ten minutes!' The app says eighteen.`,
		options: [
			["I'll be there as fast as the roads safely allow.", 3, "'Fair, eh. Thanks!'"],
			['Run the yellow lights.', 0, 'You are stopped. The food waits with you.'],
			['Reply with a thumbs up, say nothing.', 2, 'They hoped for ten. They got eighteen.'],
			['Ignore the message.', 1, 'Eighteen minutes. A neutral rating.']
		],
		react: CA_REACT
	})),
	abroad('toronto', 'riders.reply.ca.concierge', 'customer', (c) => ({
		title: 'Ring the concierge', prompt: `${c.p.name}: 'Ring the concierge, eh?' The concierge desk is empty: back in fifteen minutes.`,
		options: [
			['Call the customer and ask them to come down.', 3, "'Oh! Sure, sorry, two minutes.'"],
			['Wait fifteen minutes.', 1, 'You wait. The next order cools.'],
			['Leave it on the desk with a note.', 2, 'They find it. Fine.'],
			['Leave it on the floor.', 0, 'A small dog finds it first.']
		],
		react: CA_REACT
	})),
	abroad('toronto', 'riders.reply.ca.seun', 'customer', (c) => ({
		title: 'Where in Naija?', prompt: "Seun opens the door: 'Bro, you're Nigerian? Where in Naija? Lagos? Abeg come in, you look cold.'",
		options: [
			["Lagos! Thanks, bro, but I've got more drops.", 3, "'Respect. Express Entry, keep pushing.'"],
			['Come in for a long gist.', 1, 'Great gist. Two cold deliveries.'],
			['Abuja, actually.', 2, "'Ah, the big men.' He laughs."],
			['Not Nigerian. Just tanned.', 0, 'He looks at you for a long time.']
		],
		react: CA_REACT
	}), 'seun')
];

const houstonReplies: CardDef[] = [
	abroad('houston', 'riders.reply.us.ghana', 'passenger', (c) => ({
		title: 'From Africa?', prompt: `${c.p.name}: 'Y'all from Africa? My cousin went to Ghana!'`,
		options: [
			['Nigeria! Next door to Ghana. Did your cousin try the jollof?', 3, "'He did! He won't stop talking about it!'"],
			['Africa is a big place.', 2, "'Oh, for sure. Where you from?'"],
			['Ghana is not Africa, it is Ghana.', 0, 'That is not true. The ride gets quiet.'],
			['Was it the jollof that sent him back?', 1, 'A confused laugh.']
		],
		react: US_REACT
	})),
	abroad('houston', 'riders.reply.us.playlist', 'passenger', (c) => ({
		title: 'My playlist', prompt: `${c.p.name}: 'Can you play my playlist? It's six hours long.' The ride is twenty minutes.`,
		options: [
			['Sure, connect it. We get twenty minutes of it.', 3, 'The best twenty minutes of the playlist.'],
			['Only afrobeats in this car.', 1, 'They tolerate it. They tap their foot, a bit.'],
			['No music, the AC is loud.', 0, 'A silent, chilly ride.'],
			['Play it, but on low.', 2, 'Fine. Background vibes.']
		],
		react: US_REACT
	})),
	abroad('houston', 'riders.reply.us.ac', 'passenger', (c) => ({
		title: "It's a hundred out", prompt: `${c.p.name}: 'Crank that AC, it's a hundred out.'`,
		options: [
			['Cranking it. Cold water in the back if you need it.', 3, "'Bless you. Five stars.'"],
			['This is cool, compared to Lagos.', 1, "'This is not cool.'"],
			['The AC uses gas, so no.', 0, 'A very hot, very long ride.'],
			['Turning it up a bit.', 2, "'Thanks, hon.'"]
		],
		react: US_REACT
	})),
	abroad('houston', 'riders.reply.us.five', 'passenger', (c) => ({
		title: 'Five of us', prompt: `${c.p.name} at the curb with four friends: 'Can you take all five of us?' Your car seats four.`,
		options: [
			["Sorry, four is the most I can take safely.", 3, "'Fair. Two cars it is.'"],
			['Squeeze in, one on a lap.', 0, 'No. Unsafe, and against the rules.'],
			["Book a bigger car in the app.", 2, 'They do. Ten minutes later.'],
			['Five? Who is the smallest?', 1, 'Nobody volunteers. Two cars.']
		],
		react: US_REACT
	})),
	abroad('houston', 'riders.reply.us.drive', 'passenger', (c) => ({
		title: 'Real quick stop', prompt: `${c.p.name}: 'Can we stop at the drive-through? Real quick.'`,
		options: [
			["Sure, if you're okay with the meter running.", 3, "'Deal. Want some fries?'"],
			['No stops, company rules.', 1, 'There is no such rule. They know.'],
			['Only if you buy me a burger.', 0, 'Awkward. One star.'],
			['Quick one, sure.', 2, 'Quick-ish. Fine.']
		],
		react: US_REACT
	})),
	abroad('houston', 'riders.reply.us.titi', 'passenger', (c) => ({
		title: 'Owambe in Alief', prompt: "Titi in full aso-ebi: 'Houston has more Nigerians than Ikeja. Drop me at the owambe in Alief, and hurry.'",
		options: [
			["Alief, sharp sharp. You look great!", 3, "'I know. Thank you. Five stars.'"],
			['Can I come to the party?', 1, "'Do you have aso-ebi?' You do not."],
			['Ikeja is bigger.', 0, "'Say that again?' Silence until Alief."],
			['Owambe? Na correct place.', 2, "'Naija! Hurry o!'"]
		],
		react: US_REACT
	}), 'titi')
];

// ================================================================ fix: the park (Lagos L5, Abuja L3-5) and the Houston car

function parkFix(id: string, body: (c: Ctx, abj: boolean) => { title: string; prompt: string; options: Opt[]; react: React4 }): CardDef {
	return choice(F({ id, kind: 'fix', cities: ['lagos', 'abuja'], minLevel: 3 }), (c) => {
		const b = body(c, c.d.city === 'abuja');
		return { title: b.title, who: RIDER(), prompt: b.prompt, options: b.options, react: b.react };
	});
}
const FIX_REACT = R4('Now it is worse.', 'Harmless, but it is still broken.', 'It works. It cost you.', 'Fixed, cheap and right.');
const veh = (abj: boolean) => (abj ? 'Keke' : 'Bike');
const fixes: CardDef[] = [
	parkFix('riders.fix.cough', (c, abj) => ({
		title: 'It coughs and dies', prompt: `${veh(abj)} No. 3 coughs and dies in every go-slow.`,
		options: [
			['Change the fuel filter', 3, 'It purrs. The filter was black.'],
			['A new spark plug', 2, 'It works. It was the filter, but it works.'],
			['Bang the engine', 1, 'It starts once, out of fear.'],
			['Pray over it', 1, 'Amen. Now change the filter. God is not a mechanic.']
		],
		react: FIX_REACT
	})),
	parkFix('riders.fix.flat', (c, abj) => ({
		title: 'A slow puncture', prompt: `${veh(abj)} No. 5 has a slow puncture. The rider wants to keep going: 'E go reach evening.'`,
		options: [
			['Vulcanizer now: patch it, check the pressure', 3, 'Ten minutes and ₦500. Back on the road.'],
			['A brand new tyre today', 2, 'It works. Your wallet felt it.'],
			['Pump it and go', 1, 'It went flat again by lunchtime.'],
			['Ride it flat to the next stop', 0, 'Now the rim is bent too.']
		],
		react: FIX_REACT
	})),
	parkFix('riders.fix.brake', (c, abj) => ({
		title: 'The brake is soft', prompt: `Rider: 'Oga, the brake dey soft small.' ${abj ? 'The keke' : 'The bike'} is due out in five minutes.`,
		options: [
			['Park it: new pads and check the cable first', 3, 'Firm brakes. A safe rider. Worth the hour.'],
			['Tighten the cable now, garage tonight', 2, 'It holds. Just about.'],
			['Ride today, fix tomorrow', 0, 'He stopped. Eventually. In a gutter.'],
			['Pray for it', 1, 'Amen. Then pads. Brakes do not run on faith.']
		],
		react: FIX_REACT
	})),
	parkFix('riders.fix.battery', (c, abj) => ({
		title: "It won't start", prompt: `${veh(abj)} No. 2 won't start in the morning. The lights are dim.`,
		options: [
			['Clean the battery terminals and charge it', 3, 'Bright lights, first kick. Done.'],
			['A new battery', 2, 'It works. The old one only needed a clean.'],
			['Push-start it every morning', 1, 'Every morning, a small workout.'],
			['A new engine', 0, 'A new engine with an old flat battery. Still dead.']
		],
		react: FIX_REACT
	})),
	parkFix('riders.fix.chain', (c, abj) => ({
		title: 'It keeps slipping', prompt: abj ? 'The keke jerks and the gears slip on every hill.' : 'Bike No. 4: the chain jumps off on every bump.',
		options: [
			[abj ? 'Adjust the clutch cable, check the gears' : 'Tighten and oil the chain, check the sprocket', 3, 'Smooth again. Ten minutes, small money.'],
			[abj ? 'A new gearbox' : 'A new chain and sprockets', 2, 'It works. A lot of money for a loose chain.'],
			['Tell the rider to go slowly', 1, 'Slowly, and still slipping.'],
			[abj ? 'Pour engine oil on everything' : 'Tie it with wire', 0, 'Now it slips and squeals.']
		],
		react: FIX_REACT
	})),
	// Houston: the car (US spelling)
	...([
		['riders.fix.us.tire', 'Tire-pressure light', (c: Ctx) => `On the freeway, the tire-pressure light comes on. ${c.p.name} is in the back.`, [
			['Take the next exit and check the tire', 3, 'Low tire, a gas station pump, back on the road.'],
			['Finish the ride slowly, then check', 2, 'It holds. You check after. Fine.'],
			['Stop on the freeway shoulder', 1, 'Safe enough, but scary with the trucks.'],
			['Ignore it, it is always on', 0, 'It was not always on. Now it is flat.']
		]],
		['riders.fix.us.engine', 'Check-engine light', (c: Ctx) => `The check-engine light comes on mid-ride. The car still drives fine. ${c.p.name} has a flight.`, [
			['Finish the ride, then get it scanned today', 3, 'A loose gas cap. Fixed for free.'],
			['Pull over now and call for help', 2, 'Safe, but the flight was close.'],
			['Cover the light with tape', 0, 'The light is still on. Under the tape.'],
			['Turn the car off and on again', 1, 'The light comes back. It is persistent.']
		]],
		['riders.fix.us.hot', 'Running hot', (c: Ctx) => `100 °F traffic. The engine temperature is climbing. ${c.p.name} is fanning ${c.self}.`, [
			['Pull over safely, engine off, let it cool', 3, 'It cools. Coolant topped up at the station. Safe.'],
			['Turn the AC off and the heater on to the exit', 2, 'It works. Your rider is now a puddle.'],
			['Keep going and hope', 1, 'The needle keeps climbing. Your heart too.'],
			['Open the radiator cap now', 0, 'Never open a hot radiator. Steam everywhere.']
		]],
		['riders.fix.us.storm', 'Wipers losing', (c: Ctx) => `Storm. The wipers can't keep up and water is pooling on the road. ${c.p.name} is quiet.`, [
			['Slow down, lights on, wait somewhere safe', 3, 'Ten minutes later the storm passes. Everyone safe.'],
			['Slow down and keep going carefully', 2, 'Tense, but safe.'],
			['Hazard lights on and keep at speed', 1, 'Everyone can see you. Nobody can stop.'],
			['Speed up to get through it', 0, 'Hydroplaning. You both scream. You stop in time.']
		]],
		['riders.fix.us.mount', 'The phone fell', (c: Ctx) => `The phone mount snapped. The map is on the floor. ${c.p.name} is going somewhere you have never been.`, [
			['Pull over somewhere safe and fix the mount', 3, 'Two minutes. Back on course.'],
			['Ask the rider to read out the directions', 2, 'Fun teamwork. One turn too late.'],
			['Guess the way', 1, 'You did not guess well.'],
			['Drive with the phone in your hand', 0, 'Dangerous, and illegal in Texas.']
		]]
	] as [string, string, (c: Ctx) => string, Opt[]][]).map(([id, title, prompt, options]) =>
		choice(F({ id, kind: 'fix', cities: ['houston'] }), (c) => ({ title, who: whoOf(c, 'passenger'), prompt: prompt(c), options: upto(c, options), react: FIX_REACT }))
	)
];

// ================================================================ sort: the park (Lagos L5, Abuja L4-5)

/** items by level (§3.2 K10): 3 items and 2 places at L1-2, 4 and 3 at L3-4, 5 and 3 at L5 */
function parkSort(id: string, body: (c: Ctx, abj: boolean) => { title: string; prompt: string; places: [string, string, string]; items: [string, number][] }): CardDef {
	return sort(F({ id, cities: ['lagos', 'abuja'], minLevel: 4 }), (c) => {
		const b = body(c, c.d.city === 'abuja');
		const n = c.d.lvl >= 5 ? 5 : 4;
		// keep every place used: take the first item of each place, then the rest in order
		const byPlace = [0, 1, 2].map((p) => b.items.find((x) => x[1] === p)!);
		const rest = b.items.filter((x) => !byPlace.includes(x));
		const items = [...byPlace, ...rest].slice(0, n);
		return {
			title: b.title, who: RIDER(), prompt: b.prompt, places: [...b.places], items,
			react: ['The park is confused. So are the bikes.', 'Two mix-ups. You sort them by lunch.', 'One mix-up, quickly fixed.', 'Everything in its place. The park runs itself.']
		};
	});
}
const sorts: CardDef[] = [
	parkSort('riders.sort.check', (c, abj) => ({
		title: 'Morning check', prompt: `Morning check at the ${abj ? 'park' : 'yard'}. Which ${abj ? 'kekes' : 'bikes'} go out today?`,
		places: ['Road ready', 'Garage first', 'Papers first'],
		items: [['No. 1: tyres good, brakes firm', 0], ['No. 2: brakes soft', 1], ['No. 3: papers expired last week', 2], ['No. 4: lights work, chain oiled', 0], ['No. 5: headlight dead', 1]]
	})),
	parkSort('riders.sort.remit', (c) => ({
		title: "Today's remittance", prompt: `The deal is ${c.m(5000)} a day. Sort today's riders.`,
		places: ['Paid up', 'Owing', 'Day off'],
		items: [[`Musa paid ${c.m(5000)}`, 0], [`Kunle paid ${c.m(3000)}`, 1], ['Femi did not ride: new baby', 2], [`Sani paid ${c.m(5000)}`, 0], [`Tope paid ${c.m(4500)}`, 1]]
	})),
	parkSort('riders.sort.parts', () => ({
		title: 'The parts box', prompt: 'A delivery of spare parts. Put each one in the right box.',
		places: ['Tyres', 'Engine', 'Lights'],
		items: [['Inner tube', 0], ['Spark plug', 1], ['Headlight bulb', 2], ['Air filter', 1], ['Valve cap', 0]]
	})),
	parkSort('riders.sort.book', () => ({
		title: 'The complaints book', prompt: 'This week in the complaints book. What do you do about each one?',
		places: ['Talk to the rider', 'Fix the bike', 'Nothing to do'],
		items: [['Passenger: the rider was rude', 0], ['The seat is torn', 1], ['Passenger: the fare was fair, but she still wants ₦500', 2], ['Rider took a dangerous shortcut', 0], ['The horn does not work', 1]]
	})),
	parkSort('riders.sort.load', (c, abj) => ({
		title: 'Who goes where', prompt: `Passengers waiting at the ${abj ? 'park' : 'rank'}. Which ${abj ? 'keke' : 'line'} takes each one?`,
		places: abj ? ['Market keke', 'University keke', 'Hospital keke'] : ['Yaba line', 'Surulere line', 'Island line'],
		items: abj
			? [['A trader with empty baskets', 0], ['Two students with files', 1], ['A man with a hospital card', 2], ['A woman going to buy tomatoes', 0], ['A lecturer late for class', 1]]
			: [['A student going to the college in Yaba', 0], ['A man going to the stadium', 1], ['A banker going to Marina', 2], ['A trader for the market at Tejuosho', 0], ['A woman going to Adeniran Ogunsanya', 1]]
	})),
	parkSort('riders.sort.papers', () => ({
		title: 'Papers on the wall', prompt: "Riders' papers pinned on the wall. Which need action?",
		places: ['All good', 'Renew this month', 'Off the road today'],
		items: [['Licence valid until next year', 0], ['Licence expires in three weeks', 1], ['Licence expired in March', 2], ['Bike papers valid, all stamped', 0], ['Bike papers expire on Friday', 1]]
	}))
];

// ================================================================ steps: delivery abroad (London moped, Toronto car)

function deliverySteps(id: string, body: (c: Ctx, ldn: boolean) => { title: string; prompt: string; steps: string[] }): CardDef {
	return steps(F({ id, cities: ['london', 'toronto'] }), (c) => {
		const b = body(c, c.d.city === 'london');
		// 3 steps at L1-2, 4 at L3-4, 5 at L5: keep the first and the last, drop from the middle
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		const s = b.steps.length <= n ? b.steps : [...b.steps.slice(0, n - 1), b.steps[b.steps.length - 1]];
		return {
			title: b.title, who: whoOf(c, 'customer'), prompt: b.prompt, steps: s,
			react: ['That order of things went sideways.', 'You got there, with a detour.', 'One swap, no harm done.', 'Smooth, start to finish.']
		};
	});
}
const stepCards: CardDef[] = [
	deliverySteps('riders.steps.pickup', (c, ldn) => ({
		title: 'Collect the order', prompt: `Collecting ${c.p.name}'s order at the counter. In what order?`,
		steps: ['Check the order number with the counter', 'Check the drinks are sealed', 'Hot food in the insulated bag', 'Close the bag', ldn ? 'Bag in the box, then ride' : 'Bag on the seat, then drive']
	})),
	deliverySteps('riders.steps.drop', (c) => ({
		title: 'Contactless drop-off', prompt: `${c.p.name} asked for a contactless drop-off. In what order?`,
		steps: ['Find the right door number', 'Put the bag down at the door', 'Knock or ring', 'Step back two metres', 'Photo, then mark it delivered']
	})),
	deliverySteps('riders.steps.weather', (c, ldn) => ({
		title: ldn ? 'Riding in the rain' : 'Driving in snow', prompt: ldn ? 'Rain is coming down. Before the next delivery, in what order?' : 'Snow overnight. Before your first delivery, in what order?',
		steps: ldn
			? ['Put on your waterproofs', 'Helmet on, visor down', 'Start the moped', 'Check the lights work', 'Pull off slowly']
			: ['Start the car and the defroster', 'Brush the snow off the whole car', 'Scrape the windshield and mirrors', 'Lights on', 'Pull out slowly']
	})),
	deliverySteps('riders.steps.start', (c, ldn) => ({
		title: 'Start the shift', prompt: 'Starting your evening shift. In what order?',
		steps: ldn
			? ['Check the tyres and brakes', 'Helmet on', 'Go online in the app', 'Accept an order', 'Ride to the restaurant']
			: ['Check the tires and wipers', 'Seatbelt on', 'Go online in the app', 'Accept an order', 'Drive to the restaurant']
	})),
	deliverySteps('riders.steps.allergy', (c) => ({
		title: 'Nut allergy', prompt: `${c.p.name}'s order note says: nut allergy. In what order?`,
		steps: ['Read the note in the app', 'Show the note at the counter', 'Wait while they check the bag', 'Keep it apart from other orders', 'Hand it over and mention the note']
	})),
	deliverySteps('riders.steps.noanswer', (c, ldn) => ({
		title: 'Nobody answers', prompt: `${c.p.name} is not answering at the ${ldn ? 'flat' : 'condo'}. In what order?`,
		steps: ['Check you are at the right address', 'Ring the bell again', 'Call the customer', 'Wait out the timer in the app', "Follow the app's instructions"]
	}))
];

const moreAbroad: CardDef[] = [
	abroad('london', 'riders.reply.uk.dog', 'customer', (c) => ({
		title: 'A big dog', prompt: `${c.p.name} opens the door. A very big dog runs out, wagging.`,
		options: [
			["Hold the bag up high and wait for the owner. 'Hello, mate!'", 3, "'Sorry! He's a softie.' Food safe, dog happy."],
			['Run back to the moped.', 1, 'The dog thinks it is a game.'],
			['Give the dog a chip.', 0, 'The dog now owns the order.'],
			['Leave the bag on the wall.', 2, 'Safe-ish. A confused customer.']
		],
		react: UK_REACT
	})),
	abroad('toronto', 'riders.reply.ca.lobby', 'customer', (c) => ({
		title: 'Wrong tower', prompt: `${c.p.name} texts: 'I'm in the other tower, sorry! Can you walk over?' It's minus twenty.`,
		options: [
			["Sure, which entrance? I'll be there in two minutes.", 3, "'Thanks so much, sorry, sorry!'"],
			['Meet me halfway.', 2, 'They meet in the cold. Fine.'],
			["The app says this tower.", 1, "'I know. Sorry.'"],
			['Leave it in the wrong lobby.', 0, 'Somebody else enjoys it.']
		],
		react: CA_REACT
	})),
	abroad('houston', 'riders.reply.us.church', 'passenger', (c) => ({
		title: 'Sunday best', prompt: `${c.p.name}, in a hat and a big dress: 'I'm late for service, baby. Can you go any faster?'`,
		options: [
			["As fast as is safe, ma'am. I know a quicker road.", 3, "'Bless you, child.' On time."],
			['Speed through the yellow lights.', 0, 'Not safe. Not ever.'],
			['They will start without you.', 1, "'Not without me, they won't.'"],
			["Let's take the freeway.", 2, 'A little faster. Fine.']
		],
		react: US_REACT
	}))
];

export default [...routes, ...stops, ...changes, ...ngReplies, ...bossReplies, ...londonReplies, ...torontoReplies, ...houstonReplies, ...fixes, ...sorts, ...stepCards, ...moreAbroad] satisfies CardDef[];
