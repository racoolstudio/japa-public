/**
 * The Japa Probability Index behind /score (BLUEPRINT-GAPS §6). Pure: no imports, no engine, no DOM.
 * The page, the share card and tests/e2e/07-score.spec.ts all read it, so one answer set always
 * gives one number and one route. For fun only: these are game rules, not immigration rules.
 */

export type Country = 'ng' | 'gh' | 'ke' | 'za';
export type Dream = 'uk' | 'ca' | 'us' | 'stay';
export type Savings = 0 | 1 | 2 | 3;
export type English = 'none' | 'low' | 'mid' | 'high' | 'top';
export type Work = 'student' | 'tech' | 'health' | 'finance' | 'trader' | 'civil' | 'resting';
export type Tie = 'family' | 'land' | 'business' | 'married' | 'job';
export type Age = '18' | '25' | '30' | '35' | '40';
export interface Answers { savings: Savings; english: English; work: Work; ties: Tie[]; age: Age }
export type QKey = keyof Answers;

/** "Japa-ing from": only the currency brackets and a few words change. */
export const COUNTRIES: Record<Country, { flag: string; name: string; brackets: [string, string, string, string]; service: string; papers: string }> = {
	ng: { flag: '🇳🇬', name: 'Nigeria', brackets: ['< ₦200k', '₦200k–₦2m', '₦2m–₦10m', '₦10m+'], service: 'NYSC', papers: 'CAC papers' },
	gh: { flag: '🇬🇭', name: 'Ghana', brackets: ['< ₵2k', '₵2k–20k', '₵20k–100k', '₵100k+'], service: 'National Service', papers: 'RGD papers' },
	ke: { flag: '🇰🇪', name: 'Kenya', brackets: ['< KSh20k', 'KSh20k–200k', 'KSh200k–1m', 'KSh1m+'], service: 'attachment', papers: 'BRS papers' },
	za: { flag: '🇿🇦', name: 'South Africa', brackets: ['< R3k', 'R3k–30k', 'R30k–150k', 'R150k+'], service: 'gap year', papers: 'CIPC papers' }
};
export const isCountry = (c: unknown): c is Country => typeof c === 'string' && c in COUNTRIES;

export const SAVINGS_PTS = [0, 8, 18, 26] as const;
export const ENGLISH_PTS: Record<English, number> = { none: 0, low: 4, mid: 12, high: 18, top: 22 };
export const WORK_PTS: Record<Work, number> = { student: 6, tech: 18, health: 20, finance: 16, trader: 10, civil: 10, resting: 2 };
export const TIE_PTS = 5;
export const MAX_TIES = 3;
export const AGE_PTS: Record<Age, number> = { '18': 12, '25': 14, '30': 10, '35': 6, '40': 2 };
/** The best answer to each question: 26 + 22 + 20 + 15 + 14 = 97, the game's own odds cap. */
export const MAX_PTS: Record<QKey, number> = { savings: 26, english: 22, work: 20, ties: 15, age: 14 };

type Opt<K> = { k: K; e: string; label: string; sub?: string; line: string; w?: string };
/**
 * Every option, with the joke printed under it (`sub`; question 1 prints its currency bracket there)
 * and its chip line: 💪 when it is a strength, 😬 when it is the wahala.
 */
