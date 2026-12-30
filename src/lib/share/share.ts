/**
 * Getting a share card out of the browser (BLUEPRINT-GAPS §3.C): the system share sheet with the
 * picture attached, a "long-press to save" overlay inside Instagram / TikTok / Facebook's in-app
 * browsers (their share sheets drop files), or a plain download. Plus the caption and the card
 * URL. Light on purpose: the card kit itself (cards.ts) is only imported when Share is tapped.
 *
 * The one request is countShare(): an anonymous counter with the card's kind and format, sent
 * without cookies or a referrer. The picture, the handle and the caption never leave the page
 * except through the share sheet the player opens.
 */
import type { Currency, Letter, PlayerState } from '#lib/game/types.ts';
import type { Look } from '#lib/game/avatar.ts';
import type { BragData } from '#lib/game/brags.ts';

export type CardFormat = 'story' | 'post';
export type LetterKind = Letter['kind'];
export type CardKind = LetterKind | 'forbes' | 'score' | 'room' | 'fork' | 'sign' | 'brag';
/** story 9:16 (TikTok, Reels, Stories), post 4:5 (X, the IG feed) */
export const CARD_SIZE: Record<CardFormat, { w: number; h: number }> = { story: { w: 1080, h: 1920 }, post: { w: 1080, h: 1350 } };

/** who the card is about */
export interface CardMe {
	handle: string;
	/** drawn as the footer portrait; absent: an initial in a disc */
	look?: Partial<Look> | null;
	/** a ready portrait URL (blob: / data:), skips rendering one */
	portrait?: string;
	/** naira per unit today, for "(₦…)" when a letter has no stored naira figure */
	fx?: Partial<Record<Currency, number>>;
	/** shown in the footer URL; default location.host */
	host?: string;
	/** how long to wait for a portrait that is not drawn yet before printing an initial (default 2.5 s) */
	faceMs?: number;
}

/** the board's own row (§5 `forbes`) */
export interface ForbesData {
	rank: number;
	/** preformatted money strings */
	netWorth: string;
	sentHome: string;
	car: string;
	/** the car's nickname, printed on its own line in quotes ("Muscle") */
	nick?: string;
	city: string;
	flag: string;
	score?: number;
	/** "Houses: 3 (Lekki Phase 1, Yaba, Mushin)" (PROPERTY-SPEC §6) */
	houses?: string;
}

/** the /score result (§6) */
export interface ScoreData {
	jpi: number;
	band: string;
	/** "🇨🇦 Canada Express Entry" */
	route: string;
	/** chips such as "💪 Nurse: the wards are waiting" */
	strengths: string[] | string;
	wahala: string[] | string;
	/** "Name on your card", at most 16 characters, never sent anywhere */
	name?: string;
	/** 'ng' | 'gh' | 'ke' | 'za' */
	country?: string;
	/** a challenge: the friend's score from ?vs=, printed next to yours */
	vs?: number;
}

/**
 * "Japa or Landlord? SAME MONEY. CHOOSE." (PROPERTY-SPEC §4.5, not a letter): the plan at today's rate, the best listing in
 * your Nigerian city that costs no more, and the rest as a car. Naira minor. The shape of houses.ts ForkQuote.
 */
export interface ForkData {
	/** "a UK student visa" */
	visa: string;
	dest: 'uk' | 'ca' | 'us';
	/** your Nigerian city (the listing's) */
	city: 'lagos' | 'abuja' | 'ph';
	totalNaira: number;
	parts: { label: string; naira: number }[];
	listing: { name: string; total: number } | null;
	car: { name: string; price: number } | null;
	restNaira: number;
	/** the caption (letters.ts forkLine) */
	line: string;
}
/** THIS HOUSE IS NOT FOR SALE, stencilled on your own house (PROPERTY-SPEC §0.2 surprise 9, §5.2) */
export interface SignData {
	/** "Self-con, Yaba" */
	name: string;
	/** "Yaba" */
	area: string;
	city: 'lagos' | 'abuja' | 'ph';
	/** the caption (letters.ts signLine) */
	line: string;
}

export type ShareSource =
	| { type: 'letter'; letter: Letter; me: CardMe }
	| { type: 'forbes'; data: ForbesData; me: CardMe }
	| { type: 'score'; data: ScoreData; host?: string }
	| { type: 'fork'; data: ForkData; me: CardMe }
	| { type: 'sign'; data: SignData; me: CardMe }
	| { type: 'brag'; data: BragData; me: CardMe };

export const hostOf = (h?: string) => h || (typeof location !== 'undefined' ? location.host : 'japa.game');
/** the caption's link; ?r= feeds the referral counter (§13). The card itself prints a clean {host}/score */
export const cardUrl = (kind: CardKind, host?: string) => `${hostOf(host)}/score?r=${kind === 'score' ? 's' : `c-${kind}`}`;

