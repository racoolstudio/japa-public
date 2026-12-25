/**
 * The owner's game controls (/admin/controls), the parts that are plain functions: the limits, the Lagos clock the owner
 * types times in, and the checks on what an announcement may say. No database, no server import: the admin page, the
 * players' banner and src/lib/server/gameSwitches.ts all read the same rules from here.
 */

export const TONES = ['info', 'celebration', 'warning'] as const;
export type Tone = (typeof TONES)[number];

export const CONTROLS = {
	/** characters an announcement may say (counted as people count them: an emoji is one) */
	announceMax: 200,
	/** the optional line on the maintenance page */
	maintMessageMax: 200,
	/** longest a maintenance window may be asked to last; longer needs turning on again */
	maintMaxHours: 24 * 7,
	/** the pay multiplier of a timed event, both ends allowed */
	eventMinMult: 1.1,
	eventMaxMult: 2.0,
	/** an event's window: shortest and longest (hours) */
	eventMinHours: 1,
	eventMaxHours: 72,
	/** an event may start at most this long from now */
	eventAheadDays: 60,
	eventNameMax: 40,
	/** an announcement may be scheduled this far ahead, and run this long when it has an end */
	announceAheadDays: 90,
	announceSpanDays: 365
} as const;

/** what /signup and /signup/google say while the owner has new sign-ups paused (the pages add the log-in link) */
export const SIGNUPS_PAUSED = 'New sign-ups are paused. If you already have an account, log in as usual. Check back soon.';

export const TONE_LABEL: Record<Tone, string> = { info: 'Info (blue)', celebration: 'Celebration (green)', warning: 'Warning (amber)' };

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
/** Lagos is UTC+1 all year (no daylight saving) */
const LAGOS_MS = HOUR_MS;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n: number) => String(n).padStart(2, '0');

/** 'Fri 16 Oct 18:00' in Lagos time (the page says "Lagos time" next to it) */
export function lagosStamp(ms: number): string {
	const d = new Date(ms + LAGOS_MS);
	return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
/** the value of a datetime-local field showing this moment in Lagos time ('2026-10-16T18:00') */
export function lagosInput(ms: number): string {
	return new Date(ms + LAGOS_MS).toISOString().slice(0, 16);
}
/**
 * What a datetime-local field sends ('2026-10-16T18:00', seconds allowed) read as Lagos time, as a moment in ms. An empty
 * or unreadable value is null; a date that does not exist (31 Feb) is null too.
 */
export function lagosToMs(raw: string): number | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(raw.trim());
	if (!m) return null;
	const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
	if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || y < 2000 || y > 2100) return null;
	const t = Date.UTC(y, mo - 1, d, h, mi) - LAGOS_MS;
	const back = new Date(t + LAGOS_MS);
	return back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? t : null;
}

/** how long, in words ('45 min', '3 h', '2 days 4 h') */
export function spanWords(ms: number): string {
	const mins = Math.max(0, Math.round(ms / 60_000));
	if (mins < 60) return `${mins} min`;
	const h = Math.floor(mins / 60);
	if (h < 24) return mins % 60 ? `${h} h ${mins % 60} min` : `${h} h`;
	const days = Math.floor(h / 24);
	return h % 24 ? `${days} day${days === 1 ? '' : 's'} ${h % 24} h` : `${days} day${days === 1 ? '' : 's'}`;
}

/** 2 -> '×2', 1.5 -> '×1.5' */
export const fmtMult = (m: number): string => `×${Number(m.toFixed(2))}`;

/** plain text for a banner: control characters and runs of white space become one space; never HTML (the page escapes it) */
export function cleanText(raw: string): string {
	return raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
}
/** characters as a person counts them (an emoji is one, not two) */
export const textLength = (s: string): number => Array.from(s).length;

/**
 * The link on an announcement: a path on this site ('/play/board') or an https:// address, nothing else (no http, no
 * javascript:, no //host, no user:password@). Empty is fine (no link). Anything else is not ok.
 */
export function cleanLink(raw: string): { ok: true; link: string | null } | { ok: false } {
	const s = raw.trim();
	if (!s) return { ok: true, link: null };
	if (s.length > 300 || /[\u0000-\u001f\u007f-\u009f\s\\]/.test(s)) return { ok: false };
	if (s.startsWith('/')) return !s.startsWith('//') && s.length <= 200 ? { ok: true, link: s } : { ok: false };
	let u: URL;
	try {
		u = new URL(s);
	} catch {
		return { ok: false };
	}
	if (u.protocol !== 'https:' || u.username || u.password || !u.hostname || !u.hostname.includes('.')) return { ok: false };
	return { ok: true, link: u.href };
}
/** a link that is safe to put in an href (what cleanLink would let through) */
export const safeHref = (raw: string | null | undefined): string | null => {
	if (!raw) return null;
	const r = cleanLink(raw);
	return r.ok ? r.link : null;
};

/** the banner and the shift card read this: the announcement and the pay event that are live right now */
export interface PublicNotice {
	announcement: { id: number; text: string; link: string | null; tone: Tone } | null;
	event: { id: number; name: string; mult: number; endsAt: number } | null;
}