export function questions(c: Country) {
	const C = COUNTRIES[c];
	const savings: Opt<Savings>[] = [
		{ k: 0, e: '🙏', label: 'Na God I get', line: 'Account: na God I get' },
		{ k: 1, e: '💵', label: 'Small small', line: 'Account: small small. Proof of funds is not small' },
		{ k: 2, e: '💰', label: 'Something dey', line: 'Savings: something dey', w: 'Savings: something dey, but proof of funds wants more' },
		{ k: 3, e: '🤑', label: "Daddy's money / I have arrived", line: "Savings: Daddy's money has arrived" }
	];
	const english: Opt<English>[] = [
		{ k: 'none', e: '🤐', label: 'Never sat IELTS', sub: 'The exam fee is the first boss fight', line: 'IELTS: never sat' },
		{ k: 'low', e: '🗣️', label: '5.5 or below', sub: 'You speak fine. The examiner disagreed', line: 'IELTS 5.5: the officer reads slowly' },
		{ k: 'mid', e: '📝', label: '6.0–6.5', sub: 'Just enough, with zero to spare', line: 'IELTS 6.0: minimum met' },
		{ k: 'high', e: '🎓', label: '7.0+', sub: 'You said “whilst” in the speaking test', line: 'IELTS 7.0+: points dey' },
		{ k: 'top', e: '👑', label: '8.5, I dream in English', sub: 'You can pronounce Worcestershire', line: 'IELTS 8.5: you dream in English' }
	];
	const work: Opt<Work>[] = [
		{ k: 'student', e: '📚', label: `Student / ${C.service}`, sub: 'The allowance finishes by the 10th', line: 'Student: CV still loading' },
		{ k: 'tech', e: '💻', label: 'Tech bro (remote)', sub: 'Paid in dollars, powered by generator', line: 'Tech bro: the laptop is the passport' },
		{ k: 'health', e: '🩺', label: 'Nurse / health', sub: 'Recruiters slide into your DMs weekly', line: 'Nurse: the wards are waiting' },
		{ k: 'finance', e: '📊', label: 'Accountant / finance', sub: 'More spreadsheet tabs than browser tabs', line: 'Accountant: spreadsheets travel well' },
		{ k: 'trader', e: '🛍️', label: 'Trader / business owner', sub: 'You could sell sand in the desert', line: 'Trader: you can sell anything, even a visa story', w: 'Trader: the officer wants payslips, not POS receipts' },
		{ k: 'civil', e: '🏛️', label: 'Civil servant', sub: 'Salary: steady. Pension: a rumour', line: 'Civil servant: the officer loves a payslip', w: 'Civil servant: the salary will not impress the officer' },
		{ k: 'resting', e: '🛋️', label: 'Between jobs (resting)', sub: 'Full-time job: refreshing job boards', line: 'Job: between jobs (resting)' }
	];
	const ties: Opt<Tie>[] = [
		{ k: 'family', e: '👪', label: 'Family I support', sub: 'Black tax: monthly, no grace period', line: '' },
		{ k: 'land', e: '🏠', label: 'Land or house in my name', sub: 'The papers live in a nylon bag', line: '' },
		{ k: 'business', e: '🏪', label: `A business with ${C.papers}`, sub: 'Registered, stamped, finally useful', line: '' },
		{ k: 'married', e: '💍', label: 'Married', sub: 'Your wedding album is now evidence', line: '' },
		{ k: 'job', e: '💼', label: 'A permanent job', sub: 'HR approved your leave. Suspicious', line: '' }
	];
	const age: Opt<Age>[] = [
		{ k: '18', e: '🐣', label: '18–24', sub: 'Youth points: full. Account: also youthful', line: 'Age 18–24: time dey' },
		{ k: '25', e: '💪', label: '25–29', sub: 'Peak points, peak wedding questions', line: 'Age 25–29: peak points' },
		{ k: '30', e: '☕', label: '30–34', sub: 'Still the sweet spot. Your knees disagree', line: 'Age 30–34: still in the sweet spot', w: 'Age 30–34: the points clock is ticking' },
		{ k: '35', e: '👓', label: '35–39', sub: 'Experience: plenty. Points: sliding', line: 'Age 35–39: the points have started counting down' },
		{ k: '40', e: '🧓', label: '40+', sub: 'The officer calls you sir. The points do not', line: 'Age 40+: every birthday costs points' }
	];
	return {
		savings: { title: 'How much you get for account right now?', opts: savings.map((o, i) => ({ ...o, sub: C.brackets[i] })) },
		english: { title: 'Your English band?', opts: english },
		work: { title: 'Wetin you dey do?', opts: work },
		ties: { title: 'What ties you to home?', opts: ties },
		age: { title: 'How old are you?', opts: age }
	};
}
export const ORDER: QKey[] = ['savings', 'english', 'work', 'ties', 'age'];
export const NOTHING_SIR = 'Nothing, sir';
export const NOTHING_SUB = 'Free as a bird. The officer has questions';
const TIE_LINES = ['Ties to home: nothing, sir', 'Ties to home: just one. The officer wants more', 'Ties: two reasons to come back', 'Ties: the officer believes you will come back'];
const TIE_W2 = 'Ties: only two. The officer wants three';

