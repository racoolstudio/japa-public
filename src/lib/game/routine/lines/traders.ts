// Bubble lines for market traders (WORK-SPEC §2.16.2; owner W), keyed by R2's beat ids in
// routine/families/traders.ts: call, look, haggle, pack, leave, tidy, walkaway; L1 fetch, carry; L4 line, quarrel;
// L5 watch, pay. Oja Nla (Lagos), Wuse (Abuja), Creek Road (Port Harcourt). No brand named.
import type { LinesFile, LinePool } from '../types.ts';

const levels = (boss: string): LinePool => ({
	fetch: { coworker: [`Bring the blue one from the store!`, 'Quick quick, customer dey wait!', 'Not that one, the other one!', 'Carry two, you get strength.', 'Mind the stairs o.', 'Where you dey since?', 'Good. Now go back for the next.', 'Wipe your hands first!'], you: [`Yes, ${boss}!`, 'Coming!', 'Which one, ma?', 'E heavy o!', 'I don bring am.', 'The store is locked.', 'Na this one?', 'One minute!'] },
	carry: { you: ['Excuse! Excuse!', 'Make way o!', 'Hot! Hot! No, just heavy.', 'Mind your leg!', 'Shift small, abeg.', 'Load dey come!', 'Who block the road?', 'I don reach!'] },
	line: { you: ['Morning, my people!', 'How market today?', 'Keep the walkway clear o.', 'Who get problem?', 'Dues na Friday, no forget.', 'Sell well, everybody.', 'Rain dey come, cover am.', 'Peace for this line.'], them: ['Chairman! Good morning!', 'Market slow today.', 'My neighbour shift my table!', 'Thank you, Chairman.', 'Light no dey since morning.', 'Customers no dey buy.', 'God go do am.', 'Chairman, come and see.'] },
	quarrel: { coworker: ['Na my customer!', 'She call am first!', 'Every day na the same thing!', 'Chairman, judge am!', 'She dey spoil my market!', 'I no gree!', 'Na lie!', 'Make she return my customer!'], you: ['Calm down, both of you.', 'Na the customer go choose.', 'Shake hands. Now.', 'Nobody fight for my line.', 'Next customer na your own.', 'Una be sisters.', 'Oya, back to your stalls.', 'Peace.'] },
	watch: { you: ['Count am well, apprentice.', 'Smile for the customer.', 'Fold am neatly.', 'Who sell the blue lace?', 'Good boy. Good sale.', 'Call customers, no dey shy.', 'Mind the till.', 'This market na my life.'] },
	pay: { them: ['Alhaja, take your money.', 'Na the balance be this.', 'Count am, ma.', 'Sorry, small change.', 'Transfer don land?', 'God bless your business.', 'I go come back next week.', 'Thank you, Madam.'], you: ['Thank you, my customer.', 'Come again.', 'Correct.', 'The money complete.', 'Na so.', 'My apprentice go pack am.', 'Greet your mama.', 'God bless you too.'] }
});

