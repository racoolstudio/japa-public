import { expect, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PASSWORD = 'e2e-pass-1234';

/**
 * Waits until the page's main thread has gone `quiet` ms without a stall (a long task over 250 ms).
 * The suite draws WebGL with SwiftShader, which compiles every shader on the CPU in the one GPU process all
 * pages share: building the 3D city, the desk globe or the avatar holds the page for 4–6 s on an idle
 * machine and 12–15 s on a loaded one, as long as an action's own timeout. Settling first keeps that
 * timeout for the app's own answer. A poll that comes late counts as busy too, before the observer says so.
 */
export async function settle(page: Page, quiet = 1500, timeout = 60_000) {
	await page.waitForFunction(
		(q) => {
			type S = { last: number; prev: number };
			const w = window as unknown as { __settle?: S };
			const now = performance.now();
			let s = w.__settle;
			if (!s) {
				// quiet is counted from the first look, whatever ran before it
				const st: S = { last: now, prev: now };
				w.__settle = s = st;
				// a frame of the city's ambient life can pass 50 ms on SwiftShader; only stalls that could eat an action count
				new PerformanceObserver((l) => {
					for (const e of l.getEntries()) if (e.duration > 250) st.last = Math.max(st.last, e.startTime + e.duration);
				}).observe({ type: 'longtask', buffered: true });
				return false;
			}
			if (now - s.prev > 600) s.last = now;
			s.prev = now;
			return now - s.last > q;
		},
		quiet,
		{ timeout, polling: 100 }
	);
}

/** 3 to 16 letters, numbers or underscores, unique per run */
export function uniqueHandle(prefix = 'e2e') {
	const t = Date.now().toString(36).slice(-6);
	const r = Math.random().toString(36).slice(2, 5);
	return `${prefix}_${t}${r}`.slice(0, 16);
}

/**
 * Creates a fresh account. Signup is rate-limited per IP (burst 5, then one per 10 s),
 * so a "Slow down." error is retried after a pause.
 */
/**
 * A device that closed the verify banner today (src/lib/client/verify.ts CLOSED_KEY): every unverified account sees that
 * banner at the top of /play, and the specs that are not about it should not have its 60 px in their layout. 25-verify
 * does not call this: it is the one that looks at the banner.
 */
export async function noVerifyBanner(page: Page) {
	await page.context().addInitScript(() => {
		try {
			localStorage.setItem('japa:verify-closed', new Date().toLocaleDateString('en-CA'));
			// the first-day coach (Coach.svelte) would sit over the map in every spec that is not about it: 36-guide sets
			// 'japa:coach-off' to '0' first (its init script runs before this one), and then the coach shows
			if (localStorage.getItem('japa:coach-off') === null) localStorage.setItem('japa:coach-off', '1');
		} catch {
			/* no storage */
		}
	});
}

export async function signup(page: Page, handle: string, city: 'lagos' | 'abuja' | 'ph' = 'lagos') {
	await noVerifyBanner(page);
	for (let attempt = 0; attempt < 8; attempt++) {
		await page.goto('/signup');
		// the look editor's avatar compiles its shaders on its first draw (see settle)
		await page.locator('.stage:is([data-figure="avatar"], [data-figure="kit"])').first().waitFor({ timeout: 30_000 }).catch(() => {});
		await settle(page);
		await page.fill('#handle', handle);
		await page.fill('#email', `${handle}@example.test`);
		await page.fill('#password', PASSWORD);
		// Wave 0.3: the age question (18+); production requires it, and an account without it cannot use the casino or JapaBet
		const by = page.locator('#birthYear');
		if (await by.count()) await by.fill('1990');
		await page.selectOption('#city', city);
		const dream = page.locator('#dream');
		if (await dream.count()) await dream.selectOption('uk');
		await page.getByRole('button', { name: 'Be born' }).click();
		const deadline = Date.now() + 20_000;
		let outcome: 'ok' | 'error' | 'timeout' = 'timeout';
		while (Date.now() < deadline) {
			if (/\/play\?welcome=1/.test(page.url())) {
				outcome = 'ok';
				break;
			}
			if (await page.locator('.card.danger').isVisible().catch(() => false)) {
				outcome = 'error';
				break;
			}
			await page.waitForTimeout(200);
		}
		if (outcome === 'ok') return;
		if (outcome === 'timeout') {
			// no POST landed (the dev server hot-reloads the page when sources change); try again
			if (attempt < 2) continue;
			throw new Error(`signup failed for @${handle}: no redirect and no error within 20 s (url: ${page.url()})`);
		}
		const err = (await page.locator('.card.danger').innerText()).trim();
		if (/slow down/i.test(err)) {
			await page.waitForTimeout(12_000);
			continue;
		}
		if (/already living here/i.test(err)) return login(page, handle); // the earlier attempt did go through
		throw new Error(`signup failed for @${handle}: ${err}`);
	}
	throw new Error(`signup for @${handle} stayed rate-limited`);
}

export async function login(page: Page, handle: string) {
	await noVerifyBanner(page);
	await page.goto('/login');
	await page.fill('#who', handle);
	await page.fill('#password', PASSWORD);
	await page.getByRole('button', { name: 'Log in' }).click();
	await page.waitForURL(/\/play(\?|$)/, { timeout: 20_000 });
}

/**
 * Keeps a log, in the page, of every toast it shows from now on (window.__toasts). A toast lives 5 s, and a
 * SwiftShader stall (see settle) can outlast it: the desk's plan card mounts its globe the moment a plan is
 * chosen, and the "New plan" toast came and went inside that freeze. waitForToast reads the log too.
 * The log lives as long as the page; openSheet and the journey's desk() start it before their taps.
 */
export async function recordToasts(page: Page) {
	await page
		.evaluate(() => {
			const w = window as unknown as { __toasts?: string[] };
			if (w.__toasts) return;
			const log: string[] = (w.__toasts = []);
			new MutationObserver((ms) => {
				for (const m of ms)
					for (const n of m.addedNodes)
						if (n instanceof HTMLElement) for (const t of n.matches('.toast') ? [n] : n.querySelectorAll('.toast')) log.push((t.textContent ?? '').trim());
			}).observe(document.body, { childList: true, subtree: true });
		})
		.catch(() => {});
}

/** takes the first logged toast matching `re` out of the log (see recordToasts) */
async function takeLogged(page: Page, re: RegExp): Promise<string | null> {
	return page
		.evaluate(
			({ src, flags }) => {
				const log = (window as unknown as { __toasts?: string[] }).__toasts;
				const r = new RegExp(src, flags);
				const i = log ? log.findIndex((t) => r.test(t)) : -1;
				return i < 0 ? null : log!.splice(i, 1)[0];
			},
			{ src: re.source, flags: re.flags.replace('g', '') }
		)
		.catch(() => null);
}

/**
 * Waits for a toast whose text matches `re`, dismisses it (tap) and returns the text.
 * On timeout the error lists every toast seen meanwhile, which is usually the game's own
 * explanation of why the action did not happen.
 */
export async function waitForToast(page: Page, re: RegExp, timeout = 15_000): Promise<string> {
	const seen = new Set<string>();
	const deadline = Date.now() + timeout;
	await recordToasts(page);
	while (Date.now() < deadline) {
		const texts = await page.locator('.toast').allInnerTexts().catch(() => [] as string[]);
		for (const t of texts) seen.add(t.trim());
		const idx = texts.findIndex((t) => re.test(t));
		if (idx >= 0) {
			await tapToast(page, idx);
			await takeLogged(page, re);
			return texts[idx].trim();
		}
		// shown and gone while the page was stalled
		const logged = await takeLogged(page, re);
		if (logged) return logged;
		await page.waitForTimeout(150);
	}
	throw new Error(`No toast matching ${re} within ${timeout} ms. Toasts seen: ${JSON.stringify([...seen])}`);
}

export async function dismissToasts(page: Page) {
	const toasts = page.locator('.toast');
	const n = await toasts.count().catch(() => 0);
	for (let i = n - 1; i >= 0; i--) await tapToast(page, i);
}

/**
 * Taps a toast away, unless something modal covers it (a moment card: Keys, Visa granted…). A player cannot tap a toast
 * through the card's backdrop, and a forced click there lands on the backdrop and closes the card (gate, update 3).
 */
async function tapToast(page: Page, i: number) {
	const t = page.locator('.toast').nth(i);
	const open = await t
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
			return !!top && el.contains(top);
		})
		.catch(() => false);
	if (open) await t.click({ timeout: 1000, force: true }).catch(() => {});
}

