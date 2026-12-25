import { expect, test, type Page } from '@playwright/test';
import { settle } from './helpers';

/**
 * THE LOOK EDITOR ON THE KIT (KIT_REV 12, style A "premium cartoon"), at 412 x 915 with the kit forced on (?kit=on: the suite's
 * software WebGL would otherwise keep the characters on the procedural avatar, so no other spec draws a kit figure):
 * the editor loads kit rev 12 with its face map and height maps, draws a kit figure for every skin tone, both bodies and every
 * hairstyle (never the procedural fallback), the dev lineup says every Look option is covered inside the triangle budget, and a
 * handful of looks saved by older builds (an old hairstyle key, a missing field, a covering) still build and draw.
 */
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 412, height: 915 } });

/** noise the dev server adds that is not the kit's */
const NOISE = /service.?worker|favicon|manifest\.webmanifest|vite|hmr|websocket|Failed to load resource: the server responded with a status of 40[14]/i;

function watch(page: Page) {
	const errors: string[] = [];
	const kitReqs: string[] = [];
	page.on('console', (m) => {
		if (m.type() === 'error' && !NOISE.test(m.text())) errors.push(m.text().slice(0, 240));
	});
	page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 240)));
	page.on('request', (r) => {
		const u = r.url();
		if (u.includes('/models/characters/')) kitReqs.push(u.split('/models/characters/')[1]);
	});
	return { errors, kitReqs };
}

const stage = (p: Page) => p.locator('.stage[data-figure="kit"]').first();
const tab = (p: Page, label: string | RegExp) => p.getByRole('button', { name: label }).first().click();

async function openEditor(page: Page) {
	await page.addInitScript(() => {
		try {
			localStorage.setItem('japa:verify-closed', new Date().toLocaleDateString('en-CA'));
			localStorage.setItem('japa:coach-off', '1');
		} catch { /* no storage */ }
	});
	await page.goto('/signup?kit=on');
	await stage(page).waitFor({ timeout: 90_000 });
	await settle(page, 1200, 90_000);
}

/** the stage as a picture: a flat colour compresses to a few KB, a drawn figure does not */
async function look(page: Page) {
	await settle(page, 700, 60_000);
	return stage(page).screenshot();
}

test('the editor draws kit rev 12 with its face map and height maps, and no errors', async ({ page }) => {
	const { errors, kitReqs } = watch(page);
	await openEditor(page);
	// the manifest is asked for by revision, and the style layer's PNGs come with it
	expect(kitReqs.some((r) => /^manifest\.json\?v=12/.test(r)), `kit requests: ${kitReqs.join(', ')}`).toBe(true);
	expect(kitReqs.some((r) => /^face-m\.png/.test(r)), 'the man\'s face map').toBe(true);
	expect(kitReqs.some((r) => /^hair-.*\.png/.test(r)), 'a hair height map').toBe(true);
	const png = await look(page);
	expect(png.length, 'the figure is drawn, not a flat stage').toBeGreaterThan(9000);
	expect(errors, errors.join('\n')).toEqual([]);
});

test('every skin tone, both bodies and every hairstyle draw a kit figure, each different', async ({ page }) => {
	const { errors, kitReqs } = watch(page);
	await openEditor(page);
	const seen = new Set<string>();
	const note = async (what: string) => {
		const png = await look(page);
		expect(await stage(page).count(), `${what}: the stage fell back to the procedural avatar`).toBe(1);
		expect(png.length, `${what}: a drawn figure`).toBeGreaterThan(9000);
		seen.add(png.toString('base64').slice(2000, 2400) + png.length);
	};
	// seven skin tones (the Body tab)
	await tab(page, /Body/);
	for (let i = 1; i <= 7; i++) {
		await page.getByLabel(`Skin tone ${i}`).click();
		await note(`man, skin tone ${i}`);
	}
	expect(seen.size, 'seven tones give seven different pictures').toBe(7);
	// the man's hairstyles (the Hair tab), then the woman's, with the long weave and the gele that only she has
	const hairNames = async () => (await page.locator('button.btn.sm').allInnerTexts()).map((t) => t.trim());
	await tab(page, /Hair/);
	const men = ['Low cut', 'Fade', '360 waves', 'Afro', 'Curls', 'Locs', 'Box braids', 'Cornrows', 'Bun', 'Ponytail', 'Durag'];
	for (const h of men) {
		await page.getByRole('button', { name: h, exact: true }).click();
		await note(`man, ${h}`);
	}
	await tab(page, /Body/);
	await page.getByRole('button', { name: 'Woman' }).first().click();
	await settle(page, 700, 60_000);
	await tab(page, /Hair/);
	const women = ['Afro puff', 'Long weave', 'Gele', ...men];
	const names = await hairNames();
	for (const h of women) {
		if (!names.includes(h)) continue;
		await page.getByRole('button', { name: h, exact: true }).click();
		await note(`woman, ${h}`);
	}
	expect(names, 'the woman has Long weave and Gele').toEqual(expect.arrayContaining(['Long weave', 'Gele']));
	expect(kitReqs.some((r) => /^face-f\.png/.test(r)), 'the woman\'s face map').toBe(true);
	expect(errors, errors.join('\n')).toEqual([]);
});

