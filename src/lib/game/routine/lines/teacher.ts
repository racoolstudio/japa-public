// Bubble lines for the lecturer at UNILAG (WORK-SPEC §2.16.10; owner W), keyed by R2's beat ids in
// routine/families/teacher.ts: lecture, board, question, late, mark; L1 attendance, handouts, question; L2 group.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	teacher: {
		lecture: { you: ['Write this down, it will come out in the exam.', 'Phones down!', 'Are you following?', 'This is the most important part.', 'Who can tell me why?', 'Wake up, back row!', 'Page forty-two, everybody.', 'Let me explain again.'], them: ['Sir, please repeat.', 'Sir, slow down!', 'Will this come out?', 'I no hear the last part.', 'Sir, the projector!', 'Is it in the handout?', 'Can we take a picture of the board?', 'Sir, the fan, please.'] },
		board: { you: ['Look at the board.', 'Step one, step two.', 'Who can read my writing?', 'Chalk dust, my enemy.', 'Copy this diagram.', 'The formula is here.', 'Do not copy the mistake.', 'Rub it? Not yet!'] },
		question: { them: ['Sir, will this come out?', 'Sir, I did not understand.', 'Can you explain the second part?', 'Sir, when is the test?', 'Is the assignment due Friday?', 'Sir, which textbook?', 'Sir, can I submit late?', 'Is this in the syllabus?'], you: ['Good question.', 'Read chapter four.', 'Come to my office.', 'Yes, it may come out.', 'The test is next week.', 'Ask your group first.', 'Let me show you.', 'Friday, no extension.'] },
		late: { them: ['Sorry sir, Akoka traffic.', 'Sorry sir, the bus broke down.', 'Sir, NEPA, my alarm...', 'Good morning, sir. Sorry.', 'Sir, the gate was locked.', 'Sorry, sir, the queue.', 'I came from Ikorodu, sir.', 'Sorry, sir, I ran.'], you: ['Sit down quietly.', 'Again?', 'Five minutes late is late.', 'Akoka traffic is every day.', 'See me after class.', 'Next time, leave earlier.', 'Find a seat.', 'Welcome. Page forty-two.'] },
		mark: { you: ['Who wrote this? Hmm.', 'Ah, they copied each other.', 'Good answer.', 'This one is blank.', 'Seventy, well done.', 'Handwriting, please!', 'Twenty more scripts.', 'Red pen, my old friend.'] },
		attendance: { you: ['Adebayo? Present.', 'Who is answering for Chidi?', 'One voice per student.', 'Sign here, please.', 'You were absent on Monday.', 'Next row.', 'Name, please.', 'Two of you look the same.'], them: ['Present, sir!', 'Yes!', 'Here!', 'He is coming, sir.', 'Present!', 'Me, sir.', 'Signed!', 'Sir, I was here Monday!'] },
		handouts: { you: ['One each, please.', 'Pass it back.', 'Do not sell it.', 'Read it before Friday.', 'It is free, no money.', 'Who did not get one?', 'Keep it safe.', 'There is a test on it.'], them: ['Thank you, sir.', 'Is it free?', 'Can I get two?', 'The print is faint.', 'Is this the whole syllabus?', 'Thank you!', 'Mine is missing a page.', 'Sir, more copies!'] },
		group: { you: ['Who has the answer?', 'Explain it to each other.', 'Good, keep going.', 'Not quite. Try again.', 'Show your working.', 'Everyone must speak.', 'Well done, team.', 'Again, from the top.'], them: ['Sir, is it B?', 'We are stuck.', 'Can you check this?', 'Is this correct?', 'Our answer is different.', 'Sir, he did not help.', 'Oh! I see it now.', 'Thank you, sir.'] }
	}
};

export default lines;
