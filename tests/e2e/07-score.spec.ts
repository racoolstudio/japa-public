import { test, expect, type Page, type Request } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'node:path';
import { ROOT, PASSWORD, uniqueHandle } from './helpers.ts';
import {
	jpi, route, chips, band, points, parseVs, caption, questions, cleanAnswers, refOk, COUNTRIES, ORDER, BANDS, MAX_PTS, NOTHING_SUB,
	SAVINGS_PTS, ENGLISH_PTS, WORK_PTS, AGE_PTS, type Answers, type Country, type English, type Work, type Age, type Tie, type Savings
} from '../../src/lib/score/jpi.ts';

/**
 * The Japa Score Calculator at /score (BLUEPRINT-GAPS §6) and its share metrics (§13).
 * The first block is pure: jpi.ts is imported directly, so the rules are checked without a browser.
 */

const A = (savings: Savings, english: English, work: Work, ties: Tie[], age: Age): Answers => ({ savings, english, work, ties, age });

// ---------------------------------------------------------------- the rules, table-driven

/** One row per route rule: answers where that rule is the first to match. */
const ROUTE_TABLE: { rule: number; why: string; a: Answers; key: string; dream: string }[] = [
	{ rule: 1, why: 'health and English ≥ 6.0', a: A(0, 'mid', 'health', [], '40'), key: 'ukCare', dream: 'uk' },
	{ rule: 1, why: 'health beats Express Entry', a: A(3, 'top', 'health', ['family'], '25'), key: 'ukCare', dream: 'uk' },
	{ rule: 2, why: 'tech, English 7.0+, age ≤ 34', a: A(0, 'high', 'tech', [], '30'), key: 'caEE', dream: 'ca' },
	{ rule: 2, why: 'finance, 8.5, 18–24', a: A(3, 'top', 'finance', ['land'], '18'), key: 'caEE', dream: 'ca' },
	{ rule: 3, why: 'finance, 30–34, savings bracket 3, English 6.0 (not 7.0)', a: A(2, 'mid', 'finance', [], '30'), key: 'deOpp', dream: 'uk' },
	{ rule: 3, why: 'health with no band, 35–39, savings bracket 4', a: A(3, 'none', 'health', [], '35'), key: 'deOpp', dream: 'uk' },
	{ rule: 3, why: 'tech, English 7.0+, 35–39 (too old for rule 2), savings bracket 3', a: A(2, 'high', 'tech', [], '35'), key: 'deOpp', dream: 'uk' },
	{ rule: 3, why: 'civil servant, 30–34, savings bracket 3', a: A(2, 'none', 'civil', [], '30'), key: 'deOpp', dream: 'uk' },
	{ rule: 4, why: 'tech with no band', a: A(0, 'none', 'tech', [], '18'), key: 'usH1b', dream: 'us' },
	{ rule: 4, why: 'tech, 7.0+, but 40+', a: A(3, 'high', 'tech', [], '40'), key: 'usH1b', dream: 'us' },
	{ rule: 4, why: 'tech, 35–39, small savings (no Germany)', a: A(1, 'mid', 'tech', [], '35'), key: 'usH1b', dream: 'us' },
	{ rule: 5, why: 'savings bracket 4 and English ≥ 6.0', a: A(3, 'mid', 'trader', [], '25'), key: 'caStudy', dream: 'ca' },
	{ rule: 5, why: 'student with Daddy money', a: A(3, 'top', 'student', ['family', 'land', 'job'], '18'), key: 'caStudy', dream: 'ca' },
	{ rule: 6, why: 'savings bracket 3 and English ≥ 6.0', a: A(2, 'mid', 'student', [], '18'), key: 'ukMasters', dream: 'uk' },
	{ rule: 6, why: 'finance, 6.0, 40+, savings bracket 3', a: A(2, 'mid', 'finance', [], '40'), key: 'ukMasters', dream: 'uk' },
	{ rule: 7, why: 'English ≥ 6.0 and age ≤ 29, small savings', a: A(1, 'mid', 'student', [], '25'), key: 'usF1', dream: 'us' },
	{ rule: 7, why: 'resting, 7.0, 18–24, no money', a: A(0, 'high', 'resting', [], '18'), key: 'usF1', dream: 'us' },
	{ rule: 8, why: 'nothing matches', a: A(0, 'none', 'student', [], '18'), key: 'stay', dream: 'stay' },
	{ rule: 8, why: 'English ≥ 6.0 but 30+, small savings, trader', a: A(1, 'mid', 'trader', [], '30'), key: 'stay', dream: 'stay' },
	{ rule: 8, why: 'money but no band', a: A(3, 'low', 'trader', ['business'], '25'), key: 'stay', dream: 'stay' }
];

