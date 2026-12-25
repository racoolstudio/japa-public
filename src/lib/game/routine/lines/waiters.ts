// Bubble lines for waiters (WORK-SPEC §2.16.5; owner W), keyed by R2's beat ids in routine/families/waiters.ts:
// the hotel: greet, collect, carry, serve, buffet (L2 bill; L3 mix, send; L4 floor; L5 meet); the lounges: greet,
// collect, carry, serve, polish. No drink brand named.
import type { LinesFile } from '../types.ts';

const YOU_SERVE = ['Coming right up, sir.', 'Your Chapman, ma.', 'Enjoy, please.', 'Careful, the plate is hot.', 'Anything else for the table?', 'Small chops, as ordered.', 'Mind the glass, ma.', 'Bon appétit, as they say.'];

const lines: LinesFile = {
	waiter: {
		greet: {
			them: ['Is this jollof party jollof or hotel jollof?', 'Bring the menu wey get price.', 'Chapman, plenty ice.', 'My guy, where the small chops?', 'We are waiting for one more person.', 'What do you recommend?', 'Is the pepper soup hot hot?', 'Table for four, by the pool.'],
			you: ['Good evening, welcome.', 'Coming right up, sir.', 'Here is the menu, ma.', 'Today we have peppered snail.', 'Still or sparkling water?', 'Shall I take your order?', 'The chef recommends the asun.', 'Any allergies at this table?']
		},
		collect: { coworker: ['Table four, ready!', 'Two Chapman, one Zobo!', 'Mind, the tray is full.', 'Small chops for table six.', 'Who took my bottle opener?', 'Ice is finished, I go bring.', 'Quick quick, e dey cold.', 'Table nine dey wait!'] },
		serve: { you: YOU_SERVE, them: ['Thank you, my brother.', 'This one sweet o!', 'Where my fork?', 'Can I get more ice?', 'Perfect, thank you.', 'Na this I order?', 'Bring another one.', 'Your service correct!'] },
		buffet: { you: ['Jollof is topped up.', 'More fried rice coming.', 'Careful, the tray is hot.', 'Plantain is finished? Ah.', 'Who finished the chicken?', 'Fresh salad, coming.', 'Buffet is ready, everyone.', 'The moi moi is gone already!'], them: ['Is there more chicken?', 'This jollof na correct one.', 'Why the meat small like this?', 'I go take two plates.', 'Fried rice or jollof? Both!', 'The salad is fresh?', 'This buffet na wonderful.', 'Where the plantain?'] },
		bill: { them: ['Bring the bill, abeg.', 'Can I pay by transfer?', 'Na who order this one?', 'Split it, please.', 'Is service charge inside?', 'Your POS dey work?', 'Thank you, everything was nice.', 'Add the tip, my brother.'], you: ['Here is your bill, sir.', 'Transfer or card?', 'The POS is right here.', 'Thank you for coming.', 'Service charge is included.', 'Shall I split it?', 'Come again, ma.', 'Have a lovely evening.'] },
		mix: { you: ['One Chapman, coming up.', 'Shake, shake, pour.', 'Plenty ice, as ordered.', 'Cucumber slice on top.', 'Zobo with a twist.', 'Fresh juice, no sugar.', 'Who wants the special?', 'Last order for the bar!'], coworker: ['Two Chapman for table four!', 'One Zobo, plenty ice!', 'Malt for the children!', 'The pool table wants cocktails.', 'Quick, the guests are waiting.', 'No more ice!', 'Table seven, again!', 'Nice one, boss.'] },
		send: { you: ['Take this to table four.', 'Careful, it is full.', 'Two for the pool side.', 'This one is for the birthday table.', 'Quick, before the ice melts.', 'Table nine, the window.', 'Mind the step.', 'Good. Next one.'] },
		floor: { you: ['Good evening, everyone.', 'Is everything to your taste?', 'Table six, they need you.', 'Smile, everyone.', 'Clean that spill, please.', 'Buffet is low, top it up.', 'Welcome to our hotel.', 'Thank you for coming.'], them: ['Your staff are wonderful.', 'Can we get more chairs?', 'The music is lovely.', 'Is the manager around?', 'The jollof is too good.', 'We will come back.', 'Can we move to the pool side?', 'Everything is perfect.'] },
		meet: { you: ['Your prices went up again.', 'We need fresh fish daily.', 'Can you deliver by seven?', 'Send me the invoice.', 'The last batch was late.', 'Let us sign for a year.', 'Your quality is good.', 'Deal. Shake.'], them: ['Diesel price, oga.', 'Fresh every morning.', 'Seven sharp, no problem.', 'Invoice on the way.', 'Sorry about the delay.', 'A year? Thank you, sir.', 'We are the best supplier.', 'Deal.'] },
		'@nepa': { them: ['This one na five-star NEPA.', 'Ah! Even hotel?', 'Generator, abeg!'], you: ['The generator is coming on.', 'Two seconds, please.', 'Light is coming back now.', 'Sorry, everyone.', 'Five-star NEPA, sorry.'] }
	},
	abjWaiter: {
		greet: {
			them: ['Honourable says bring the best.', 'Goat meat pepper soup, two.', 'Suya with plenty yaji.', 'Kunu for the madam.', 'We are waiting for Oga.', 'What do you recommend?', 'Is the pepper soup hot hot?', 'Table for six, inside.'],
			you: ['Good evening, welcome.', 'Sannu, welcome.', 'Here is the menu.', 'Our pepper soup is fresh today.', 'Still or sparkling water?', 'Shall I take your order?', 'The kilishi is very good.', 'Any allergies at this table?']
		},
		collect: { coworker: ['Pepper soup for table two!', 'Suya, ready!', 'Mind, the tray is full.', 'Kunu for the madam.', 'Who took the bottle opener?', 'Ice is finished.', 'Quick, e dey cold.', 'Honourable\'s table dey wait!'] },
		serve: { you: ['Your pepper soup, sir.', 'Suya with extra yaji.', 'Enjoy, please.', 'Careful, it is hot.', 'Anything else for the table?', 'Kilishi, as ordered.', 'Mind the glass, ma.', 'Sannu, enjoy.'], them: ['Na gode.', 'This one sweet o!', 'Bring more yaji.', 'Can I get more ice?', 'Perfect, thank you.', 'Na this I order?', 'Bring another one.', 'Your service correct!'] },
		polish: { you: ['Shine, shine.', 'These glasses fit mirror now.', 'Who left fingerprints?', 'One more tray.', 'Quiet night, bright glasses.', 'Lounge is ready.', 'Hmm, a crack here.', 'Done. Next.'] }
	},
	phWaiter: {
		greet: {
			them: ['Catfish pepper soup, hot hot!', 'Garden City in the building!', 'Na who go pay this bill?', 'Nkwobi for the table.', 'We are waiting for one more.', 'What do you recommend?', 'Is the palm wine fresh?', 'Table for four, outside.'],
			you: ['Good evening, welcome.', 'Coming right up, sir.', 'Here is the menu.', 'The catfish is fresh today.', 'Still or sparkling water?', 'Shall I take your order?', 'The isi ewu is very good.', 'Any allergies at this table?']
		},
		collect: { coworker: ['Pepper soup for table three!', 'Nkwobi, ready!', 'Mind, the tray is full.', 'Palm wine for the oil table.', 'Who took the bottle opener?', 'Ice is finished.', 'Quick, e dey cold.', 'Table five dey wait!'] },
		serve: { you: ['Your pepper soup, sir.', 'Nkwobi, as ordered.', 'Enjoy, please.', 'Careful, it is hot.', 'Anything else for the table?', 'Fresh palm wine.', 'Mind the glass, ma.', 'Enjoy, Garden City style.'], them: ['Thank you, my brother.', 'This one sweet o!', 'Where my fork?', 'More pepper, abeg.', 'Perfect, thank you.', 'Na this I order?', 'Bring another one.', 'PH breed, we like am hot!'] },
		polish: { you: ['Shine, shine.', 'These glasses fit mirror now.', 'Who left fingerprints?', 'One more tray.', 'Quiet afternoon, bright glasses.', 'Lounge is ready.', 'Hmm, a crack here.', 'Done. Next.'] }
	}
};

export default lines;