const lines: LinesFile = {
	trader: {
		call: { you: ['Fine aunty, come and see quality!', 'Lace! Ankara! Aso-oke!', 'Customer, come and price!', 'Original, no be fake!', 'Wedding aso-ebi, we get am!', 'Come in, just look!', 'Na today market be this!', 'My sister, your colour dey here!'] },
		look: { them: ['How much be this one?', 'This one na original?', 'Show me another colour.', 'Is this lace or net?', 'I dey look, I no dey buy yet.', 'The colour go wash?', 'Na five yards?', 'My tailor say make I buy three.'] },
		haggle: {
			them: ['How much last?', 'Na Oja Nla price be this?', 'Reduce am now, I be your customer.', 'Ah! Robbery!', 'Last last, how much?', 'I see am cheaper for that side.', 'My money no reach o.', 'Okay, add small.'],
			you: ['This lace na original, no be fake.', 'Na cost price I sell you.', 'Touch am! Feel the quality!', 'For you, I go reduce small.', 'No be the same quality.', 'Add small, make we do business.', 'Na last price, my sister.', 'Market dey hard, but okay.']
		},
		pack: { them: ['Wrap am well.', 'Give me nylon.', 'Thank you o!', 'Add small thread for me.', 'I go bring my friends.', 'You get POS?', 'Make e no stain.', 'Fold am neatly.'], you: ['Use am well!', 'Thank you, my customer.', 'Come back for the lining!', 'Na correct choice.', 'Your tailor go happy.', 'Greet the bride for me.', 'See your change.', 'God bless you.'] },
		tidy: { you: ['Fold, fold, fold.', 'Who scatter this shelf?', 'Lace this side, Ankara that side.', 'Dust don cover everything.', 'Make am fine for customers.', 'Where the other roll go?', 'Better now.', 'This one dey sell fast.'] },
		walkaway: { them: ['Okay, bring am.', 'I dey go the next stall.', 'Hmm. I go think am.', 'Your price no good.', 'Okay, okay, I go take am.', 'Wait, wait, I don come back.', 'You no go call me back?', 'Last offer o!'] },
		...levels('Madam')
	},
	abjTrader: {
		call: { you: ['Hajia, see quality, e come from Kano direct!', 'Brocade! Lace! Wrapper!', 'Customer, come and price!', 'Original, no be fake!', 'Sallah material dey here!', 'Come in, just look!', 'Shea butter, pure pure!', 'Oga, see this kaftan cloth!'] },
		look: { them: ['How much be this one?', 'Na Abuja price be this?', 'Show me another colour.', 'This brocade na Swiss?', 'I dey look, I no dey buy yet.', 'The colour go wash?', 'How many yards for kaftan?', 'My tailor wants five yards.'] },
		haggle: {
			them: ['Na Abuja price be this?', 'How much last?', 'Reduce am, I be your customer.', 'Haba! Too much!', 'Last last, how much?', 'Oja Nla is cheaper.', 'My money no reach o.', 'Okay, add small.'],
			you: ['E come from Kano direct.', 'Na cost price I sell you.', 'Touch am! Feel the quality!', 'For you, I go reduce small.', 'No be the same quality.', 'Add small, make we do business.', 'Na last price, Hajia.', 'Market dey hard, but okay.']
		},
		pack: { them: ['Wrap am well.', 'Give me nylon.', 'Na gode!', 'I go bring my friends.', 'You get POS?', 'Make e no stain.', 'Fold am neatly.', 'Thank you o!'], you: ['Use am well!', 'Thank you, my customer.', 'Sannu!', 'Na correct choice.', 'Your tailor go happy.', 'Barka da Sallah in advance!', 'See your change.', 'Allah ya kiyaye.'] },
		tidy: { you: ['Fold, fold, fold.', 'Who scatter this shelf?', 'Brocade this side, lace that side.', 'Harmattan dust everywhere.', 'Make am fine for customers.', 'Where the other roll go?', 'Better now.', 'This one dey sell fast.'] },
		walkaway: { them: ['Okay, bring am.', 'I dey go the next stall.', 'Hmm. I go think am.', 'Your price no good.', 'Okay, okay, I go take am.', 'Wait, I don come back.', 'You no go call me back?', 'Last offer o!'] },
		...levels('Hajia')
	},
	phTrader: {
		call: { you: ['Fresh fish! Periwinkle! Na today own!', 'Crayfish dry well well!', 'Customer, come and price!', 'Fresh from Bonny this morning!', 'Prawns, big big ones!', 'Come and see, just look!', 'Stockfish, correct one!', 'Madam, your soup ingredients dey here!'] },
		look: { them: ['Na today fish be this?', 'This crayfish dry well?', 'Show me the bigger ones.', 'How much the cup?', 'I dey look, I no dey buy yet.', 'This one smell fresh?', 'Na Bonny fish?', 'I want am for native soup.'] },
		haggle: {
			them: ['Last week price, abeg.', 'How much last?', 'Reduce am, I be your customer.', 'Ah! Na gold?', 'Last last, how much?', 'I see am cheaper for that side.', 'My money no reach o.', 'Okay, add small.'],
			you: ['This crayfish dry well well.', 'Na today today!', 'Smell am! Fresh!', 'For you, I go reduce small.', 'No be the same quality.', 'Add small, make we do business.', 'Na last price, my sister.', 'Fuel for boat don cost.']
		},
		pack: { them: ['Wrap am well.', 'Give me nylon.', 'Thank you o!', 'Add one more periwinkle.', 'I go bring my friends.', 'You get POS?', 'Put am for ice.', 'Make e no leak.'], you: ['Cook am well!', 'Thank you, my customer.', 'Your soup go sweet!', 'Na correct choice.', 'Come back tomorrow.', 'Garden City correct!', 'See your change.', 'God bless you.'] },
		tidy: { you: ['More ice for this side.', 'Who scatter this table?', 'Fresh this side, dried that side.', 'Flies, go away!', 'Make am fine for customers.', 'Change the water.', 'Better now.', 'This one dey sell fast.'] },
		walkaway: { them: ['Okay, bring am.', 'I dey go the next table.', 'Hmm. I go think am.', 'Your price no good.', 'Okay, okay, I go take am.', 'Wait, I don come back.', 'You no go call me back?', 'Last offer o!'] },
		...levels('Madam')
	}
};

export default lines;