test.describe('JPI rules (pure)', () => {
	for (const row of ROUTE_TABLE) {
		test(`route rule ${row.rule}: ${row.why}`, () => {
			const r = route(row.a);
			expect(r.key).toBe(row.key);
			expect(r.dream).toBe(row.dream);
		});
	}

	test('every one of the 8 rules is covered by the table', () => {
		expect(new Set(ROUTE_TABLE.map((r) => r.rule)).size).toBe(8);
		expect(new Set(ROUTE_TABLE.map((r) => r.key))).toEqual(new Set(['ukCare', 'caEE', 'deOpp', 'usH1b', 'caStudy', 'ukMasters', 'usF1', 'stay']));
	});

	test('points match §6 and the maximum is exactly 97', () => {
		expect([...SAVINGS_PTS]).toEqual([0, 8, 18, 26]);
		expect(ENGLISH_PTS).toEqual({ none: 0, low: 4, mid: 12, high: 18, top: 22 });
		expect(WORK_PTS).toEqual({ student: 6, tech: 18, health: 20, finance: 16, trader: 10, civil: 10, resting: 2 });
		expect(AGE_PTS).toEqual({ '18': 12, '25': 14, '30': 10, '35': 6, '40': 2 });
		const best = A(3, 'top', 'health', ['family', 'land', 'business'], '25');
		expect(points(best)).toEqual({ savings: 26, english: 22, work: 20, ties: 15, age: 14 });
		expect(jpi(best)).toBe(97);
		expect(Object.values(MAX_PTS).reduce((x, y) => x + y, 0)).toBe(97);
		// a fourth tie does not count, and duplicates do not count twice
		expect(points(A(0, 'none', 'student', ['family', 'land', 'business', 'married', 'job'], '40')).ties).toBe(15);
		expect(points(A(0, 'none', 'student', ['family', 'family'], '40')).ties).toBe(5);
	});

	test('JPI is the plain sum inside 3–97', () => {
		expect(jpi(A(2, 'mid', 'health', ['family', 'land'], '25'))).toBe(18 + 12 + 20 + 10 + 14);
		// the worst answers sum to 4 (resting 2 + age 40+ 2), so the floor of 3 is a guard, not a reachable score
		expect(jpi(A(0, 'none', 'resting', [], '40'))).toBe(4);
		expect(jpi(A(0, 'none', 'student', [], '40'))).toBe(8);
	});

	test('bands', () => {
		const at = (n: number) => band(n).name;
		expect(at(3)).toBe('Village people are watching');
		expect(at(24)).toBe('Village people are watching');
		expect(at(25)).toBe('Visa Sunday candidate');
		expect(at(44)).toBe('Visa Sunday candidate');
		expect(at(45)).toBe('Embassy Thursday ready');
		expect(at(64)).toBe('Embassy Thursday ready');
		expect(at(65)).toBe('Heathrow is calling');
		expect(at(84)).toBe('Heathrow is calling');
		expect(at(85)).toBe('Uncle-in-Canada energy');
		expect(at(97)).toBe('Uncle-in-Canada energy');
		expect(BANDS.length).toBe(5);
	});

	test('determinism over every possible answer set, in every country', () => {
		const tieSets: Tie[][] = [[]];
		const all: Tie[] = ['family', 'land', 'business', 'married', 'job'];
		for (let m = 1; m < 32; m++) {
			const s = all.filter((_, i) => m & (1 << i));
			if (s.length <= 3) tieSets.push(s);
		}
		// plain checks in the loop (72,800 answer sets); one expect at the end keeps it fast
		let n = 0;
		const bad: string[] = [];
		const check = (ok: boolean, what: string, a: Answers, c: Country) => {
			if (!ok && bad.length < 20) bad.push(`${what}: ${c} ${JSON.stringify(a)}`);
		};
		const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
		for (const c of Object.keys(COUNTRIES) as Country[])
			for (const sv of [0, 1, 2, 3] as Savings[])
				for (const en of Object.keys(ENGLISH_PTS) as English[])
					for (const wk of Object.keys(WORK_PTS) as Work[])
						for (const ties of tieSets)
							for (const ag of Object.keys(AGE_PTS) as Age[]) {
								const a = A(sv, en, wk, ties, ag);
								const x = jpi(a);
								check(Number.isInteger(x) && x >= 3 && x <= 97, 'jpi in 3–97', a, c);
								// the same answers, rebuilt from scratch, give the same number, route and chips
								const b = JSON.parse(JSON.stringify(a)) as Answers;
								check(jpi(b) === x, 'jpi deterministic', a, c);
								check(same(route(b, c), route(a, c)), 'route deterministic', a, c);
								const ch = chips(a, c);
								check(same(chips(b, c), ch), 'chips deterministic', a, c);
								check(ch.strengths.length <= 2 && ch.wahala.text.length > 0, 'two strengths at most, one wahala', a, c);
								check(ch.strengths.every((s) => s.text.length > 0 && s.q !== ch.wahala.q), 'strength text, not the wahala', a, c);
								// the route only depends on the country for the home flag
								check(route(a, c).key === route(a, 'ng').key, 'route independent of country', a, c);
								n++;
							}
		expect(bad).toEqual([]);
		expect(n).toBe(4 * 4 * 5 * 7 * 26 * 5);
	});

	test('chips: two strengths and the wahala, from §6', () => {
		const nurse = chips(A(2, 'none', 'health', ['family', 'land'], '25'));
		expect(nurse.strengths.map((s) => s.text)).toEqual(['Nurse: the wards are waiting', 'Age 25–29: peak points']);
		expect(nurse.wahala.text).toBe('IELTS: never sat');
		const allMax = chips(A(3, 'top', 'health', ['family', 'land', 'job'], '25'));
		expect(allMax.wahala.text).toMatch(/none/);
	});

	test('?vs= parsing and the share caption', () => {
		expect(parseVs('62')).toBe(62);
		expect(parseVs('3')).toBe(3);
		expect(parseVs('97')).toBe(97);
		for (const bad of [null, '', '2', '98', '100', '6.2', '-5', 'abc', '62abc', ' 62']) expect(parseVs(bad)).toBeNull();
		const r = route(A(1, 'mid', 'student', [], '25'));
		expect(caption(41, r, 'https://japa.example')).toBe('I got 41 % on the Japa Probability Index. Recommended route: 🇺🇸 F-1 student (214(b) boss fight). Your turn 👉 https://japa.example/score?vs=41&r=s');
		// a route that ends in a full stop must not print "Emeka.. Your turn"
		const stay = route(A(0, 'none', 'resting', [], '40'));
		expect(stay.key).toBe('stay');
		const cap = caption(4, stay, 'https://japa.example');
		expect(cap).toContain('Do not use Agent Emeka. Your turn 👉');
		for (const c of Object.keys(COUNTRIES) as Country[]) for (const row of ROUTE_TABLE) expect(caption(50, route(row.a, c), 'https://x')).not.toMatch(/[.!?]\s*\./);
	});

	test('every answer on questions 2 to 5 carries a joke line', () => {
		for (const c of Object.keys(COUNTRIES) as Country[]) {
			const q = questions(c);
			for (const k of ORDER.slice(1)) for (const o of q[k].opts as { sub?: string }[]) expect(o.sub?.trim(), `${c} ${k}`).toBeTruthy();
		}
		expect(NOTHING_SUB).toMatch(/\S/);
	});

	test('?r= values: the same allowlist on the page and the server', () => {
		for (const ok of ['s', 'c-refused', 'c-turnedBack', 'c-landed', 'c-forbes', 'c-room']) expect(refOk(ok), ok).toBe(true);
		for (const bad of ['', 'x', 'c-', 'c-junk', 'c-score', 'S', 's ', 'c-refused2', null, 42]) expect(refOk(bad), String(bad)).toBe(false);
	});

	test('country brackets carry their own currency', () => {
		const sym: Record<Country, RegExp> = { ng: /₦/, gh: /₵/, ke: /KSh/, za: /R\d/ };
		for (const c of Object.keys(COUNTRIES) as Country[]) {
			const opts = questions(c).savings.opts;
			expect(opts).toHaveLength(4);
			for (const o of opts) expect(o.sub).toMatch(sym[c]);
		}
		expect(questions('gh').work.opts[0].label).toBe('Student / National Service');
		expect(route(A(0, 'none', 'student', [], '18'), 'ke').flag).toBe('🇰🇪');
	});

	test('restored answers are cleaned', () => {
		expect(cleanAnswers({ savings: 2, english: 'mid', work: 'tech', ties: ['family', 'hack', 'family'], age: '30' })).toEqual({ savings: 2, english: 'mid', work: 'tech', ties: ['family'], age: '30' });
		expect(cleanAnswers({ savings: 9, english: 'x', work: null, ties: 'family', age: 30 })).toEqual({});
		expect(cleanAnswers(null)).toEqual({});
	});

	test('no banned authority names in any string the quiz can show', () => {
		const BANNED = /Home Office|UKVI|IRCC|Department of State|USCIS|High Commission|VFS/i;
		const texts: string[] = [];
		for (const c of Object.keys(COUNTRIES) as Country[]) {
			const q = questions(c);
			for (const k of ORDER) for (const o of q[k].opts as { label: string; line: string; w?: string; sub?: string }[]) texts.push(q[k].title, o.label, o.line, o.w ?? '', o.sub ?? '');
			for (const row of ROUTE_TABLE) {
				const r = route(row.a, c);
				texts.push(r.name, r.why, caption(50, r, 'https://x'));
			}
		}
		for (const t of texts) expect(t).not.toMatch(BANNED);
	});
});

