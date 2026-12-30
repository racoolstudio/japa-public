/**
 * DJs (WORK-SPEC §3.3 rows 10, 34; §3.4; owner W). Jobs: dj (Club Eko, Lagos), phDj (the Rumuola lounge, Port Harcourt).
 * Kinds: crowd, steps, reply. Ships with tasks off (O7). The reward is the crowd's spray. Track names are fictional and
 * were web-searched on 13 Oct ("Owambe Express", "Sad Boy Season", "Garden City Anthem": no songs of those names);
 * otherwise tracks are described by genre. No real artist, song or label.
 */
import { choice, fam, nobody, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('djs');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const FLOOR = () => nobody('The dance floor', '🪩', 'guest');
const city = (c: Ctx) => (c.d.city === 'ph' ? 'Port Harcourt' : 'Lagos');

// ================================================================ crowd

const CROWD_REACT = R4('The floor empties. Somebody checks their phone.', 'A few heads nod.', 'The floor moves.', 'The floor goes mad. They spray you.');
const read = (id: string, prompt: (c: Ctx) => string, options: Opt[], jobs?: string[]): CardDef =>
	choice(F({ id, kind: 'crowd', ...(jobs ? { jobs } : {}) }), (c) => ({ title: 'Read the crowd', who: FLOOR(), prompt: prompt(c), options: upto(c, options), react: CROWD_REACT }), { useRegular: false });
const crowds: CardDef[] = [
	read('djs.crowd.aunties', () => "1:40 a.m. The aunties have taken the floor. The groom's uncle is spraying.", [
		["'Owambe Express', the fuji remix", 3, 'The aunties scream. The uncle sprays you too.'],
		['An amapiano groove', 2, 'They try. Respect.'],
		["'Sad Boy Season', a slow jam", 0, 'The aunties sit down. The uncle stops spraying.'],
		['A highlife classic', 2, 'Nice. A gentle sway.']
	]),
	read('djs.crowd.young', (c) => `Midnight. The young ${city(c)} crowd is jumping.`, [
		['An amapiano banger with a big log drum', 3, 'The whole floor drops low.'],
		['A fuji remix', 2, 'Some love it. Some are confused.'],
		['A slow jam', 0, 'The floor walks to the bar.'],
		['Old school hip-hop', 1, 'A few heads nod.']
	]),
	read('djs.crowd.birthday', () => "The birthday girl just walked in with her squad. They're looking at you.", [
		['A shout-out on the mic, then her favourite song', 3, 'She screams. Her squad sprays you.'],
		['Keep the current track going', 1, 'They dance. Not for her.'],
		['A slow love song', 0, 'Her ex is here. Bad timing.'],
		['A party anthem, no shout-out', 2, 'Good. She wanted her name.']
	]),
	read('djs.crowd.tired', () => '3 a.m. The floor is tired. Half are sitting down.', [
		['Slow it down with a highlife classic', 3, 'Couples come back to the floor. Lovely.'],
		['The loudest track you have', 1, 'A burst, then silence.'],
		['Stop the music', 0, 'Everyone leaves.'],
		['A mid-tempo afrobeats groove', 2, 'Some heads nod.']
	]),
	read('djs.crowd.wedding', () => 'A wedding party. The couple wants their first dance.', [
		['A slow love song they chose', 3, 'Phones up. Tears. Spraying.'],
		['A fast amapiano track', 0, 'The couple stands there, confused.'],
		['Fuji, for the aunties', 1, 'The aunties take over the first dance.'],
		['A gentle highlife tune', 2, 'Nice. Not their song.']
	]),
	read('djs.crowd.anthem', () => "The Garden City crowd is chanting for the local anthem.", [
		["'Garden City Anthem', loud", 3, 'The whole lounge sings every word.'],
		['A Lagos party track', 1, 'Some boos. Friendly ones.'],
		['A slow jam', 0, 'The chanting stops. So does the spraying.'],
		['An amapiano track', 2, 'They dance, but they wanted their song.']
	], ['phDj']),
	read('djs.crowd.sound', () => 'Sound check at 8 p.m. The room is empty except the waiters.', [
		['Easy background music while you test', 3, 'The waiters dance while they set up.'],
		['Full volume, every speaker', 1, 'The manager runs in.'],
		['Nothing at all', 0, 'An empty, silent room. Spooky.'],
		['Your new mix, at half volume', 2, 'Good test.']
	])
];

// ================================================================ steps

const STEP_REACT = R4('The music stops. Everyone looks at the booth.', 'A rough start, then it works.', 'One slip. Nobody noticed.', 'Smooth as butter. The floor never stopped.');
const set = (id: string, title: string, prompt: string, list: string[]): CardDef =>
	steps(F({ id }), (c) => {
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		return { title, who: FLOOR(), prompt, steps: list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]], react: STEP_REACT };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	set('djs.steps.drop', 'The drop', 'Mix into the big track. In what order?', ['Cue the next track', 'Match the beat', 'Fade the old one down', 'Bring the bass up', 'Drop']),
	set('djs.steps.setup', 'Set up the decks', 'Setting up for the night. In what order?', ['Power on the mixer', 'Check every cable', 'Sound check', 'Set the levels', 'Play the first track']),
	set('djs.steps.shout', 'A shout-out', 'A shout-out for the birthday girl. In what order?', ['Lower the music', 'Mic on', 'Say her name', 'Ask for noise', 'Music back up']),
	set('djs.steps.end', 'Last song', 'Closing time. In what order?', ['Announce the last song', 'Play the last song', 'Thank the crowd', 'Fade the music out', 'Lights up']),
	set('djs.steps.nepa', 'The power dips', 'The power dips and the gen kicks in. In what order?', ['Turn the volume down', 'Wait for the gen to settle', 'Check the mixer is on', 'Restart the track', 'Bring the volume back']),
	set('djs.steps.request', 'A request', 'A good request comes in. In what order?', ['Find the track', 'Cue it in your headphones', 'Wait for the end of the bar', 'Mix it in', 'Point at the guest who asked'])
];

