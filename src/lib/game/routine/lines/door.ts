// Bubble lines for door and security jobs (WORK-SPEC §2.16.11, §2.16.12; owner W), keyed by R2's beat ids in
// routine/families/door.ts: the clubs (bouncer at Club Eko, houston:security at Midtown): door, check, verdict, patrol,
// calm (bouncer L1 crates, L4 escort, L5 greet); the PH mall: stand, bags, door, patrol, cinema; the London lobby:
// desk, sign, pass, patrol, courier; the Toronto condo: desk, sign, parcels, collect, patrol. Fictional names only
// ("DJ Tunde" is the game's own NPC; "Thompson & Hale" was web-searched on 13 Oct: no London firm of that name).
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	bouncer: {
		door: { you: ['Line up, line up.', 'No slippers inside.', 'Tables on the list only.', 'Ladies, this way.', 'Easy, easy.', 'Not tonight, my guy.', 'One by one, please.', 'The night is young.'] },
		check: { them: ["I'm with DJ Tunde.", 'Do you know who I am?', 'My name dey there, check am well.', 'My cousin is inside.', 'We booked a table.', 'Na birthday, abeg!', 'I left my ID in the car.', 'Five of us, VIP.'], you: ['Name?', 'Everybody is with DJ Tunde.', 'Not on the list, sorry.', 'Your table is ready.', 'ID, please.', 'Happy birthday. Go in.', 'Wait here one minute.', 'Check the spelling again.'] },
		verdict: { you: ['Go in, enjoy.', 'Next!', 'Have a good night.', 'Not tonight, sorry.', 'Your table is on the left.', 'Ladies, welcome.', 'Shoes check out. Go.', 'Behave yourselves.'] },
		patrol: { you: ['All good here?', 'Calm down, my brother.', 'Mind the stairs.', 'Who spilled this?', 'Fire exit stays clear.', 'Keep it moving.', 'No standing on the chairs.', 'Easy on the drinks.'] },
		calm: { coworker: ['He stepped on my shoe!', 'Na my seat!', 'Who you dey look?', 'She was with me first!', 'Leave me, let me deal with him!', 'He spilled my drink!', 'I no go gree!', 'Bouncer, see this one!'], you: ['Easy, both of you.', 'Shake hands. Now.', 'One more and you go home.', 'Nobody fights in this club.', 'Buy him a drink, sorted.', 'Separate tables. Done.', 'Calm down. Enjoy your night.', 'Out, or in peace. Choose.'] },
		crates: { you: ['Heavy crate, mind!', 'Where the bar want am?', 'Ten more to go.', 'Mind the floor, wet.', 'Stack them high.', 'My back!', 'Coming through!', 'Last one.'] },
		escort: { you: ['This way, sir.', 'Your table is ready.', 'Mind the step.', 'Enjoy your night.', 'VIP, right here.', 'Anything you need, call me.', 'Your waiter is coming.', 'Welcome.'], them: ['Thank you, boss.', 'Nice club.', 'Which table?', 'Is DJ Tunde here?', 'Good night!', 'Bring us the menu.', 'Perfect.', 'You be correct guy.'] },
		greet: { you: ['Chairman! Welcome!', 'Big man! Long time!', 'Madam, your table is ready.', 'DJ is on fire tonight.', 'The usual table, sir.', 'Everybody, make way.', 'Welcome back!', 'Enjoy, enjoy.'], them: ['Boss of the door!', 'The guy who knows everyone!', 'How the night?', 'My table ready?', 'You don dey big o!', 'Good evening, boss.', 'Na you we dey find.', 'Thank you, my brother.'] }
	},
	'houston:security': {
		door: { you: ['ID out, folks.', 'Line starts here.', 'No hats tonight, sorry.', 'Easy, easy.', 'Have a good night.', 'One at a time.', "Y'all behave.", 'Not tonight.'] },
		check: { them: ["I'm 21, I swear.", "I'm with the DJ.", 'My cousin is inside.', 'I left my ID in my truck.', 'We have a table.', "It's my birthday!", 'Can my friend come in, he\'s cool.', 'Five of us, VIP.'], you: ['ID, please.', 'This photo looks nothing like you.', 'Expired, sorry.', 'Happy birthday. Go on in.', 'Wristband, please.', 'Not tonight, sorry.', 'Your table\'s on the left.', 'Next.'] },
		verdict: { you: ['Go on in.', 'Next!', 'Have a good night.', 'Not tonight, sorry.', 'Enjoy.', 'Behave yourselves.', 'Table\'s on the left.', "Y'all have fun."] },
		patrol: { you: ['All good here?', 'Easy, buddy.', 'Mind the stairs.', 'Who spilled this?', 'Fire exit stays clear.', 'Keep it moving.', 'Off the tables, please.', 'Drink some water, y\'all.'] },
		calm: { coworker: ['He started it!', "That's my seat!", 'What are you looking at?', 'She was with me!', 'Let me at him!', 'He spilled my drink!', 'Not cool, man!', 'Security! Him!'], you: ['Easy, both of you.', 'Shake hands.', 'One more and you\'re out.', 'Nobody fights in here.', 'Separate tables. Done.', 'Calm down. Enjoy your night.', 'Out, or in peace. Your call.', "Y'all good now?"] }
	},
	phSecurity: {
		stand: { you: ['Welcome to the mall.', 'Good afternoon.', 'Mind the step.', 'Keep left, please.', 'No hawking inside.', 'The cinema is upstairs.', 'Enjoy your shopping.', 'Garden City, welcome.'] },
		bags: { you: ['Open your bag, madam.', 'Just a quick look.', 'Thank you, go in.', 'No food from outside.', 'What is this one?', 'Okay, enjoy.', 'Next bag, please.', 'All clear.'], them: ['Na only my phone dey inside.', 'Search am well, nothing dey.', 'Na my lunch.', 'Every day, the same check.', 'Okay, okay.', 'Na charger, no be bomb.', 'Thank you.', 'My film don almost start o.'] },
		door: { you: ['After you, madam.', 'Let me hold it.', 'Mind your bags.', 'Have a nice day.', 'Come back again.', 'Careful, the floor is wet.', 'Bye now.', 'Thank you.'] },
		patrol: { you: ['No pictures inside the mall.', 'No running, please.', 'Keep the walkway clear.', 'Where is your mummy, small boy?', 'Shop closes at nine.', 'All quiet.', 'Mind the escalator.', 'No sitting on the rail.'] },
		cinema: { you: ['One queue, please.', 'Tickets ready.', 'No outside drinks.', 'Phones on silent.', 'The film starts in five minutes.', 'Children with adults only.', 'Enjoy the film.', 'Next, please.'], them: ['Is this the queue?', 'Which hall?', 'Has it started?', 'Can I bring my popcorn?', 'This film sweet?', 'Two tickets, please.', 'Popcorn first, then film!', 'Thank you.'] }
	},
	'london:security': {
		desk: { you: ['Morning.', 'Visitor passes here.', 'Lifts are on the left.', 'Sign in, please.', 'Can I help you?', 'Lovely day for it.', 'Badge, please.', 'Mind the barrier.'] },
		sign: { them: ["I'm here for Thompson & Hale, fifth floor.", 'Meeting at ten.', "I've got an interview.", "I'm the plumber.", 'Delivery for the fourth floor.', 'Is this the right building?', "I've forgotten my pass.", 'Name\'s on the list.'], you: ['Sign here, please, and wear this at all times.', 'Can I see some ID?', 'Fifth floor, left out of the lift.', 'They\'re expecting you.', 'Good luck with the interview.', 'Take a seat, they\'re coming down.', 'Temporary pass, back by six.', 'Lifts on your left.'] },
		pass: { you: ['Wear it at all times.', 'Return it on the way out.', 'Lifts on the left.', 'Have a good meeting.', 'Fifth floor.', 'All yours.', 'Back by six, please.', 'Cheers.'] },
		patrol: { you: ['All quiet.', 'Lights off on four.', 'Door\'s propped open again.', 'Cleaner\'s in.', 'Fire door shut.', 'Rounds done.', 'Lovely and quiet.', 'Who left this bag?'] },
		courier: { them: ['Parcel for Flat 12?', 'Is this Canary Wharf?', 'I need a signature.', 'Is this building C?', 'It says floor thirty.', 'Where\'s the loading bay?', 'Can you sign for it?', 'I\'m lost, mate.'], you: ['This is an office, mate.', 'Building C is next door.', 'Loading bay, round the back.', 'I can sign for it.', 'Wrong building, sorry.', 'Thirty? We have twenty.', 'Try reception next door.', 'Left, then left again.'] }
	},
	'toronto:security': {
		desk: { you: ['Morning! Cold one, eh?', 'Welcome home.', 'Sign the visitor log, please.', 'Elevator two is fixed.', 'Parcel for you, sorry.', 'Have a good day.', 'Fob, please.', 'Snow tomorrow, they say.'] },
		sign: { them: ['Delivery for 1704.', 'Sign here, please.', 'Six boxes, sorry.', 'Is this the right building?', 'Where\'s the parcel room?', 'Cold out there, eh.', 'Thanks, bud.', 'Last one, I promise.'], you: ['I can sign for those.', 'Parcel room\'s here.', 'Six boxes, got it.', 'Wrong building, it\'s next door.', 'Stay warm.', 'All signed.', 'Thanks!', 'Have a good one.'] },
		parcels: { you: ['1704, 1704, 1704.', 'Who orders this much?', 'Shelf B is full.', 'Big box, heavy.', 'Stacked.', 'Names facing out.', 'Another one for 2201.', 'Done, for now.'] },
		collect: { them: ['Anything for 1704?', 'The elevator\'s broken again, eh?', 'Cold enough for ya?', 'Sorry, three more coming tomorrow.', 'Thanks so much!', 'Is it still snowing?', 'You\'re the best.', 'Sorry, sorry, that\'s mine.'], you: ['Three for you today.', 'Elevator two is working.', 'Cold enough, eh!', 'Here you go.', 'Have a good one.', 'Mind the ice outside.', 'Sign here, please.', 'Welcome home.'] },
		patrol: { you: ['Lobby\'s quiet.', 'Garage door closed.', 'Salt on the steps.', 'Gym\'s locked.', 'All good on twenty.', 'Who left this stroller?', 'Rounds done.', 'Snow by the doors again.'] }
	}
};

export default lines;