const tieCount = (t: Tie[]) => Math.min(MAX_TIES, new Set(t.filter((x) => ['family', 'land', 'business', 'married', 'job'].includes(x))).size);

export function points(a: Answers): Record<QKey, number> {
	return { savings: SAVINGS_PTS[a.savings], english: ENGLISH_PTS[a.english], work: WORK_PTS[a.work], ties: tieCount(a.ties) * TIE_PTS, age: AGE_PTS[a.age] };
}

/** The Japa Probability Index: the sum, clamped to 3–97 like the game's visa odds. */
export function jpi(a: Answers): number {
	const p = points(a);
	return Math.max(3, Math.min(97, p.savings + p.english + p.work + p.ties + p.age));
}

export const BANDS = [
	{ min: 3, name: 'Village people are watching', color: '#c4262c' },
	{ min: 25, name: 'Visa Sunday candidate', color: '#e0701a' },
	{ min: 45, name: 'Embassy Thursday ready', color: '#c99a06' },
	{ min: 65, name: 'Heathrow is calling', color: '#3f9b45' },
	{ min: 85, name: 'Uncle-in-Canada energy', color: '#137d4b' }
] as const;
export function band(n: number) {
	let i = 0;
	while (i < BANDS.length - 1 && n >= BANDS[i + 1].min) i++;
	return BANDS[i];
}

export interface Route { key: string; flag: string; name: string; dream: Dream; why: string }
const R = (key: string, flag: string, name: string, dream: Dream, why: string): Route => ({ key, flag, name, dream, why });

/** The 8 rules of §6, in order; the first match wins. `flag` on the last one is the home flag. */
export function route(a: Answers, c: Country = 'ng'): Route {
	const eng6 = a.english !== 'none' && a.english !== 'low';
	const eng7 = a.english === 'high' || a.english === 'top';
	const age = Number(a.age);
	if (a.work === 'health' && eng6) return R('ukCare', '🇬🇧', 'UK Health & Care worker (Skilled Worker)', 'uk', 'A nurse with the band is the fastest japa there is. Night shifts are included free.');
	if ((a.work === 'tech' || a.work === 'finance') && eng7 && age <= 30) return R('caEE', '🇨🇦', 'Canada Express Entry', 'ca', 'Points for English, age and the CV. Then you wait for a draw like a fish in a pond.');
	if ((age === 30 || age === 35) && ['tech', 'finance', 'health', 'civil'].includes(a.work) && a.savings >= 2) return R('deOpp', '🇩🇪', 'German Opportunity Card (coming to Japa)', 'uk', 'Points for age, skills and savings. Not in the game yet, so practise in London.');
	if (a.work === 'tech') return R('usH1b', '🇺🇸', 'H-1B lottery (bring prayer)', 'us', 'A good job and a lottery ticket. Your employer’s lawyer says "next year" a lot.');
	if (a.savings === 3 && eng6) return R('caStudy', '🇨🇦', 'Canada Study permit', 'ca', 'The money is there. Pick a college, pay the deposit, pray at the embassy.');
	if (a.savings >= 2 && eng6) return R('ukMasters', '🇬🇧', 'UK Masters (Student visa)', 'uk', 'One year, one dissertation, a lot of £3 meal deals.');
	if (eng6 && age <= 25) return R('usF1', '🇺🇸', 'F-1 student (214(b) boss fight)', 'us', 'Young with the band. Now convince an officer you will come back.');
	return R('stay', COUNTRIES[c].flag, 'Stay and build (for now). Or Agent Emeka. Do not use Agent Emeka.', 'stay', 'Grow the account, sit the test, come back stronger. Agent Emeka is not a route.');
}