// ---------------------------------------------------------------- the page

/**
 * Opens the quiz and waits until the page is hydrated (`.score[data-ready]`). The answers are server-rendered
 * buttons: a tap that lands before hydration (the dev server compiles the route on its first visit) does nothing.
 */
async function quiz(page: Page, url = '/score', opts?: Parameters<Page['goto']>[1]) {
	await page.goto(url, opts);
	await expect(page.locator('.score[data-ready="true"]')).toBeAttached({ timeout: 30_000 });
}

/** Taps one answer per question; Q4 is "Nothing, sir" unless ties are given. */
async function answerAll(page: Page, picks: { savings: RegExp; english: RegExp; work: RegExp; ties?: RegExp[]; age: RegExp }) {
	const opt = (re: RegExp) => page.locator('button.opt').filter({ hasText: re });
	await opt(picks.savings).click();
	await expect(page.locator('#qt')).toHaveText('Your English band?');
	await opt(picks.english).click();
	await expect(page.locator('#qt')).toHaveText('Wetin you dey do?');
	await opt(picks.work).click();
	await expect(page.locator('#qt')).toHaveText('What ties you to home?');
	if (picks.ties?.length) {
		for (const t of picks.ties) await opt(t).click();
		await page.getByRole('button', { name: /That's all/ }).click();
	} else await opt(/^🤷\s*Nothing, sir/).click();
	await expect(page.locator('#qt')).toHaveText('How old are you?');
	await opt(picks.age).click();
	await expect(page.locator('.result')).toBeVisible();
}

test.describe('/score in the browser', () => {
	test('five taps reach a result, and it matches jpi.ts', async ({ page }) => {
		await quiz(page, '/score');
		await expect(page.getByRole('heading', { level: 1 })).toContainText("What's your");
		await expect(page.locator('.dots i')).toHaveCount(5);
		let taps = 0;
		const opt = (re: RegExp) => page.locator('button.opt').filter({ hasText: re });
		for (const re of [/Something dey/, /6\.0–6\.5/, /Nurse/, /Nothing, sir/, /25–29/]) {
			await opt(re).first().click();
			taps++;
		}
		const result = page.locator('.result');
		await expect(result).toBeVisible();
		expect(taps).toBe(5);
		const want = A(2, 'mid', 'health', [], '25');
		await expect(result).toHaveAttribute('data-jpi', String(jpi(want)));
		await expect(result).toHaveAttribute('data-route', route(want).key);
		await expect(result.locator('.band')).toHaveText(band(jpi(want)).name);
		await expect(result.locator('.num b')).toHaveText(String(jpi(want)), { timeout: 5000 }); // the count-up lands on the number
		await expect(result).toContainText('UK Health & Care worker');
		await expect(result.locator('.chips .good')).toHaveCount(2);
		await expect(result.locator('.chips .bad')).toHaveCount(1);
		for (const name of ['Share my score', 'Challenge a friend', 'Retake']) await expect(result.getByRole('button', { name })).toBeVisible();
		await expect(result.getByRole('link', { name: /Play it for real/ })).toHaveAttribute('href', `/signup?from=score&dream=uk&jpi=${jpi(want)}`);
		await expect(result.locator('.disclaimer')).toHaveText('For fun. Not immigration advice. Real rules change; check official sources or a licensed adviser.');
		// a screenshot of the result carries the way back in
		await expect(result.locator('.sheet .url')).toHaveText(`${new URL(page.url()).host}/score`);
	});

	test('/score is rendered per request with the site headers (not a prerendered file)', async ({ request }) => {
		const res = await request.get('/score');
		expect(res.status()).toBe(200);
		const h = res.headers();
		expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
		expect(h['x-frame-options']).toBe('DENY');
		expect(h['cache-control']).toMatch(/private/);
		expect(await res.text()).not.toContain('sveltekit-prerender');
	});

	test('an arrival from a shared link is counted once per tab, and junk refs are not sent', async ({ page }) => {
		const refs: string[] = [];
		page.on('request', (r) => {
			if (r.url().endsWith('/api/metric')) {
				const k = (JSON.parse(r.postData() ?? '{}') as { k?: string }).k ?? '';
				if (k.startsWith('ref:')) refs.push(k);
			}
		});
		await quiz(page, '/score?r=c-refused', { waitUntil: 'networkidle' });
		await expect.poll(() => refs.length).toBe(1);
		await page.reload({ waitUntil: 'networkidle' });
		await quiz(page, '/score?r=c-junk', { waitUntil: 'networkidle' });
		await page.waitForTimeout(400);
		expect(refs).toEqual(['ref:c-refused']);
	});

	test('Back goes one question back, and so does the phone back button', async ({ page }) => {
		await quiz(page, '/score');
		const opt = (re: RegExp) => page.locator('button.opt').filter({ hasText: re });
		await opt(/Small small/).click();
		await expect(page.locator('#qt')).toHaveText('Your English band?');
		await opt(/7\.0\+/).click();
		await expect(page.locator('#qt')).toHaveText('Wetin you dey do?');
		await page.getByRole('button', { name: '← Back' }).click();
		await expect(page.locator('#qt')).toHaveText('Your English band?');
		await expect(opt(/7\.0\+/)).toHaveAttribute('aria-pressed', 'true');
		await page.goBack();
		await expect(page.locator('#qt')).toHaveText('How much you get for account right now?');
		await expect(opt(/Small small/)).toHaveAttribute('aria-pressed', 'true');
	});

	test('every country chip shows its own currency', async ({ page }) => {
		await quiz(page, '/score');
		const want: Record<Country, string[]> = {
			ng: ['< ₦200k', '₦200k–₦2m', '₦2m–₦10m', '₦10m+'],
			gh: ['< ₵2k', '₵2k–20k', '₵20k–100k', '₵100k+'],
			ke: ['< KSh20k', 'KSh20k–200k', 'KSh200k–1m', 'KSh1m+'],
			za: ['< R3k', 'R3k–30k', 'R30k–150k', 'R150k+']
		};
		for (const c of ['gh', 'ke', 'za', 'ng'] as Country[]) {
			await page.getByRole('radio', { name: COUNTRIES[c].name }).click();
			await expect(page.getByRole('radio', { name: COUNTRIES[c].name })).toHaveAttribute('aria-checked', 'true');
			await expect(page.locator('button.opt .cur')).toHaveText(want[c]);
		}
		// the country sticks to the result: a Kenyan who stays gets the Kenyan flag
		await page.getByRole('radio', { name: 'Kenya' }).click();
		await answerAll(page, { savings: /Na God/, english: /Never sat/, work: /Student/, age: /18–24/ });
		await expect(page.locator('.result .rname')).toContainText('🇰🇪');
	});

	test('a challenge link shows the friend\'s number; a bad one shows nothing', async ({ page }) => {
		await quiz(page, '/score?vs=62');
		await expect(page.locator('.vs')).toHaveText('Your friend got 62 %. Beat it.');
		await answerAll(page, { savings: /Na God/, english: /Never sat/, work: /Student/, age: /18–24/ });
		await expect(page.locator('.vsr')).toContainText('Your friend wins by');
		await quiz(page, '/score?vs=999');
		await expect(page.locator('#qt')).toBeVisible();
		await expect(page.locator('.vs')).toHaveCount(0);
	});

	test('Share hands a 1080×1920 story and a 1080×1350 post to the share sheet; Challenge shares the vs link', async ({ page }) => {
		test.setTimeout(180_000); // dev mode compiles the card kit on the first tap
		// the stub reports to the test through an exposed function, so a dev-server reload cannot lose a share
		type Shared = { files: { name: string; type: string; w: number; h: number }[]; text?: string; url?: string; title?: string };
		const shared: Shared[] = [];
		await page.exposeFunction('__onShare', (d: Shared) => void shared.push(d));
		await page.addInitScript(() => {
			Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
			Object.defineProperty(navigator, 'share', {
				configurable: true,
				value: async (d: { files?: File[]; text?: string; url?: string; title?: string }) => {
					const files = await Promise.all(
						(d.files ?? []).map(async (f) => {
							const bmp = await createImageBitmap(f);
							return { name: f.name, type: f.type, w: bmp.width, h: bmp.height };
						})
					);
					await (window as unknown as { __onShare: (x: unknown) => Promise<void> }).__onShare({ files, text: d.text, url: d.url, title: d.title });
				}
			});
		});
		const reloads: string[] = [];
		page.on('load', () => reloads.push(page.url()));
		/** taps a button until one more share arrives (a dev-server reload mid-render drops the tap) */
		const tapUntilShared = async (name: string) => {
			const want = shared.length + 1;
			for (let attempt = 0; attempt < 3 && shared.length < want; attempt++) {
				await page.getByRole('button', { name }).click();
				await expect.poll(() => shared.length, { timeout: 45_000 }).toBe(want).catch(() => {});
			}
			expect(shared.length, `share after "${name}" (page loads: ${reloads.length})`).toBe(want);
		};
		await quiz(page, '/score');
		await answerAll(page, { savings: /Daddy/, english: /7\.0\+/, work: /Tech bro/, ties: [/Family/, /Married/], age: /25–29/ });
		const n = jpi(A(3, 'high', 'tech', ['family', 'married'], '25'));
		await page.locator('#card-name').fill('Tunde');
		await tapUntilShared('Share my score');
		await page.getByRole('radio', { name: 'Post 4:5' }).click();
		await tapUntilShared('Share my score');
		await tapUntilShared('Challenge a friend');
		expect(shared[0].files).toEqual([{ name: 'japa-score-Tunde.png', type: 'image/png', w: 1080, h: 1920 }]);
		expect(shared[1].files).toEqual([{ name: 'japa-score-Tunde.png', type: 'image/png', w: 1080, h: 1350 }]);
		expect(shared[0].text).toMatch(new RegExp(`^I got ${n} % on the Japa Probability Index\\. Recommended route: 🇨🇦 Canada Express Entry\\. Your turn 👉 http://[^/]+/score\\?vs=${n}&r=s$`));
		expect(shared[2].files).toEqual([]);
		expect(shared[2].url).toMatch(new RegExp(`/score\\?vs=${n}&r=s$`));
	});

	test('Play it for real opens signup with the dream preselected, and the signup remembers where it came from', async ({ page }) => {
		await quiz(page, '/score?r=s');
		await answerAll(page, { savings: /Something dey/, english: /6\.0–6\.5/, work: /Student/, age: /18–24/ });
		const n = jpi(A(2, 'mid', 'student', [], '18'));
		expect(route(A(2, 'mid', 'student', [], '18')).dream).toBe('uk');
		await page.getByRole('link', { name: /Play it for real/ }).click();
		await expect(page).toHaveURL(new RegExp(`/signup\\?from=score&dream=uk&jpi=${n}&via=s$`));
		await expect(page.locator('#dream')).toHaveValue('uk');
		await expect(page.locator('.from-score')).toContainText(`${n} %`);

		// a different dream from a hand-made link: Canada
		await page.goto(`/signup?from=score&dream=ca&jpi=71`);
		await expect(page.locator('#dream')).toHaveValue('ca');
		await page.goto(`/signup?from=score&dream=stay&jpi=12`);
		await expect(page.locator('#dream')).toHaveValue('stay');
		await page.goto(`/signup?dream=nonsense`);
		await expect(page.locator('#dream')).toHaveValue('uk');
		await expect(page.locator('.from-score')).toHaveCount(0);

		// a real signup through the quiz: users.source = 'score:s', dream kept
		const handle = uniqueHandle('sq');
		await page.goto(`/signup?from=score&dream=us&jpi=${n}&via=s`);
		await expect(page.locator('#dream')).toHaveValue('us');
		await page.fill('#handle', handle);
		await page.fill('#email', `${handle}@example.test`);
		await page.fill('#password', PASSWORD);
		await page.fill('#birthYear', '1990');
		await page.getByRole('button', { name: 'Be born' }).click();
		await page.waitForURL(/\/play\?welcome=1/, { timeout: 30_000 });
		const db = new Database(path.join(ROOT, 'data/japa.db'), { readonly: true });
		try {
			const u = db.prepare('select source from users where handle = ?').get(handle) as { source: string | null };
			expect(u.source).toBe('score:s');
			const p = db.prepare("select json_extract(state, '$.dream') as dream from players where handle = ?").get(handle) as { dream: string };
			expect(p.dream).toBe('us');
		} finally {
			db.close();
		}
	});

	test('no WebGL, no cookies, and no network after load except fonts and the anonymous counter', async ({ page, context }) => {
		await page.addInitScript(() => {
			const w = window as unknown as { __ctx: string[] };
			w.__ctx = [];
			const orig = HTMLCanvasElement.prototype.getContext;
			HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
				w.__ctx.push(type);
				return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
			} as typeof orig;
		});
		await context.clearCookies();
		await quiz(page, '/score', { waitUntil: 'networkidle' });
		const after: Request[] = [];
		page.on('request', (r) => after.push(r));
		await answerAll(page, { savings: /Small small/, english: /5\.5/, work: /Trader/, ties: [/Land/], age: /30–34/ });
		await page.waitForTimeout(800);
		await page.getByRole('button', { name: 'Retake' }).click();
		await expect(page.locator('#qt')).toHaveText('How much you get for account right now?');
		await page.waitForTimeout(300);

		const ctx = await page.evaluate(() => (window as unknown as { __ctx: string[] }).__ctx);
		expect(ctx.filter((t) => /webgl/i.test(t)), 'no WebGL context on /score').toEqual([]);
		const isFont = (u: string) => /fonts\.(googleapis|gstatic)\.com/.test(u);
		const other = after.filter((r) => !isFont(r.url()) && !r.url().endsWith('/api/metric'));
		expect(other.map((r) => `${r.method()} ${r.url()}`), 'requests after load').toEqual([]);
		const metric = after.filter((r) => r.url().endsWith('/api/metric'));
		expect(metric.length).toBeGreaterThanOrEqual(2); // score:start and score:done:ng
		for (const r of metric) {
			const h = await r.allHeaders();
			expect(h.cookie, 'the counter carries no cookie').toBeUndefined();
			expect(r.method()).toBe('POST');
			const k = (JSON.parse(r.postData() ?? '{}') as { k: string }).k;
			expect(k).toMatch(/^(score:start|score:done:ng)$/);
			expect(Object.keys(JSON.parse(r.postData() ?? '{}'))).toEqual(['k']);
		}
		expect(await context.cookies()).toEqual([]);
	});

	test('/api/metric takes allowlisted keys only and counts them per day', async ({ request }) => {
		const post = (data: unknown) => request.post('/api/metric', { data, headers: { 'content-type': 'application/json' } });
		const db = new Database(path.join(ROOT, 'data/japa.db'), { readonly: true });
		const count = (k: string) => (db.prepare('select coalesce(sum(n), 0) as n from metrics where key = ?').get(k) as { n: number }).n;
		try {
			const before = count('share:refused:story');
			for (const k of ['score:start', 'score:done:gh', 'share:refused:story', 'share:score:post', 'share:score:link', 'ref:s', 'ref:c-refused', 'ref:c-turnedBack']) expect((await post({ k })).status(), k).toBe(204);
			expect(count('share:refused:story')).toBe(before + 1);
			// score:signup and prop:* are server events (the signup action, the engine): the browser cannot forge them (AUTHZ-7)
			for (const k of ['score:signup', 'prop:buy', 'score:done', 'score:done:us', 'share:refused', 'share:hack:story', 'ref:c-nope', 'ref:x', 'user:42', 'share:score:story:extra', '', 42]) expect((await post({ k })).status(), String(k)).toBe(400);
			expect((await post({ k: 'score:start', handle: 'someone' })).status()).toBe(204); // extra fields are ignored, never stored
			expect((await request.post('/api/metric', { data: 'not json', headers: { 'content-type': 'application/json' } })).status()).toBe(400);
			expect((await request.get('/api/metric')).status()).toBe(405);
			const cols = (db.prepare('pragma table_info(metrics)').all() as { name: string }[]).map((c) => c.name);
			expect(cols).toEqual(['day', 'key', 'n']);
		} finally {
			db.close();
		}
	});

	test('?r= arrivals are counted on the landing page and signup; /economy shows the week', async ({ page, request }) => {
		// plain GETs: the server load does the counting, and the landing page's WebGL city is not needed for that
		const db = new Database(path.join(ROOT, 'data/japa.db'), { readonly: true });
		const count = (k: string) => (db.prepare('select coalesce(sum(n), 0) as n from metrics where key = ?').get(k) as { n: number }).n;
		try {
			const before = count('ref:c-landed');
			expect((await request.get('/?r=c-landed')).status()).toBe(200);
			expect((await request.get('/signup?r=c-landed')).status()).toBe(200);
			expect(count('ref:c-landed')).toBe(before + 2);
			const junk = count('ref:c-junk');
			await request.get('/?r=c-junk');
			expect(count('ref:c-junk')).toBe(junk);
		} finally {
			db.close();
		}
		await page.goto('/economy');
		const card = page.locator('#shares');
		await expect(card.getByRole('heading', { name: 'Shares this week' })).toBeVisible();
		await expect(card).toContainText(/\d[\d,]* cards and links shared/);
		await expect(card).toContainText(/visits came in from a shared link/);
		await expect(card).toContainText(/Japa score quiz: \d[\d,]* started, \d[\d,]* finished/);
	});

	test('link previews: /score, / and /u/[handle] carry large OG images', async ({ request }) => {
		const meta = (html: string, attr: string, key: string) => html.match(new RegExp(`<meta[^>]*${attr}="${key}"[^>]*content="([^"]*)"`))?.[1] ?? null;
		const db = new Database(path.join(ROOT, 'data/japa.db'), { readonly: true });
		const someone = (db.prepare('select handle from players order by id desc limit 1').get() as { handle: string } | undefined)?.handle;
		db.close();
		const pages: [string, string][] = [['/score', '/og-score.png'], ['/', '/og-japa.png']];
		if (someone) pages.push([`/u/${someone}`, '/og-japa.png']);
		for (const [url, img] of pages) {
			const html = await (await request.get(url)).text();
			expect(meta(html, 'property', 'og:image'), url).toMatch(new RegExp(`^https?://[^/]+${img.replace('.', '\\.')}$`));
			expect(meta(html, 'name', 'twitter:card'), url).toBe('summary_large_image');
			expect(meta(html, 'property', 'og:title'), url).toMatch(/\S/);
			expect(meta(html, 'property', 'og:description'), url).toMatch(/\S/);
			expect(meta(html, 'property', 'og:image:width'), url).toBe('1200');
		}
		for (const img of ['/og-score.png', '/og-japa.png']) {
			const res = await request.get(img);
			expect(res.status()).toBe(200);
			expect(res.headers()['content-type']).toBe('image/png');
			const buf = await res.body();
			expect([buf.readUInt32BE(16), buf.readUInt32BE(20)]).toEqual([1200, 630]); // IHDR width, height
			expect(buf.length, 'under WhatsApp\'s 300 KB preview limit').toBeLessThan(300_000);
		}
		const landing = await (await request.get('/')).text();
		expect(landing).toMatch(/<a[^>]*href="\/score"[^>]*>[^<]*What's your Japa score\?/);
	});
});