export function kindOf(src: ShareSource): CardKind {
	return src.type === 'letter' ? src.letter.kind : src.type;
}

const FALLBACK: Record<LetterKind, string> = {
	granted: 'VISA GRANTED ✈️ Next stop: abroad.',
	refused: 'Visa refused. The officer has spoken. 🥲',
	scammed: 'I paid an agent. The agent vanished. 🥲',
	deported: 'Deported. The only thing I brought back is an accent. ✈️🇳🇬',
	turnedBack: 'Turned back at the airport. Same plane, same seat, same jollof. 🛬',
	landed: 'Landed. Day 1. 🧥',
	fx: 'My proof of funds lost money before lunch and I did nothing. 📉',
	quit: 'Quit notice on my door. The whole compound has read it. Twice. 📜',
	keys: 'Keys to my own house. Landlord, I greet you. 🔑',
	bayo: 'Uncle Bayo reported one number. The lawyer found another. 🧾'
};

/** the share text: the card's own line, then the link */
export function captionOf(src: ShareSource): string {
	if (src.type === 'score') {
		const d = src.data;
		return `I got ${Math.round(d.jpi)} % on the Japa Probability Index. Recommended route: ${d.route.trim().replace(/[.!?…]+$/, '')}. Your turn 👉 ${hostOf(src.host)}/score?vs=${Math.round(d.jpi)}&r=s`;
	}
	if (src.type === 'forbes') {
		const d = src.data;
		return `#${d.rank} on the Japa Rich List. Net worth ${d.netWorth}. Sent home ${d.sentHome}. Mummy, I have made it (in a game). 👑 ${cardUrl('forbes', src.me.host)}`;
	}
	if (src.type === 'brag') return `${src.data.emoji} ${src.data.title}. ${src.data.line.trim()} ${cardUrl('brag', src.me.host)}`;
	if (src.type === 'fork' || src.type === 'sign') return `${src.data.line.trim()} ${cardUrl(src.type, src.me.host)}`;
	const l = src.letter;
	return `${(l.line || FALLBACK[l.kind]).trim()} ${cardUrl(l.kind, src.me.host)}`;
}

const slug = (s: string) => s.replace(/^@/, '').replace(/[^a-z0-9_]+/gi, '').slice(0, 24) || 'me';
/** japa-{kind}-{handle}.png (.jpg when the picture had to be a JPEG) */
export function filenameOf(src: ShareSource, type = 'image/png'): string {
	const who = src.type === 'score' ? slug(src.data.name ?? '') : slug(src.me.handle);
	const kind = src.type === 'brag' ? src.data.id : kindOf(src);
	return `japa-${kind}-${who}.${type === 'image/jpeg' ? 'jpg' : 'png'}`;
}

export function titleOf(src: ShareSource): string {
	return src.type === 'score' ? 'My Japa Score' : src.type === 'forbes' ? 'Japa Rich List' : src.type === 'brag' ? src.data.title : src.type === 'fork' ? 'Japa or Landlord?' : src.type === 'sign' ? 'THIS HOUSE IS NOT FOR SALE' : 'Japa';
}

/** the footer person for a player */
export function cardMe(p: Pick<PlayerState, 'handle' | 'avatar'>, fx?: Partial<Record<Currency, number>>): CardMe {
	return { handle: p.handle, look: p.avatar, fx };
}

/** Instagram, Facebook, TikTok and friends: their webviews cannot share or download files */
export function isInAppBrowser(ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
	return /Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|Bytedance|BytedanceWebview|Snapchat|Line\//i.test(ua);
}

export type ShareOutcome = 'shared' | 'cancelled' | 'overlay' | 'downloaded' | 'blocked';

/**
 * Hands the picture over: the system share sheet when it takes files, the long-press overlay in an
 * in-app browser, else a download. 'cancelled' when the person closed the share sheet; 'blocked'
 * when the browser refused because the tap was too long ago (the caller can show a preview with
 * its own Share button, which then works first time).
 */
export async function shareOrSave(blob: Blob, o: { filename: string; text?: string; title?: string }): Promise<ShareOutcome> {
	if (isInAppBrowser()) {
		await showSaveOverlay(blob, o.text);
		return 'overlay';
	}
	const file = new File([blob], o.filename, { type: blob.type || 'image/png' });
	const nav = typeof navigator !== 'undefined' ? navigator : null;
	if (nav && typeof nav.share === 'function' && typeof nav.canShare === 'function') {
		let ok = false;
		try {
			ok = nav.canShare({ files: [file] });
		} catch {
			ok = false;
		}
		if (ok) {
			try {
				await nav.share({ files: [file], text: o.text, title: o.title });
				return 'shared';
			} catch (e) {
				const name = (e as { name?: string })?.name;
				if (name === 'AbortError') return 'cancelled';
				if (name === 'NotAllowedError') return 'blocked';
				// anything else (a share target that failed): fall back to saving the file
			}
		}
	}
	download(blob, o.filename);
	return 'downloaded';
}

