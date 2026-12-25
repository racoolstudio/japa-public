// Bubble lines for nurses (WORK-SPEC §2.16.13; owner W), keyed by R2's beat ids in routine/families/nurses.ts:
// triage, bed, vitals, fetch, meds, notes, leave; L1 tray; L4 assign, chart; L5 round, check, chart.
// No doses and no medicine brands; the hospitals are the game's own places.
import type { LinesFile, LinePool } from '../types.ts';

const NG: LinePool = {
	triage: {
		them: ['Nurse, I\'ve been here since six o\'clock.', 'Na malaria, I know am.', 'My body dey hot since yesterday.', 'Abeg, doctor go come today?', 'I forget my card for house.', 'My head dey pain me well well.', 'Nurse, na my turn now?', 'The pain dey here, for my side.'],
		you: ['Where is your card?', 'Doctor will see you, sit down.', 'Name and date of birth, please.', 'When did it start?', 'Any allergies?', 'Sit there, I\'ll call you.', 'Let me check your temperature.', 'Next, please.']
	},
	bed: {
		them: ['Slowly, slowly, my leg.', 'This bed na my own?', 'Nurse, the fan dey work?', 'Thank you, my daughter.', 'Make I lie down small.', 'This mattress don tire.', 'Abeg hold my hand.', 'Ah, finally, rest.']
	},
	vitals: {
		you: ['Let me check your BP.', 'Small squeeze on your arm.', 'Your temperature is coming down.', 'Breathe normally for me.', 'Good. Everything is steady.', 'Rest your arm here.', 'Any pain now, from one to ten?', 'All looking better today.'],
		them: ['E high?', 'Nurse, how e be?', 'The machine no lie?', 'I fit go home today?', 'Na the stress o.', 'Since morning I dey feel better.', 'Check am again.', 'My BP na family thing.']
	},
	meds: {
		you: ['Take it after food, morning and night.', 'With water, please.', 'This one is for the pain.', 'Finish all of it, even if you feel fine.', 'No stopping halfway, okay?', 'Swallow, don\'t chew.', 'Any allergies I should know?', 'Good. Rest now.'],
		them: ['This one big o.', 'E go make me sleep?', 'Abeg, give me water.', 'I don take am before.', 'Na bitter one be this?', 'Thank you, nurse.', 'Agbo no better?', 'I go take am, I promise.']
	},
	notes: {
		coworker: ['Who has bed four?', 'Doctor is on the ward.', 'We need more gloves.', 'The generator is low on diesel.', 'Have you charted bed six?', 'Handover at seven.', 'Matron is coming!', 'Who took my pen?']
	},
	tray: {
		coworker: ['Bring the tray this side.', 'Hold it level.', 'Wash your hands first.', 'Watch how I do it.', 'Gloves, always.', 'Good. Now the chart.', 'Not so fast, student.', 'You are learning well.']
	},
	assign: {
		you: ['You take beds one to six.', 'Bed three first, she is the sickest.', 'Check the drips every hour.', 'Call me if anything changes.', 'Doctor comes at ten.', 'Who is on the night shift?', 'Bed nine goes home today.', 'Charts before handover, please.'],
		coworker: ['Yes, Sister.', 'Bed three is stable now.', 'We are short of gloves.', 'Doctor wants the X-ray.', 'Bed six refused breakfast.', 'I\'ll check the drips.', 'Noted, Sister.', 'Night shift is complete.']
	},
	chart: {
		you: ['This chart is complete. Good.', 'Who wrote this? It\'s not signed.', 'Temperature coming down. Good.', 'Fluids up to date.', 'Sign here, please.', 'Doctor needs to see this.', 'Lovely handwriting, for once.', 'All in order.']
	},
	round: {
		you: ['Who left this trolley here?', 'Good morning, ward.', 'Is this bed made properly?', 'Where is the student nurse?', 'Wash your hands, everybody.', 'Why is this drip empty?', 'Good work, all of you.', 'Charts. Now.'],
		coworker: ['Good morning, Matron!', 'Yes, Matron.', 'Sorry, Matron.', 'Moving it now, Matron.', 'All charts done, Matron.', 'She is coming!', 'Straighten up, Matron is here.', 'Welcome, Matron.']
	},
	check: {
		you: ['How are you feeling today?', 'Did you sleep well?', 'Any pain this morning?', 'You look much better.', 'Have you eaten?', 'Doctor will see you soon.', 'Keep drinking water.', 'You go home soon, God willing.'],
		them: ['Better, thank God.', 'Matron, when I go go home?', 'The food no sweet.', 'I sleep small.', 'My body don dey come back.', 'Thank you, Matron.', 'Na you be the big one?', 'I dey wait for my people.']
	}
};

