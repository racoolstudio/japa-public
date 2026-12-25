/**
 * The content creator at home (WORK-SPEC §3.3 row 13; §3.4; owner W). Kinds: crowd, reply, steps; spot from L4. Ships
 * with tasks off (O7). The reward is a brand-deal bonus. No platform, app or brand is named ("the app", "a brand").
 * Paid posts are labelled as ads; the honest answer never loses.
 */
import { choice, fam, nobody, spot, steps, type CardDef, type Ctx, type Opt, type React4 } from './_kit.ts';

const F = fam('creator');
const upto = (c: Ctx, o: Opt[]): Opt[] => (c.d.lvl >= 3 ? o : o.slice(0, 3));
const R4 = (a: string, b: string, cc: string, d: string): React4 => [a, b, cc, d];
const PHONE = () => nobody('Your phone', '📱', 'client');
const FANS = () => nobody('Your followers', '👀', 'client');

// ================================================================ crowd: captions and skits

const CROWD_REACT = R4('Twelve likes. Your mum is one of them.', 'A few shares.', 'Good numbers.', 'The comments are mad! It is everywhere.');
const pick = (id: string, prompt: string, options: Opt[]): CardDef =>
	choice(F({ id, kind: 'crowd' }), (c) => ({ title: 'Read the audience', who: FANS(), prompt, options: upto(c, options), react: CROWD_REACT }), { useRegular: false });
const crowds: CardDef[] = [
	pick('creator.crowd.nepa', "Today's skit: NEPA brings light in the last minute of the match. Pick the caption.", [
		['POV: NEPA brings light for the last minute', 3, 'Everybody tags their friends.'],
		['Electricity in Nigeria: a thread', 1, 'Too long. Scrolled past.'],
		['lol', 0, 'Nobody knows what it is.'],
		['When the light comes back 😭', 2, 'Good. Shared.']
	]),
	pick('creator.crowd.diaspora', 'Your followers abroad are homesick this week. Which skit?', [
		["When your mum asks 'have you eaten?' on video call", 3, 'Every diaspora follower feels seen.'],
		['A skit about Lagos traffic', 2, 'They miss even the traffic.'],
		['A tour of a fancy restaurant', 1, 'Nice. Not the mood.'],
		['A long rant about japa', 0, 'Not this week. Unfollows.']
	]),
	pick('creator.crowd.students', 'Exam season. Your followers are students. Which video?', [
		['Study hacks, done as a skit', 3, 'Useful and funny. Shared in every group chat.'],
		['A party vlog', 1, 'They are jealous. And studying.'],
		['A skit about a lecturer who never comes', 2, 'Relatable. Big laughs.'],
		['A sad song', 0, 'They are sad enough.']
	]),
	pick('creator.crowd.december', 'December. Everybody is coming home. Which skit?', [
		["IJGB: 'I just got back' and the new accent", 3, 'Everybody tags their cousin.'],
		['A skit about January broke season', 2, 'Funny. A month early.'],
		['A cooking video', 1, 'Nice. Not December energy.'],
		['A skit about rent', 0, 'Too real. Too soon.']
	]),
	pick('creator.crowd.mum', 'Your mum wants to be in a video. Which one?', [
		['She plays herself telling you to marry', 3, 'She steals the show. Millions of views.'],
		['She reads the news', 1, 'Odd. Sweet.'],
		['She says nothing in the background', 2, 'Her silence is funny.'],
		['Tell her no', 0, 'She will remember this.']
	]),
	pick('creator.crowd.brand', 'A seasoning brand wants a skit. Your followers hate hard selling.', [
		['A funny skit where the cube saves the day, labelled ad', 3, 'Funny, honest, the brand is happy.'],
		['Read their script word for word', 1, 'Stiff. Comments say "ad".'],
		['Hide that it is an ad', 0, 'Followers find out. Trust lost.'],
		['A quick mention at the end', 2, 'Fine. Forgettable.']
	])
];

// ================================================================ reply: comments and DMs

const REACT = R4('It became a whole thing. Screenshots everywhere.', 'It will do.', 'Classy.', 'Classy and funny. Your followers love it.');
const talk = (id: string, title: string, who: () => { name: string; emoji: string; role: string }, prompt: string, options: Opt[]): CardDef =>
	choice(F({ id, kind: 'reply' }), (c) => ({ title, who: who(), prompt, options: upto(c, options), react: REACT }), { useRegular: false });