/** `<a download>` with an object URL */
export function download(blob: Blob, filename: string) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	a.rel = 'noopener';
	a.style.display = 'none';
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** copies the caption; true when it worked */
export async function copyCaption(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		// older webviews: a hidden textarea and execCommand
		try {
			const ta = document.createElement('textarea');
			ta.value = text;
			ta.setAttribute('readonly', '');
			ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
			document.body.appendChild(ta);
			ta.select();
			const ok = document.execCommand('copy');
			ta.remove();
			return ok;
		} catch {
			return false;
		}
	}
}

function dataUrl(blob: Blob): Promise<string> {
	return new Promise((res, rej) => {
		const r = new FileReader();
		r.onload = () => res(String(r.result));
		r.onerror = () => rej(r.error);
		r.readAsDataURL(blob);
	});
}

/**
 * The in-app browser fallback: the picture full screen with "Long-press the picture to save it".
 * A data: URL, not a blob: one, because some webviews only offer "Save image" for data: and http:.
 * Plain DOM so it works on any page (the /score quiz included). Resolves when it closes.
 */
export async function showSaveOverlay(blob: Blob, caption?: string): Promise<void> {
	const src = await dataUrl(blob);
	return new Promise((resolve) => {
		const prevFocus = document.activeElement as HTMLElement | null;
		const ov = document.createElement('div');
		ov.className = 'japa-save-overlay';
		ov.setAttribute('role', 'dialog');
		ov.setAttribute('aria-modal', 'true');
		ov.setAttribute('aria-label', 'Save the picture');
		ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(8,12,20,.94);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;font-family:"Plus Jakarta Sans",system-ui,sans-serif;color:#fff;text-align:center';
		const img = document.createElement('img');
		img.src = src;
		img.alt = 'Your Japa card';
		// long-press must reach the image: no user-select/touch-callout blocking
		img.style.cssText = 'max-width:100%;max-height:calc(100dvh - 190px);border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,.5);-webkit-touch-callout:default;user-select:auto';
		const p = document.createElement('p');
		p.textContent = 'Long-press the picture to save it';
		p.style.cssText = 'margin:0;font-weight:800;font-size:1.05rem';
		const row = document.createElement('div');
		row.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;justify-content:center';
		const btn = (label: string, primary = false) => {
			const b = document.createElement('button');
			b.type = 'button';
			b.textContent = label;
			b.style.cssText = `min-height:44px;padding:10px 18px;border-radius:999px;border:1px solid ${primary ? 'transparent' : 'rgba(255,255,255,.3)'};background:${primary ? '#137d4b' : 'transparent'};color:#fff;font:inherit;font-weight:700;cursor:pointer`;
			return b;
		};
		const done = () => {
			window.removeEventListener('keydown', onKey, true);
			ov.remove();
			prevFocus?.focus?.({ preventScroll: true });
			resolve();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopImmediatePropagation();
				done();
			}
		};
		if (caption) {
			const copy = btn('Copy caption', true);
			copy.onclick = async () => {
				copy.textContent = (await copyCaption(caption)) ? 'Caption copied' : 'Could not copy';
			};
			row.appendChild(copy);
		}
		const close = btn('Close');
		close.onclick = done;
		row.appendChild(close);
		ov.append(img, p, row);
		document.body.appendChild(ov);
		window.addEventListener('keydown', onKey, true);
		close.focus({ preventScroll: true });
	});
}

/**
 * Counts one share for the K-factor (§13): POST /api/metric { k: 'share:{kind}:{format}' }. Only the
 * kind and the format leave the page: no handle, no cookie (credentials omitted), no referrer.
 */
export function countShare(kind: CardKind, format: CardFormat) {
	try {
		void fetch('/api/metric', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k: `share:${kind}:${format}` }), credentials: 'omit', keepalive: true, referrerPolicy: 'no-referrer', cache: 'no-store' }).catch(() => {});
	} catch {
		/* offline or blocked: sharing does not depend on it */
	}
}
/** the outcomes that put a picture in the player's hands */
export const handedOver = (o: ShareOutcome) => o === 'shared' || o === 'downloaded' || o === 'overlay';

/** renders a source with the card kit, loaded on first use */
export async function renderSource(src: ShareSource, format: CardFormat): Promise<Blob> {
	const kit = await import('./cards.ts');
	return kit.renderSource(src, format);
}

/** render + share in one go (the Moment's Share button) */
export async function shareSource(src: ShareSource, format: CardFormat = 'story', blob?: Blob): Promise<{ outcome: ShareOutcome; blob: Blob }> {
	const b = blob ?? (await renderSource(src, format));
	const outcome = await shareOrSave(b, { filename: filenameOf(src, b.type), text: captionOf(src), title: titleOf(src) });
	if (handedOver(outcome)) countShare(kindOf(src), format);
	return { outcome, blob: b };
}
