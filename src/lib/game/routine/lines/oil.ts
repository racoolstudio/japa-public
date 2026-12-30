// Bubble lines for oil and gas (WORK-SPEC §2.16.8, §2.16.14; owner W), keyed by R2's beat ids in
// routine/families/oil.ts: phOil (Trans Amadi yard): toolbox, inspect, carry, permit, visit (L1 walk; L5 greet);
// abroad (the desk): model, ask, field, coffee. Safety first in every line; no company named.
import type { LinesFile, LinePool } from '../types.ts';

const desk = (o: { field: string[]; ask: string[]; coffee: string[] }): LinePool => ({
	model: { you: ['Pressure is holding.', 'Run it again with the new data.', 'This curve looks wrong.', 'Ah, a units mistake.', 'Model converged. Finally.', 'Reservoir is behaving.', 'Saving, saving.', 'One more run.'] },
	ask: { them: o.ask, you: ['Let me see the gauge.', 'That reading is off.', 'Check the units.', 'Looks fine to me.', 'Send it to the field.', 'Call the supervisor.', 'Good catch.', 'I\'ll check the model.'] },
	field: { them: o.field, you: ['Safety first, always.', 'Copy that.', 'Hold the work until it\'s checked.', 'What\'s the wave height?', 'Good. Keep me posted.', 'Stay safe out there.', 'Permits signed?', 'Thanks, team.'] },
	coffee: { you: o.coffee }
});

const lines: LinesFile = {
	phOil: {
		toolbox: { you: ['Safety first. Who no wear boots?', 'Permits before work.', 'Lock out, tag out.', 'Hands off moving parts.', 'Report every near miss.', 'Water, shade, breaks.', 'Any questions?', 'Stay safe today.'], coworker: ['Yes, Engineer!', 'My boots are on, sir.', 'Na oil money dey sweet pass.', 'Who drink my malt?', 'Permit don sign.', 'Safety first!', 'Understood.', 'Let\'s work.'] },
		inspect: { you: ['This flange is weeping.', 'Rust here. Note it.', 'Gauge reads normal.', 'Valve is closed. Good.', 'Tag this one for repair.', 'Looks good.', 'Check the bolts.', 'Write it in the log.'] },
		carry: { you: ['Toolbox, coming through.', 'Heavy one.', 'Container three.', 'Mind the pipes.', 'Gloves on.', 'Last box.', 'Who left this here?', 'Done.'] },
		permit: { you: ['Permit to work, signed.', 'Isolated? Show me.', 'Gas test first.', 'Who is the supervisor?', 'Valid until six.', 'Hot work needs a fire watch.', 'All boxes ticked.', 'Next permit.'] },
		visit: { them: ['The expat is coming, look busy!', 'Head office is here!', 'Good morning, sir!', 'Everything is in order, sir.', 'Safety record is clean, sir.', 'We need more spares, sir.', 'Welcome to the yard.', 'Shall I show you round?'], you: ['Welcome. Hard hats on.', 'This way, mind the pipes.', 'Zero incidents this month.', 'The crew is working well.', 'Yes, we need spares.', 'Safety first, always.', 'Questions?', 'Thank you for coming.'] },
		walk: { you: ['Oil on the floor. Clean it.', 'Who left this ladder?', 'Cable across the walkway.', 'Fire extinguisher, checked.', 'Exit is clear.', 'Mind that edge.', 'Report it.', 'Safe walk done.'], coworker: ['Watch and learn, trainee.', 'Always look down.', 'Good eye.', 'Report everything.', 'Ask if you are unsure.', 'Never rush.', 'Note it in the book.', 'Well done.'] },
		greet: { you: ['Morning, crew!', 'How is the work?', 'Safety first, today and always.', 'Any problems?', 'Good job, all of you.', 'Keep it up.', 'Who needs anything?', 'Stay safe.'], coworker: ['Good morning, Country Manager!', 'All well, sir.', 'Thank you, sir.', 'We need new gloves, sir.', 'Na oil money dey sweet pass.', 'Welcome, sir.', 'Safety first, sir!', 'Everything is fine.'] }
	},
	'london:oil': desk({
		field: ['The North Sea is choppy today.', 'Wave height seven metres.', 'Crane lift on hold.', 'Weather window tomorrow.', 'All crew accounted for.', 'Helicopter delayed.', 'Gauge reading attached.', 'Permit signed off.'],
		ask: ['Can you check this gauge reading?', 'Fancy a brew?', 'Is this pressure normal?', 'Model says one thing, field says another.', 'Got a sec?', 'Quick one on the well test?', 'Sanity check this for me?', 'Meeting in five?'],
		coffee: ['Fancy a brew?', 'Milk, no sugar.', 'Kettle\'s on.', 'Biscuit?', 'Five minutes.', 'Rainy again.', 'Right, back to it.', 'Builder\'s tea.']
	}),
	'toronto:oil': desk({
		field: ['Minus thirty at the site. Glad I\'m downtown.', 'Truck won\'t start, block heater.', 'All crew accounted for.', 'Snow on the access road.', 'Pump running fine.', 'Gauge reading attached.', 'Permit signed off.', 'Shift change at six.'],
		ask: ['Sorry, can you check this gauge?', 'Is this pressure normal, eh?', 'Coffee run?', 'Sorry, quick question.', 'Model versus field again.', 'Got a sec?', 'Sanity check this, sorry?', 'Meeting in five?'],
		coffee: ['Coffee run, anyone?', 'Two-and-two.', 'Fresh pot.', 'Minus thirty, need this.', 'Five minutes.', 'Sorry, your mug?', 'Back at it.', 'Tea with honey.']
	}),
	'houston:oil': desk({
		field: ["They're flying the crew off before the storm.", 'Hurricane track moving east.', 'All crew accounted for.', 'Seas are calm today.', 'Gauge reading attached.', 'Permit signed off.', 'Helicopter on standby.', 'Shift change at six.'],
		ask: ['Can you check this gauge, hon?', 'Is this pressure normal?', "Y'all see the storm track?", 'Got a minute?', 'Model versus field again.', 'Sanity check this?', 'Tacos for lunch?', 'Meeting in five?'],
		coffee: ['Iced coffee, please.', 'Cold brew.', 'Too hot for hot coffee.', 'Five minutes.', 'Grab me one?', 'Sweet tea.', 'Back at it, y\'all.', 'Bless this coffee.']
	})
};

export default lines;