test('the face, the clothes and the extras tabs keep drawing the kit (a hijab, glasses, a beard, a hat)', async ({ page }) => {
	const { errors } = watch(page);
	await openEditor(page);
	await tab(page, /Face/);
	for (const f of ['Almond', 'Sleepy', 'Round', 'Bold', 'Arched', 'Grin', 'Smirk']) {
		await page.getByRole('button', { name: f, exact: true }).first().click();
		await settle(page, 500, 60_000);
		expect(await stage(page).count(), f).toBe(1);
	}
	await tab(page, /Extras/);
	const extras = ['Round glasses', 'Square frames', 'Shades', 'Beanie', 'Face cap', 'Fila', 'Bucket hat'];
	let tried = 0;
	for (const e of extras) {
		const b = page.getByRole('button', { name: e }).first();
		if (!(await b.count())) continue;
		await b.click();
		await settle(page, 500, 60_000);
		expect(await stage(page).count(), e).toBe(1);
		tried++;
	}
	expect(tried, 'the extras tab offers glasses and hats').toBeGreaterThanOrEqual(3);
	await tab(page, /Body/);
	await page.getByRole('button', { name: 'Woman' }).first().click();
	await tab(page, /Extras/);
	for (const e of ['Hijab', 'Khimar']) {
		const b = page.getByRole('button', { name: e }).first();
		if (!(await b.count())) continue;
		await b.click();
		await settle(page, 700, 60_000);
		expect(await stage(page).count(), e).toBe(1);
		expect((await stage(page).screenshot()).length, e).toBeGreaterThan(9000);
	}
	expect(errors, errors.join('\n')).toEqual([]);
});

test('the dev lineup reports kit rev 12, every Look option covered, inside the triangle budget', async ({ page }) => {
	const { errors } = watch(page);
	await page.goto('/dev/characters');
	const info = page.getByText(/kit rev \d+ v\d+ ·/).first();
	await info.waitFor({ timeout: 150_000 });
	const text = (await info.innerText()).trim();
	expect(text, text).toMatch(/kit rev 12 /);
	expect(text, text).toMatch(/every Look option covered/);
	expect(text, 'no missing options').not.toMatch(/missing/);
	const tris = Number(/worst figure (\d+) tris/.exec(text)?.[1] ?? NaN);
	expect(tris, text).toBeLessThanOrEqual(9600);
	const mb = Number(/([\d.]+) MB/.exec(text)?.[1] ?? NaN);
	expect(mb, 'the kit as the page loads it stays under 4 MB').toBeLessThan(4);
	expect(errors, errors.join('\n')).toEqual([]);
});

test('looks saved by older builds still build and draw on the new kit', async ({ page }) => {
	const { errors } = watch(page);
	await page.goto('/manifest.webmanifest');
	// perf.ts (dev only) builds a list of looks with the game's own buildCharacter and returns a face picture of each
	const looks = [
		{ body: 'm', skin: 3, hair: 'classic', top: 'tee', bottom: 'jeans', shoes: 'sneakers' },
		{ body: 'f', skin: 0, hair: 'puff', top: 'buba', fabric: 'ankara', bottom: 'iro', shoes: 'slides', hat: 'gele' },
		{ body: 'm', skin: 6, hair: 'durag', beard: 'full', top: 'hoodie', bottom: 'joggers', shoes: 'sneakers', glasses: 'shades' },
		{ body: 'f', skin: 5, hair: 'braids', hat: 'hijab', hijabColor: '#0f5c46', top: 'gown', shoes: 'slides' },
		{ body: 'f', skin: 2, hair: 'afro', hat: 'khimar', hijabColor: '#15151a', glasses: 'round', top: 'senator', topColor: '#f3efe4', bottom: 'trousers', shoes: 'loafers' },
		{ body: 'm', skin: 1, hair: 'curls', hairColor: '#4a2b17', hat: 'beanie', top: 'hoodie', bottom: 'jeans', shoes: 'boots' },
		{ body: 'm', skin: 4 },
		{}
	];
	const urls = await page.evaluate(async (l) => {
		const m = await import('/src/routes/dev/characters/perf.ts');
		return await m.gallery(l, { size: 160, span: 0.5, style: 'soft' });
	}, looks);
	expect(urls.length).toBe(looks.length);
	for (const [i, u] of urls.entries()) expect(u.length, `saved look ${i} drew`).toBeGreaterThan(4000);
	expect(new Set(urls).size, 'different looks draw different faces').toBeGreaterThanOrEqual(6);
	expect(errors, errors.join('\n')).toEqual([]);
});