const abroad = (o: { greet: string[]; card: string[]; voice: string[]; meds: string[] }): LinePool => ({
	triage: {
		them: o.card,
		you: o.greet
	},
	bed: {
		them: ['Mind my leg, please.', 'Is this my bed?', 'Can I get another pillow?', 'Thank you, dear.', 'Finally, a lie down.', 'Is it always this busy?', 'Can my daughter stay?', 'Oh, that is better.']
	},
	vitals: {
		you: ['Just checking your blood pressure.', 'A little squeeze on the arm.', 'Your temperature is coming down.', 'Breathe normally for me.', 'All steady. Good.', 'Rest your arm here.', 'Any pain, from one to ten?', 'Looking better today.'],
		them: o.voice
	},
	meds: {
		you: ['With some water, please.', 'This one is for the pain.', 'Can I just check your date of birth?', 'Take it with food.', 'Any allergies?', 'Swallow, don\'t chew.', 'Let me know if you feel sick.', 'Good. Rest now.'],
		them: o.meds
	},
	notes: {
		coworker: ['Who has bay three?', 'Doctor\'s on the ward.', 'We\'re out of gloves again.', 'Have you charted bed six?', 'Handover at seven.', 'Can you cover my bay?', 'Who took my pen?', 'Long shift today.']
	}
});

const ngKeys: LinesFile = { nurse: NG, abjNurse: NG, phNurse: NG };

const lines: LinesFile = {
	...ngKeys,
	'london:nurse': abroad({
		greet: ['Can I just check your date of birth?', 'Is it a long wait? About four hours, I\'m afraid.', 'Any allergies?', 'When did it start, love?', 'Take a seat, we\'ll call you.', 'Can I take your name?', 'Pop your sleeve up for me.', 'Next, please.'],
		card: ['Is it a long wait, love?', 'I\'ve been here since six.', 'Are you the doctor?', 'I left my letters at home.', 'It\'s my chest, it\'s tight.', 'Can I get a cup of tea?', 'My GP sent me.', 'Sorry to be a bother.'],
		voice: ['Is that high?', 'Am I going to live?', 'Can I go home today?', 'It\'s the stress.', 'Lovely, thank you.', 'You\'re very gentle.', 'Check it again, love.', 'Is it always this cold in here?'],
		meds: ['Is that a big one?', 'Will it make me drowsy?', 'Can I have some water?', 'Ta, love.', 'I\'ve had this before.', 'Do I take it with food?', 'Thank you, dear.', 'Is there tea after?']
	}),
	'toronto:nurse': abroad({
		greet: ['Do you have your health card?', 'Can I get your date of birth?', 'Any allergies?', 'When did it start?', 'Take a seat, we\'ll call you.', 'Sorry for the wait.', 'Pop your sleeve up for me.', 'Next, please.'],
		card: ['Sorry, how long is the wait?', 'Sorry, I left my health card.', 'Is it still snowing?', 'I slipped on the ice, eh.', 'Are you the doctor?', 'My chest feels tight.', 'Sorry to bother you.', 'My grandson is a nurse too, eh.'],
		voice: ['Is that high, sorry?', 'Can I go home today?', 'Sorry, is that normal?', 'Thanks so much.', 'You\'re very gentle, eh.', 'It\'s the cold.', 'Check it again?', 'Sorry, I\'m nervous.'],
		meds: ['Sorry, is that a big one?', 'Will it make me sleepy?', 'Can I get some water?', 'Thanks, eh.', 'I\'ve had this before.', 'With food?', 'Sorry, thank you.', 'Okay, okay.']
	}),
	'houston:nurse': abroad({
		greet: ['Insurance card, please.', 'Date of birth for me?', 'Any allergies?', 'When did it start, hon?', 'Have a seat, we\'ll call you.', 'Sorry for the wait.', 'Roll up that sleeve for me.', 'Next, please.'],
		card: ['How much longer, hon?', 'Do y\'all take cash?', 'It\'s the heat, I think.', 'Are you the doctor?', 'My chest feels tight.', 'Y\'all are angels, honestly.', 'Can I get some ice water?', 'My cousin is a nurse in Dallas.'],
		voice: ['Is that high?', 'Can I go home today?', 'Bless your heart.', 'Is that normal?', 'Thank you, sugar.', 'It\'s the heat.', 'Check it again?', 'Lord, I\'m nervous.'],
		meds: ['Is that a big one?', 'Will it make me sleepy?', 'Can I get some ice water?', 'Thank you, hon.', 'I\'ve had this before.', 'With food?', 'Bless you.', 'Okay, here goes.']
	})
};

export default lines;
