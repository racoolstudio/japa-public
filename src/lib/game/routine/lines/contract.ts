// Bubble lines for the contract chaser at the Federal Secretariat (WORK-SPEC §2.16.8; owner W), keyed by R2's beat ids
// in routine/families/contract.ts: wait, chase, sit, call, stamp; L4 table, visitor; L5 phone, visitor. No money is
// ever shown changing hands: the joke is the waiting.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	abjContract: {
		wait: { you: ['Oga, the borehole file...', 'Is he on seat?', 'Third day this week.', 'This chair knows me now.', 'File in hand, hope in heart.', 'Any movement?', 'Patience is a contract too.', 'I dey here since eight.'] },
		chase: { you: ['Oga, the borehole file...', 'Sir! Sir! One minute!', 'About the road contract, sir...', 'Sir, the file is on your desk.', 'Sir, just your signature.', 'Good morning, sir! The file!', 'Sir, I came yesterday.', 'Sir, the LPO, please.'], coworker: ['See me after the meeting.', 'Bring it back Monday.', 'Is it in the system?', 'Not now, not now.', 'Who sent you?', 'I have a meeting.', 'Talk to my PA.', 'Next week.'] },
		sit: { you: ['Is he on seat? I\'m at the gate.', 'Waiting is my profession.', 'This lobby has good AC.', 'Third coffee.', 'Who is this new director?', 'My file is somewhere.', 'Patience.', 'One more hour.'] },
		call: { you: ['Is he on seat? I\'m at the gate.', 'Hello? Is the file moving?', 'Please tell Oga I called.', 'I will hold.', 'The meeting is still on?', 'Monday? Okay, Monday.', 'Thank you, madam. God bless.', 'Network! Hello?'] },
		stamp: { you: ['Progress!', 'It moved!', 'One stamp closer.', 'Miracles happen.', 'Thank God!', 'Next desk!', 'Stamped and signed!', 'We move!'], coworker: ['Stamped.', 'Take it to Room 14.', 'Next.', 'Sign the register.', 'Done.', 'Take it upstairs.', 'Okay, go.', 'Next desk.'] },
		table: { you: ['Our bid is the lowest.', 'Check the specifications.', 'Borehole, two hundred metres.', 'Materials, labour, transport.', 'The numbers add up.', 'We can start next month.', 'This one is profitable.', 'Read the small print.'] },
		visitor: { them: ['Oga, I bring the quotation.', 'The file moved, Chairman!', 'Your follow-up boy is here.', 'Can we partner on this job?', 'I supply cement, sir.', 'The ministry called you.', 'We have the site report.', 'Chairman, good news!'], you: ['Show me.', 'Good. What next?', 'Sit down.', 'Let us talk numbers.', 'Send your price.', 'Who called?', 'Read it to me.', 'Thank God.'] },
		phone: { you: ['Hello, Director? Good afternoon.', 'The file? My boy is chasing it.', 'We are ready to mobilise.', 'Send the LPO, please.', 'Yes, sir. Thank you, sir.', 'Monday, sure.', 'Who is on seat today?', 'Call me back.'] }
	}
};

export default lines;
