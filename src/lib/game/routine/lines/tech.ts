// Bubble lines for tech jobs (WORK-SPEC §2.16.8; owner W), keyed by R2's beat ids in routine/families/tech.ts:
// code, ask, pair, standup, tea, ship; L1 notes, ask, mugs, laptop; L4 review; L5 pitch. No product or company named.
import type { LinesFile, LinePool } from '../types.ts';

const shared = (v: { ask: string[]; standup: string[]; tea: string[]; ship: string[]; pair: string[] }, levels = true): LinePool => ({
	code: { you: ['Why is this null?', 'Who wrote this? Oh. Me.', 'One more test, then lunch.', 'It compiles! Suspicious.', 'Delete, delete, delete.', 'Okay, I see the bug.', 'This function is 400 lines.', 'Coffee. Then this.'] },
	ask: { them: v.ask, you: ['Show me the error.', 'Did you pull the latest?', 'Have you tried logging it?', 'Give me five minutes.', 'Ah, I know this one.', 'What did you change?', 'Read the error out to me.', 'Let me look.'] },
	pair: { coworker: v.pair, you: ['There. Line 42.', 'Try it now.', 'Missing an await.', 'Add a test for that.', 'Rename that, please.', 'See? Off by one.', 'Run it again.', 'Nice. Ship it.'] },
	standup: { coworker: v.standup, you: ['Yesterday: the bug. Today: the bug.', 'In review, demo after lunch.', 'No blockers.', 'Blocked on the design.', 'Fixing the payments bug.', 'Pairing with the intern.', 'Done, merged, deployed.', 'Can we keep this short?'] },
	tea: { you: v.tea, coworker: ['Is there sugar left?', 'Who finished the milk?', 'Make me one too?', 'The kettle is slow today.', 'Biscuits in the drawer.', 'Coffee or tea?', 'Five minutes break, abeg.', 'Who left this mug here?'] },
	ship: { you: v.ship, coworker: ['It works!', 'Ship it!', 'Green build!', 'Finally!', 'Let\'s go!', 'Merge it before it changes its mind!', 'Tests pass!', 'Look at that!'] },
	...(levels ? LEVELS : {})
});
/** the Nigerian ladder's level beats (L1 intern, L4 review, L5 pitch); abroad has no levels */
const LEVELS: LinePool = {
	notes: { coworker: ['Watch how I test it.', 'Always read the error first.', 'Small commits, okay?', 'Write that down.', 'Never push on Friday.', 'Ask if you are stuck.', 'Good question.', 'Now you try.'], you: ['Okay, noted.', 'Why does it do that?', 'Can I try?', 'What does this line do?', 'Got it.', 'Like this?', 'Oh! I see.', 'Writing it down.'] },
	mugs: { coworker: ['Mine is the blue one.', 'No sugar for me.', 'Thanks, intern!', 'Careful, it\'s hot.', 'Bring the biscuits too.', 'Two for the meeting room.', 'You\'re a hero.', 'Where\'s my mug?'] },
	laptop: { coworker: ['Thank you! Is it charged?', 'Finally, my laptop.', 'Did IT set it up?', 'Put it there, thanks.', 'Password on a sticky note?', 'Is it the new one?', 'Thanks, you\'re a star.', 'Ah, the old one again.'] },
	review: { you: ['Why is this in the loop?', 'Good, but add a test.', 'This name is confusing.', 'Nice refactor.', 'Split this up, please.', 'Approved. Good work.', 'What happens if it is empty?', 'Ship it.'], coworker: ['Fair point.', 'I\'ll add a test.', 'Renaming it now.', 'It was the deadline.', 'Thanks for the review.', 'Can I merge after?', 'Good catch.', 'On it.'] },
	pitch: { you: ['We are the app for keke. Keke as a service.', 'Our market is every bus stop.', 'We grew 300 % this month. From one user.', 'Pre-revenue, but the vision is clear.', 'Our team is world class.', 'Imagine a Nigeria where...', 'We need your money and your network.', 'Questions? Easy ones first.'] }
};

const NG = shared({
	ask: ['Who pushed to main on Friday?', 'It works on my machine.', 'NEPA has taken light. Who has a power bank?', 'The client wants it to pop more.', 'Abeg look at this error.', 'Is the server down or is it me?', 'Network is slow again.', 'Can you check my pull request?'],
	pair: ['See this error? Since morning.', 'I tried everything.', 'Abeg, just look.', 'Why is it doing that?', 'Na this line?', 'It worked yesterday.', 'Oh! Thank you!', 'You be genius.'],
	standup: ['Yesterday I fixed one bug. Two came.', 'Blocked on NEPA, honestly.', 'The client called again.', 'Demo is at two.', 'Who is taking the login bug?', 'I need the designs.', 'All good on my side.', 'Let\'s keep it short, the light is on.'],
	tea: ['Who has the kettle?', 'Tea with plenty milk.', 'Light is back, let me boil water.', 'Ten minutes, then back.', 'Make me one too.', 'Garri with milk, anybody?', 'This tea is my power bank.', 'Okay, back to work.'],
	ship: ['It works! Light, don\'t go now!', 'Shipped! Thank God.', 'Green! Finally!', 'Let it run, let it run!', 'Before NEPA takes it!', 'We move!', 'Done! Who is buying suya?', 'E don work!']
});