export async function closeSheet(page: Page) {
	const dlg = page.getByRole('dialog');
	if (await dlg.isVisible().catch(() => false)) {
		// the sheet's own Close (or "Close the shop"), never a row whose name says "closed, opens 08:00" (Around here at night)
		// (not the walk hint's "Close the hint" ✕, which sits inside the same dialog)
		await dlg.getByRole('button', { name: /^Close\b(?! the hint)/ }).click();
		await expect(dlg).toBeHidden();
	}
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The place chip under the map: "<emoji> <name>", matched on the name alone. */
export function chip(page: Page, name: string): Locator {
	// the place chip, not its ☆ pin button beside it (aria-label 'Pin <name>' / 'Unpin <name>')
	return page.locator('.cityview .tabs').getByRole('button', { name: new RegExp(`^(?!(Un)?[Pp]in )\\S+\\s+${escapeRe(name)}$`) });
}

/** Taps a place chip and returns the open bottom sheet. Closes any sheet that is already open. */
export async function openSheet(page: Page, placeName: string): Promise<Locator> {
	// the 3D city is built (and its shaders compiled) after the page opens: let that finish before tapping (see settle)
	await page.locator('.cityview .scene.ready').waitFor({ timeout: 60_000 }).catch(() => {});
	await settle(page);
	await recordToasts(page);
	await dismissToasts(page);
	await closeSheet(page);
	const c = chip(page, placeName);
	await expect(c, `chip for "${placeName}" under the map`).toBeVisible({ timeout: 20_000 });
	await c.click();
	const dlg = page.getByRole('dialog');
	await expect(dlg).toBeVisible();
	return dlg;
}

/** A list row inside a sheet, found by its text. */
export function row(scope: Locator, text: string | RegExp): Locator {
	return scope.locator('.item').filter({ hasText: text }).first();
}

/** `pnpm dev:set <handle> key=value ...` patches the player straight in SQLite. Money in major units. */
export function devSet(handle: string, ...pairs: string[]) {
	const out = execFileSync('pnpm', ['dev:set', handle, ...pairs], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	if (!/updated/.test(out)) throw new Error(`dev:set failed: ${out}`);
}

/** A random Lagos/black-tax event blocks work. If one is pending, pick its last (cheapest) option. */
export async function clearPendingEvent(page: Page) {
	const card = page.locator('.ov.top .card.danger').filter({ hasText: /wahala|Message from home/ });
	if (await card.isVisible().catch(() => false)) {
		// on a phone the event is a folded pill (Fold.svelte): open it to reach the choices
		const head = card.locator('[data-fold-head][aria-expanded="false"]');
		if (await head.count()) await head.first().click();
		await card.getByRole('button').last().click();
		await page.waitForTimeout(500);
		await dismissToasts(page);
	}
}

export const hudCity = (page: Page) => page.locator('.hud .chip.accent').first();

/** One finding of the phone audit (SIM-SPEC §7.3). `what` names the element so a failure says where to look. */
export type AuditHit = { what: string; w: number; h: number; text?: string };
export type AuditResult = {
	/** document.scrollingElement.scrollWidth and innerWidth: overflow when scrollW > innerW */
	scrollW: number;
	innerW: number;
	/** visible controls under 44 × 44 (button, a.btn, input, select, textarea, summary; a checkbox or radio counts its label; a ::before/::after hit-area extender counts) */
	small: AuditHit[];
	/** visible text that runs more than 1 px out of its own box (cut or spilling; `h` = px over), unless the box scrolls on purpose or ellipsizes with a title */
	clipped: AuditHit[];
	/** visible text or controls that run past the screen edge without a scrolling row to hold them */
	cut: AuditHit[];
	/** bottom edge of the collapsed HUD pill ([data-hud-pill]) and the top safe area, px; null when there is no HUD */
	hud: { bottom: number; safeTop: number; open: boolean } | null;
};

/**
 * The phone audit of SIM-SPEC §7.3, run in the page as it is now: no horizontal page scroll, no control under
 * 44 × 44, no clipped text, the HUD pill's height. Hidden things (display none, visibility hidden, opacity 0,
 * inert, aria-hidden, .sr-only) are skipped, and so is anything marked `data-audit-skip` (the 3D canvases'
 * world-space labels, which move with the camera and are checked by their own specs).
 */
export async function mobileAudit(page: Page): Promise<AuditResult> {
	return page.evaluate(() => {
		const W = innerWidth;
		const name = (el: Element) => {
			const id = el.id ? `#${el.id}` : '';
			const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).filter((c) => !c.startsWith('svelte-')).slice(0, 3).join('.')}` : '';
			const data = [...el.attributes].filter((a) => a.name.startsWith('data-') && a.name !== 'data-sveltekit-preload-data').slice(0, 2).map((a) => `[${a.name}${a.value ? `=${a.value.slice(0, 20)}` : ''}]`).join('');
			const label = el.getAttribute('aria-label');
			return `${el.tagName.toLowerCase()}${id}${cls}${data}${label ? `[aria-label=${label.slice(0, 30)}]` : ''}`;
		};
		const skipped = (el: Element) => !!el.closest('[inert], [aria-hidden="true"], .sr-only, [data-audit-skip]');
		const shown = (el: Element) => {
			if (skipped(el)) return false;
			if (!(el as HTMLElement).checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) return false;
			const r = el.getBoundingClientRect();
			// 1 px boxes are the screen-reader-only pattern (.sr-only, Svelte's route announcer)
			return r.width > 1.5 && r.height > 1.5;
		};
		/** the tap zone: the box, grown by an absolutely placed ::before / ::after that sticks out of it (a hit-area extender) */
		const hitBox = (el: Element) => {
			const r = el.getBoundingClientRect();
			let [t, rr, b, l] = [r.top, r.right, r.bottom, r.left];
			for (const pe of ['::before', '::after']) {
				const ps = getComputedStyle(el, pe);
				if (ps.content === 'none' || ps.content === 'normal' || ps.position !== 'absolute' || ps.display === 'none') continue;
				const px = (v: string) => (v.endsWith('px') ? parseFloat(v) : 0);
				t = Math.min(t, r.top + px(ps.top));
				l = Math.min(l, r.left + px(ps.left));
				b = Math.max(b, r.bottom - px(ps.bottom));
				rr = Math.max(rr, r.right - px(ps.right));
			}
			return { width: rr - l, height: b - t };
		};
		const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
		const small: { what: string; w: number; h: number; text?: string }[] = [];
		for (const el of document.querySelectorAll('button, a.btn, input:not([type=hidden]), select, textarea, summary')) {
			let box: Element = el;
			const t = (el as HTMLInputElement).type;
			if (el.tagName === 'INPUT' && (t === 'checkbox' || t === 'radio')) box = el.closest('label') ?? (el.id ? document.querySelector(`label[for="${el.id}"]`) : null) ?? el;
			if (!shown(box)) continue;
			const r = hitBox(box);
			if (r.width < 43.5 || r.height < 43.5) small.push({ what: name(el), w: Math.round(r.width), h: Math.round(r.height), text: text(box) });
		}
		const clipped: { what: string; w: number; h: number; text?: string }[] = [];
		const cut: { what: string; w: number; h: number; text?: string }[] = [];
		const scrollsX = (el: Element | null): boolean => {
			for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
				const ox = getComputedStyle(e).overflowX;
				if (ox === 'auto' || ox === 'scroll') return true;
			}
			return false;
		};
		const ownText = (el: Element) => [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim());
		for (const el of document.body.querySelectorAll('*')) {
			if (el instanceof SVGElement || el.tagName === 'CANVAS' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
			const isCtl = el.matches('button, a.btn, input, select, textarea');
			if (!ownText(el) && !isCtl) continue;
			if (!shown(el)) continue;
			const cs = getComputedStyle(el);
			const r = el.getBoundingClientRect();
			// past the screen edge (a scrolling row may hold things off screen on purpose; position: fixed off-canvas drawers are hidden)
			if ((r.right > W + 1 || r.left < -1) && !scrollsX(el.parentElement)) cut.push({ what: name(el), w: Math.round(r.left), h: Math.round(r.right), text: text(el) });
			if (cs.display === 'inline' || (isCtl && el.tagName !== 'BUTTON' && !el.matches('a.btn'))) continue;
			// the element's own text against its padding box: text that runs out of it is cut (overflow hidden) or
			// spills over its neighbours (overflow visible). Decorations placed outside the box do not count.
			let right = -Infinity;
			let left = Infinity;
			for (const n of el.childNodes) {
				if (n.nodeType !== 3 || !(n.textContent ?? '').trim()) continue;
				const rg = document.createRange();
				rg.selectNodeContents(n);
				const tr = rg.getBoundingClientRect();
				right = Math.max(right, tr.right);
				left = Math.min(left, tr.left);
			}
			const bl = parseFloat(cs.borderLeftWidth) || 0;
			const br = parseFloat(cs.borderRightWidth) || 0;
			const over = Math.max(right - (r.right - br), r.left + bl - left);
			if (over > 1) {
				if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') continue;
				if (cs.textOverflow === 'ellipsis' && el.closest('[title]')) continue;
				clipped.push({ what: name(el), w: Math.round(r.width), h: Math.round(over), text: text(el) });
			}
		}
		const pill = document.querySelector('.hud [data-hud-pill]');
		const probe = document.createElement('div');
		probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);visibility:hidden';
		document.body.appendChild(probe);
		const safeTop = probe.getBoundingClientRect().height;
		probe.remove();
		const hud = pill && shown(pill) ? { bottom: Math.round(pill.getBoundingClientRect().bottom), safeTop, open: !!document.querySelector('.hud.open') } : null;
		return { scrollW: document.scrollingElement!.scrollWidth, innerW: W, small, clipped, cut, hud };
	});
}
