// Bubble lines for bankers (WORK-SPEC §2.16.7; owner W), keyed by R2's beat ids in routine/families/bankers.ts:
// teller (L2): call, step, count, pass, stamp; L1 greet, form, complaint, point; L3 meet, fetch, explain; L4 floor,
// teller, desk; L5 calls, sign, visit. No bank or app named.
import type { LinesFile, LinePool } from '../types.ts';

const hall = (city: string): LinePool => ({
	call: { you: ['Next, please. A047!', 'Number forty-eight!', 'Please take a number, sir.', 'Next customer.', 'A049, window two.', 'Who is fifty?', 'Next, please.', 'Window two is free.'] },
	step: {
		them: ["I need six months' statement for my visa.", 'My card was swallowed by the machine.', 'Why is my account restricted?', "I've been on this queue since morning.", 'I want to withdraw.', 'My salary never enter.', 'Abeg, new notes.', `Na this ${city} branch be the slowest.`],
		you: ['Good morning. How can I help?', 'Your account number, please.', 'Any ID with you?', 'One moment, please.', 'Sign here, please.', 'Let me check that for you.', 'Sorry for the wait.', 'Welcome.']
	},
	count: { you: ['One thousand, two thousand...', 'Count with me.', 'All new notes for you.', 'Counting twice, to be sure.', 'Five thousand exactly.', 'Mind the window.', 'Machine count, then hand count.', 'Complete.'], them: ['Count am again for my front.', 'No dirty notes, abeg.', 'Give me ₦500s.', 'E complete?', 'Make am fast, I get meeting.', 'New notes, please.', 'Thank you.', 'Na my salary be that o.'] },
	pass: { you: ['Here you are.', 'Count it before you leave.', 'Have a good day.', 'Your receipt.', 'Thank you for banking with us.', 'Next, please.', 'Mind your bag outside.', 'Bye now.'] },
	stamp: { you: ['Stamped.', 'Sign here too.', 'Done. Keep the copy.', 'Approved.', 'Next slip.', 'Stamp, sign, file.', 'All in order.', 'Thank you.'] },
	greet: { you: ['Good morning, welcome!', 'Please take a number.', 'Customer care is this way.', 'How may I help you?', 'Welcome, sir.', 'The ATM is outside.', 'Mind the step, ma.', 'Good afternoon!'], them: ['Where do I open account?', 'Which queue for withdrawal?', 'Is the network working today?', 'I want to see the manager.', 'My card don block.', 'Good morning, my daughter.', 'Where is the toilet?', 'Is it this queue?'] },
	form: { you: ['Write your name here.', 'Signature here, ma.', 'Next of kin, here.', 'Use capital letters.', 'Date of birth, here.', 'BVN here, please.', 'Nearly done.', 'Perfect. Thank you.'], them: ['Which one be next of kin?', 'Help me fill am, my eye no clear.', 'Na capital letter?', 'I no get pen.', 'Why the form long like this?', 'Where I go sign?', 'Thank you, my dear.', 'Is this correct?'] },
	complaint: { them: ['Your machine took my money!', 'I have called five times!', 'Why una dey charge me every month?', 'Nobody answers the phone.', 'I want my money back.', 'This is the third time!', 'Una bank dey vex me.', 'Write it down, I am serious.'], you: ['I understand. Let me write it down.', 'Sorry about that.', 'I will follow it up today.', 'Your reference number is here.', 'We will call you by Friday.', 'Let me check the system.', 'I hear you.', 'Thank you for your patience.'] },
	point: { you: ['Window three, please.', 'That way, sir.', 'The ATM is outside, left.', 'Customer care, over there.', 'Take a number first.', 'The last window, ma.', 'Upstairs, please.', 'Just there.'] },
	meet: { them: ['I want a loan for my shop.', 'What is the interest?', 'How long to pay back?', 'Do I need a guarantor?', 'Can I pay small small?', 'My business is growing.', 'Here are my papers.', 'When will I hear back?'], you: ['Let us look at your sales.', 'Do you have six months of statements?', 'We need a guarantor.', 'Here is the repayment plan.', 'Your numbers look good.', 'I will submit it today.', 'Any questions?', 'We will call you this week.'] },
	explain: { you: ['This is your money in.', 'This is your money out.', 'This charge is the card fee.', 'Here is your balance.', 'This one was the transfer.', 'All correct.', 'Any questions?', 'Keep this copy.'], them: ['Wetin be this one?', 'Why this charge?', 'Ah, I remember now.', 'Thank you for explaining.', 'Who send me this money?', 'Okay, I understand.', 'Print another one, abeg.', 'Correct.'] },
	floor: { you: ['Good morning, everyone.', 'Is anybody waiting long?', 'Let me help you.', 'Welcome to the branch.', 'Window two, faster please.', 'All good here?', 'Thank you for waiting.', 'Have a seat, ma.'], them: ['Manager, good morning!', 'The queue is long today.', 'Thank you, sir.', 'The AC is too cold.', 'Your staff are good.', 'I have been here since morning.', 'Manager, my card!', 'God bless you, sir.'] },
	teller: { you: ['How is the queue?', 'Count it twice.', 'Smile for the customers.', 'Take a break after this one.', 'Good work.', 'Call the next number.', 'Any problems?', 'Keep it moving.'], coworker: ['Yes sir.', 'The queue is long, sir.', 'Network was slow, sir.', 'All balanced, sir.', 'Thank you, sir.', 'I need more cash, sir.', 'Almost done, sir.', 'Next number!'] },
	desk: { you: ['Approved.', 'Sign, sign, sign.', 'This one needs more papers.', 'Send it to credit.', 'Not this one.', 'Good file.', 'Call this customer.', 'Next.'] },
	calls: { you: ['Head office, good morning.', 'Yes, the targets are on track.', 'Month-end, we are ready.', 'The new branch opens Monday.', 'I will send the report.', 'Yes, sir. Noted, sir.', 'Network problem again.', 'Thank you, sir.'] },
	sign: { you: ['Approved.', 'Signed.', 'This loan is fine.', 'Send it back for review.', 'Good file.', 'Sign here, and here.', 'Done.', 'Next.'] },
	visit: { them: ['Sir, the branch hit its target.', 'Sir, the ATM is down again.', 'We need two more tellers.', 'Customer complaints are down.', 'Month-end is ready, sir.', 'The new app is confusing people.', 'Thank you for coming, sir.', 'All is well, sir.'], you: ['Good work.', 'Fix the ATM today.', 'I will approve two more.', 'Keep it up.', 'Show me the numbers.', 'Train the customers on the app.', 'Well done, all of you.', 'Any other issues?'] }
});

const lines: LinesFile = {
	banker: hall('Marina'),
	abjBanker: hall('CBD')
};

export default lines;
