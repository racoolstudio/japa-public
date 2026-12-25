/**
 * Oil and gas (WORK-SPEC §3.3 rows 35, 47, 56, 65; §3.4; owner W). Jobs: phOil (the Trans Amadi yard, Port Harcourt:
 * fix, spot, steps; first from L4), London, Toronto and Houston engineers at the desk (fix, spot, steps). Ships with
 * tasks off (O7). The reward is the firm's spot bonus. No company or field is named.
 * §3.5.4, checked 13 Oct 2026: lock-out tag-out before work on equipment (OSHA 29 CFR 1910.147: shut down, isolate, lock
 * and tag, release stored energy, verify); a permit to work and a gas test before hot work; on a gas alarm, stop work and
 * go upwind to the muster point; never open a valve "to see" on an over-pressure; stop crane lifts in high seas; plug in
 * a block heater in deep cold; secure and down-man ahead of a hurricane.
 */
import { choice, fam, first, nobody, spot, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('oil');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const SITE = (c: Ctx) => (c.d.job === 'phOil' ? nobody('The yard', '🛢️', 'Oga') : nobody('The field, on the screen', '🖥️', 'Oga'));

// ================================================================ fix

const FIX_REACT = R4('Now it is worse. The supervisor runs over.', 'Harmless, but the problem remains.', 'It works. It cost you.', 'Fixed, safely. The supervisor nods.');
const fault = (id: string, title: string, prompt: string, options: Opt[], cities?: CardDef['cities']): CardDef =>
	choice(F({ id, kind: 'fix', ...(cities ? { cities } : {}) }), (c) => ({ title, who: SITE(c), prompt, options: upto(c, options), react: FIX_REACT }), { useRegular: false });
const fixes: CardDef[] = [
	fault('oil.fix.gauge', 'Over pressure', 'Separator gauge: HIGH, 12 bar over the limit.', [
		['Isolate, depressurise, call the supervisor', 3, 'Pressure down. Nobody hurt.'],
		['Shut the inlet and watch it', 2, 'It works. Slower.'],
		['Tap the gauge', 1, 'The needle does not care.'],
		['Open the valve fully to see', 0, 'Never. That is how people get hurt.']
	]),
	fault('oil.fix.flange', 'A leaking flange', 'A flange on the pipe rack is weeping oil.', [
		['Isolate the line and replace the gasket', 3, 'Dry and tight.'],
		['Tighten the bolts with it live', 1, 'Risky. It drips less.'],
		['Put a bucket under it', 0, 'The bucket is full by noon.'],
		['Wrap it and schedule a repair', 2, 'It holds. For now.']
	]),
	fault('oil.fix.pump', 'Pump vibration', 'Pump 3 is vibrating harder every hour.', [
		['Switch to the standby pump and inspect it', 3, 'A worn bearing, caught in time.'],
		['Slow it down', 2, 'Less shaking. Still a problem.'],
		['Turn the music up so you can\'t hear it', 0, 'It broke down at midnight.'],
		['Kick it', 1, 'It does not like being kicked.']
	]),
	fault('oil.fix.detector', 'A beeping detector', 'A gas detector by the tank keeps beeping. Nobody can smell anything.', [
		['Treat it as real: clear the area, then test', 3, 'A small leak. Found, fixed, nobody hurt.'],
		['Take the battery out', 0, 'Never silence a gas alarm.'],
		["Sniff the air", 1, 'Some gases have no smell.'],
		['Call the technician to check it', 2, 'Good, but clear the area first.']
	]),
	fault('oil.fix.gen', 'The generator', 'NEPA is gone and the yard generator is overheating.', [
		['Shut it down, let it cool, check the coolant', 3, 'Running again in an hour. No damage.'],
		['Pour cold water on the engine', 0, 'Cracked engine block. Expensive.'],
		['Keep it running, the yard needs power', 1, 'It stops anyway. Hot.'],
		['Run the small generator for essentials', 2, 'Smart, while the big one cools.']
	], ['ph']),
	fault('oil.fix.crane', 'High seas', 'Wave height 9 m offshore. A crane lift is planned this morning.', [
		['Postpone the lift and log it', 3, 'Lift done safely two days later.'],
		['Lift slowly', 0, 'Never lift in those seas.'],
		['Ask the crane operator if he feels lucky', 1, 'He does not.'],
		['Lift lighter loads only', 2, 'Still risky. Better to wait.']
	], ['london']),
	fault('oil.fix.cold', 'Minus thirty-two', 'Minus thirty-two at the site. A truck won\'t start; its block heater cord is unplugged.', [
		['Plug in the block heater, wait, then start', 3, 'Started an hour later. Engine happy.'],
		['Light a fire under the engine', 0, 'Never.'],
		['Keep cranking it', 1, 'Now the battery is dead too.'],
		['Use another truck today', 2, 'Works. Plug this one in for tomorrow.']
	], ['toronto']),
	fault('oil.fix.storm', 'Hurricane track', 'The hurricane track has moved east. The crew change is tomorrow.', [
		['Secure the deck and start sending crew ashore now', 3, 'Everyone ashore before the storm.'],
		['Wait for tomorrow\'s crew change', 1, 'Tomorrow the helicopters cannot fly.'],
		['Keep everyone on, it may turn', 0, 'It did not turn.'],
		['Send half the crew now', 2, 'Better. Not all.']
	], ['houston'])
];

// ================================================================ spot

const SPOT_REACT: React4 = ['That one was fine. The hazard is still out there.', 'Found on a second look.', 'Good catch.', 'Caught before anyone got hurt.'];
const rowsFor = (c: Ctx) => (c.d.lvl <= 2 ? 4 : c.d.lvl <= 4 ? 5 : 6);
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const check = (id: string, title: string, prompt: string, ok: string[], bad: (l: number) => string, why: string): CardDef =>
	spot(F({ id }), (c) => {
		const s = place(c, ok.slice(0, rowsFor(c) - 1), bad(c.d.lvl));
		return { title, who: SITE(c), prompt, ...s, keep: true, react: SPOT_REACT, why };
	}, { useRegular: false });
const spots: CardDef[] = [
	check('oil.spot.permit', 'Permits', 'Jobs today. Which job has no valid permit to work?', ['Pump 2 repair: permit signed', 'Painting the tank: permit signed', 'Valve change: permit signed', 'Scaffold check: permit signed', 'Cleaning the drain: permit signed'], (l) => (l <= 2 ? 'Welding on line 4: no permit' : l <= 4 ? 'Welding on line 4: permit expired yesterday' : 'Welding on line 4: permit signed, no gas test'), 'Work stopped until the permit is right.'),
	check('oil.spot.gauges', 'The gauges', 'Readings on the round. Normal is 4 to 6 bar. Which one do you report?', ['Gauge A: 5.1 bar', 'Gauge B: 4.8 bar', 'Gauge C: 5.5 bar', 'Gauge D: 4.2 bar', 'Gauge E: 5.9 bar'], (l) => (l <= 2 ? 'Gauge F: 18 bar' : l <= 4 ? 'Gauge F: 7.4 bar' : 'Gauge F: 6.3 bar, rising every hour'), 'Reported. The control room thanks you.'),
	check('oil.spot.ppe', 'Kit check', "The crew's kit at the toolbox talk. Who can't start work?", ['Ade: hard hat, glasses, gloves, boots', 'Tonye: hard hat, glasses, gloves, boots', 'Musa: hard hat, glasses, gloves, boots, harness', 'Ibiye: hard hat, glasses, gloves, boots', 'Chidi: hard hat, glasses, gloves, boots'], (l) => (l <= 2 ? 'Sola: slippers' : l <= 4 ? 'Sola: no glasses, on a grinding job' : 'Sola: harness on, working at height unclipped'), 'Fixed before work started.'),
	check('oil.spot.gas', 'Gas test', 'Gas test results before hot work. The limit is 10 % LEL. Which one stops the job?', ['Area 1: 0 % LEL', 'Area 2: 2 % LEL', 'Area 3: 1 % LEL', 'Area 4: 0 % LEL', 'Area 5: 3 % LEL'], (l) => (l <= 2 ? 'Area 6: 40 % LEL' : l <= 4 ? 'Area 6: 12 % LEL' : 'Area 6: 9 % LEL, test done yesterday'), 'No hot work there today.'),
	check('oil.spot.log', 'The logbook', "The night shift's logbook. Which line needs a follow-up?", ['22:00 · round done, all normal', '00:00 · round done, all normal', '02:00 · pump 2 started, normal', '04:00 · round done, all normal', '06:00 · handover ready'], (l) => (l <= 2 ? '03:00 · smelled gas, went to sleep' : l <= 4 ? '03:00 · alarm on tank 1, reset it' : '03:00 · small drip under pump 2, noted'), 'Followed up first thing.'),
	check('oil.spot.lift', 'The lift plan', 'A crane lift plan. Which line stops the lift?', ['Load: 4 tonnes', 'Crane limit: 10 tonnes', 'Banksman: named', 'Area: cordoned off', 'Slings: inspected'], (l) => (l <= 2 ? 'Wind: 80 km/h' : l <= 4 ? 'Slings: inspection out of date' : 'Banksman: also the crane driver'), 'Lift stopped until it is right.')
];

// ================================================================ steps

const STEP_REACT = R4('Out of order. Work is stopped and you start again.', 'The first step was right.', 'One swap. Caught by the supervisor.', 'Textbook. Safe all the way.');
const proc = (id: string, title: string, prompt: string, list: string[]): CardDef =>
	steps(F({ id }), (c) => {
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		return { title, who: SITE(c), prompt, steps: list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]], react: STEP_REACT };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	proc('oil.steps.loto', 'Lock out, tag out', 'Repair on pump 2. In what order?', ['Tell the control room', 'Shut it down', 'Lock out and tag out', 'Test that it is dead', 'Start work']),
	proc('oil.steps.hotwork', 'Hot work', 'Welding near the tanks. In what order?', ['Get the permit', 'Test for gas', 'Fire watch in place', 'Weld', 'Watch the area after']),
	proc('oil.steps.alarm', 'Gas alarm', 'The gas alarm sounds. In what order?', ['Stop work', 'Go upwind', 'Get to the muster point', 'Roll call', 'Wait for the all-clear']),
	proc('oil.steps.height', 'Work at height', 'A job on the pipe rack. In what order?', ['Check the harness', 'Clip on before climbing', 'Climb with tools on a line', 'Do the job', 'Climb down, then unclip']),
	proc('oil.steps.spill', 'A spill', 'Oil spilled in the yard. In what order?', ['Stop the leak if safe', 'Keep people away', 'Contain it with booms', 'Clean it up', 'Report it']),
	proc('oil.steps.shift', 'Start of shift', 'Start of your shift. In what order?', ['Read the handover log', 'Toolbox talk', 'Check your permits', 'Check your kit', 'Start work'])
];

