/**
 * Moments (WORK-SPEC §3.2 "Moments", §3.4; owner W): the Sims-2 chance card. In 1 shift in 5 the third offer is a
 * two-choice story instead of a task. Kind `reply`, `moment: true`, family 'all' (any job in the card's city), graded
 * and paid like a reply. Both choices are fine; the 3-star one is the calm, kind or sensible one, the other gets a
 * laugh and 1 star. A moment may name a world event (§2.8): the routine plays it when the card opens.
 * Every moment must make sense at every workplace in its city (a stall, a ward, a desk, a bike).
 */
import type { City } from '../../../game/types.ts';
import type { EventKey } from '../../../game/tasks.ts';
import { choice, fam, nobody, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('all');
const R4: React4 = ['That went sideways. You laugh about it later.', 'A story for later. Back to work.', 'Nicely handled.', 'Perfectly handled. Your day gets better.'];
function moment(city: City, id: string, title: string, who: [string, string, string], prompt: (c: Ctx) => string, options: [Opt, Opt], event?: EventKey): CardDef {
	return choice(F({ id: `moment.${city}.${id}`, kind: 'reply', cities: [city], moment: true, ...(event ? { event } : {}) }), (c) => ({
		title, who: nobody(who[0], who[1], who[2]), prompt: prompt(c), options, react: R4
	}), { useRegular: false });
}
const PHONE: [string, string, string] = ['Your phone', '📱', 'caller'];
const AROUND: [string, string, string] = ['Around you', '🌍', 'customer'];
const FRIEND: [string, string, string] = ['A friend', '💬', 'caller'];

const lagos: CardDef[] = [
	moment('lagos', 'nepa', 'NEPA has taken light', AROUND, () => 'NEPA takes the light. All around you, a hundred generators cough to life at once.', [
		['Carry on. Work does not stop for NEPA.', 3, 'You barely notice. Light is back in an hour. Up NEPA!'],
		['Stop and complain about NEPA for ten minutes.', 1, 'Everybody joins in. It is very satisfying. Then back to work.']
	], 'nepa'),
	moment('lagos', 'convoy', 'The convoy', AROUND, () => "Sirens. The governor's convoy is passing and the road is held for twenty minutes. Everything near you stops.", [
		['Use the wait: drink water, tidy up, get ready.', 3, 'When the road opens, you are ready and everyone else is not.'],
		['Join the crowd shouting at the convoy.', 1, 'The convoy does not hear you. Your throat is sore.']
	]),
	moment('lagos', 'mum', 'Mummy is calling', PHONE, () => "Video call from your mum: 'Have you eaten? When are you coming home? Show me where you work.'", [
		["'Mummy, I'm at work. I'll call you at six, I promise.'", 3, 'At six you call. She talks for an hour. Worth it.'],
		['Answer and show her everything.', 1, 'She greets everybody near you by name. Now they all know your mum.']
	]),
	moment('lagos', 'rain', 'Lagos rain', AROUND, () => 'The sky opens: Lagos rain, the flooding kind. Water is rising in the road.', [
		['Get under cover, wait it out, then carry on safely.', 3, 'Twenty minutes later the sun is out. You are dry.'],
		['Push on through it.', 1, 'You arrive. Your shoes do not.']
	], 'rain'),
	moment('lagos', 'asoebi', 'The aso-ebi', FRIEND, (c) => `A friend messages: 'Aso-ebi for my wedding is ${c.m(45000)}. Pay by Friday!'`, [
		["'Congratulations! I'll be there, in my own outfit.'", 3, 'You go. You dance. Nobody checks your fabric.'],
		['Pay it from the rent money.', 1, 'You look amazing. Saturday will be tight.']
	]),
	moment('lagos', 'japa', 'Someone is leaving', FRIEND, () => "A colleague whispers: 'I got my visa! I'm leaving next month.'", [
		['Congratulate them, and ask how they did it.', 3, 'They tell you everything. You take notes.'],
		['Ask if they can carry you in their suitcase.', 1, "'Na hand luggage only.'"]
	])
];

const abuja: CardDef[] = [
	moment('abuja', 'nepa', 'Light has gone', AROUND, () => 'The light goes. Somewhere, a generator starts and stops, starts and stops.', [
		['Carry on. Work does not wait for light.', 3, 'Light is back in an hour. You did not miss a beat.'],
		['Complain about NEPA with everyone nearby.', 1, 'Very satisfying. Then back to work.']
	], 'nepa'),
	moment('abuja', 'harmattan', 'Harmattan', AROUND, () => 'Harmattan morning: fine dust on everything, cracked lips, everybody coughing.', [
		['Shea butter on, water bottle full, carry on.', 3, 'Your lips survive. Your neighbours borrow the shea butter.'],
		['Complain that Abuja weather has no chill.', 1, 'It has chill. Too much chill. Then dust.']
	]),
	moment('abuja', 'convoy', 'The convoy', AROUND, () => "Sirens: a minister's convoy. The roads near you are held, and your next customer is stuck.", [
		['Use the wait to get ready for the rush.', 3, 'The road opens. You are ready.'],
		['Stand and watch the convoy.', 1, 'Twenty black cars. You counted.']
	]),
	moment('abuja', 'mum', 'Mummy is calling', PHONE, () => "Your mum calls: 'Abuja people, you don't call your mother again?'", [
		["'Mummy, I'm at work. I'll call you this evening.'", 3, 'You call at seven. She is very pleased.'],
		['Pick up and let her talk.', 1, 'Forty minutes on your cousin\'s wedding.']
	]),
	moment('abuja', 'mc', 'Be the MC', FRIEND, () => "A friend: 'You will be the MC at my wedding. For free. You have the voice.'", [
		["'I'm honoured. Let's talk about it this weekend.'", 3, 'You MC. You are brilliant. Free jollof for life.'],
		["'MC fee is ₦200,000.'", 1, "'For your own friend?' A long pause."]
	]),
	moment('abuja', 'japa', 'Someone is leaving', FRIEND, () => "A colleague: 'My Canada papers came! I'm leaving in three weeks.'", [
		['Congratulate them, and ask what the process was.', 3, 'A long talk. You leave with a plan.'],
		["Ask who will buy their car.", 1, "'You?' You do not have the money."]
	])
];

const ph: CardDef[] = [
	moment('ph', 'soot', 'Soot again', AROUND, () => 'Black soot again. By noon, everybody has a black line in their nose.', [
		['Wear a mask and wipe down where you work.', 3, 'Cleaner, and your chest thanks you.'],
		['Blame it on the weather.', 1, 'It is not the weather. Everybody knows.']
	]),
	moment('ph', 'nepa', 'Light has gone', AROUND, () => 'NEPA takes the light. The whole street goes quiet, then very loud.', [
		['Carry on. Garden City does not stop.', 3, 'Light is back by evening. You never stopped.'],
		['Join the street in complaining.', 1, 'A full concert of complaints. Then work.']
	], 'nepa'),
	moment('ph', 'rain', 'PH rain', AROUND, () => 'Port Harcourt rain, the kind that does not stop. The road is a river.', [
		['Find cover, wait, then carry on carefully.', 3, 'Dry, safe, and back at it.'],
		['Run through it.', 1, 'You arrive, soaked to the bone.']
	], 'rain'),
	moment('ph', 'mum', 'Mummy is calling', PHONE, () => "Your mum: 'Have you eaten? There is native soup in the freezer, come and carry it.'", [
		["'Thank you, Mummy! I'll come on Saturday.'", 3, 'Saturday: native soup, and a long gist.'],
		["'Can you send it with a bike?'", 1, "'Send it with a bike? You this child!'"]
	]),
	moment('ph', 'cv', 'A job lead', FRIEND, () => "A friend: 'An oil company is hiring. Send your CV today, before five.'", [
		['Send it this evening, after work, properly.', 3, 'A clean CV. An interview next week.'],
		['Send it now, from your phone, with typos.', 1, "'Experiance.' The recruiter notices."]
	]),
	moment('ph', 'bole', 'The bole invitation', FRIEND, () => "Ngozi's cousin: 'Bole night at the spot this Friday. Bring everybody!'", [
		["'We'll be there. I'm bringing my office.'", 3, 'The best Friday in months.'],
		["'Is the fish free?'", 1, "'Free? In this economy?'"]
	])
];

const london: CardDef[] = [
	moment('london', 'strike', 'Tube strike', AROUND, () => 'Tube strike tomorrow. Everyone at work is planning the long way in.', [
		['Plan the bus route tonight and set an early alarm.', 3, 'You arrive on time. Smugly.'],
		["Say you'll work it out in the morning.", 1, 'You worked it out at 8:59. From a bus stop.']
	]),
	moment('london', 'mum', 'Mummy is calling', PHONE, () => "Your mum, from Lagos, at your 3 p.m.: 'Have you eaten? Is it cold? Are you wearing a jacket?'", [
		["'Mummy, I'm at work. I'll call you tonight.'", 3, 'You call at nine. Her time, ten. She waited up.'],
		['Show her the grey sky on video.', 1, "'Ah! Where is the sun? Come home.'"]
	]),
	moment('london', 'dark', 'Dark at four', AROUND, () => "It's dark at four o'clock and raining sideways.", [
		['Vitamin D, a hot drink, and carry on.', 3, 'Warm, awake, and fine.'],
		['Sigh about Lagos sunshine to everyone.', 1, 'Everyone sighs with you. It does not help.']
	], 'winter'),
	moment('london', 'aunty', 'An aunty spots you', AROUND, () => "A Nigerian aunty spots you at work: 'Ah! Are you not Mrs Adeyemi's child? Let me tell everybody!'", [
		["'Good afternoon, ma!' Greet her properly, then back to work.", 3, 'She reports to your mother: well behaved. Excellent.'],
		['Pretend you are not Nigerian.', 1, 'She does not believe you. She tells your mother that too.']
	]),
	moment('london', 'where', 'Where are you from?', AROUND, () => "Someone at work: 'Where are you from? No, where are you really from?'", [
		["'Lagos, then London. Have you tried jollof?'", 3, 'They have not. You bring some on Monday.'],
		["'Croydon.'", 1, 'Confused silence. You enjoy it.']
	]),
	moment('london', 'rain', 'Rain again', AROUND, () => 'It rains for the eleventh day in a row.', [
		['Brolly up, waterproofs on, carry on.', 3, 'Dry enough. Very British of you.'],
		['Get soaked and complain about it.', 1, 'Also very British.']
	], 'rain')
];

const toronto: CardDef[] = [
	moment('toronto', 'snow', 'Snow day', AROUND, () => 'Thirty centimetres of snow overnight. The city is moving, slowly.', [
		['Warm boots, layers, extra time. Carry on.', 3, 'Warm, on time, and a little proud.'],
		['Wear your Lagos shoes anyway.', 1, 'Your toes have filed a complaint.']
	], 'winter'),
	moment('toronto', 'mum', 'Mummy is calling', PHONE, () => "Your mum calls from Lagos: 'Is it cold there? Are you eating? Have you found someone yet?'", [
		["'Mummy, I'm at work. I'll call you tonight.'", 3, "You call. She asks again about 'that someone'."],
		['Show her the street outside on video.', 1, "'Jesus! Come home.'"]
	]),
	moment('toronto', 'party', 'An aunty party', FRIEND, () => "An aunty in Brampton: 'Owambe on Saturday. Come and bring a dish. Not a store-bought one.'", [
		["'I'll bring jollof. Thank you, Aunty!'", 3, 'Your jollof is the talk of the party.'],
		['Bring a store-bought cake.', 1, "'Hmm. Nice box.'"]
	]),
	moment('toronto', 'sorry', 'Sorry, sorry', AROUND, () => 'Someone bumps into you, then both of you say sorry four times.', [
		['Say sorry back and laugh.', 3, 'You are Canadian now. Almost.'],
		["Say 'no wahala' and walk on.", 1, "They look confused. They say sorry again."]
	]),
	moment('toronto', 'cold', 'Minus thirty', AROUND, () => 'Minus thirty with the windchill. Even the Canadians are complaining.', [
		['Hot drink, hat, gloves, and carry on.', 3, 'You survive. You are stronger now.'],
		['Text your family a picture of the thermometer.', 1, "They reply: 'Come home.' It is tempting."]
	], 'winter'),
	moment('toronto', 'papers', 'Good news', FRIEND, () => "A friend: 'Express Entry draw tonight! The score dropped!'", [
		['Check your profile tonight, calmly.', 3, 'Your score is close. You study French harder.'],
		['Refresh the page every two minutes all day.', 1, 'The page did not change. You did, a little.']
	])
];

const houston: CardDef[] = [
	moment('houston', 'storm', 'Storm warning', AROUND, () => 'A storm warning. The sky has gone green and everyone is checking the radar.', [
		['Follow the warning, stay inside, carry on when it passes.', 3, 'It passes. You are dry and safe.'],
		["Say it's just rain, like Lagos.", 1, 'It was not just rain.']
	], 'rain'),
	moment('houston', 'heat', 'A hundred degrees', AROUND, () => "It's a hundred degrees and the air is soup.", [
		['Water, shade, and short breaks.', 3, 'Cool head, steady work.'],
		["Say Lagos is hotter.", 1, 'Lagos is hotter. Houston is wetter. Both win.']
	], 'heat'),
	moment('houston', 'mum', 'Mummy is calling', PHONE, () => "Your mum: 'They say there are more Nigerians in Houston than in Ikeja. Have you found a church?'", [
		["'Mummy, I'm at work. I'll call you tonight.'", 3, 'You call. She has already found you three churches.'],
		["'Mummy, Houston is big.'", 1, "'So? God is bigger.'"]
	]),
	moment('houston', 'owambe', 'Owambe in Alief', FRIEND, () => "A cousin: 'My owambe is Saturday in Alief. Aso-ebi is two hundred dollars.'", [
		["'I'll come, in my own outfit. Congratulations!'", 3, 'Nobody notices. Everybody dances.'],
		['Pay the two hundred.', 1, 'You look amazing. Your rent looks nervous.']
	]),
	moment('houston', 'yall', "Y'all", AROUND, () => "You just said \"y'all\" without thinking.", [
		['Laugh. It is a useful word.', 3, 'Y\'all approve.'],
		['Call your mum in a panic.', 1, "'Is it a disease?'"]
	]),
	moment('houston', 'rodeo', 'Rodeo season', FRIEND, () => "A friend: 'Rodeo this weekend. You need boots and a hat.'", [
		["'Let's go! I'll borrow the boots.'", 3, 'You ride nothing. You eat everything. Great day.'],
		['Wear agbada to the rodeo.', 1, 'Everyone wants a photo with you.']
	])
];

export default [...lagos, ...abuja, ...ph, ...london, ...toronto, ...houston] satisfies CardDef[];
