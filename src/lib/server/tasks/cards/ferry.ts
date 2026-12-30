/**
 * The ferry worker at the Bonny jetty, Port Harcourt (WORK-SPEC §3.3 row 30; §3.4; owner W). Kinds: first, change,
 * steps; route from L3 (the boat captain); fix from L4. Ships with tasks off (O7). The reward is the passenger's dash; in
 * `first` it comes from the boat as a whole.
 * §3.5.4, checked 13 Oct 2026: life jackets on every passenger before the boat moves, never more than the boat's limit,
 * no sailing into a storm, no smoking near fuel, engine off before clearing a propeller (small-craft safety guidance from
 * the RNLI and the US Coast Guard). No agency is named.
 */
import { change, choice, fam, first, nobody, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('ferry');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const JETTY = () => nobody('The jetty', '⛴️', 'passenger');
const NGN = (major: number) => Math.round(major * 100);

// ================================================================ first (pick two from L4)

const FIRST_REACT: React4 = ['The captain stops everything and sorts it himself.', 'The second one was right.', 'Right first. The second was close.', 'Safe and smooth. The boat claps.'];
const firsts: CardDef[] = [
	first(F({ id: 'ferry.first.board' }), () => ({ title: 'Boarding', who: JETTY(), prompt: 'Boarding. What first?', people: [
		['Life jackets on every passenger', 1],
		["Count heads against the boat's limit", 2],
		['Collect the fares', 0],
		['Start the engine', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'ferry.first.storm' }), () => ({ title: 'Dark clouds', who: JETTY(), prompt: 'Dark clouds coming over the water. What first?', people: [
		["Hold the boat at the jetty until it passes", 1],
		['Tell the passengers why', 2],
		['Load the last bags quickly', 0],
		['Go now, before it arrives', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'ferry.first.over' }), () => ({ title: 'One more chance', who: JETTY(), prompt: 'The boat is full. Three more want to board. What first?', people: [
		["Keep to the limit: they take the next boat", 1],
		['Sell them tickets for the next boat', 2],
		['Squeeze them in', 0],
		['Let them sit on the bags', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'ferry.first.fell' }), () => ({ title: 'Someone fell in', who: JETTY(), prompt: 'A passenger slipped into the water at the jetty. What first?', people: [
		['Throw the life ring and shout for help', 1],
		['Keep everyone else back from the edge', 2],
		['Jump in at once', 0],
		['Look for the ticket book', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'ferry.first.child' }), () => ({ title: 'Before we go', who: JETTY(), prompt: 'Just before leaving. What first?', people: [
		['A child with no life jacket', 1],
		['A bag blocking the walkway', 2],
		['A passenger who wants the front seat', 0],
		['The music too loud', 0]
	], react: FIRST_REACT })),
	first(F({ id: 'ferry.first.smoke' }), () => ({ title: 'Smoke', who: JETTY(), prompt: 'Smoke from the engine at the jetty. What first?', people: [
		['Engine off, everyone off the boat', 1],
		['Fire extinguisher ready', 2],
		['Finish loading', 0],
		['Call the owner for permission', 0]
	], react: FIRST_REACT }))
];

// ================================================================ change: tickets

const CHANGE_REACT = (c: Ctx): React4 => [`${c.She} counts it twice. 'Check am again.'`, `${c.She} smiles. You dashed ${c.him} ₦10.`, `Correct, but ${c.she} is still counting the small notes.`, "'Correct! Safe journey to us.'"];
const ticket = (id: string, title: string, body: (c: Ctx) => { prompt: string; total: number }): CardDef =>
	change(F({ id }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'passenger'), prompt: b.prompt, total: NGN(b.total), react: CHANGE_REACT(c) };
	});
const notes = (x: number) => Math.ceil((x + 10) / 1000) * 1000;
const fare = (c: Ctx) => c.int('f', 25, 60) * 100;
const changes: CardDef[] = [
	ticket('ferry.change.one', 'Count the change', (c) => { const f = fare(c), p = notes(f); return { prompt: `A ticket to Bonny is ${c.m(f)}. ${c.p.name} pays ${c.m(p)}.`, total: p - f }; }),
	ticket('ferry.change.bag', 'Ticket and a bag', (c) => { const f = fare(c), b = c.one('b', [200, 300, 500]), p = notes(f + b); return { prompt: `Ticket ${c.m(f)}, plus ${c.m(b)} for the crayfish bag. ${c.p.name} pays ${c.m(p)}.`, total: p - f - b }; }),
	ticket('ferry.change.two', 'Two tickets', (c) => { const f = c.int('f', 15, 35) * 100, p = notes(2 * f); return { prompt: `Two tickets at ${c.m(f)}. ${c.p.name} pays ${c.m(p)}.`, total: p - 2 * f }; }),
	ticket('ferry.change.child', 'A child ticket', (c) => { const f = c.int('f', 25, 50) * 100, k = f / 2, p = notes(f + k); return { prompt: `An adult at ${c.m(f)} and a child at half price. ${c.p.name} pays ${c.m(p)}.`, total: p - f - k }; }),
	ticket('ferry.change.return', 'Return ticket', (c) => { const f = c.int('f', 25, 45) * 100, r = 2 * f - 500, p = notes(r); return { prompt: `A return is two fares less ${c.m(500)}. One fare is ${c.m(f)}. ${c.p.name} pays ${c.m(p)}.`, total: p - r }; }),
	ticket('ferry.change.student', 'Student fare', (c) => { const f = c.int('f', 30, 50) * 100, s = f - 500, p = notes(s); return { prompt: `Students get ${c.m(500)} off the ${c.m(f)} fare. ${c.p.name} shows an ID and pays ${c.m(p)}.`, total: p - s }; })
];

// ================================================================ steps

const STEP_REACT = R4('Out of order. The captain stops and starts again.', 'The first step was right.', 'One swap. Everyone is safe.', 'Textbook. The boat leaves safe and on time.');
const drill = (id: string, title: string, prompt: string, list: string[]): CardDef =>
	steps(F({ id }), (c) => {
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		return { title, who: JETTY(), prompt, steps: list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]], react: STEP_REACT };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	drill('ferry.steps.leave', 'Leaving the jetty', 'Ready to leave. In what order?', ['Life jackets on everyone', 'Count heads', 'Check the fuel', 'Start the engine', 'Untie and go']),
	drill('ferry.steps.load', 'Load the bags', 'Loading the bags. In what order?', ['Heaviest bags first', 'Low in the middle', 'Lighter ones on top', 'Keep the walkway clear', 'Tie them down']),
	drill('ferry.steps.fuel', 'Refuel', 'Refuelling at the jetty. In what order?', ['Engine off', 'No smoking, everyone', 'Fill the tank', 'Wipe any spill', 'Start the engine']),
	drill('ferry.steps.dock', 'Docking at Bonny', 'Arriving at Bonny. In what order?', ['Slow down', 'Come alongside gently', 'Tie the rope', 'Engine off', 'Help passengers off']),
	drill('ferry.steps.overboard', 'Person in the water', 'Someone falls in. In what order?', ["Shout 'Person in the water!'", 'Throw the life ring', 'Keep your eyes on them', 'Turn the boat back slowly', 'Pull them in from the side']),
	drill('ferry.steps.close', 'End of the day', 'Last boat is in. In what order?', ['Passengers off', 'Count the life jackets', 'Empty the rubbish', 'Cover the engine', 'Lock up the ticket stall'])
];

// ================================================================ route (L3+: the captain)

const ROUTE_REACT = R4('The boat sticks or turns back. A long day.', 'Slow, but safe.', 'Safe and steady.', 'Safe and on time. The passengers clap.');
const leg = (id: string, prompt: string, options: Opt[]): CardDef =>
	choice(F({ id, kind: 'route', minLevel: 3 }), (c) => ({ title: 'Which way?', who: JETTY(), prompt, options: upto(c, options), react: ROUTE_REACT }), { useRegular: false });
const routes: CardDef[] = [
	leg('ferry.route.tide', 'The tide is low on the short channel. The long channel is deep.', [['The long, deep channel', 3], ['Wait an hour for the tide', 2], ['The short channel, slowly', 1], ['The short channel at full speed', 0]]),
	leg('ferry.route.storm', 'Rain and wind are coming from the open water.', [['Stay close to the shore, slow', 3], ['Wait at the jetty', 2], ['The usual route, faster', 1], ['Straight across the open water', 0]]),
	leg('ferry.route.net', 'Fishing nets are stretched across the main channel today.', [['Go round by the side channel', 3], ['Wait for the fishermen to lift them', 2], ['Slow through a gap', 1], ['Straight through the nets', 0]]),
	leg('ferry.route.fog', 'Morning fog on the river. You can see fifty metres.', [['Slow, lights on, horn every minute', 3], ['Wait for the fog to lift', 2], ['Follow another boat closely', 1], ['Usual speed', 0]]),
	leg('ferry.route.evening', 'The last boat. It will be dark before Bonny.', [['Leave now, lights on, the marked channel', 3], ['Cancel and leave tomorrow', 2], ['Take the shortcut by the mangroves', 1], ['Wait until after dark', 0]]),
	leg('ferry.route.traffic', 'A big ship is coming down the main channel.', [['Keep to the side and let it pass', 3], ['Stop and wait', 2], ['Cross ahead of it quickly', 1], ['Stay in the middle', 0]])
];

// ================================================================ fix (L4+)

const FIX_REACT = R4('Now it is worse. The passengers start praying.', 'Harmless, but still broken.', 'It works. It cost you.', 'Fixed, safe and cheap.');
const repair = (id: string, prompt: string, options: Opt[]): CardDef =>
	choice(F({ id, kind: 'fix', minLevel: 4 }), () => ({ title: 'Engine trouble', who: JETTY(), prompt, options, react: FIX_REACT }), { useRegular: false });
const fixes: CardDef[] = [
	repair('ferry.fix.plug', 'The outboard sputters and dies at idle.', [['Clean the spark plug', 3, 'It purrs.'], ['A new engine', 2, 'It works. Very expensive for a plug.'], ['Pull the cord harder', 1, 'Your arm is tired. It sputters.'], ['Pray over it', 1, 'Amen. Now clean the plug. God is not a mechanic.']]),
	repair('ferry.fix.water', 'The engine coughs. There is water in the fuel.', [['Drain the fuel and refill clean', 3, 'Smooth again.'], ['Add more fuel on top', 1, 'Still water. Still coughing.'], ['Run it until it clears', 0, 'It stops mid-river.'], ['Change the fuel filter only', 2, 'Better. Not fixed.']]),
	repair('ferry.fix.net', 'The propeller is tangled in a fishing net.', [['Engine off, then cut it free', 3, 'Free, and nobody hurt.'], ['Rev the engine to break it', 0, 'Now the propeller is bent.'], ['Reach in with the engine running', 0, 'Never. Engine off first.'], ['Paddle to the jetty and fix it there', 2, 'Slow, safe.']]),
	repair('ferry.fix.leak', 'Water is coming into the boat through a small crack.', [['Bail it out and patch it before sailing', 3, 'Dry and safe.'], ['Sail and bail as you go', 1, 'Wet passengers, worried faces.'], ['Ignore it, it is small', 0, 'It grew.'], ['Move the passengers to the other boat', 2, 'Safe. Slower.']]),
	repair('ferry.fix.rope', 'The mooring rope is frayed.', [['Replace it now', 3, 'Strong rope. Safe docking.'], ['Tie a knot over the frayed part', 1, 'It holds. For now.'], ['Use it until it breaks', 0, 'It broke at the jetty.'], ['Borrow one from the next boat', 2, 'Works. Return it.']]),
	repair('ferry.fix.pump', 'The bilge pump has stopped working.', [['Check the fuse and clear the intake', 3, 'Pumping again.'], ['A new pump', 2, 'Works. Expensive.'], ['Bail by hand all day', 1, 'Tired arms.'], ['Ignore it', 0, 'Water rises slowly.']])
];

export default [...firsts, ...changes, ...stepCards, ...routes, ...fixes] satisfies CardDef[];