const replies: CardDef[] = [
	talk('creator.reply.troll', 'A troll', FANS, "A comment: 'Na this one dey call himself content creator?'", [
		['Thank you for watching, boss. Next one is for you!', 3, 'The troll laughs. Now a fan.'],
		['Block.', 2, 'Quiet. Fine.'],
		['Your account has no picture.', 1, 'A long back-and-forth.'],
		['A long angry reply', 0, 'Now the troll is famous.']
	]),
	talk('creator.reply.fakereview', 'A fake review', PHONE, "A brand: 'Say our cream cleared your skin in a week. We'll pay double.'", [
		["I'll show it honestly for a month, labelled ad.", 3, 'They agree. Honest video, real trust.'],
		['Okay, double it is.', 0, 'Followers try it. It did not clear in a week. Trust gone.'],
		['No.', 2, 'Honest. A lost deal.'],
		["I don't have pimples.", 1, 'Ha. Still no.']
	]),
	talk('creator.reply.money', 'A follower asks', FANS, "A DM: 'Abeg send me ₦20,000, I'm your biggest fan.'", [
		['Thank you! I can\'t send money, but here\'s a shout-out.', 3, 'They are happy with the shout-out.'],
		['Send it.', 0, 'Now there are one hundred DMs like it.'],
		['Ignore it.', 2, 'Fine.'],
		['Biggest fan? Name my first video.', 1, 'They could not. Funny.']
	]),
	talk('creator.reply.copy', 'A copycat', FANS, 'A bigger account copied your skit word for word. No credit.', [
		['Politely ask them to credit you; share the original.', 3, 'They credit you. Your followers grow.'],
		['Call them a thief in a video', 1, 'Drama. Some views. Bad blood.'],
		['Copy them back', 0, 'Now you are the copycat.'],
		['Say nothing', 2, 'Peaceful. Uncredited.']
	]),
	talk('creator.reply.mum', 'Your mum commented', FANS, "Your mum commented: 'When are you getting a real job?' Under every post.", [
		['Reply: \'Mummy, this is the job 😂\' and call her later', 3, 'The comment section loves your mum.'],
		['Delete her comments', 1, 'She notices.'],
		['Block your mum', 0, 'Never block your mum.'],
		['Make a skit about it', 2, 'Gold. She is proud, secretly.']
	]),
	talk('creator.reply.shout', 'A shout-out', FANS, "A follower: 'Shout me out! My birthday today!'", [
		['Happy birthday! Shout-out on my story.', 3, 'They screenshot it forever.'],
		['Shout-outs cost money.', 1, 'Hmm.'],
		['Ignore it.', 2, 'Fine. Busy day.'],
		["Prove it's your birthday.", 0, 'Rude.']
	])
];

// ================================================================ steps

const STEP_REACT = R4('A wobbly, dark, silent video. Again.', 'The first step was right.', 'One swap. It still posted.', 'Clean video, first try. The comments are mad!');
const shoot = (id: string, title: string, prompt: string, list: string[], minLevel?: 3): CardDef =>
	steps(F({ id, ...(minLevel ? { minLevel } : {}) }), (c) => {
		const n = c.d.lvl <= 2 ? 3 : c.d.lvl <= 4 ? 4 : 5;
		return { title, who: PHONE(), prompt, steps: list.length <= n ? list : [...list.slice(0, n - 1), list[list.length - 1]], react: STEP_REACT };
	}, { useRegular: false });
const stepCards: CardDef[] = [
	shoot('creator.steps.skit', 'Film a skit', 'Time to film. In what order?', ['Ring light on', 'Angle the phone', 'Record three takes', 'Add the sound', 'Post it']),
	shoot('creator.steps.post', 'Post it', 'The video is filmed. In what order?', ['Trim it', 'Add captions', 'Write the post text', 'Post it', 'Reply to the first comments']),
	shoot('creator.steps.deal', 'A brand deal', 'A brand deal comes in. In what order?', ['Read the contract', 'Agree the price', 'Film the video', 'Send it for approval', "Post it, marked as an ad"]),
	shoot('creator.steps.collab', 'A collab', 'A collab with a friend. In what order?', ['Agree the idea', 'Write the lines', 'Rehearse once', 'Film it', 'Both post it']),
	shoot('creator.steps.live', 'Go live', 'Going live tonight. In what order?', ['Charge the phone', 'Tell followers the time', 'Check the light', 'Go live', 'Thank everyone at the end']),
	shoot('creator.steps.nepa', 'NEPA mid-shoot', 'NEPA takes light mid-shoot. In what order?', ['Save what you filmed', 'Switch to the rechargeable lamp', 'Re-angle the phone', 'Finish the take', 'Charge everything when light returns'])
];

