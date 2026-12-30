// Bubble lines for the ferry worker at the Bonny jetty (WORK-SPEC §2.16.14; owner W), keyed by R2's beat ids in
// routine/families/ferry.ts: call, tickets, load, jackets, sail; L5 watch, dues. Life jackets always go on first.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	phFerry: {
		call: { you: ['Bonny! Bonny! One more chance!', 'Boat dey go now now!', 'Bonny, Bonny, enter!', 'Last boat before noon!', 'Two seats remain!', 'Who dey go Bonny?', 'Fast boat, safe boat!', 'Come, come, the tide dey good!'] },
		tickets: { them: ['Na Bonny I dey go, abeg reduce am.', 'How much for two?', 'Student price, abeg.', 'I go pay for my bag too?', 'When the boat go move?', 'I no get change o.', 'Na the fast boat be this?', 'Ticket for me and my mama.'], you: ['Ticket, ₦6,000.', 'Bag na extra small.', 'Boat dey move in ten minutes.', 'Change dey, no worry.', 'Na the fast one.', 'Sit for the front.', 'Keep your ticket well.', 'Next!'] },
		load: { you: ['Crayfish sacks for the back.', 'Mind your leg!', 'Heavy bag, who own am?', 'Balance the boat.', 'No more load, we full.', 'Pass am, pass am.', 'Careful with the cooler.', 'Done. Everybody sit.'], them: ['Mind my bag o!', 'Na fish dey inside.', 'Put am near me.', 'Careful, na eggs!', 'Thank you, my brother.', 'Is there space for one more?', 'My bag dey wet!', 'Abeg, gently.'] },
		jackets: { you: ['Wear your life jacket o!', 'Clip am well.', 'Everybody, jacket on!', 'No jacket, no boat.', 'Tighten the strap.', 'Children first.', 'Even if you sabi swim, wear am.', 'Good. Now we go.'], them: ['E dey smell.', 'I sabi swim!', 'Help me with the clip.', 'Is it compulsory?', 'Okay, okay, I don wear am.', 'The orange one fit me?', 'My hair o!', 'Thank you.'] },
		sail: { you: ['Safe journey!', 'Captain, go well!', 'The tide is good today.', 'Next boat in thirty minutes.', 'Wave, wave!', 'They will reach in an hour.', 'Watch the weather.', 'Back to the stall.'] },
		watch: { you: ['Boat two is late again.', 'The sea is calm today.', 'Count the jackets after.', 'Good business today.', 'Who is the new driver?', 'Bonny is busy today.', 'Rain is coming, warn them.', 'The jetty is my office.'] },
		dues: { them: ['Chairman, today slow.', 'Count am, e complete.', 'Fuel price don kill us.', 'Na ₦20,000 I get.', 'Tomorrow I go add.', 'The engine dey disturb.', 'Thank you, Chairman.', 'Passengers no plenty.'], you: ['Count am again.', 'Thank you. Safe trips.', 'Fix that engine.', 'Tomorrow, complete.', 'Good. Well done.', 'Jackets for every passenger, hear?', 'Next!', 'Fuel price, I know.'] }
	}
};

export default lines;
