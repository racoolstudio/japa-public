// Bubble lines every routine in a city shares (WORK-SPEC §2.7, §2.8, §2.18; owner W). Keyed by city, plus '*'.
// A family's own pool (routine/lines/<family>.ts) is merged over these. Lines are at most 60 characters where they can be
// (70 is the hard limit), fictional, and the joke is on the situation, never on a people.
import type { CommonLines } from '../types.ts';

const NG_GOOD = ['Thank you o!', 'God bless you!', 'You do well!', 'Correct person!', 'E sweet me die!', 'Na you sabi!', 'Thank you, my dear.', 'You try well well!'];
const NG_OK = ['Okay o.', 'E go do.', 'Alright.', 'Thank you.', 'No wahala.', 'Hmm, okay.', 'Na so.', 'Fine, make we go.'];
const NG_NEPA = ['Ah! NEPA don take light!', 'Light don go again!', 'Who get torch?', 'NEPA, why now?', 'Na so dem dey do us every day.', 'On the gen, abeg!', 'Na candle time again.', 'This country sef!'];
const NG_BACK = ['Up NEPA!', 'Light don come!', 'Up NEPA! Off the gen!', 'Thank God, light!', 'NEPA has remembered us!', 'Light! Charge everything now!', 'E don come back o!', 'Up NEPA, no go again o!'];
const NG_RUSH = ['This queue long like Third Mainland!', 'I don stand here since!', 'Lagos no dey sleep o!', 'Everybody dey rush today.', 'Na closing time crowd be this.', 'Make the line dey move!', 'I get where I dey go o!', 'This crowd no be here.'];
const NG_RAIN = ['Rain don start o!', 'Shift under the umbrella!', 'This rain no get joy.', 'Cover the goods, rain!', 'Na flood go follow this one.', 'Rain, why you dey vex?', 'Make we wait for the rain.', 'Ah, my shoe don soak.'];

const common: CommonLines = {
	'*': {
		'@hold': { them: ['…'] }
	},
	lagos: { '@good': { them: NG_GOOD }, '@ok': { them: NG_OK }, '@nepa': { them: NG_NEPA, you: NG_NEPA }, '@nepaBack': { them: NG_BACK, you: NG_BACK }, '@rush': { them: NG_RUSH }, '@rain': { them: NG_RAIN, you: NG_RAIN } },
	abuja: {
		'@good': { them: ['Na gode!', 'Thank you, Allah ya saka!', 'You do well!', 'Sannu da aiki!', 'God bless you!', 'Correct person!', 'Thank you, my dear.', 'You try well well!'] },
		'@ok': { them: NG_OK },
		'@nepa': { them: NG_NEPA, you: NG_NEPA },
		'@nepaBack': { them: NG_BACK, you: NG_BACK },
		'@rush': { them: ['End of month: everybody dey here!', 'Na salary week, abi?', 'This queue no dey move!', 'Even Aso Rock no get this crowd.', 'Everybody dey rush today.', 'Make the line dey move!', 'I get where I dey go o!', 'Abuja traffic still dey wait me.'] },
		'@rain': { them: NG_RAIN, you: NG_RAIN }
	},
	ph: {
		'@good': { them: ['Thank you o!', 'You do well well!', 'Correct person!', 'God bless you!', 'Garden City correct!', 'You sabi this work!', 'Thank you, my dear.', 'Na you be the real one!'] },
		'@ok': { them: NG_OK },
		'@nepa': { them: NG_NEPA, you: NG_NEPA },
		'@nepaBack': { them: NG_BACK, you: NG_BACK },
		'@rush': { them: NG_RUSH },
		'@rain': { them: ['Rain don start o!', 'PH rain no dey beg!', 'Cover am, rain!', 'Na flood go follow this one.', 'This rain no get joy.', 'Make we wait for the rain.', 'Ah, my shoe don soak.', 'Shift under the umbrella!'] }
	},
	london: {
		'@good': { them: ['Cheers, love!', 'Brilliant, thanks!', "You're a star.", 'Ta very much!', 'Lovely, thank you.', 'Smashing.', 'Thanks, mate!', 'Sorted, cheers!'] },
		'@ok': { them: ['Right, thanks.', 'Okay, ta.', 'Cheers.', 'Fair enough.', "That'll do.", 'Thanks anyway.', 'Alright.', 'No worries.'] },
		'@rush': { them: ['Is this queue moving?', "I've a train to catch!", 'Busy one today, innit.', 'Sorry, are you queuing?', 'Typical, rush hour.', 'Come on, come on.', 'Every time I come in.', 'Right, this could be a while.'] },
		'@rain': { them: ['Typical. Forgot my brolly.', "It's chucking it down!", 'Proper British summer.', 'Soaked to the bone, me.', 'It was sunny ten minutes ago!', 'Lovely weather for ducks.', 'Rain again. Shocker.', 'My shoes are done for.'] },
		'@winter': { them: ['Freezing out there!', "It's bitter today.", 'Brass monkeys, this.', 'Can I stand here a sec? Cold.', 'My hands have gone numb.', 'Dark at four. Love it.', 'Is it ever going to warm up?', 'Wrap up, love, it is cold.'] }
	},
	toronto: {
		'@good': { them: ['Thanks so much!', "You're the best, eh!", 'Awesome, thank you!', 'Perfect, thanks!', 'Appreciate it!', 'Sorry, thank you!', 'Have a good one!', 'Thanks, bud!'] },
		'@ok': { them: ['Okay, thanks.', 'Sure, sorry.', 'Works for me.', 'All good.', 'No worries.', 'Thanks anyway, eh.', 'Fair enough.', 'Alright, sorry.'] },
		'@rush': { them: ['Sorry, is this the line?', 'Busy one today, eh?', 'Sorry, I have a streetcar to catch.', 'Long line, eh.', 'Sorry, sorry, in a rush.', 'Rush hour, eh?', 'Is it always like this?', 'Sorry, how long is the wait?'] },
		'@rain': { them: ['Sorry, I am dripping on your floor.', 'Raining sideways, eh.', 'Better than snow, I guess.', 'Is it ever going to stop?', 'Soaked, sorry!', 'Wet one out there.', 'Forgot my umbrella again.', 'At least it is not snow, eh.'] },
		'@winter': { them: ['Cold enough for ya?', 'Minus twenty with the windchill!', 'Sorry, frozen solid here.', 'Can I warm up a minute?', 'Snow again, eh.', 'My toque is not enough today.', 'Just another Canadian winter.', 'My car would not start, eh.'] }
	},
	houston: {
		'@good': { them: ['Thank you, sugar!', 'Bless your heart, thank you!', "Y'all are the best!", 'Appreciate you!', 'Thank you kindly!', "Preciate it!", 'Awesome, thanks!', 'You made my day!'] },
		'@ok': { them: ['Alright then.', 'Okay, thanks.', "That'll work.", 'Sure thing.', 'Fair enough.', 'Thanks anyway.', 'All good.', 'No worries, hon.'] },
		'@rush': { them: ['Lord, this line!', "Y'all busy today!", 'I got somewhere to be, hon.', 'Is this line moving?', 'Traffic on I-45 and now this.', 'Everybody came out today!', 'Take your time, I guess.', 'Busy busy!'] },
		'@rain': { them: ['Bayou City is flooding again!', "It's coming down sideways!", 'Do not drive into that water!', 'This rain does not play.', 'My car is a boat now.', 'Hurricane season, baby.', 'Rained out again.', 'Ten minutes ago it was sunny!'] }
	}
};

export default common;