// ================================================================ spot (L4+)

const SPOT_REACT: React4 = ['That one was fine. The problem slipped through.', 'Found on a second look.', 'Good eye.', 'Sharp. Your account is safe.'];
const rowsFor = (c: Ctx) => (c.d.lvl <= 4 ? 5 : 6);
function place<T>(c: Ctx, rows: T[], odd: T): { rows: T[]; odd: number } {
	const at = c.int('odd', 0, rows.length);
	return { rows: [...rows.slice(0, at), odd, ...rows.slice(at)], odd: at };
}
const check = (id: string, title: string, prompt: string, ok: string[], bad: (l: number) => string, why: string): CardDef =>
	spot(F({ id, minLevel: 4 }), (c) => {
		const s = place(c, ok.slice(0, rowsFor(c) - 1), bad(c.d.lvl));
		return { title, who: PHONE(), prompt, ...s, keep: true, react: SPOT_REACT, why };
	}, { useRegular: false });
const spots: CardDef[] = [
	check('creator.spot.scam', 'Which deal is a scam?', 'Brand-deal messages. Which one is a scam?', ['A shoe brand: fee, dates, a contract', 'A food brand: one video, paid on posting', 'A phone shop: a giveaway, they send the prize', 'A bank: wants a skit about saving', 'A hair brand: send your rates'], (l) => (l <= 4 ? 'A "brand": send us your password to verify' : 'A "brand": pay a ₦20,000 fee to receive your fee'), 'A scam. Blocked and reported.'),
	check('creator.spot.link', 'A dodgy link', 'Comments on your post. Which one do you delete?', ['"This is so funny 😂"', '"Do part two!"', '"My mum does this exact thing"', '"Who else watched it twice?"', '"Tag a friend who needs this"'], (l) => (l <= 4 ? '"Win a phone! Click this link and log in"' : '"Your account is flagged, verify here: link"'), 'A phishing link. Deleted, followers warned.'),
	check('creator.spot.ad', 'Mark the ad', 'Your posts this week. Which one should have been marked as an ad?', ['A skit about traffic', 'A video with your mum', 'A cooking video, no brands', 'A Q&A with followers', 'A behind-the-scenes clip'], (l) => (l <= 4 ? 'A paid video for a seasoning brand, no label' : 'A "gift" from a hair brand you were paid to show'), 'Labelled now. Honesty keeps followers.'),
	check('creator.spot.numbers', 'Odd numbers', 'Your stats this week. Which number looks fake?', ['Monday: 10,000 views', 'Tuesday: 12,000 views', 'Wednesday: 9,500 views', 'Thursday: 11,000 views', 'Friday: 13,000 views'], (l) => (l <= 4 ? 'Saturday: 4,000,000 views, 0 comments' : 'Saturday: 50,000 new followers, all from one country'), 'Bought or bots. You report it and move on.'),
	check('creator.spot.contract', 'Read the contract', 'Lines from a brand contract. Which one do you query?', ['Fee: paid within 14 days', 'One video, two revisions', 'Post date: the 20th', 'You keep your account', 'Ad label included'], (l) => (l <= 4 ? 'You may never post any other brand, forever' : 'The brand owns every video you ever make'), 'Queried and removed. You keep your rights.'),
	check('creator.spot.caption', 'Check the caption', 'Captions for your brand video. Which one breaks the brand rules (no promises, label the ad)?', ['"Ad: my morning routine"', '"Ad: what I use now"', '"Ad: tried it for a month"', '"Ad: my honest review"', '"Ad: a little secret"'], (l) => (l <= 4 ? '"Cures everything! Guaranteed!"' : '"My skin cleared in one day (ad)"'), 'A promise nobody can keep. Rewritten.')
];

export default [...crowds, ...replies, ...stepCards, ...spots] satisfies CardDef[];
