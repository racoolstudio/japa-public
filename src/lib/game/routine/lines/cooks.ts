// Bubble lines for cooks (WORK-SPEC §2.16.3, §2.16.4; owner W), keyed by R2's beat ids in routine/families/cooks.ts:
// chef: stir, order, dish, eat, wash (L1 clear; L3 taste; L4 check; L5 film) · phBole: turn, order, plate, eat, fan
// (L1 coal) · toronto:timmies: order, brew, serve, sit, wipe · abjTea: fire, order, pour, eat, pay (L5 invoices, call).
// No food or drink brand named.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	chef: {
		stir: { you: ['Na correct amala, e no get lump.', 'Stir, stir, stir.', 'This gbegiri smell like heaven.', 'Pepper don enter well.', 'Who carry my ladle?', 'Small more salt.', 'The ewedu is drawing well.', 'Lunch rush, here we come.'] },
		order: {
			them: ['Amala, ewedu, gbegiri, two meat. Abula!', 'Make I taste the soup first.', 'Add me small stew na, I be your customer.', 'Eba and efo, plenty ponmo.', 'Two wraps of amala, abeg.', 'No pepper for me today.', 'Abeg, fish, not beef.', 'How much for assorted?'],
			you: ['Abula coming!', 'Which meat, ma?', 'Na correct amala, e no get lump.', 'Stew dey plenty today.', 'Two wraps, coming.', 'Assorted? Na ₦3,000.', 'Taste am, you go come back.', 'Sit down, I dey come.']
		},
		dish: { you: ['Hot, hot, mind your hand!', 'Abula for table two!', 'Plenty stew, as you like am.', 'Enjoy, my customer.', 'Shaki, two pieces.', 'Fried fish, the big one.', 'Na correct portion be this.', 'Next!'] },
		eat: { them: ['This amala sweet die!', 'Who cook this? God bless.', 'Bring water, abeg.', 'The gbegiri na correct.', 'Pepper don catch me!', 'I go bring my office people.', 'Small more ewedu?', 'Mama Tee no fit this one.'] },
		wash: { you: ['Plates, plates, plates.', 'Who leave this pot?', 'Hot water, more soap.', 'Scrub, rinse, stack.', 'This pot don black.', 'Almost done.', 'Bring the next basin.', 'Clean kitchen, happy cook.'] },
		clear: { coworker: ['Clear table four!', 'Plates to the basin, quick!', 'Wash am well o.', 'Bring the empty bowls.', 'Wipe the table too.', 'Good boy. Faster.', 'Water don finish, fetch more.', 'Don\'t break my plate!'], you: ['Yes, Iya!', 'Clearing now!', 'Table four done.', 'Water dey come.', 'Plates dey basin.', 'I don wipe am.', 'Coming!', 'Sorry, sorry!'] },
		taste: { you: ['Hmm. Small more salt.', 'Perfect.', 'Pepper don reach.', 'Who put sugar here?', 'This one is ready.', 'Let it cook small.', 'Too thick, add water.', 'Mmm. Correct.'], coworker: ['How e be, Chef?', 'More pepper?', 'I add the locust beans.', 'Is it ready?', 'The stew don thick.', 'I follow your recipe.', 'Taste the efo too.', 'E sweet?'] },
		check: { you: ['Plate it neater.', 'More ponmo for that plate.', 'Wipe the edge.', 'That one is perfect.', 'Too much oil.', 'Garnish, please.', 'Hot plates only.', 'Good. Send it out.'] },
		film: { you: ['Like and share, then come and buy amala.', 'Today, my secret gbegiri.', 'Watch my hand, aunties!', 'The camera loves this ewedu.', 'Subscribe for more pepper.', 'Na so we dey do am for Lagos.', 'Comment your favourite soup!', 'Behind the scenes at the buka.'] }
	},
	phBole: {
		turn: { you: ['Turn am, turn am.', 'The coals dey hot today.', 'This bole go sweet.', 'Black side, scrape am.', 'Fish, small more time.', 'Fan the fire small.', 'Garden City bole no get competition.', 'Smoke dey my eye!'] },
		order: {
			them: ['Bole and fish, plenty pepper sauce.', 'Abeg make the fish big, I be Rivers man.', 'Na today fish be this?', 'Bole and yam, no onions.', 'Two bole, one fish.', 'Make the pepper sauce mild.', 'How much for catfish?', 'Put ugba for the side.'],
			you: ['Na today today!', 'Big fish, coming.', 'Pepper sauce, plenty.', 'Na ₦4,500 for bole and fish.', 'Sit down, e dey come.', 'Catfish fresh from the river.', 'You go enjoy am.', 'Garden City correct!']
		},
		plate: { you: ['Bole and fish, hot!', 'Pepper sauce on top.', 'Mind your hand!', 'Enjoy, my customer!', 'Na correct one be this.', 'Fish, the big one.', 'Onions for the side.', 'Next!'] },
		eat: { them: ['This bole na correct!', 'Pepper don catch me!', 'Bring malt, abeg.', 'Who teach you this fire?', 'I go come back tomorrow.', 'The fish sweet die.', 'PH no dey carry last.', 'Small more pepper sauce.'] },
		fan: { you: ['Fan, fan, fan.', 'Wake up, coal!', 'Fire, abeg, cooperate.', 'Smoke everywhere.', 'Charcoal don finish?', 'The breeze dey help today.', 'Hot hot.', 'Red coals, now we cook.'] },
		coal: { coworker: ['Bring more charcoal!', 'Fan am well, fire boy!', 'No let am die!', 'Quick, the fish dey wait.', 'Carry the sack this side.', 'Good. More air.', 'Mind your hand!', 'Watch how I do am.'], you: ['Yes, Madam!', 'Charcoal dey come!', 'I dey fan am!', 'E don catch!', 'The sack heavy o!', 'Coming!', 'Smoke dey my eye!', 'Red now!'] }
	},
	'toronto:timmies': {
		order: {
			them: ['Medium coffee, two cream, two sugar, please. Sorry!', 'Two-and-two, please.', 'Cold enough for ya?', "Where's your accent from? Nigeria? My dentist is Nigerian!", 'Bagel, toasted, please.', 'Sorry, can I change that?', 'Large tea, milk, no sugar.', 'Iced coffee, even in winter.'],
			you: ['Have a good one!', 'Anything else?', 'Two-and-two, coming up.', 'Nigeria, yes! Lagos.', 'For here or to go?', 'Toasted?', 'Cold out there, eh?', 'Coming right up.']
		},
		brew: { you: ['Fresh pot coming.', 'Morning rush, here we go.', 'Two cream, two sugar.', 'Who emptied the decaf?', 'Steep, steep.', 'Pot number six.', 'Coffee smell, best smell.', 'Ready in a minute.'] },
		serve: { you: ['Here you go, have a good one!', 'Careful, it\'s hot.', 'Enjoy!', 'Stay warm out there.', 'Thanks, come again!', 'Your bagel, toasted.', 'Two-and-two, done.', 'Have a great day!'], them: ['Thanks so much!', 'Sorry, thank you!', 'Perfect, eh.', 'You\'re the best.', 'Have a good one!', 'Merci!', 'Thanks, bud.', 'See you tomorrow!'] },
		sit: { them: ['Is this seat taken? Sorry.', 'Cold enough for ya?', 'Hockey tonight, eh?', 'Snow again tomorrow, eh.', 'Best coffee in the city.', 'I come here every day.', 'Sorry, can I charge my phone?', 'Warm in here, eh.'] },
		wipe: { you: ['Wipe, wipe.', 'Who spilled the sugar?', 'Crumbs everywhere.', 'Table four, clean.', 'Salt from the boots.', 'Sparkling.', 'Next table.', 'Rush is over, phew.'] }
	},
	abjTea: {
		fire: { you: ['Fry the egg, small onions.', 'Kettle, boil quick.', 'Bread is fresh today.', 'Morning rush, here we go.', 'Ranka dade, good morning!', 'Stove, abeg, cooperate.', 'Spaghetti dey boil.', 'Who wants tea?'] },
		order: {
			them: ['Mai shayi, tea with plenty milk, three sugar.', 'Bread and egg, two eggs, no onions.', 'Make am special, Oga dey wait.', 'Write am for my name, salary go soon enter.', 'Spaghetti and egg, abeg.', 'Coffee, no sugar.', 'Noodles, plenty pepper.', 'Mai shayi, sannu!'],
			you: ['Ranka dade!', 'Sannu, Oga.', 'Two eggs, coming.', 'Tea with plenty milk.', 'Special, coming.', 'Sit down, e dey come.', 'Na ₦900 for bread and egg.', 'I don write am.']
		},
		pour: { you: ['Hot tea!', 'Careful, it\'s hot.', 'Plenty milk, as you like am.', 'Your egg is ready.', 'Enjoy, Oga.', 'Spaghetti, hot hot.', 'Bread and egg, ready.', 'Sannu!'] },
		eat: { them: ['This tea sweet die.', 'Mai Shayi, God bless you.', 'Best egg in the Secretariat.', 'Have they paid the arrears?', 'Oga is not on seat.', 'This bread na fresh.', 'Bring small water.', 'Na here I dey chop every day.'] },
		pay: { them: ['Write am down.', 'Salary go soon enter.', 'Take ₦1,000, keep the change.', 'Transfer, abeg.', 'Oga go pay.', 'Na gode, Mai Shayi.', 'Tomorrow I go pay all.', 'Count am, e complete.'], you: ['I don write am.', 'Na gode!', 'Thank you, Oga.', 'Your balance dey book.', 'Correct.', 'See you tomorrow.', 'Allah ya kiyaye.', 'Sannu!'] },
		invoices: { you: ['The ministry has not paid since March.', 'Twelve invoices, zero payment.', 'Catering contract, signed.', 'Where is my LPO?', 'Supplier wants money.', 'Call the Director\'s office.', 'Business is business.', 'One day, they go pay.'] },
		call: { you: ['Hello? Director\'s office?', 'The invoice is since March.', 'I dey wait for your call.', 'Supply tomorrow, eight sharp.', 'Two hundred cups for the meeting.', 'Payment first, abeg.', 'Okay, sir. Thank you, sir.', 'Network!'] }
	}
};

export default lines;
