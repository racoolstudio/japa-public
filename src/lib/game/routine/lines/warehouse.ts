// Bubble lines for warehouses (WORK-SPEC §2.16.14; owner W), keyed by R2's beat ids in routine/families/warehouse.ts:
// go, pick, carry, pack, belt, lead, water. London (the fulfilment centre, Tilbury), Toronto (Brampton), Houston.
// No pick rate is ever on screen or in a bubble.
import type { LinesFile, LinePool } from '../types.ts';

const shed = (o: { you: string[]; lead: string[]; water: string[]; pack: string[] }): LinePool => ({
	go: { you: o.you },
	pick: { you: ['Aisle twelve, bin C.', 'Got it.', 'Heavy one.', 'Scan, grab, go.', 'Wrong bin? No, right bin.', 'Top shelf, careful.', 'Lift with your knees.', 'Next pick.'] },
	carry: { you: ['Mind your back.', 'Coming through.', 'Two hands.', 'Nearly there.', 'Watch the forklift.', 'Keep left.', 'Heavy.', 'To the pack station.'] },
	pack: { you: o.pack },
	belt: { you: ['On the belt.', 'Off you go.', 'Label up.', 'Next.', 'Done.', 'Belt\'s busy.', 'Bye, box.', 'Another one.'] },
	lead: { coworker: o.lead, you: ['Morning!', 'All good.', 'Yes, on it.', 'Need more tape.', 'Will do.', 'Thanks.', 'Break soon?', 'Got it.'] },
	water: { you: o.water, coworker: ['Hydrate, everyone.', 'Five minutes, then back.', 'Sit down, rest your feet.', 'Who has the cups?', 'Good work today.', 'Halfway through.', 'Nice and steady.', 'Cold water here.'] }
});

const lines: LinesFile = {
	'london:warehouse': shed({
		you: ['Oi, mind your back!', 'Is it break yet?', 'Peak season, innit.', 'Aisle twelve again.', 'These boots were not made for walking.', 'Another tote.', 'Right, next one.', 'Long shift, this.'],
		lead: ['Lift with your knees!', 'Break at half ten.', 'Safety talk at two.', 'Good work, keep it steady.', 'Tote A is Zone 3.', 'Mind the forklifts.', 'Peak season, innit.', 'Hi-vis on, please.'],
		water: ['Is it break yet? Oh, it is.', 'Cup of water, lovely.', 'My feet.', 'Five minutes of heaven.', 'Peak season, innit.', 'Anyone got a biscuit?', 'Right. Back to it.', 'Cheers.'],
		pack: ['Scan, box, tape, label.', 'The label says Leeds.', 'Fragile, gentle.', 'Too big a box for this.', 'Tape\'s run out.', 'Bubble wrap.', 'Sorted.', 'Next.']
	}),
	'toronto:warehouse': shed({
		you: ["It's minus twenty at the bay door, eh.", 'Sorry, coming through.', 'Is it break yet?', 'Another tote, eh.', 'Snow on the trucks again.', 'Right, next one.', 'Long shift, eh.', 'Sorry, my bad.'],
		lead: ['Lift with your knees, eh!', 'Break at ten-thirty.', 'Safety talk at two.', 'Good work, keep it steady.', 'Tote A is Zone 3.', 'Mind the forklifts.', 'Close the bay door, it\'s freezing!', 'Hi-vis on, please.'],
		water: ['Hot coffee, better.', 'Water, thanks.', 'My feet, eh.', 'Five minutes.', 'Sorry, is this seat taken?', 'Anyone got a snack?', 'Back at it.', 'Thanks, eh.'],
		pack: ['Scan, box, tape, label.', 'The label says Ottawa.', 'Fragile, gentle.', 'Too big a box, eh.', 'Tape\'s out, sorry.', 'Bubble wrap.', 'Sorted.', 'Next.']
	}),
	'houston:warehouse': shed({
		you: ["It's a hundred degrees in that trailer.", "Y'all hydrate!", 'Is it break yet?', 'Another tote.', 'Lord, these boxes.', 'Right, next one.', 'Long shift, y\'all.', 'Coming through!'],
		lead: ["Y'all hydrate!", 'Lift with your knees!', 'Break at ten-thirty.', 'Safety talk at two.', 'Tote A is Zone 3.', 'Mind the forklifts.', 'Heat advisory, take breaks.', 'Good work, y\'all.'],
		water: ['Ice water, bless.', "Y'all hydrate!", 'My feet.', 'Five minutes of AC.', 'Anyone got a snack?', 'Back at it.', 'Thanks, hon.', 'Lord, that\'s cold.'],
		pack: ['Scan, box, tape, label.', 'The label says Dallas.', 'Fragile, gentle.', 'Too big a box.', 'Tape\'s out.', 'Bubble wrap.', 'Done.', 'Next.']
	})
};

export default lines;
