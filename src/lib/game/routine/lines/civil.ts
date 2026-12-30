// Bubble lines for the civil servant at the Federal Secretariat (WORK-SPEC §2.16.8; owner W), keyed by R2's beat ids in
// routine/families/civil.ts: files, visitor, move, tea, meeting; L2 memo; L5 walkin, brief, sign. No money is ever
// shown changing hands; the joke is the waiting.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	abjCivil: {
		files: { you: ['Treat urgently. Hmm.', 'Kindly treat. Kindly.', 'This file came in 2019.', 'Minute it to the Director.', 'Where is the other page?', 'Stamp, sign, pass.', 'File, file, file.', 'This one has no name.'] },
		visitor: { them: ['I came about my file.', 'Is Oga on seat?', 'My file has been here since March.', 'I was told to come back today.', 'Please, just check for me.', 'Who is in charge of this file?', 'I travelled from Kaduna for this.', 'Is today the day?'], you: ['Oga is not on seat. Come back Monday.', 'Let me check the register.', 'Your file is with the Director.', 'It is moving, slowly.', 'Sit down, I will look.', 'Which department sent you?', 'What is the file number?', 'I will call you.'] },
		move: { you: ['File for you.', 'Director wants this today.', 'Sign and pass it on.', 'This one is urgent. Really.', 'From Admin to you.', 'Do not lose it.', 'Minute it back to me.', 'Here.'], coworker: ['Have they paid the arrears?', 'Another file?', 'Put it on the pile.', 'Thank you.', 'Is this the one from March?', 'Oga is looking for you.', 'Okay, I will treat it.', 'Ah, this file again.'] },
		tea: { you: ['Mai Shayi, tea with milk.', 'Bread and egg, abeg.', 'Five minutes rest.', 'Have they paid the arrears?', 'The office is quiet today.', 'This tea is my salary.', 'Who is on seat today?', 'Ranka dade!'], coworker: ['Have they paid the arrears?', 'Oga travelled.', 'Is it true they are moving us?', 'My file is also stuck.', 'Promotion exam next month.', 'Who took my chair?', 'This tea is sweet.', 'Back to work.'] },
		meeting: { you: ['Let us begin.', 'Matters arising?', 'The memo has been circulated.', 'Any other business?', 'We will escalate it.', 'Noted for action.', 'The Director will decide.', 'Meeting adjourned.'], coworker: ['Have they paid the arrears?', 'I second the motion.', 'Who took the minutes?', 'This is the third meeting on this.', 'We need a committee.', 'Let us set up a sub-committee.', 'Noted.', 'Tea break?'] },
		memo: { you: ['Ref: MIN/ADM/2026/014.', 'Dear Sir, kindly note...', 'Attached herewith...', 'For your kind attention.', 'Please treat urgently.', 'Signed, for the Director.', 'Copy to all heads.', 'Draft two. Better.'] },
		walkin: { coworker: ['Good morning, Perm Sec!', 'Everybody, stand up!', 'Welcome, sir!', 'Your files are on the desk, sir.', 'Sir, the Minister called.', 'Good morning, sir!', 'Sir, your tea.', 'Welcome back, sir.'], you: ['Good morning, everyone.', 'Sit down, sit down.', 'Files on my desk.', 'Any calls?', 'Call the Directors.', 'Good morning.', 'Let us work.', 'Thank you.'] },
		brief: { coworker: ['Sir, the budget is ready.', 'Sir, the Minister wants a memo.', 'We need approval, sir.', 'The contractor is in the lobby, sir.', 'Sir, the staff want their arrears.', 'Sir, the audit is next week.', 'Sir, two files are urgent.', 'Sir, all is well.'], you: ['Send me the memo.', 'Approved. Proceed.', 'Not yet.', 'Pay the arrears first.', 'Let audit come.', 'Which two?', 'Good. Next.', 'Thank you, all.'] },
		sign: { them: ['Sir, sign here.', 'And here, sir.', 'This one is urgent, sir.', 'The contractor\'s file, sir.', 'Sir, the leave approvals.', 'Last one, sir.', 'Thank you, sir.', 'Sir, the Minister\'s letter.'], you: ['Signed.', 'Not this one.', 'Bring it back with the receipts.', 'Approved.', 'Signed. Next.', 'Who wrote this?', 'Good.', 'Done.'] }
	}
};

export default lines;
