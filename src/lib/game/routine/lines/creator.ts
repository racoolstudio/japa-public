// Bubble lines for the creator at home (WORK-SPEC §2.16.16; owner W), keyed by R2's beat ids in
// routine/families/creator.ts: setup, record, other, review, post (L4: record, review, post with a friend).
// No platform named: "the app", "the comments".
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	creator: {
		setup: { you: ['Ring light, check.', 'Angle the phone small.', 'Is my face in the light?', 'Wipe the lens.', 'Battery at 40 %, we move.', 'Background: clean-ish.', 'Mic? The phone is the mic.', 'Okay. Action.'] },
		record: { you: ['POV: NEPA brings light during the match.', 'When your mum says we have food at home.', "Lagos landlord when you're one day late.", 'Me explaining japa to my village people.', 'When the danfo conductor has no change.', 'POV: your aunty at a wedding.', 'When the network is down at the POS.', 'Me after one week in London.'], them: ['Again, from the top!', 'Your face, do am like before!', 'Ehen, that one sweet!', 'I forgot my line!', 'Hold on, I dey laugh!', 'One more take!', 'Do the mummy voice!', 'This one go blow!'] },
		other: { you: ['(as Mummy) You this child, you will not kill me!', '(as Landlord) Where is my money?', '(as Aunty) When are you getting married?', '(as Conductor) Owa o! Enter with your change!', '(as Teacher) Who is making that noise?', '(as Daddy) Off that generator!', '(as Uncle) In my time, we trekked!', '(as Neighbour) Who is playing music at 2 a.m.?'] },
		review: { you: ['Again. The lighting is not giving.', 'Ha! That part is gold.', 'Cut that bit.', 'My face was not ready.', 'Add the sound now.', 'Perfect. Mostly.', 'The neighbour talked in the back.', 'One more take.'], them: ['We look good!', 'Again, my eye closed.', 'Post it!', 'The second one is better.', 'Cut my part, I dey shy.', 'This one go blow!', 'Edit am well.', 'Tag me!'] },
		post: { you: ['Posted! Now we wait.', 'The comments are mad!', 'Ten likes. Ten.', 'Who unfollowed me?', 'Reply to the comments.', 'A brand sent a message!', 'Share, share, share.', 'Viral or nothing.'], them: ['It is moving!', 'The comments!', 'Who is that commenting?', 'Your mum shared it.', 'We are trending!', 'Post another one!', 'Na we be this!', 'I go share am now.'] }
	}
};

export default lines;
