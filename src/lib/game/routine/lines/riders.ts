// Bubble lines for riders and drivers (WORK-SPEC §2.15, §2.16; owner W), keyed by R2's beat ids in
// routine/families/riders.ts: rank (calling or waiting), board (the passenger or the order), out (no bubbles); the fleet
// yard at okada L5 and the Abuja keke L3-5: bench, remit, inspect, phone, settle. The drive view uses rank and board too.
// No app, brand or agency named; no money shown going to an official.
import type { LinesFile, LinePool } from '../types.ts';

/** the fleet yard (okada L5, the Abuja keke from L3) */
const yard = (chief: string): LinePool => ({
	bench: {
		you: ['Where Kunle? E never remit.', 'This sun no be here.', 'Make una ride carefully o.', 'Who drink my malt?', 'One more bike, one more wahala.', 'The road don quiet today.', 'Na who park this one for here?', 'Morning, my riders! Ride safe.']
	},
	remit: {
		them: [`${chief}, today slow, na ₦3,000 I get.`, 'Na wetin you talk yesterday.', 'Count am, e complete.', 'The road block today, sir.', 'Fuel price don kill us.', 'I go bring the rest tomorrow.', 'Passengers no plenty today.', 'See am, full ₦5,000. Champion!'],
		you: ['Na ₦5,000 we agree.', 'Okay, bring the rest tomorrow.', 'Well done, champion.', 'Count am again for my front.', 'This one too small o.', 'Good. Ride safe this evening.', 'Na so. Next!', 'Who dey owe again?']
	},
	inspect: {
		you: ['This chain don loose.', 'Who dey oil this engine?', 'Tyre don flat again!', 'Brake dey soft. Park am.', 'Clean this filter today.', 'Mirror? Where the mirror go?', 'This one go reach evening.', 'Mechanic! Come check this one.']
	},
	phone: {
		you: ['Where you dey? You never remit.', 'Answer your phone, abeg!', 'Bring the bike back by six.', 'Hello? Hello? Network!', 'Na today you go pay o.', 'You dey ride or you dey sleep?', 'I dey wait for you for the yard.', 'Call me back when you reach.']
	},
	settle: {
		coworker: ['Na my passenger!', 'I see am first!', 'He dey always cut my front!', 'Chairman, judge am!', 'Every day na the same thing!', 'Make he return my passenger!', 'I no go gree today!', 'Na lie, I dey here since!'],
		you: ['Two of una, calm down!', 'Na the passenger go choose.', 'Next fare na your own.', 'Shake hands. Now.', 'Nobody dey fight for my yard.', 'Una wan make task force come?', 'Oya, everybody back to work.', 'Peace. Una be brothers.']
	}
});

