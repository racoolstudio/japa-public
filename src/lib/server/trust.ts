/**
 * Who may ask other players for money, take part in the Lagos election, or guess squad codes (security audit, Oct 2026).
 * The thresholds of this package live here, so the owner changes a number in one place. Money that LEAVES an account
 * (transfers, paying a money request, party spray: who, how much a day, and the non-transferable gifts) follows the one
 * rule set in #lib/game/moneyRules.ts (MONEY_RULES, enforced by players.ts giveProblem / assertCanGive); asking for money
 * uses the same account age from there.
 *
 * Election, cabinet and network rules are production rules, like the verified-only boards that already existed: dev skips
 * them, because nobody verifies there (TRUST_ENFORCED), and their ages are real days. The money-ask age follows
 * MONEY_RULES (÷ TIME_SCALE, in dev too). Volume rules (ask caps, the smallest spray, wrong squad codes) hold everywhere.
 */
import { createHmac } from 'node:crypto';
import { getRequestEvent } from '$app/server';
import { dev } from '$app/env';
import * as env from '$app/env/private';
import { lagosDate } from '#lib/game/money.ts';
import { MONEY_RULES } from '#lib/game/moneyRules.ts';
import { sqlite } from './db/index.ts';
import { clientNetwork } from './ratelimit.ts';

const DAY_MS = 86_400_000;
const timeScale = Math.max(1, Number(env.TIME_SCALE ?? 1) || 1);

/** production only (same switch as VERIFIED_ONLY in players.ts, read from $app/env here so this file needs no players.ts) */
export const TRUST_ENFORCED = !dev;

/** party spray (the rest of the money rules are MONEY_RULES) */
export const SPRAY = {
	/** the smallest top-up spray onto a running party, naira (the opening spray is PARTY.minSpray, ₦20,000) */
	minNaira: 1_000
} as const;

/** money requests and relationship requests between players */
export const ASKS = {
	/** new money requests one player may send in 24 h */
	moneyPerSenderPerDay: 10,
	/** money requests one player may receive in 24 h, from everyone together */
	moneyPerRecipientPerDay: 5,
	/** date / engage / marry requests one player may send in 24 h */
	relationPerSenderPerDay: 10,
	/** date / engage / marry requests one player may receive in 24 h */
	relationPerRecipientPerDay: 10,
	/** after a request is answered (or a proposal declined), the asker waits this long before asking the same person again */
	pairCooldownMs: DAY_MS,
	/** answered requests are deleted after this long (pending ones stay until answered) */
	keepAnsweredMs: 30 * DAY_MS
} as const;

/** the weekly Governor of Lagos election and the cabinet */
export const ELECTION = {
	/** voters, candidates and appointees: verified, and the account this many days old */
	minAccountDays: 7,
	/** shifts worked in this life before you can vote (a shift is 12 minutes: about two hours of real play) */
	minShiftsToVote: 10,
	/** shifts worked in this life before you can run (about four hours of real play) */
	minShiftsToRun: 20,
	/** counted votes per network (IPv4 address, or IPv6 /64) per week; more voters behind one network are refused */
	votesPerNetworkPerWeek: 5,
	/** counted votes per IPv6 /48 per week: one tunnel-broker account holds 65,536 /64s (an IPv4 address has no wider net here) */
	votesPerWideNetworkPerWeek: 15
} as const;

/** squad invite codes */
export const SQUAD = {
	/** wrong codes one account may try per hour (only failures count) */
	wrongCodesPerHour: 10,
	/** wrong codes one network may try per hour, all accounts together */
	wrongCodesPerHourPerNetwork: 30
} as const;

// ---------------------------------------------------------------- checks

const qUser = sqlite.prepare('SELECT verified, created_at AS createdAt FROM users WHERE id = ?');
/** the account's verified flag and age in ms (age 0 for an unknown user) */
export function account(userId: number, now = Date.now()): { verified: boolean; ageMs: number } {
	const r = qUser.get(userId) as { verified: number; createdAt: number } | undefined;
	return r ? { verified: r.verified === 1, ageMs: Math.max(0, now - r.createdAt) } : { verified: false, ageMs: 0 };
}
const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);