// ================================================================ reply

const REACT = R4('The booth gets very awkward.', 'It will do.', 'Good.', 'The crowd loves it. So does the manager.');
const talk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }, o: { regular?: string; cities?: CardDef['cities'] } = {}): CardDef =>
	choice(F({ id, kind: 'reply', ...(o.regular ? { regular: o.regular } : {}), ...(o.cities ? { cities: o.cities } : {}) }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'guest'), prompt: b.prompt, options: upto(c, b.options), react: REACT };
	}, o.regular ? {} : { useRegular: false });
const replies: CardDef[] = [
	talk('djs.reply.name', 'Play my song', () => ({
		prompt: "A chief in white agbada: 'Play my song! The one that says my name!' No song says his name.",
		options: [
			["Our Chief is in the building! Here's one for you!", 3, 'A shout-out on the mic. He sprays the booth.'],
			['That song does not exist, sir.', 1, 'True. Very sad Chief.'],
			['Write the name on paper.', 2, 'He writes a whole speech.'],
			['Who is this man?', 0, 'He is very, very offended.']
		]
	})),
	talk('djs.reply.ehehe', 'Eh-eh-eh', (c) => ({
		prompt: `${c.p.name}: 'Abeg play that one wey go eh-eh-eh.'`,
		options: [
			["Sing me a bit more and I'll find it.", 3, 'Two lines later, you have it. The floor screams.'],
			['Every song goes eh-eh-eh.', 2, 'True. A laugh.'],
			['I no know am.', 1, 'Honest. Disappointing.'],
			['Play anything and hope', 0, 'It was not that one.']
		]
	})),
	talk('djs.reply.volume', 'Turn it down', () => ({
		prompt: "The manager: 'Neighbours are complaining. Turn it down a bit.'",
		options: [
			['Down a notch, bass lower, and I keep the vibe.', 3, 'Neighbours sleep. Floor still dances.'],
			['No. The crowd wants it loud.', 0, 'The police want it lower.'],
			['Turn it right down.', 1, 'The floor dies.'],
			['Five more minutes, then lower.', 2, 'Fair.']
		]
	})),
	talk('djs.reply.mic', 'Give me the mic', (c) => ({
		prompt: `${c.p.name}, very happy: 'Give me the mic! I want to sing!'`,
		options: [
			['One line, for the birthday girl, then back to me.', 3, 'One line. A cheer. Back to the music.'],
			['Sure, take it.', 0, 'Ten minutes of singing. The floor empties.'],
			['No mics for guests.', 2, 'Firm. Fine.'],
			['Sing from there!', 1, 'He does. Loudly.']
		]
	})),
	talk('djs.reply.money', 'Spraying', (c) => ({
		prompt: `${c.p.name} sprays the booth: 'Play my song next, and I'll spray more.'`,
		options: [
			["Thank you! Request noted. It's coming up soon.", 3, 'You play it in its place. Everyone is happy.'],
			['Next song, right now, skip the queue.', 1, 'The other requests sulk.'],
			['No money in the booth.', 2, 'Hmm. Spraying is the custom.'],
			['Spray more first.', 0, 'Too much. He walks away.']
		]
	})),
	talk('djs.reply.tunde', 'Two songs on your set', () => ({
		prompt: "DJ Tunde, at the booth: 'Request? No. Vibes? Yes. Let me play two songs on your set.'",
		options: [
			["After midnight, two songs. I'll announce you.", 3, "'Respect.' He plays. The floor explodes."],
			['No. My set.', 1, "'Okay, okay.' A cold night."],
			['Take the whole set.', 0, 'It was your night. Now it is his.'],
			['One song.', 2, "'One. Okay.'"]
		]
	}), { regular: 'djTunde', cities: ['lagos'] }),
	talk('djs.reply.ngozi', 'For the bole sellers', () => ({
		prompt: "Ngozi: 'DJ! Play something for the bole sellers! We work hard too!'",
		options: [
			["Shout-out to the bole queens of Rumuola!", 3, 'Every bole seller in the lounge stands up and dances.'],
			['Who sells bole?', 1, "'Who sells bole? You don eat am today?'"],
			['Later, later.', 2, "'Hmm. Okay.'"],
			['This is not a bole party.', 0, 'She takes her table elsewhere.']
		]
	}), { regular: 'ngozi', cities: ['ph'] })
];

export default [...crowds, ...stepCards, ...replies] satisfies CardDef[];