const lines: LinesFile = {
	okada: {
		rank: {
			you: ['Ojuelegba! Who dey go Yaba?', 'Yaba! Yaba! Enter!', 'Surulere, one more passenger!', 'Enter, enter, one more!', 'Oshodi! Oshodi! Enter with your change!', 'Ride dey, where you dey go?', 'Costain! Costain!', 'Back street, no traffic, enter!']
		},
		board: {
			them: ['Abeg no fast, I get pikin for house.', 'Na ₦800, no be ₦500 o.', 'Driver, drop me for junction.', 'Owa o!', 'Abeg on the AC.', 'Oga, follow the app, no follow your mind.', 'How much to Yaba?', 'Wait, make I carry my bag.'],
			you: ['Hold tight o!', 'Enter, make we go.', '₦800, no shaking.', 'Sit well, e get pothole.', 'Your helmet dey here.', 'Change dey, no worry.', 'Make we go before traffic.', 'Na correct price be that.']
		},
		...yard('Oga')
	},
	abjKeke: {
		rank: {
			you: ['Who dey go market?', 'University! University!', 'Gwagwalada market, enter!', 'Zuba junction, one more!', 'Dagiri, Dagiri!', 'Keke dey, enter!', 'Phase 3, who dey go?', 'Teaching hospital, enter!']
		},
		board: {
			them: ['Abeg reduce, na student I be.', 'Market, how much?', 'Drop me for hospital gate.', 'I no get change o.', 'Make we go, I don late.', 'Wait, my sister dey come.', '₦300 na last price.', 'Abeg no pass the bad road.'],
			you: ['Enter, make we go.', 'Sit well, madam.', 'Na ₦500, fuel don cost.', 'Hospital gate, I hear you.', 'Hold your bag well.', 'Change dey, no worry.', 'One more and we go.', 'Sannu, welcome.']
		},
		...yard('Chairman'),
		remit: {
			them: ['Chairman, the task force came again.', 'Chairman, today slow o.', 'Count am, e complete.', 'Na only ₦3,000 I get today.', 'Fuel don cost, Chairman.', 'I go bring the rest tomorrow.', 'Students never resume, no market.', 'See am, complete. Na gode!'],
			you: ['Na ₦5,000 we agree.', 'Okay, bring the rest tomorrow.', 'Well done, my man.', 'Count am again for my front.', 'Papers dey your keke?', 'Ride safe this evening.', 'Next!', 'Who dey owe again?']
		}
	},
	'london:delivery': {
		rank: {
			you: ['Come on, ping...', 'Quiet one tonight.', 'Rain again. Lovely.', 'Three restaurants, no orders.', 'Phone at 12 %. Brilliant.', 'Rye Lane on a Friday. Here we go.', 'Order! Finally.', 'Peckham never sleeps.']
		},
		board: {
			them: ['Order for Femi? Two minutes, mate.', 'Cheers, leave it on the step.', "The buzzer's broken, come round the back.", 'Flat 4B? There is no Flat 4B.', "Mind, the drink's full to the top.", "Sorry, it's still in the oven.", 'Raining out? Course it is.', 'Ta, love. Safe riding.'],
			you: ['Cheers, have a good one.', 'On my way.', 'Two minutes, no worries.', 'Is that everything?', 'Lid on tight? Ta.', 'Mind the drink, got it.', 'Rain cover on, let\'s go.', 'Enjoy your food!']
		}
	},
	'toronto:uber': {
		rank: {
			you: ['Come on, eh, one order.', 'Minus twenty and slow tonight.', 'Snow on Spadina again.', 'Hockey night. Busy later.', 'Coffee, then orders.', 'The phone is warmer than me.', 'Order! Finally, eh.', 'Parking on King? Never.']
		},
		board: {
			them: ['Ring the concierge, eh?', 'Sorry, can you bring it up to 3204?', 'Sorry, sorry, wrong buzzer!', 'Cold enough for ya?', 'Thanks, bud, stay warm!', 'Order for Jasmeet? Two minutes.', 'Is it still snowing out?', "Sorry, my dog's very friendly!"],
			you: ['No problem, have a good one!', 'Stay warm!', 'Here you go, still hot.', 'Sorry, the elevator was slow.', 'Thanks, enjoy!', 'Mind the ice on the steps.', 'All good, eh.', 'Have a good night!']
		}
	},
	'houston:uber': {
		rank: {
			you: ['Hot one today.', 'Airport runs pay, if they come.', 'AC on max, phone on 3 %.', 'Come on, one ride.', 'Storm clouds over Midtown.', 'Rodeo week. Busy, busy.', 'Med Center shift change soon.', 'Downtown, quiet as a church.']
		},
		board: {
			them: ["Y'all from Africa? My cousin went to Ghana!", "Crank that AC, it's a hundred out.", 'Can you play my playlist?', 'Hey! You my ride?', 'Bless your heart, thank you.', 'Is that a Nigerian accent?', "Take Allen Parkway, it's faster.", 'Gotta pick up my cousin real quick.'],
			you: ['Hey! Hop in.', 'AC is on, cold water in the back.', 'Nigeria, yes! Lagos.', 'Seatbelt, please.', 'Allen Parkway it is.', 'Traffic on I-45, as usual.', 'Here we are. Have a good one!', "Y'all stay cool."]
		}
	}
};

/**
 * The drive view (§2.15, D): bubbles over the vehicle and the passenger on the road ('@road') and at the drop-off
 * ('@drop'). Special keys, so they never clash with R2's beat ids; D reads them from the same pool.
 */