// ================================================================ first (phOil L4+, pick two)

const FIRST_REACT: React4 = ['The supervisor takes over. Close call.', 'The second one was right.', 'Right first. The second was close.', 'Exactly right. The yard is safe.'];
const triage = (id: string, prompt: string, people: [string, 0 | 1 | 2][]): CardDef =>
	first(F({ id, minLevel: 4, jobs: ['phOil'] }), (c) => ({ title: 'What first?', who: SITE(c), prompt, people, react: FIRST_REACT }), { useRegular: false });
const firsts: CardDef[] = [
	triage('oil.first.alarm', 'Calls on the radio. What first?', [['Gas alarm in module 2', 1], ['A worker feeling dizzy by the tanks', 2], ['The fire drill reminder', 0], ['A printer jam in the office', 0]]),
	triage('oil.first.fall', 'What first?', [['A worker fell from a ladder', 1], ['A small oil spill by the gate', 2], ['A delivery truck is late', 0], ['The canteen is out of malt', 0]]),
	triage('oil.first.fire', 'What first?', [['Smoke from the generator room', 1], ['A permit that expired an hour ago', 2], ['A visitor without a hard hat', 0], ['The WiFi is down', 0]]),
	triage('oil.first.heat', 'Hot afternoon. What first?', [['A crew member who collapsed in the sun', 1], ['The water cooler is empty', 2], ['A request for new overalls', 0], ['A complaint about the music', 0]]),
	triage('oil.first.leak', 'What first?', [['A pipe leaking near a hot generator', 1], ['A tank level alarm', 2], ['A visitor from head office at the gate', 0], ['Timesheets due today', 0]]),
	triage('oil.first.storm', 'A storm is coming. What first?', [['Stop all work at height', 1], ['Tie down loose sheets and tools', 2], ['Finish the paperwork', 0], ['Order lunch', 0]])
];

