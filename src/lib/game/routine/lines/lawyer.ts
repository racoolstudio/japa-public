// Bubble lines for the lawyer at the High Court (WORK-SPEC §2.16.10; owner W), keyed by R2's beat ids in
// routine/families/lawyer.ts: wait, appear, argue, reply, client, adjourn; L1 files, notes; L5 walkin.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	lawyer: {
		wait: { coworker: ['Suit number LD/1432/2026!', 'Next matter, LD/0987/2025!', 'Is counsel for the claimant in court?', 'Silence in court!', 'All rise!', 'Matter number six, please.', 'The court will now sit.', 'Counsel, your appearance?'], you: ['Ours is number eight.', 'Twelve matters before ours.', 'The witness is on Third Mainland.', 'Where is the file? Ah, here.', 'Morning, learned friend.', 'NEPA in the courtroom again.', 'This fan is not working.', 'Patience. Always patience.'] },
		appear: { you: ['May it please Your Lordship, I appear for the claimant.', 'With me is my learned junior.', 'Most obliged, My Lord.', 'We are ready to proceed, My Lord.', 'I appear for the defendant, My Lord.', 'Counsel for the claimant, My Lord.', 'Good morning, My Lord.', 'As Your Lordship pleases.'] },
		argue: { you: ['My Lord, the evidence is clear.', 'I urge the court to so hold.', 'With the greatest respect, My Lord...', 'Exhibit C speaks for itself.', 'The defence has no leg to stand on.', 'Most obliged, My Lord.', 'I refer the court to page four.', 'That is our case, My Lord.'], coworker: ['Go on, counsel.', 'Is that your best point?', 'The court is listening.', 'Where is that in the record?', 'Hmm. Proceed.', 'Be brief, counsel.', 'Noted.', 'Continue.'] },
		reply: { them: ['My Lord, my learned friend is mistaken.', 'With respect, that is not the law.', 'We object, My Lord!', 'The witness was nowhere near the scene.', 'My Lord, I seek an adjournment.', 'I refer the court to the old case.', 'Most obliged.', 'That is our response, My Lord.'] },
		client: { them: ['Lawyer, when will this case end?', 'How much more will it cost?', 'Are we winning?', 'The other man is laughing at me.', 'My village people are behind this.', 'I want justice!', 'Why is the judge vexing?', 'Lawyer, I trust you o.'], you: ['Patience. The law is slow.', 'We are on track.', 'Do not talk to the other side.', 'Next date, we file the motion.', 'The evidence is on our side.', 'Leave the judge to me.', 'Go home and rest.', 'Trust the process.'] },
		adjourn: { coworker: ['This matter is adjourned to the 14th of next month.', 'Adjourned for ruling.', 'Adjourned sine die.', 'The court rises.', 'Next date: after the vacation.', 'Adjourned for the witness.', 'Matter stood down.', 'Next case!'], you: ['Again?', 'Most obliged, My Lord.', 'Another date.', 'We move.', 'The fourth adjournment.', 'At least we are on the list.', 'Okay. Next time.', 'Pack the files.'] },
		files: { coworker: ['Bring the files, quick.', 'Not that one, the green file.', 'Mind the exhibits.', 'Is the brief inside?', 'Good. Now sit.', 'Where is the authority?', 'Carry them well.', 'Thank you.'], you: ['Here, Sir.', 'Green file, yes.', 'The brief is inside.', 'Authorities are tabbed.', 'Coming, Sir.', 'All here.', 'Exhibits, safe.', 'Yes, Sir.'] },
		notes: { you: ['Writing it down.', 'Objection noted.', 'Page four, page four.', 'The judge frowned there.', 'Good point by Oga.', 'Witness was shaky.', 'Next date, the 14th.', 'My hand is tired.'] },
		walkin: { coworker: ['Good morning, Sir!', 'The Senior Advocate is here!', 'Make way!', 'Good morning, learned silk!', 'Sir, your chair.', 'Welcome, Sir.', 'Everybody, rise small.', 'Sir, the client is here.'], you: ['Morning, everyone.', 'Sit, sit.', 'Is our matter listed?', 'Where is my junior?', 'Good morning.', 'Let us begin.', 'Files, please.', 'Thank you.'] }
	}
};

export default lines;
