import { and, eq, gt, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { BILLBOARD_SLOTS } from '#lib/game/config.ts';
import type { City } from '#lib/game/types.ts';

export type Billboard = { id: number; slot: string; advertiser: string; headline: string; imageUrl: string | null; linkUrl: string };

/** Picks the live board for each slot in a city. Loading is not seeing: views are counted by recordView when a board is on screen. */
export function getBillboards(city: City): Record<string, Billboard | null> {
	const slots = Object.entries(BILLBOARD_SLOTS).filter(([, s]) => s.city === city).map(([k]) => k);
	const out: Record<string, Billboard | null> = {};
	for (const slot of slots) {
		const row = db
			.select({ id: schema.billboards.id, slot: schema.billboards.slot, advertiser: schema.billboards.advertiser, headline: schema.billboards.headline, imageUrl: schema.billboards.imageUrl, linkUrl: schema.billboards.linkUrl })
			.from(schema.billboards)
			.where(and(eq(schema.billboards.slot, slot), gt(schema.billboards.activeUntil, Date.now())))
			.orderBy(sql`random()`)
			.get();
		out[slot] = row ?? null;
	}
	return out;
}

// One view per viewer per board per hour, one tap per viewer per board per day. Advertisers pay for people, not refreshes.
const VIEW_TTL = 3_600_000;
const CLICK_TTL = 86_400_000;
const seen = new Map<string, number>();
function firstSighting(key: string, ttl: number) {
	const now = Date.now();
	const until = seen.get(key);
	if (until && until > now) return false;
	seen.set(key, now + ttl);
	if (seen.size > 100_000) {
		for (const [k, t] of seen) if (t <= now) seen.delete(k);
		if (seen.size > 200_000) seen.clear();
	}
	return true;
}

/** `viewer` is "u:<user id>" or "ip:<address>". Returns true when the view counted. */
export function recordView(id: number, viewer: string) {
	if (!Number.isSafeInteger(id) || id < 1) return false;
	if (!firstSighting(`v:${id}:${viewer}`, VIEW_TTL)) return false;
	const r = db.update(schema.billboards).set({ views: sql`${schema.billboards.views} + 1` }).where(and(eq(schema.billboards.id, id), gt(schema.billboards.activeUntil, Date.now()))).run();
	return r.changes > 0;
}

export function recordClick(id: number, viewer: string) {
	if (!firstSighting(`c:${id}:${viewer}`, CLICK_TTL)) return false;
	db.update(schema.billboards).set({ clicks: sql`${schema.billboards.clicks} + 1` }).where(eq(schema.billboards.id, id)).run();
	return true;
}

// ---------- headline checks: text on a board goes up citywide ----------
/** What fits on the 3D board once it word-wraps to three lines. Players and admins share it. */
export const HEADLINE_MAX = 60;
// whole words after folding l33t; kept short on purpose (Dickson and Scunthorpe stay welcome)
const BAD_WORDS = ['fuck', 'fucking', 'fucker', 'fucked', 'motherfucker', 'shit', 'shitty', 'bullshit', 'bitch', 'bitches', 'cunt', 'dick', 'dicks', 'cock', 'pussy', 'nigger', 'nigga', 'niggas', 'whore', 'slut', 'bastard', 'asshole', 'porn', 'rape', 'rapist', 'ashawo', 'olosho', 'oloshi'];
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

function words(text: string) {
	const folded = text.toLowerCase().replace(/[013457@$!]/g, (c) => LEET[c] ?? c);
	const tokens = folded.split(/[^a-z]+/).filter(Boolean);
	// "f u c k" and "f.u.c.k" count too: glue runs of single letters back together
	const glued: string[] = [];
	let run = '';
	for (const t of tokens) {
		if (t.length === 1) run += t;
		else {
			if (run.length > 1) glued.push(run);
			run = '';
		}
	}
	if (run.length > 1) glued.push(run);
	return [...tokens, ...glued];
}

/**
 * Domain endings that read as a link wherever they follow a name and a dot: the ones scam links use, and none that is
 * also an ordinary word someone types after a full stop with no space ("I go come.today"). Strict text (boards, notes,
 * squad names, manifestos) refuses any name.ending at all (ANY_DOMAIN).
 */
const LINK_TLDS = 'com|ng|net|org|io|co|xyz|link|me|ly|app|biz|info|shop|online|top|ru|cn|tk|ml|ga|cf|gq|pw|cc|ws|su|icu|buzz|site|store|club|vip|click|bid|loan|loans|website|tech|uk|de|fr|nl|za|gh|eu|tv|gg|ai|lol|zip|mov|example|invalid|edu|gov|xxx|casino|crypto|finance|services|agency|digital|email|cloud|host|blog|ltd|inc|wang|cyou|sbs|cfd|bond|monster|quest|mobi|asia|africa|ink|dating';
const LINK = new RegExp(`https?:|www\\.|\\b[a-z0-9-]+\\.(${LINK_TLDS})\\b`, 'i');
/** any name.domain, for strict text: two or more characters, a dot, then two or more letters */
const ANY_DOMAIN = /\b[a-z0-9][a-z0-9-]+\.[a-z]{2,24}\b/i;
/**
 * The text a filter reads: compatibility forms folded (fullwidth letters and digits, ｈｔｔｐ), the ideographic full stops
 * and "[.]" / "(.)" / "{.}" / " dot " read as a dot, invisible characters dropped, so "evil[.]com", "evil。com" and
 * "h\u034Fttps://" read as links.
 */
export function skeleton(text: string): string {
	return String(text ?? '')
		.normalize('NFKC')
		.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
		.replace(/[。｡︒]/g, '.')
		.replace(/\s*[[({<]\s*\.\s*[\])}>]\s*/g, '.')
		.replace(new RegExp(`\\s*[[({]?\\s*\\bdot\\b\\s*[\\])}]?\\s*(?=(${LINK_TLDS})\\b)`, 'gi'), '.');
}

/**
 * A link or a phone number in free text: what scammers put in front of players. Shared by boards, gist, radio, notes.
 * `phones: 'any'` (boards, notes) refuses any run of 10+ digits and any name.domain; `'dialled'` (gist, radio, where
 * people type scores and amounts) only a number someone would dial: one that starts with + or 0 (0803 123 4567,
 * +234 803 123 4567, (0803) 123 4567, 0803/123/4567), and a link only with a known domain ending.
 */
export function contactBait(text: string, phones: 'any' | 'dialled' = 'any'): 'link' | 'phone' | null {
	const t = skeleton(text);
	if (LINK.test(t) || (phones === 'any' && ANY_DOMAIN.test(t))) return 'link';
	// brackets and slashes are separators too: "(0803) 123 4567", "0803/123/4567"
	const digits = t.replace(/[()]/g, ' ').replace(/\//g, '-');
	const phone = phones === 'any' ? /(?:\+?\d[\s.-]{0,2}){10,}/ : /(?:\+[\s.-]{0,2}|(?<!\d)0)\d(?:[\s.-]{0,2}\d){8,}/;
	if (phone.test(digits)) return 'phone';
	return null;
}
/** a word from the short list, after folding l33t and glued letters */
export function hasBadWord(text: string): boolean {
	return words(text).some((w) => BAD_WORDS.includes(w));
}

/** Returns why a headline cannot go up, or null when it can. */
export function headlineProblem(text: string): string | null {
	const t = text.trim();
	if (t.length < 3) return 'Write a headline. Something catchy, like "Buy my bole".';
	if (t.length > HEADLINE_MAX) return `Headline: ${HEADLINE_MAX} characters max. The board is not that big.`;
	const bait = contactBait(t);
	if (bait === 'link') return 'No links on the board. Your profile is the link.';
	if (bait === 'phone') return 'No phone numbers on the board. People will call. Scammers too.';
	if (hasBadWord(t)) return 'Mouth! Clean it up. Children read these boards.';
	return null;
}