const lines: LinesFile = {
	techbro: NG,
	abjTech: NG,
	phTech: NG,
	'london:techbro': shared({
		ask: ['Fancy a brew?', 'Can we take this offline?', 'Who broke the build?', 'Got a sec?', 'Is it just me or is staging down?', 'Quick one, could you review mine?', 'Is that a bug or a feature?', 'Lunch at one?'],
		pair: ['It was fine this morning, honest.', 'I\'ve been staring at this for an hour.', 'Go on then, have a look.', 'Oh, for goodness\' sake.', 'Brilliant, cheers.', 'Was it really that?', 'You\'re a legend.', 'Right. Coffee.'],
		standup: ['Yesterday: the bug. Today: same bug.', 'Can we take this offline?', 'Blocked on legal, as ever.', 'Demo on Thursday.', 'Who\'s picking up the login thing?', 'Bit of a mare, honestly.', 'All good this end.', 'Keep it brief, it\'s Friday.'],
		tea: ['Fancy a brew?', 'Milk, no sugar, ta.', 'Who left the kettle empty?', 'Builder\'s tea, please.', 'One sugar, cheers.', 'Biscuits? Go on then.', 'The kettle is the office.', 'Right, back to it.'],
		ship: ['It works! Pub?', 'Shipped. Get in!', 'Green build. Lovely.', 'Done and dusted.', 'Smashed it.', 'Right, that\'s that.', 'Cheers, team!', 'Brilliant!']
	}, false),
	'toronto:techbro': shared({
		ask: ['Sorry, can you share your screen?', 'Sorry, quick question, eh?', 'Is staging down, or just me?', 'Sorry, sorry, wrong channel.', 'Can you review mine? Sorry.', 'Coffee run, anyone?', 'Did you see the snow?', 'Sorry, you\'re on mute.'],
		pair: ['Sorry, it was working this morning.', 'Sorry, I tried everything.', 'Oh! Sorry, my bad.', 'Thanks so much, eh.', 'Was it that? Sorry.', 'You\'re the best.', 'Sorry for the trouble.', 'Okay, coffee time.'],
		standup: ['Sorry, quick update.', 'Blocked on the API, sorry.', 'Demo Thursday, eh.', 'Who\'s taking the login bug?', 'All good this side.', 'Sorry, I\'m still on the bug.', 'Snow day tomorrow?', 'Keep it short, eh?'],
		tea: ['Coffee run, anyone?', 'Two-and-two? Just kidding.', 'Who finished the coffee?', 'Tea with honey, please.', 'It\'s minus thirty, I need this.', 'Sorry, is this your mug?', 'Five-minute break, eh.', 'Okay, back at it.'],
		ship: ['It works, eh!', 'Shipped! Sorry, I mean, yes!', 'Green build!', 'Beauty!', 'Done!', 'Let\'s go!', 'Thanks, team!', 'Finally, eh!']
	}, false),
	'houston:techbro': shared({
		ask: ['Y\'all coming to the cookout?', 'Got a minute?', 'Is staging down?', 'Can you review mine?', 'Lunch? Tacos?', 'Is that a bug or a feature?', 'It\'s a hundred out, I\'m not leaving.', 'Bless this build.'],
		pair: ['It worked this morning, I swear.', 'I tried everything, y\'all.', 'Go ahead, take a look.', 'Well, shoot.', 'Thank you kindly.', 'That was it?', 'You\'re a genius.', 'Alright, coffee.'],
		standup: ['Yesterday: bug. Today: same bug.', 'Blocked on the design.', 'Demo Thursday.', 'Who\'s on the login bug?', 'All good on my end.', 'Storm might knock the power out.', 'Keep it short, y\'all.', 'Tacos after?'],
		tea: ['Iced coffee, please.', 'Who drank the cold brew?', 'Sweet tea, please.', 'It\'s too hot for hot coffee.', 'Grab me one?', 'Five-minute break.', 'This AC is everything.', 'Okay, back at it.'],
		ship: ['It works! Yee-haw!', 'Shipped!', 'Green build, y\'all!', 'Let\'s go!', 'Done and done!', 'Tacos on me!', 'Thank you, Lord.', 'Finally!']
	}, false)
};

export default lines;
