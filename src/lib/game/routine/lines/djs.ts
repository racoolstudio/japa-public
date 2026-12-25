// Bubble lines for DJs (WORK-SPEC §2.16.11; owner W), keyed by R2's beat ids in routine/families/djs.ts: mix, dance,
// hype, request, drop. Club Eko (Lagos) and the Rumuola lounge (Port Harcourt). No real song, artist or label named.
import type { LinesFile, LinePool } from '../types.ts';

const club = (city: string, crowd: string[]): LinePool => ({
	mix: { you: ['Mic test, one two.', 'Bring the bass up small.', 'Next one go scatter the floor.', 'Cue it, match it...', 'Watch this transition.', 'Headphones on, world off.', 'Amapiano or fuji? Both.', 'One more, then the drop.'] },
	dance: { you: ['Ehen! Na this one!', 'Gbe body e!', 'My song!', 'Shoulders, shoulders!', 'This one sweet!', 'Na so!', 'Owambe energy!', 'Feel am!'], them: crowd },
	hype: { you: ['Make some noise for the birthday girl!', `${city}, where una dey?`, 'Hands up!', 'Who get energy tonight?', 'Ladies, where you dey?', 'If you love your mama, scream!', 'Na this one we dey wait for!', 'Shout if you dey work tomorrow!'] },
	request: { them: ['DJ, play my song!', "Abeg play that one wey go 'eh-eh-eh'.", 'Play something for the aunties!', 'DJ! Shout out my name!', 'Play the wedding song!', 'Fuji, abeg!', 'Something slow for my babe.', 'Na my birthday, DJ!'], you: ['Next one, I promise.', 'Which one? Sing am for me.', 'Shout out to the birthday girl!', 'Aunties, I see you!', 'After this one.', 'I got you.', 'Write it on paper.', 'Say less.'] },
	drop: { you: ['Now!', 'Drop!', 'Una ready?', 'Here we go!', 'Three, two, one!', 'Jump!', 'Scatter am!', 'Ehen!'], them: ['Ehh!', 'DJ!', 'Wahala!', 'Na this one!', 'Again!', 'E don scatter!', 'Jump!', 'Yes o!'] }
});

const lines: LinesFile = {
	dj: club('Lagos', ['DJ, you too much!', 'Lagos no dey carry last!', 'This one na my song!', 'Again! Again!', 'Shayo time!', 'Where my babe?', 'Make we dance till morning!', 'Owambe!']),
	phDj: club('Port Harcourt', ['Port Harcourt, una get energy!', 'Garden City in the building!', 'DJ, you too much!', 'Again! Again!', 'PH breed!', 'Make we dance till morning!', 'Na this one!', 'Rumuola no dey sleep!'])
};

export default lines;
