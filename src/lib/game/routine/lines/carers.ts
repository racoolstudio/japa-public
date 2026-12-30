// Bubble lines for carers (WORK-SPEC §2.16.13; owner W), keyed by R2's beat ids in routine/families/carers.ts:
// london:care (Fennimore House, nights): round, check, tea, bell, notes, escort · toronto:psw: help, tray, meal, turn,
// chat, notes · houston:cna: greet, bed, vitals, ice, water, notes. Kind voices; no doses, no brands.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	'london:care': {
		round: { you: ['Torch low, quiet steps.', 'Room four, sleeping.', 'All quiet on the corridor.', 'Window shut, room six.', 'Night, Mrs Haverstock.', 'Checking the call bells.', 'Two o\'clock round.', 'Sleep well, everyone.'] },
		check: { you: ['Sleeping soundly.', 'Blanket back on, there.', 'Breathing easy. Good.', 'Water by the bed.', 'Turned, comfy now.', 'All well here.', 'Bed rails up.', 'Night night, love.'], them: ['Is it morning yet, dear?', 'Who\'s there?', 'Mm... is that you, Shola?', 'I was dreaming of the sea.', 'Is my son coming today?', 'Leave the light on, would you?', 'Thank you, dear.', 'What time is it?'] },
		tea: { them: ['Two sugars, love.', 'Is it morning yet, dear?', 'Milky, please.', 'Just a little biscuit?', 'Can\'t sleep, love.', 'You make it better than the day girl.', 'In my proper cup, please.', 'Thank you, dear.'], you: ['Two sugars, coming.', 'Here you are, nice and warm.', 'Careful, it\'s hot.', 'One biscuit, our secret.', 'Can\'t sleep? Tea will help.', 'In your proper cup.', 'There we go.', 'Sip slowly.'] },
		bell: { them: ['And where are you from? No, where are you really from?', 'My late husband was stationed in Lagos, you know.', 'Is it morning yet, dear?', 'Can you sit with me a minute?', 'I rang because I was lonely.', 'Is my daughter coming?', 'You\'re a good one.', 'Tell me about your mum.'], you: ['Lagos. Born and bred.', 'I\'m here. What do you need?', 'Not morning yet. Try to rest.', 'I\'ll sit with you a minute.', 'Your daughter comes on Sunday.', 'Shall I bring some tea?', 'Lagos is very hot, yes.', 'Let\'s get you comfy.'] },
		notes: { you: ['Room four: settled at two.', 'Mrs Haverstock: tea at three.', 'All quiet tonight.', 'Handover at seven.', 'Call bell, room six, twice.', 'Mr Dunn: slept well.', 'Writing it all down.', 'Nearly morning.'] },
		escort: { them: ['Slowly, dear.', 'Hold my arm.', 'Mind the rug.', 'You\'re very patient.', 'Is it far?', 'My legs aren\'t what they were.', 'Thank you, love.', 'Back to bed now.'], you: ['Nice and slow.', 'I\'ve got you.', 'One step at a time.', 'Mind the door.', 'Here we are.', 'Take your time.', 'Back to bed.', 'Well done.'] }
	},
	'toronto:psw': {
		help: { them: ['Slowly, slowly, eh.', 'My hip, careful.', 'Thank you, dear.', 'Is it still snowing?', 'You\'re very strong.', 'I can do it myself. Mostly.', 'Hold my arm, please.', 'Sorry, I\'m slow.'], you: ['Nice and slow.', 'I\'ve got you.', 'One step at a time.', 'Sit on the edge first.', 'There we go.', 'No rush at all.', 'Feet flat on the floor.', 'Well done.'] },
		tray: { you: ['Lunch is here.', 'Soup today.', 'Careful, it\'s hot.', 'Tray on the table.', 'Napkin, here.', 'Your favourite, roast chicken.', 'Juice or water?', 'Enjoy.'] },
		meal: { them: ['Is this soup again?', 'My grandson is a nurse too, eh.', 'Thank you, dear.', 'Is there dessert?', 'Can you open the juice?', 'Not hungry, sorry.', 'Smells good, eh.', 'Stay and chat?'], you: ['A little soup, at least?', 'Dessert after.', 'Let me open that.', 'Small bites.', 'You\'re doing well.', 'I\'ll stay a minute.', 'Your grandson must be proud.', 'Water first.'] },
		turn: { you: ['Turning you now, gently.', 'Pillow behind your back.', 'Comfortable?', 'On three: one, two, three.', 'There, better?', 'Let\'s fix this blanket.', 'Any pain?', 'All set.'], them: ['Ooh, careful.', 'That\'s better.', 'Thank you, eh.', 'My back, oh.', 'You\'re gentle.', 'Sorry, I\'m heavy.', 'Much better.', 'Good, good.'] },
		chat: { them: ['Is it still snowing?', 'My grandson is a nurse too, eh.', 'Where are you from, dear?', 'Lagos? Is it warm there?', 'I used to skate on the lake.', 'Do you have children?', 'Tell me something nice.', 'You remind me of my granddaughter.'], you: ['Still snowing, yes.', 'Lagos, Nigeria.', 'Very warm. Always warm.', 'Tell me about the skating.', 'Not yet. One day.', 'You have a lovely smile.', 'Your grandson visits Sunday.', 'Let\'s look at your photos.'] },
		notes: { you: ['Ate half the soup.', 'Walked to the window.', 'In good spirits.', 'Asked about her grandson.', 'Turned at two.', 'Writing it all down.', 'Handover soon.', 'Good day today.'] }
	},
	'houston:cna': {
		greet: { them: ['Hey, sugar.', 'Is the doctor coming?', 'I\'ve been waiting a while, hon.', 'Can I get more ice, sugar?', 'Bless your heart.', 'Where y\'all from?', 'My knee is acting up.', 'Is it lunch yet?'], you: ['Good morning! How are you feeling?', 'The doctor comes at ten.', 'Sorry for the wait.', 'More ice, coming.', 'I\'m from Nigeria.', 'Let\'s get you comfortable.', 'Lunch is at noon.', 'I\'m your aide today.'] },
		bed: { them: ['Easy now.', 'My hip, careful.', 'Thank you, darlin\'.', 'This bed is a cloud.', 'Can you raise the head?', 'Slowly, hon.', 'Lord, I\'m tired.', 'Bless you.'], you: ['Nice and easy.', 'I\'ve got you.', 'Raising the head now.', 'Comfortable?', 'Wheels are locked.', 'There you go.', 'Rest now.', 'Call if you need me.'] },
		vitals: { you: ['Just your blood pressure.', 'A little squeeze.', 'Temperature, under the tongue.', 'All good numbers.', 'Breathe normally.', 'Arm on the pillow.', 'Writing it down.', 'Steady. Good.'], them: ['Is that high?', 'My pressure runs high, honey.', 'It\'s the heat.', 'Am I okay?', 'Thank you, sugar.', 'You have gentle hands.', 'Lord, I hate needles.', 'Check it again?'] },
		ice: { you: ['Ice water, coming.', 'Extra ice.', 'Cup and straw.', 'Fresh pitcher.', 'Cold as can be.', 'Two cups, one for later.', 'Lid on.', 'Here it comes.'] },
		water: { them: ['Can I get more ice, sugar?', 'Bless your heart.', 'Cold! Thank you!', 'You\'re an angel.', 'Lord, that\'s good.', 'Thank you, hon.', 'Is it a hundred out?', 'Stay a minute?'], you: ['More ice, anytime.', 'Sip slowly.', 'Straw\'s in.', 'It\'s a hundred out, yes.', 'I\'ll check back soon.', 'Call me if you need more.', 'You\'re welcome.', 'Stay cool.'] },
		notes: { you: ['Vitals stable.', 'Ice water at two.', 'Ambulated to the window.', 'In good spirits.', 'Charting now.', 'Call light answered.', 'Handover soon.', 'Good shift.'] }
	}
};

export default lines;