// ================================================================ the regulars

const ask = (id: string, regular: string, city: 'ph' | 'london' | 'toronto' | 'houston', title: string, prompt: string, options: Opt[]): CardDef =>
	choice(F({ id, kind: 'fix', regular, cities: [city] }), (c) => ({ title, who: whoOf(c, 'colleague'), prompt, options: upto(c, options), react: FIX_REACT }));
const regulars: CardDef[] = [
	ask('oil.fix.tamuno', 'engrT', 'ph', 'Engr. Tamuno asks', "Engr. Tamuno: 'Two weeks on, forever tired. The compressor trips every hour. What do you check first?'", [
		['The intake filter and the cooling fan', 3, "'Blocked filter. Correct. Go and rest small.'"],
		['Reset it every hour', 1, "'And when I sleep?'"],
		['Bypass the trip', 0, "'Never bypass a trip. Never.'"],
		['Order a new compressor', 2, "'Expensive. Check the filter first.'"]
	]),
	ask('oil.fix.dami', 'dami', 'london', 'Dami needs a number', "Dami, the PM: 'The model says one thing, the field another. Which do we trust for tomorrow's lift?'", [
		['The field reading, and we recheck the model', 3, "'Sensible. Lift postponed a day. Cheers.'"],
		['The model, it is newer', 1, 'The field was right. The model was not.'],
		['Average the two', 0, 'Half a bad number is still a bad number.'],
		['Ask the field to measure again', 2, "'Good. By noon?'"]
	]),
	ask('oil.fix.seun', 'seun', 'toronto', 'Seun asks', "Seun, the analyst: 'Minus thirty at the site. Production dropped ten per cent overnight. Why, abeg?'", [
		['Check for a frozen line or a failed heater first', 3, "'A frozen line. Fixed by lunch. You sabi.'"],
		['It is just the cold', 1, "'The cold has a cause.'"],
		['Restart everything', 0, 'Everything restarts. The frozen line stays frozen.'],
		['Send a crew to look', 2, "'Okay. Tell me what they find.'"]
	]),
	ask('oil.fix.titi', 'titi', 'houston', 'Titi drops by', "Titi, visiting her cousin at the office: 'Why is everybody running? Something about a hurricane?'", [
		["The storm moved east. We're sending the crew ashore early.", 3, "'Oh! Good. Safety first.'"],
		["It's nothing, don't worry.", 1, 'It was something.'],
		['Ask your cousin.', 2, "'He is running too.'"],
		['Panic!', 0, 'Not helpful.']
	])
];

export default [...fixes, ...spots, ...stepCards, ...firsts, ...regulars] satisfies CardDef[];
