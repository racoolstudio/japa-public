// Bubble lines for retail abroad (WORK-SPEC §2.16.15; owner W), keyed by R2's beat ids in routine/families/retail.ts:
// scan, pay, stock, shelve, where. London (the supermarket) and Houston (the grocery). No store or product brand named.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	'london:retail': {
		scan: { them: ['Do you need a bag? It\'s 10p.', 'Have you got any more of the yellow-sticker bread?', 'Unexpected item in the bagging area, again.', 'Can I pay by card?', 'Is this on offer?', 'I\'ve forgotten my bags.', 'Sorry, I\'ve got loads of change.', 'Lovely weather, isn\'t it?'], you: ['Do you need a bag? It\'s 10p.', 'Card or cash?', 'That one\'s on offer, two for one.', 'Any loyalty card?', 'Hiya, how are you?', 'That\'s everything?', 'Let me get that for you.', 'Lovely, thanks.'] },
		pay: { them: ['Cheers.', 'Ta, love.', 'Can I have the receipt?', 'Contactless?', 'Keep the change.', 'Have a nice day.', 'Thanks a lot.', 'See you tomorrow.'], you: ['Receipt\'s in the bag.', 'Have a good day.', 'Cheers, bye.', 'Mind the step.', 'Take care.', 'Next, please.', 'Ta.', 'Enjoy your evening.'] },
		stock: { you: ['Tins on the cage.', 'Milk delivery\'s in.', 'Bread, bread, bread.', 'Heavy one.', 'Back door, please.', 'Mind the trolley.', 'Last box.', 'Stockroom\'s a mess.'] },
		shelve: { you: ['Old ones to the front.', 'Face it up.', 'Yellow stickers going on.', 'Where does this go?', 'Aisle five, sorted.', 'Neat.', 'Price label, check.', 'Done.'] },
		where: { them: ['Where\'s the bread?', 'Do you have plantain?', 'Is there any more of the oat milk?', 'Where are the batteries?', 'Have you got scotch bonnets?', 'Where\'s the tea?', 'Is there a toilet?', 'Do you sell stamps?'], you: ['Aisle three, I\'ll show you.', 'World foods, aisle seven.', 'Let me check the back.', 'Just here, love.', 'This way.', 'Top shelf, there.', 'Sorry, we\'re out.', 'Follow me.'] }
	},
	'houston:retail': {
		scan: { them: ['Paper or plastic?', "Y'all have the brisket on sale?", 'Have a blessed day!', 'Can I pay with my phone?', 'Is this on special?', 'I forgot my bags, hon.', "It's a hundred out there.", 'How you doing, sugar?'], you: ['Paper or plastic?', 'Card or cash?', 'That one\'s on special.', 'Rewards card?', 'Hey, how y\'all doing?', 'That everything?', 'Let me get that for you.', 'Alright, thank you.'] },
		pay: { them: ['Thank you, sugar.', 'Have a blessed day!', 'Receipt, please.', 'Keep the change.', 'Bless your heart.', 'See y\'all.', 'Thanks a bunch.', 'Stay cool.'], you: ['Receipt\'s in the bag.', 'Have a good one.', 'Thank you!', 'Stay cool out there.', 'Take care.', 'Next, please.', 'Y\'all come back.', 'Have a blessed day.'] },
		stock: { you: ['Ice delivery\'s in.', 'Tortillas, tortillas.', 'Heavy one.', 'Back door, please.', 'Mind the pallet jack.', 'Last box.', 'Stockroom\'s a mess.', 'Water cases, so many.'] },
		shelve: { you: ['Old ones to the front.', 'Face it up.', 'Specials going on.', 'Where does this go?', 'Aisle five, done.', 'Neat.', 'Price tag, check.', 'Done.'] },
		where: { them: ['Where\'s the brisket?', 'Do y\'all have egusi?', 'Where are the tortillas?', 'Is there any more ice?', 'Do you have plantain?', 'Where\'s the hot sauce?', 'Restroom?', 'Where\'s the pharmacy?'], you: ['Aisle three, I\'ll show you.', 'International foods, aisle seven.', 'Let me check the back.', 'Right here, hon.', 'This way.', 'Top shelf, there.', 'Sorry, we\'re out.', 'Follow me.'] }
	}
};

export default lines;
