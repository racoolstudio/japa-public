/**
 * Radio presenters (WORK-SPEC §3.3 rows 11, 28; §3.4; owner W). Jobs: presenter (Radio house, Lagos), abjPresenter
 * (Aso Radio, Abuja). Kinds: crowd, reply, route; steps from L3. Ships with tasks off (O7). The reward is the station's
 * bonus. Real roads and bridges are fine; no station, sponsor or team is named.
 */
import { choice, fam, nobody, steps, whoOf, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('presenters');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const abj = (c: Ctx) => c.d.city === 'abuja';
const LISTENERS = () => nobody('The listeners', '📻', 'caller');

// ================================================================ crowd: the opener

const CROWD_REACT = R4('The lines go quiet. Very quiet.', 'A few texts come in.', 'The lines light up.', 'Every line is ringing. The producer is dancing.');
const opener = (id: string, prompt: (c: Ctx) => string, options: (c: Ctx) => Opt[]): CardDef =>
	choice(F({ id, kind: 'crowd' }), (c) => ({ title: 'Read the listeners', who: LISTENERS(), prompt: prompt(c), options: upto(c, options(c)), react: CROWD_REACT }), { useRegular: false });
const crowds: CardDef[] = [
	opener('pres.crowd.monday', (c) => `Monday morning drive. ${abj(c) ? 'Civil servants heading in' : 'Lagos is in traffic'}. Pick the opener.`, (c) => [
		[`Traffic news, a joke about ${abj(c) ? 'Nyanya road' : 'Third Mainland'}, then a song`, 3, 'Texts flood in from every bus.'],
		['A long talk about the economy', 1, 'Some listeners switch station.'],
		['A slow love song', 0, 'Nobody wants a love song in traffic.'],
		['Straight into the news', 2, 'Useful. A bit dry.']
	]),
	opener('pres.crowd.night', () => 'Midnight. The lonely hours. Who is listening?', () => [
		['Soft songs and calls about love and life', 3, 'Long, heartfelt calls. Beautiful radio.'],
		['Loud party tracks', 1, 'Night guards dance. Everyone else sleeps.'],
		['The business news', 0, 'Nobody wants the business news at midnight.'],
		['Old classics', 2, 'Nice. A few texts.']
	]),
	opener('pres.crowd.rain', (c) => `Friday afternoon. Heavy rain over ${abj(c) ? 'the capital' : 'Lagos'}.`, (c) => [
		['Rain songs, and listeners send in where it is flooding', 3, 'Useful and fun. The lines are full.'],
		['Complain about the drainage for an hour', 1, 'True. Depressing.'],
		[`Tell everyone to go to ${abj(c) ? 'Wuse' : 'the beach'}`, 0, 'In the rain? No.'],
		['Feel-good songs', 2, 'Nice. Warm.']
	]),
	opener('pres.crowd.sad', () => 'A sad news day: a bridge accident overnight. How do you open?', () => [
		['Calm, kind words, the facts, and the help lines', 3, 'Listeners thank you for the care.'],
		['Jokes, to cheer people up', 0, 'Not the day for jokes. The phones get angry.'],
		['Straight into music', 1, 'People wanted news.'],
		['The facts, quickly', 2, 'Right, but cold.']
	]),
	opener('pres.crowd.win', () => 'The national team won last night. The city is happy.', () => [
		['Celebrate! Callers share where they watched it', 3, 'Every call is a party.'],
		['Analyse the tactics for an hour', 1, 'Some love it. Most want to celebrate.'],
		['Ignore it and play the usual show', 0, 'Odd.'],
		['A victory song, then news', 2, 'Nice.']
	]),
	opener('pres.crowd.exams', () => 'Exam week. Students are listening while they study.', () => [
		['Calm music and a quick tip each hour', 3, 'Students text thank-yous.'],
		['Loud party tracks', 1, 'Some dance. Most lose focus.'],
		['A quiz on maths', 2, 'Clever. A bit stressful.'],
		['Talk about how hard life is', 0, 'Not helpful.']
	])
];

// ================================================================ reply: callers and guests

const REACT = R4('The producer winces behind the glass.', 'It will do.', 'Good radio.', 'Great radio. The producer gives a thumbs up.');
const talk = (id: string, title: string, body: (c: Ctx) => { prompt: string; options: Opt[] }): CardDef =>
	choice(F({ id, kind: 'reply' }), (c) => {
		const b = body(c);
		return { title, who: whoOf(c, 'caller'), prompt: b.prompt, options: upto(c, b.options), react: REACT };
	}, { useRegular: false });
const replies: CardDef[] = [
	talk('pres.reply.onair', 'Am I on air?', (c) => ({
		prompt: `${c.p.name}: 'Hello? Am I on air? Hello? Is this the radio?'`,
		options: [
			["You're on air! Go ahead, we're listening.", 3, 'A lovely call about a new baby.'],
			['Hello? Hello? Hello?', 1, 'A loop of hellos. The producer cuts it.'],
			["No, this is the bakery.", 0, 'Funny for you. Confusing for everyone.'],
			['Turn your radio down first!', 2, 'Feedback stops. The call goes on.']
		]
	})),
	talk('pres.reply.greet', 'The greetings', (c) => ({
		prompt: `${c.p.name} is greeting forty people by name. The next caller is on the line.`,
		options: [
			['Lovely! Ten more seconds, then the next caller.', 3, 'Six more names, a thank-you, next.'],
			['Let them finish all forty.', 1, 'Lovely for them. Long for everyone.'],
			['Cut the line.', 0, 'Rude. Texts complain.'],
			['Greet everybody in one word!', 2, "'EVERYBODY!' Ha."]
		]
	})),
	talk('pres.reply.scam', 'A scam caller', (c) => ({
		prompt: `${c.p.name} on air: 'Send ₦5,000 to this number to win a car!'`,
		options: [
			['Cut the call and warn listeners: never send money to win.', 3, 'Listeners thank you. Somebody was saved.'],
			['Let them finish.', 0, 'Now it is on air. Some listeners send money.'],
			['Laugh it off.', 1, 'Some listeners did not get the joke.'],
			['Cut the call.', 2, 'Good. A warning would help more.']
		]
	})),
	talk('pres.reply.rant', 'A heated caller', (c) => ({
		prompt: `${c.p.name} is shouting about the government. The language is getting rough.`,
		options: [
			["Thank you. Keep it respectful. Let's hear other listeners.", 3, 'A strong debate, no swearing. Good radio.'],
			['Agree with everything, louder.', 0, 'The station manager calls you.'],
			['Cut the line without a word.', 1, 'The texts say you are hiding something.'],
			['Ask for one solution.', 2, 'Clever. A short pause, then a real idea.']
		]
	})),
	talk('pres.reply.plug', 'A guest who sells', (c) => ({
		prompt: `Your guest, ${c.p.name}, will not stop selling a new hair cream on air.`,
		options: [
			["Lovely. Now tell us how you started, the hard days.", 3, 'A great story. Listeners call in.'],
			['Let them sell it.', 1, 'Long advert. Free advert.'],
			['Say the station is not an advert.', 2, 'Firm. Awkward.'],
			['End the interview.', 0, 'Dead air. The producer panics.']
		]
	})),
	talk('pres.reply.tip', 'A traffic tip', (c) => ({
		prompt: `${c.p.name} calls from the road: '${abj(c) ? 'Nyanya road is locked by a lorry!' : 'Eko Bridge is locked, a tanker!'}'`,
		options: [
			["Thank you! Everyone, avoid it. Here's another way.", 3, 'Hundreds of drivers reroute. Heroes.'],
			['Thanks. Next caller.', 2, 'Useful. Could do more.'],
			['Are you sure? Maybe it is moving.', 1, 'It is not moving.'],
			['Please do not call while driving!', 0, 'True, but he is a passenger. Awkward.']
		]
	}))
];

// ================================================================ route: the traffic read

const ROUTE_REACT = R4('Drivers drove into the jam because of you. Angry texts.', 'Slow, but they got there.', 'Good advice.', 'Spot on. Drivers text their thanks.');
const traffic = (id: string, lagos: { prompt: string; options: Opt[] }, abuja: { prompt: string; options: Opt[] }): CardDef =>
	choice(F({ id, kind: 'route' }), (c) => {
		const x = abj(c) ? abuja : lagos;
		return { title: 'The traffic read', who: LISTENERS(), prompt: x.prompt, options: upto(c, x.options), react: ROUTE_REACT };
	}, { useRegular: false });
const routes: CardDef[] = [
	traffic('pres.route.island',
		{ prompt: "Texts: 'Third Mainland locked', 'Carter Bridge moving', 'Eko Bridge: tanker'. What do you tell Island traffic?", options: [['Use Carter Bridge', 3], ['Leave later', 2], ['Take Third Mainland, it will clear', 1], ['Take Eko Bridge', 0]] },
		{ prompt: "Texts: 'Nyanya road locked', 'Airport road moving', 'Kubwa expressway slow'. What do you tell people heading into town?", options: [['Use Airport road', 3], ['Leave later', 2], ['Take Kubwa expressway', 1], ['Take Nyanya road', 0]] }
	),
	traffic('pres.route.rain',
		{ prompt: 'Flooding in Lekki after rain. Admiralty Way under water; the Expressway service lane is clear.', options: [['Use the service lane', 3], ['Wait for the water to go down', 2], ['Go round by the long way', 1], ['Drive through Admiralty Way', 0]] },
		{ prompt: 'Rain in Abuja. A low road in Gwarinpa is flooded; the main road is clear.', options: [['Use the main road', 3], ['Wait an hour', 2], ['Go round the long way', 1], ['Take the low road', 0]] }
	),
	traffic('pres.route.convoy',
		{ prompt: 'A convoy is coming down Ikorodu Road at five. Western Avenue is clear.', options: [['Use Western Avenue', 3], ['Leave before five', 2], ['Wait at the side of the road', 1], ['Take Ikorodu Road', 0]] },
		{ prompt: 'A convoy will close the Three Arms Zone road at five. The inner roads are clear.', options: [['Use the inner roads', 3], ['Leave before five', 2], ['Wait it out', 1], ['Head for the Three Arms Zone', 0]] }
	),
	traffic('pres.route.market',
		{ prompt: 'Saturday: Oja Nla is packed. Marina is moving; the Idumota roads are solid.', options: [['Go in by Marina', 3], ['Shop on Sunday', 2], ['Walk the last part', 1], ['Drive through Idumota', 0]] },
		{ prompt: 'Saturday: Wuse Market is packed. The back road by the bus stop is moving.', options: [['Use the back road', 3], ['Go on Sunday', 2], ['Park far and walk', 1], ['Drive to the main gate', 0]] }
	),
	traffic('pres.route.airport',
		{ prompt: 'A listener has a flight in two hours. Ikorodu Road is solid; the Ikeja inner roads are moving.', options: [['Take the inner roads through Ikeja', 3], ['Leave right now, any road', 2], ['Take a bike for the last bit', 1], ['Wait on Ikorodu Road', 0]] },
		{ prompt: 'A listener has a flight in two hours. The airport road is clear today; the city centre is slow.', options: [['Take the airport road now', 3], ['Leave right now, any road', 2], ['Go round the centre', 1], ['Go through the city centre', 0]] }
	),
	traffic('pres.route.event',
		{ prompt: 'A concert at the stadium tonight. Surulere will be solid from six.', options: [['Avoid Surulere after six', 3], ['Go early, before five', 2], ['Take a bike in', 1], ['Drive to the stadium at seven', 0]] },
		{ prompt: 'A rally in Eagle Square tonight. The centre will be closed from six.', options: [['Avoid the centre after six', 3], ['Go early', 2], ['Park far and walk', 1], ['Drive to Eagle Square at seven', 0]] }
	)
];

// ================================================================ steps (L3+)

const STEP_REACT = R4('Dead air. The producer has his head in his hands.', 'The first step was right.', 'One slip. Listeners did not notice.', 'Smooth radio. Professional.');
const flow = (id: string, title: string, prompt: string, list: string[]): CardDef =>
	steps(F({ id, minLevel: 3 }), (c) => {
		const n = c.d.lvl <= 4 ? 4 : 5;
		return { title, who: LISTENERS(), prompt, steps: list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]], react: STEP_REACT };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	flow('pres.steps.break', 'The break', 'Going into the break. In what order?', ['Thank the caller', 'Play the jingle', 'Run the advert', 'Read the headline', 'Back to the callers']),
	flow('pres.steps.onair', 'Going on air', 'Your show starts at four. In what order?', ['Headphones on', 'Mic check', 'Wait for the ON AIR light', 'Greet the city', 'Play the first song']),
	flow('pres.steps.caller', 'Take a caller', 'A caller is on the line. In what order?', ['Screen the caller off air', 'Put them on hold', 'Introduce them', 'Let them speak', 'Thank them']),
	flow('pres.steps.nepa', 'The power dips', 'The power dips mid-show. In what order?', ['Switch to the generator', 'Check the desk is live', 'Apologise on air', 'Keep talking', 'Play a long song']),
	flow('pres.steps.guest', 'A guest arrives', 'Your guest is at the door. In what order?', ['Welcome them in a song break', 'Check their mic', 'Introduce them on air', 'Ask the first question', 'Take calls for them']),
	flow('pres.steps.news', 'The news', 'The top of the hour. In what order?', ['Fade the song out', 'Play the news jingle', 'Read the headlines', 'Read the weather', 'Back to music'])
];

export default [...crowds, ...replies, ...routes, ...stepCards] satisfies CardDef[];