const ROAD: Record<string, LinePool> = {
	okada: {
		'@road': {
			them: ['Abeg no fast, I get pikin for house.', 'Oga, follow the app, no follow your mind.', 'Driver, drop me for junction.', 'Mind that pothole!', 'Na this road we dey go?', 'Abeg on the AC.', 'Why we dey pass here?', 'Traffic don start again.'],
			you: ['Hold tight!', 'Back street, no traffic.', 'Pothole, hold well.', 'We don almost reach.', 'Na Lagos be this.', 'Gently, gently.', 'Traffic? We go pass am.', 'Two minutes, we reach.']
		},
		'@drop': {
			them: ['Owa o!', 'Drop me here!', 'Na here, na here!', 'Thank you, driver!', 'Take your money.', 'Keep the change.', 'God bless you, driver.', 'Na ₦800, abi?'],
			you: ['We don reach!', 'Mind your step.', 'Na ₦800.', 'Safe journey, my sister.', 'Thank you, customer.', 'Come again!', 'Change dey.', 'Next passenger!']
		}
	},
	abjKeke: {
		'@road': {
			them: ['Abeg no pass the bad road.', 'Drop me for hospital gate.', 'This sun no be here.', 'Driver, faster small.', 'Na here dey go market?', 'Mind the gutter!', 'Harmattan dust everywhere.', 'I don late o.'],
			you: ['Hold your bag.', 'Pothole, hold tight.', 'We dey go, we dey go.', 'Market road is clear.', 'Almost there.', 'Sannu, sit well.', 'Dust don cover us.', 'Two minutes more.']
		},
		'@drop': {
			them: ['Drop me here!', 'Na gode, driver.', 'Take ₦500.', 'Keep the change.', 'Thank you o!', 'Hospital gate, perfect.', 'Na here, stop!', 'Safe journey.'],
			you: ['We don reach.', 'Mind your step.', 'Sannu!', 'Thank you.', 'Change dey.', 'Next!', 'Safe, my brother.', 'Come again.']
		}
	},
	'london:delivery': {
		'@road': {
			you: ['Mind the bus!', 'Rain, rain, rain.', 'Left at the lights.', 'Speed bumps everywhere.', 'Nearly there.', 'Rye Lane, slowly.', 'Cyclist! Careful.', 'Two drops to go.']
		},
		'@drop': {
			them: ['Cheers, mate!', 'Lovely, ta.', 'Is it still hot?', 'You found it! Nobody finds it.', 'Leave it by the door, ta.', 'Thanks, safe riding!', 'Smells amazing.', 'Brilliant, cheers.'],
			you: ['Enjoy!', 'There you go.', 'Have a good night.', 'Still hot.', 'Cheers!', 'Mind, the drink is full.', 'Bye now.', 'All yours.']
		}
	},
	'toronto:uber': {
		'@road': {
			you: ['Snow on Spadina.', 'Streetcar ahead, eh.', 'No left on King. Of course.', 'Parking? Never.', 'Two minutes out.', 'Slippery out here.', 'Gardiner is closed again.', 'Nearly there.']
		},
		'@drop': {
			them: ['Thanks so much!', 'Sorry, sorry, the elevator!', 'Stay warm, bud!', 'Still hot? Amazing.', 'You found it, eh!', 'Thanks, eh!', 'Sorry for the stairs!', 'Have a good one!'],
			you: ['Enjoy!', 'Stay warm.', 'Here you go.', 'Have a good night.', 'Thanks!', 'Mind the ice.', 'All good, eh.', 'Bye now.']
		}
	},
	'houston:uber': {
		'@road': {
			them: ["Y'all from Africa? My cousin went to Ghana!", "Crank that AC, it's a hundred out.", 'Can you play my playlist?', 'Take Allen Parkway.', 'Is that a Nigerian accent?', 'I-45 is a mess again.', 'This rain is crazy.', 'How long you been in Houston?'],
			you: ['AC is on max.', 'Nigeria, yes! Lagos.', 'Allen Parkway it is.', 'Hold on, pothole.', 'Ten minutes out.', 'Traffic, as usual.', 'Cold water in the back.', 'Almost there.']
		},
		'@drop': {
			them: ["Thanks, y'all!", 'Five stars!', 'Bless you, honey.', 'Appreciate you!', 'Keep cool!', 'Thank you kindly!', 'That was quick!', 'Have a blessed day!'],
			you: ['Here we are!', 'Have a good one!', 'Mind the curb.', 'Stay cool!', 'Thank you!', 'Take care now.', "Don't forget your bag.", 'Bye now!']
		}
	}
};
for (const [key, pool] of Object.entries(ROAD)) Object.assign(lines[key], pool);

export default lines;
