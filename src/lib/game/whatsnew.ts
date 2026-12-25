/**
 * What changed in the latest update, in the player's words (a new life can start in the countries that know japa, 19 October 2026;
 * the radio voice and look presets, 16 October 2026;
 * the new body, 16 October 2026;
 * the new look for every character, 15 October 2026;
 * the first-day tour, How to play, and Shady and the police station, 15 October 2026;
 * the court for every crime, 15 October 2026;
 * sound and the radio, 15 October 2026; the bank statement and the
 * proof-of-funds rule, Walk mode, and forgot password and the owner's notes and bonus pay, 14 October 2026; the job you can
 * see and play, WORK-SPEC, and place chats on the way, PLACE-CHAT-SPEC, 14 October 2026; before it every building opens,
 * 13 October 2026). The play layout shows it once after a reload into a new build ("Japa was updated · What's new"), and the
 * Me page links to it beside the version label. Newest first; keep each line short enough for a phone and about what a
 * player sees, never how it was built.
 */
export interface WhatsNewItem {
	emoji: string;
	title: string;
	text: string;
}

export const WHATS_NEW: { date: string; items: WhatsNewItem[] } = {
	date: '20 October 2026',
	items: [
		{ emoji: '🔒', title: 'Jail is days, not weeks', text: 'A guilty verdict is 1 to 3 days. Anyone already inside has the rest of a long sentence cut to 3 days.' },
		{ emoji: '🌍', title: 'Start where you are from', text: 'A new life can start in Ghana, Kenya, Zimbabwe and the other countries that already know japa. Your money, your bus, your power cuts and your word for leaving follow the country. Nigeria still has Lagos, Abuja and Port Harcourt.' },
		{ emoji: '🎴', title: 'Cards you can post', text: 'Me has small cards: first shift, passport, money sent home, a car, a winter. Tap one you have earned and post the picture. The rest say what is left to do.' },
		{ emoji: '⛵', title: 'The cruise leaves', text: 'Lagoon cruise and the Bonny ferry now pull off the jetty with you on board. Jollof comes round, somebody’s phone falls in, then the boat comes back alongside. It no longer sits still while you wave.' },
		{ emoji: '🎙️', title: 'A clearer radio voice', text: 'The radio presenter speaks with a real English voice, Nigerian first, then British, South African, Irish, Australian or US. If your phone has none of those, the line stays on the screen. The robotic voice is not used.' },
		{ emoji: '👗', title: 'Three ready looks', text: 'On Me, the look editor has Street, Native and Soft life. Each sets your face, hair and clothes from things you already own. Your portrait is lit more warmly.' },
		{ emoji: '🧍', title: 'A new body', text: 'Your person has a new body: a bigger head, rounder shoulders and thicker arms. Your skin tone, hair, clothes and extras stay exactly as you chose them. See yourself in the look editor on Me.' },
		{ emoji: '✨', title: 'New look', text: 'Everybody in Japa has a new look, you included: bigger, friendlier eyes, fuller lips, warm skin that keeps its colour in every light, and real hair with texture: afro, puff, braids, locs, cornrows, waves, buns, weave and durag. Grown-ups now have grown-up proportions, and clothes show soft folds. Your skin tone, hair, clothes and extras stay exactly as you chose them; see yourself in the look editor on Me.' },
		{ emoji: '🧭', title: 'Show me around', text: 'New here? A short tour on the map walks you through the four bars, your first job, tapping a place and Go, a 12-minute shift, eating, Saturday rent, Walk mode and the Japa tab. Skip it any time, or start it again from Me. Me also has 📖 How to play. Trips now last at least 3 seconds and a tap right after Go no longer skips the ride; if your phone has Reduce motion on, Me, Animate trips brings the ride back.' },
		{ emoji: '🕶️', title: 'Shady and 🚓 the police station', text: 'Want more than a shift pays? Phone, then 🕶️ Shady (18+) lists every crime in your city with where, pay, your odds and a Go. Shady places carry a 🕶️ tag on their card. Crime still ends in court and maybe jail. Every city has a Police Station, open all hours: check your case, pay bail, hand yourself in if there is a warrant, collect your passport or report a crime.' },
		{ emoji: '⚖️', title: 'Caught means court', text: 'Every crime now ends in court, not a fine on the spot. A night in the police cell, then pay bail to wait outside, or stay until the court date, 1 to 3 days on. Plead guilty or not, pick legal aid or a lawyer; a bribe only adds a charge. Not guilty: you walk, no record. Guilty: jail, a fine and a record. The passport stays with the court till it is over, and abroad a conviction means deportation after the sentence.' },
		{ emoji: '🔊', title: 'Sound and radio', text: 'Taps, doors, footsteps, cash, rain, NEPA and the generator, engines on the road and the busy place around you now make sound. Tap 📻 for the radio. Effects, Ambience and Music each have a volume under Sound on the Me page, or switch it all off. Prayer stays quiet. Sounds only download when they are needed. The makers are on the Credits page.' },
		{ emoji: '🧾', title: 'Bank statement', text: 'Phone, then Bank, now keeps every naira in and out of your cash and savings, with a balance line and Print statement. The visa officer reads it: UK savings must stay put for 7 days, and a big deposit of other players’ money, which your pay does not explain, gets the visa refused for deception for 28 days. The Japa desk shows what is missing before you pay a fee.' },
		{ emoji: '🎮', title: 'Walk mode', text: 'Inside a place or your room, tap 🎮 Walk and move like in a game: a stick under your left thumb walks (push it further to run), drag the right side to look around. The button at the bottom right does what is next to you, at the same price as its card. On a computer: W A S D and Shift. 👆 Tap brings back tap-to-walk.' },
		{ emoji: '🔑', title: 'Forgot your password?', text: 'On the log-in page, tap Forgot password?. A link goes to your email (look in Spam too). It works once and lasts 30 minutes. Using it logs you in and signs you out everywhere else.' },
		{ emoji: '📣', title: 'Notes and bonus pay', text: 'Sometimes a small banner at the top tells you something: a bonus weekend, or a short pause for an upgrade. You can close it. While a bonus runs, any shift you clock in to pays more, and the shift card says so.' },
		{ emoji: '🏷️', title: 'Made-up names everywhere', text: 'Every shop, bank, hospital, hotel, club and celebrity in Japa now has a made-up name: Larkmoor, Northgable Coffee, The Palm Arc Hotel, Oja Nla Market, Gadget Row, Lagoon University and more. Jobs read plainer (Ride-hail driver, Staff nurse), and cars and jets go by type. Prices and perks are the same.' },
		{ emoji: '⚡', title: 'No paying for nothing', text: 'Meds, the GP and the hospital check-up now say no, and keep your money, when your energy is already full.' },
		{ emoji: '👷🏾', title: 'Work you can see', text: 'Clock in and your post comes alive: customers walk up and leave, you key, count, serve and hand over, and the shift card says what you are doing now. Every job has its own routine; okada and keke riders, couriers and rideshare drivers follow their run on the map.' },
		{ emoji: '🧾', title: 'Optional job tasks', text: 'Every couple of minutes a short task for your job may show at the bottom: count the change, spot the odd alert, take the order, pick who goes first. Tap it or leave it. It waits till near the end of the shift, nothing counts down, and your pay is the same either way. 36 jobs have them now; the rest follow.' },
		{ emoji: '⭐', title: 'Stars and small tips', text: 'A good answer gives up to 3 stars and sometimes a small tip in your job’s own words: a dash from the customer, a spot bonus from the bank, a recognition bonus from Matron. Never more than 5 % of the shift’s pay. In Nigeria, stars can bring a promotion a little sooner.' },
		{ emoji: '🔕', title: 'Tasks off is fine', text: 'Turn tasks off on the shift card or under Work on the Me page. Nothing else changes. The Me page also has Narrate shift, for screen readers, and Work clothes on shift.' },
		{ emoji: '⏰', title: 'Come back late, lose nothing', text: 'A shift that ended while you were away is judged as it ended: the good-mood bonus and the cuts no longer count the hours since, and the pay lands before Saturday’s rent.' },
		{ emoji: '🪪', title: 'The right job on the card', text: 'Abroad, the shift card names the job you are doing (a Houston grocery shift showed a London supermarket’s name) and says when the pay lands on your city’s own clock.' },
		{ emoji: '🔒', title: 'No job switch on shift', text: 'Clock out first. Switching jobs now says what you lose: your shifts toward promotion, and your star credit if you have one.' },
		{ emoji: '🙊', title: 'Mute someone', text: 'Tap a name, then Mute: their messages are hidden for you in the rooms. They are not told, and DMs still work. Unmute from the same place.' },
		{ emoji: '💬', title: 'Place chats are coming', text: 'Soon every shop, bar, church, mosque and office gets a group chat for the people there, with voice notes up to a minute. Everything in it is deleted after 24 hours. It stays switched off until we have checked it on real phones.' },
		{ emoji: '🎁', title: 'Blessing card', text: 'The daily streak is gone. Collect your blessing on any 7 days to fill the card: ₦2,000 up to ₦14,000 a slot (£10 to £70 in the UK). Miss a day and nothing resets. The day you fly abroad and your December days at home fill a slot by themselves.' },
		{ emoji: '🤝', title: 'Our promise', text: 'No top-ups: nothing here is for sale. Your progress is backed up every night. We never wipe honest players. Verified accounts only on the boards.' }
	]
};

/** the build stamp (`$app/env` version: Date.now() at build time) as a time, or null when it is not one */
const isTime = (t: number) => Number.isFinite(t) && t > 1_600_000_000_000 && t < 4_000_000_000_000;
/** set at build time by vite.config.ts (deploys name the version after the commit, so the time comes from here) */
const BUILT_AT = Number(import.meta.env.VITE_JAPA_BUILT_AT ?? '');
export function buildTime(version: string): number | null {
	const t = Number(version);
	if (isTime(t)) return t;
	return isTime(BUILT_AT) ? BUILT_AT : null;
}

/** "12 Oct 2026, 18:40" in Lagos time (the game's home clock), or the raw version when it is not a time */
export function updatedLabel(version: string): string {
	const t = buildTime(version);
	if (t === null) return version;
	return new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
}
