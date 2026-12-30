// Bubble lines for the stylist at Mama Tee's Salon (WORK-SPEC §2.16.6; owner W), keyed by R2's beat ids in
// routine/families/stylist.ts: seat, braid, film, braid2, mirror, pay; L1 comb, products, sweep; L3 second;
// L4 book, check; L5 phone, greet. No product brand named: "attachment", "1B natural black".
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	stylist: {
		seat: {
			them: ['Knotless, waist length. Make it neat o.', 'How long e go take? Na wedding I dey go tomorrow.', 'I want it like the picture, but longer.', 'Abeg, no make am too tight.', 'Small braids, not too small.', 'Which colour you get? 1B?', 'My friend said you are the best.', 'Can I sleep while you braid?'],
			you: ['Sit down, my dear.', 'Knotless? Sit well.', 'Show me the picture.', 'Four hours, if you no dey move.', 'Your hair is strong. Good.', 'Wedding hair, I sabi am.', 'Relax, you are in good hands.', 'Which length, ma?']
		},
		braid: {
			them: ['Did you hear wetin happen for that wedding?', 'No pull am too tight, my head!', 'Who is that girl the groom was dating before?', 'My mother-in-law wants to visit again.', 'Na lie! She really talk am?', 'My scalp dey scratch.', 'Abeg, small small.', 'Tell me everything.'],
			you: ['Madam, beauty na pain.', 'Hold your head straight.', 'Ehen? Then what happened?', 'Na so I hear am too.', 'Small more, we don reach half.', 'Your hair go fine die.', 'Turn small to this side.', 'Did you hear about Funmi?']
		},
		film: {
			them: ['Ah! See as she slap am!', 'This film, na the third time I dey watch.', 'The husband is the villain, I know it.', 'Turn am up!', 'Na the same actress every time.', 'Where the remote?', 'I no fit, this film too sweet.', 'Ehn! The twins!'],
			you: ['Watch, watch, the twist dey come.', 'Na my favourite part.', 'Don\'t move your head o!', 'This one is old, but sweet.', 'The mother-in-law always wins.', 'Wait for the ending.', 'NEPA, no take light now!', 'Hold your head, I dey braid.']
		},
		braid2: {
			them: ['How far now?', 'My neck don tire.', 'You never finish?', 'Abeg, make I stand small.', 'This one go last three months?', 'The gist don finish o.', 'My husband dey call.', 'Make am neat at the back.'],
			you: ['We don reach the back.', 'Almost done, my dear.', 'Twenty more minutes.', 'It will last if you tie it at night.', 'Hold still, the last row.', 'Na the edges remain.', 'See how it is falling.', 'Patience. Beauty takes time.']
		},
		mirror: {
			them: ['Ah! E fine!', 'Thank you, my sister!', 'Is this me?', 'The edges are perfect.', 'My husband will not recognise me.', 'I go come back next month.', 'Snap me, abeg!', 'You do well, God bless your hands.'],
			you: ['Madam, beauty na pain.', 'See yourself!', 'You look like a bride.', 'Tie it at night, okay?', 'Na correct braids be this.', 'Come back for touch-up.', 'Your wedding go sweet.', 'Turn, see the back.']
		},
		pay: { them: ['How much?', 'Transfer or cash?', 'Add small for the neat parting.', 'I go send my friends.', 'You do well.', 'Next time, discount o.', 'Here, keep the change.', 'Thank you, my dear.'] },
		comb: { coworker: ['Comb it out well.', 'Gently, gently.', 'Section it properly.', 'Hand me the attachment.', 'Good. Now the edges.', 'Wash your hands first.', 'Gently, she is tender-headed.', 'You are learning.'], you: ['Yes, Aunty!', 'Like this?', 'Her hair is tangled.', 'I am trying.', 'Done this side.', 'Which comb?', 'Coming!', 'Okay, Aunty.'] },
		products: { coworker: ['Bring the 1B natural black.', 'Two packs, not one.', 'Where is the hot water?', 'Gel, please.', 'The small comb.', 'Thank you.', 'Quick quick.', 'Wrong colour! The other one.'], you: ['Here, Aunty.', 'Two packs.', 'Hot water is coming.', 'Gel, here.', 'The small comb.', 'Sorry! This one?', 'Coming!', 'Done.'] },
		sweep: { you: ['Hair everywhere.', 'Sweep, sweep.', 'Who drop this attachment?', 'The floor is clean.', 'Under the chair too.', 'Pack the hair, throw it out.', 'Done.', 'Next customer, the floor is ready.'] },
		second: { them: ['My turn now?', 'How long for me?', 'This dryer is hot.', 'I dey wait since.', 'Start my own, abeg.', 'Is my hair dry?', 'Thank you.', 'Make mine like hers.'], you: ['Your turn now, ma.', 'One more hour.', 'Your hair is dry.', 'Sit well.', 'I am coming to you.', 'Two chairs, one me.', 'Patience, beauty.', 'Hold still.'] },
		book: { you: ['Saturday at ten? Okay.', 'Knotless, waist length, noted.', 'Bring your own attachment.', 'Deposit first, abeg.', 'Wedding? Come Friday.', 'Your name, ma?', 'We are full on Saturday.', 'See you then.'] },
		check: { you: ['Redo this row.', 'Neat. Good.', 'Tighter at the ends.', 'The parting is not straight.', 'Perfect.', 'Dip the ends now.', 'Customer, how is it?', 'Good work.'], them: ['It is fine, Madam.', 'A bit tight.', 'I like it.', 'Can she do the edges again?', 'Thank you, Madam.', 'Perfect.', 'Na your hand I want next time.', 'Okay.'] },
		phone: { you: ['Hello, I need fifty packs of attachment.', 'The last batch was short.', 'Deliver by Friday.', 'Price don go up again?', 'Send the invoice.', 'Two colours: 1B and 30.', 'Okay, we have a deal.', 'Network! Hello?'] },
		greet: { you: ['Welcome, my dear!', 'Sit down, she is coming.', 'You look beautiful today.', 'Tea or water?', 'How was the wedding?', 'Your usual style?', 'Welcome back!', 'Ten minutes, please.'], them: ['Mama Tee! Good morning!', 'I came for my touch-up.', 'Who is braiding me today?', 'Your salon is always full.', 'The wedding was lovely!', 'Same style as last time.', 'Thank you, ma.', 'I brought my sister.'] },
		'@nepa': { them: ['Ah! The dryer don stop!', 'NEPA, why now?', 'My hair never dry!'], you: ['On the gen, quick!', 'Light go soon come.', 'Sorry, ma, two minutes.', 'Fan her with the magazine!', 'Gen is coming.'] }
	}
};

export default lines;