export interface Chip { q: QKey; text: string }
/**
 * Two strengths (the best answers worth at least half their question, best first) and one wahala
 * (the weakest answer; "none" only when even that one is worth three quarters).
 */
export function chips(a: Answers, c: Country = 'ng'): { strengths: Chip[]; wahala: Chip } {
	const qs = questions(c);
	const p = points(a);
	const text = (q: QKey, bad: boolean): string => {
		if (q === 'ties') {
			const t = tieCount(a.ties);
			return bad && t === 2 ? TIE_W2 : TIE_LINES[t];
		}
		const o = (qs[q].opts as { k: unknown; line: string; w?: string }[]).find((x) => x.k === a[q]);
		return (bad && o?.w) || o?.line || '';
	};
	// stable: equal shares keep question order
	const ranked = ORDER.map((q, i) => ({ q, i, f: p[q] / MAX_PTS[q] })).sort((x, y) => y.f - x.f || x.i - y.i);
	const low = ranked.filter((r) => r.f === ranked[ranked.length - 1].f)[0];
	const strengths = ranked.filter((r) => r.f >= 0.5 && r !== low).slice(0, 2).map((r) => ({ q: r.q, text: text(r.q, false) }));
	const wahala = { q: low.q, text: low.f >= 0.75 ? 'Wahala: none. The officer is suspicious' : text(low.q, true) };
	return { strengths, wahala };
}

const pickOne = <T>(v: unknown, ok: readonly T[]): T | undefined => (ok.includes(v as T) ? (v as T) : undefined);
/** Answers read back from sessionStorage (a reload, or a tab the phone killed while you were sharing). */
export function cleanAnswers(x: unknown): Partial<Answers> {
	const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
	const out: Partial<Answers> = {};
	const sv = pickOne(o.savings, [0, 1, 2, 3] as const);
	if (sv !== undefined) out.savings = sv;
	const en = pickOne(o.english, Object.keys(ENGLISH_PTS) as English[]);
	if (en) out.english = en;
	const wk = pickOne(o.work, Object.keys(WORK_PTS) as Work[]);
	if (wk) out.work = wk;
	if (Array.isArray(o.ties)) out.ties = [...new Set(o.ties.filter((t): t is Tie => ['family', 'land', 'business', 'married', 'job'].includes(t)))].slice(0, MAX_TIES);
	const ag = pickOne(o.age, Object.keys(AGE_PTS) as Age[]);
	if (ag) out.age = ag;
	return out;
}

/** `?vs=` from a challenge link: an integer JPI, or null. */
export function parseVs(s: string | null | undefined): number | null {
	if (!s || !/^\d{1,2}$/.test(s)) return null;
	const n = Number(s);
	return n >= 3 && n <= 97 ? n : null;
}

export const DISCLAIMER = 'For fun. Not immigration advice. Real rules change; check official sources or a licensed adviser.';

/** `?r=` on a shared link: `s` for this quiz, `c-{kind}` for a game card (the server's allowlist uses this too). */
export const CARD_REFS = ['granted', 'refused', 'scammed', 'deported', 'turnedBack', 'landed', 'fx', 'forbes', 'room', 'keys', 'quit', 'bayo', 'fork', 'sign'] as const;
export const refOk = (r: unknown): r is string => r === 's' || (typeof r === 'string' && r.startsWith('c-') && (CARD_REFS as readonly string[]).includes(r.slice(2)));

export function caption(n: number, r: Route, origin: string): string {
	// "…Do not use Agent Emeka." must not become "Emeka.. Your turn"
	return `I got ${n} % on the Japa Probability Index. Recommended route: ${r.flag} ${r.name.replace(/[\s.!?…]+$/, '')}. Your turn 👉 ${origin}/score?vs=${n}&r=s`;
}