/**
 * Why this account may not ask another player for money yet, or null: a verified email (production) and the same account
 * age as sending money (MONEY_RULES.minAccountAgeMs ÷ TIME_SCALE). Asking reaches another player's profile and phone.
 */
export function askGateProblem(userId: number, now = Date.now()): string | null {
	const r = qUser.get(userId) as { verified: number; createdAt: number } | undefined;
	if (!r) return 'No player.';
	if (TRUST_ENFORCED && r.verified !== 1) return 'Verify your email first: only verified accounts can ask other players for money.';
	const ready = r.createdAt + MONEY_RULES.minAccountAgeMs / timeScale;
	if (now < ready) return `New accounts cannot ask other players for money yet. You can from ${lagosDate(ready)}, Lagos time.`;
	return null;
}

/** why this account may not vote or run yet; null when it may (always null in dev) */
export function electionProblem(userId: number, shiftsWorked: number, role: 'vote' | 'run', now = Date.now()): string | null {
	if (!TRUST_ENFORCED) return null;
	const a = account(userId, now);
	if (!a.verified) return role === 'run' ? 'Verify your email first. INEC wants to know who you are.' : 'Verify your email to vote. One person, one PVC.';
	if (a.ageMs < ELECTION.minAccountDays * DAY_MS) return `Your account must be ${days(ELECTION.minAccountDays)} old to ${role === 'run' ? 'run' : 'vote'}. INEC is still printing your PVC.`;
	const need = role === 'run' ? ELECTION.minShiftsToRun : ELECTION.minShiftsToVote;
	if ((shiftsWorked ?? 0) < need) return `Work ${need} shifts in this life before you ${role === 'run' ? 'run for office' : 'vote'} (${shiftsWorked ?? 0} so far). Lagos wants to know you live here.`;
	return null;
}

// ---------------------------------------------------------------- the client's network

/**
 * The network a request comes from: an IPv4 address as is, an IPv6 address by its /64 (one host holds a whole /64), with
 * every spelling of one network folded to one key (ratelimit.ts clientNetwork, the same rule as the login and signup
 * buckets). Null outside a request (scripts) or when the address is unknown: govVote refuses then (fails closed).
 */
export function clientNet(): string | null {
	let ip: string;
	try {
		ip = getRequestEvent().getClientAddress();
	} catch {
		return null;
	}
	return ip ? clientNetwork(ip) : null;
}
/** the network as a keyed hash, for storing next to a vote: the cap works, and the table holds no IP addresses */
export function netTag(net: string): string {
	return createHmac('sha256', `vote-net:${env.BET_SALT ?? ''}`).update(net).digest('base64url').slice(0, 22);
}
/** the wider network of an IPv6 /64 key ("2001:db8:7:5::/64" → "2001:db8:7::/48"); null for IPv4 */
export function wideNet(net: string): string | null {
	const m = /^([0-9a-f]+):([0-9a-f]+):([0-9a-f]+):[0-9a-f]+::\/64$/.exec(net);
	return m ? `${m[1]}:${m[2]}:${m[3]}::/48` : null;
}

// ---------------------------------------------------------------- free text from players

/**
 * Bidi controls and every invisible character: they reverse or hide text, so a post can show a fake link or a fake
 * "@handle" line, or slip a link past the filters. That is Unicode's format characters (Cf: bidi marks and isolates,
 * zero-width space and joiners, interlinear annotation, the tag characters) and its default-ignorable characters
 * (combining grapheme joiner U+034F, Khmer U+17B4/5, Hangul fillers, variation selectors). What emoji need stays: a
 * zero-width joiner between two emoji (👨‍👩‍👧), U+FE0F/U+FE0E after an emoji or keycap (❤️, 1️⃣), and the tag letters of a
 * flag sequence (🏴󠁧󠁢󠁳󠁣󠁴󠁿 Scotland).
 */
const SWEEP = /(\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F})|([\p{Extended_Pictographic}\p{Emoji_Modifier}#*0-9][\uFE0E\uFE0F])|(\u200D)|[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const STRAY_ZWJ = /(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D|\u200D(?!\p{Extended_Pictographic})/gu;
export function cleanText(s: string): string {
	return String(s ?? '')
		.replace(SWEEP, (_m, flag?: string, vs?: string, zwj?: string) => flag ?? vs ?? zwj ?? '')
		.replace(STRAY_ZWJ, '');
}
