// Bubble lines for radio presenters (WORK-SPEC §2.16.9; owner W), keyed by R2's beat ids in
// routine/families/presenters.ts: air, caller, music, guest, ads; L1 playlist, water, caller, guest. Real roads are
// fine; "Mama Put Seasoning" is fictional (web-searched 13 Oct: no product of that name).
import type { LinesFile, LinePool } from '../types.ts';

const studio = (o: { air: string[]; caller: string[]; ads: string[]; guest: string[] }): LinePool => ({
	air: { you: o.air },
	caller: { them: o.caller, you: ['You are on air, go ahead!', 'Hello? Hello? Speak up!', 'Greetings received!', 'Thank you for calling.', 'What is your name and where are you?', 'Lines are open, call us!', 'Next caller, you are on!', 'Short and sweet, please.'] },
	music: { you: ['Ahh, water.', 'This song na my favourite.', 'Two minutes break.', 'Who is next on the line?', 'Producer, how many callers?', 'Turn it up small.', 'My voice don tire.', 'Back in three.'] },
	guest: { them: o.guest, you: ['Welcome to the show!', 'Tell us about your new project.', 'The lines are full for you.', 'What do you say to young people?', 'Thank you for coming.', 'One more question.', 'The listeners love you.', 'Quick-fire round!'] },
	ads: { you: o.ads },
	playlist: { you: ['This one, then that one.', 'No two slow songs together.', 'Who added this?', 'Afternoon is for oldies.', 'Requests on top.', 'Delete, delete.', 'Perfect order.', 'Ready for the presenter.'], coworker: ['Is the playlist ready?', 'Add the new one.', 'No sad songs at rush hour.', 'Good choice.', 'Five minutes to air!', 'Print it out.', 'Where is the traffic report?', 'Thank you.'] },
	water: { coworker: ['Thank you, my dear.', 'Cold water? God bless.', 'Put it there.', 'Is the next guest here?', 'Bring the script too.', 'My throat!', 'Good. Now the traffic.', 'Thank you.'], you: ['Your water, Oga.', 'Cold, as you like.', 'The guest is outside.', 'Script here.', 'Anything else?', 'Two minutes to air.', 'Here.', 'Okay.'] }
});

const lines: LinesFile = {
	presenter: studio({
		air: ['Good afternoon Lagos! Third Mainland is moving like snail.', 'Lines are open, call us!', 'Carter Bridge is moving, praise God.', 'If you are on Ikorodu Road, my condolences.', 'It is hot, Lagos. Drink water.', 'Another day, another hustle!', 'The weather: hot, then rain, then hot.', 'Lekki, I see you in that traffic.'],
		caller: ['Hello? Am I on air? I want to greet my mummy in Ibadan!', 'I want to greet my wife, my children, and my landlord.', 'Third Mainland is locked o!', 'Abeg play my song!', 'I am calling from inside traffic.', 'Hello? Hello? Can you hear me?', 'My boss is listening, hello boss!', 'I just want to say Lagos is hard.'],
		ads: ['Mama Put Seasoning cubes: the taste of home.', 'Is your generator tired? Our mechanics are not.', 'Japa? Learn French in six weeks!', 'Buy one wrapper, get one gele free!', 'Need a lawyer? Call now, sharp sharp.', 'This programme is brought to you by patience.', 'Fresh bread, every morning, Yaba!', 'Your landlord called. Pay rent.'],
		guest: ['Thank you for having me!', 'My new song drops Friday.', 'I started from nothing in Ajegunle.', 'Lagos made me.', 'To the young people: keep pushing!', 'Shout out to my mum!', 'The movie is in cinemas now.', 'Thank you, Lagos!']
	}),
	abjPresenter: studio({
		air: ['Good morning, the capital! Nyanya road is locked.', 'Lines are open, call us!', 'Berger roundabout is moving, slowly.', 'Harmattan is here. Shea butter, everyone.', 'Kubwa expressway: patience is a virtue.', 'Good morning, civil servants!', 'The weather: dusty, then hot.', 'Area 1, I see you in that queue.'],
		caller: ['Hello? Am I on air? I want to greet my mummy in Jos!', 'I want to greet my Oga in the ministry.', 'Nyanya road is locked o!', 'Abeg play my song!', 'I am calling from Kubwa traffic.', 'Hello? Hello? Can you hear me?', 'Greetings to everybody in Gwagwalada!', 'Have they paid the arrears?'],
		ads: ['Mama Put Seasoning cubes: the taste of home.', 'Need a contract? Read the small print.', 'Japa? Learn French in six weeks!', 'Fresh suya, every evening, Wuse!', 'Your generator deserves a service.', 'This programme is brought to you by patience.', 'Kaftans for every occasion.', 'Your landlord called. Pay rent.'],
		guest: ['Thank you for having me!', 'My new album drops Friday.', 'Abuja is quiet until you know the right house.', 'The capital made me.', 'To the young people: keep pushing!', 'Shout out to my mum in Kaduna!', 'The film opens this weekend.', 'Thank you, Abuja!']
	})
};

export default lines;
