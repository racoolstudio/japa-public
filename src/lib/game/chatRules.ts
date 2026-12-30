/**
 * Chat gating rules, pure (SIM-SPEC §5): who reads and posts which public room, from passport stamps. The server
 * (src/lib/server/chat.ts) enforces them on every read and post; scripts/sim-rules.ts checks the matrix; the client
 * may use them for display only. Imports the contract and types only.
 */
import { CHANNEL_ALIAS, CHANNELS, CHAT_LIMITS, CHAT_REFUSAL_COPY, PUBLIC_CHANNELS, type ChatRefusal, type PublicChannel } from '../sim/contract.ts';
import { isNgCity, type City } from './types.ts';

/** a public room's key, after the old-key alias ('global' → 'naija'); null for squads, DMs and nonsense */
export function publicChannel(c: string): PublicChannel | null {
	const k = Object.hasOwn(CHANNEL_ALIAS, c) ? CHANNEL_ALIAS[c] : c;
	return (PUBLIC_CHANNELS as readonly string[]).includes(k) ? (k as PublicChannel) : null;
}
/**
 * An id inside a channel name: a positive whole number with no leading zero. 'dm:01:2' is not another spelling of
 * 'dm:1:2' (a second spelling would be a second thread, with its own Requests and mute rows: security audit AUTHZ-4).
 */
const ID = '[1-9]\\d{0,11}';
const SQUAD_RE = new RegExp(`^squad:${ID}$`);
const DM_RE = new RegExp(`^dm:(${ID}):(${ID})$`);
/** 'public', 'squad' (squad:<id>), 'dm' (dm:<a>:<b> with a < b), or null for anything else */
export function channelKind(c: string): 'public' | 'squad' | 'dm' | null {
	if (publicChannel(c)) return 'public';
	if (SQUAD_RE.test(c)) return 'squad';
	if (dmIds(c)) return 'dm';
	return null;
}
/** the DM channel of two players: dm:<lower id>:<higher id> */
export const dmChannel = (a: number, b: number) => `dm:${Math.min(a, b)}:${Math.max(a, b)}`;
/** the two player ids of a DM channel (canonical spelling only: no leading zeros, lower id first), or null */
export function dmIds(c: string): [number, number] | null {
	const m = DM_RE.exec(c);
	if (!m) return null;
	const a = Number(m[1]);
	const b = Number(m[2]);
	return a < b ? [a, b] : null;
}

/** do these stamps open this room? naija: always; diaspora: any city abroad; the rest: their cities */
export function opens(stamps: readonly City[], channel: PublicChannel): boolean {
	const o = CHANNELS[channel].opens;
	if (o === 'all') return true;
	if (o === 'abroad') return stamps.some((c) => !isNgCity(c));
	return o.some((c) => stamps.includes(c));
}
/**
 * SIM-SPEC §5.2: read a public room with its stamp (naija always). Post: read rights, plus a verified email for the two
 * rooms open to strangers (naija, diaspora). `verified` is true in dev, where nobody verifies.
 */
export function channelAccess(stamps: readonly City[], channel: PublicChannel, verified: boolean): { read: boolean; post: ChatRefusal | null } {
	const read = opens(stamps, channel);
	if (!read) return { read, post: 'locked' };
	if (CHANNELS[channel].verified && !verified) return { read, post: 'verify' };
	return { read, post: null };
}

/** "Land in the UK to join 🇬🇧" */
export const unlockLine = (c: PublicChannel) => (CHANNELS[c].unlock ? `${CHANNELS[c].unlock} ${CHANNELS[c].emoji}` : '');
/** the refusal's copy with its blanks filled (contract CHAT_REFUSAL_COPY) */
export function refusalText(code: ChatRefusal, v: { unlock?: string; handle?: string; s?: number } = {}): string {
	return CHAT_REFUSAL_COPY[code]
		.replace('{unlock}', v.unlock || 'That room is not open to you.')
		.replace('{handle}', v.handle ?? 'them')
		.replace('{s}', String(Math.max(1, v.s ?? 1)));
}
/** a peek body: at most CHAT_LIMITS.peekChars characters, cut on a word, with "…" (so at most 61 in all) */
export function peekBody(body: string): string {
	const max = CHAT_LIMITS.peekChars;
	const b = body.replace(/\s+/g, ' ').trim();
	if (b.length <= max) return b;
	const cut = b.slice(0, max);
	const sp = cut.lastIndexOf(' ');
	return `${(sp >= max / 2 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}
/**
 * "Last seen" as other players get it (profile card), coarse (security audit AUTHZ-8). Within the last hour: rounded up
 * to the quarter hour (a player active in the current quarter hour shows "active now"), never later than now. Older:
 * rounded down to the hour, and after a day down to the day (UTC), so it never looks fresher than it is. The grid is
 * fixed and each switch depends only on the coarser value, so watching someone's card tells no more than the bucket.
 * Change the steps here: [quarter, hour, day].
 */
export const LAST_SEEN_STEPS_MS = [15 * 60_000, 60 * 60_000, 24 * 60 * 60_000] as const;
export function coarseLastSeen(at: number, now = Date.now()): number {
	const [quarter, hour, day] = LAST_SEEN_STEPS_MS;
	const q = Math.ceil(at / quarter) * quarter;
	if (now - q < hour) return Math.min(q, now);
	const h = Math.floor(at / hour) * hour;
	if (now - h < day) return h;
	return Math.floor(at / day) * day;
}

/** stamps from the players.stamps column ('lagos,london') */
export function parseStamps(s: string | null | undefined): City[] {
	const ok: readonly string[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
	return (s ?? '').split(',').filter((c): c is City => ok.includes(c));
}
