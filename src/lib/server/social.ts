import { and, desc, eq, gt, ne, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { normalizeLook, type Look } from '#lib/game/avatar.ts';
import { db, ensureColumn, schema, sqlite } from './db/index.ts';
import { GameError, type City, type LogLine, type PlayerState } from '#lib/game/types.ts';
import { BILLBOARD_SLOTS, CABINET_STIPEND, DAY, GOV, LAGOS_UTC_OFFSET_MS, POLICIES, PORTFOLIOS, SEA_PLOTS, WEEK_MS } from '#lib/game/config.ts';
import { withPlayer, transfer, looksFor, lagosWeek, isVerified, rowToState, VERIFIED_ONLY, assertCanGive, insertFeed } from './players.ts';
import { notifyUser } from './push.ts';
import { fromNaira, fmtMoney, fxRate, isMinor, requirePlace } from '#lib/game/engine.ts';
import { contactBait, hasBadWord, headlineProblem } from './billboards.ts';
import { PLACES } from '#lib/game/places.ts';
import { blockedEither, dmChannel, moveChatsToNewLife } from './chat.ts';
import { hasToken, spendToken } from './ratelimit.ts';
import { ASKS, ELECTION, SPRAY, SQUAD, TRUST_ENFORCED, account, askGateProblem, cleanText, clientNet, electionProblem, netTag, wideNet } from './trust.ts';
import { coarseLastSeen } from '#lib/game/chatRules.ts';
import { ledgerMark } from '#lib/game/ledger.ts';
import { fundsGift } from '#lib/game/funds.ts';

/** Weeks since epoch in Lagos time. Rolls over at Saturday 00:00 Lagos, like rent. One formula, in players.ts. */
export { lagosWeek };

// gov_votes.net, the keyed hash of the voter's network (the per-network vote cap): before any statement below is prepared
ensureColumn('gov_votes', 'net', 'TEXT');
// gov_votes.wide: the same for the wider network (an IPv6 /48, which one tunnel-broker account hands out free)
ensureColumn('gov_votes', 'wide', 'TEXT');
// requests from a player the target does not know (GROW-6): only those count toward the target's daily cap
ensureColumn('money_requests', 'stranger', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('relations', 'stranger', 'INTEGER NOT NULL DEFAULT 0');

// ---------- lookups and checks shared below ----------
/** config tables looked up by a key from a form: own keys only, never Object.prototype ('toString', '__proto__', 'constructor') */
const portfolioOf = (k: string) => (Object.hasOwn(PORTFOLIOS, k) ? PORTFOLIOS[k] : undefined);
const policyOf = (k: string) => (Object.hasOwn(POLICIES, k) ? POLICIES[k] : undefined);

/**
 * Why free text a player shows to others cannot go out: links and phone numbers always. `strict` (notes, squad names,
 * manifestos) also refuses any 10-digit run and swearing; gist and radio refuse only numbers someone would dial.
 */
function textProblem(t: string, strict: boolean): string | null {
	const bait = contactBait(t, strict ? 'any' : 'dialled');
	if (bait === 'link') return 'No links here. Scammers love links; your profile is the link.';
	if (bait === 'phone') return 'No phone numbers here. People will call. Scammers too.';
	if (strict && hasBadWord(t)) return 'Mouth! Clean it up.';
	return null;
}
/** one line of player text: bidi and invisible characters out, spaces collapsed, cut to `max` */
const oneLine = (raw: string, max: number) => cleanText(raw).replace(/\s+/g, ' ').trim().slice(0, max);

const qSameSquad = sqlite.prepare('SELECT 1 FROM squad_members a JOIN squad_members b ON b.squad_id = a.squad_id WHERE a.player_id = ? AND b.player_id = ? LIMIT 1');
const qReadRow = sqlite.prepare('SELECT state, muted FROM chat_reads WHERE player_id = ? AND channel = ?');
const qThreadExists = sqlite.prepare('SELECT 1 FROM dm_threads WHERE channel = ?');
const qPartnerHandle = sqlite.prepare("SELECT json_extract(state, '$.partner.handle') AS h FROM players WHERE id = ?");
const qAdultAt = sqlite.prepare("SELECT json_extract(state, '$.cooldowns.adultAt') AS a FROM players WHERE id = ?");
/** Wave 0.3: this player answered the age question as under 18 (engine isMinor, read from the saved state) */
function minorById(playerId: number, now = Date.now()): boolean {
	const a = (qAdultAt.get(playerId) as { a: number | null } | undefined)?.a;
	return typeof a === 'number' && isMinor({ cooldowns: { adultAt: a } } as Pick<PlayerState, 'cooldowns'>, now);
}
/**
 * Does a request from `senderId` reach `targetId`'s feed and phone? Like a DM (chat.ts): only from someone the target
 * knows (a squad-mate, their partner, or an accepted DM conversation they have not muted). Anyone else's request waits
 * quietly on the target's profile, like a DM request, and blocks stop everything.
 */
function reachable(targetId: number, senderId: number, senderHandle: string): boolean {
	if (blockedEither(targetId, senderId)) return false;
	const ch = dmChannel(targetId, senderId);
	const read = qReadRow.get(targetId, ch) as { state: string; muted: number } | undefined;
	if (read?.muted) return false;
	if (qSameSquad.get(targetId, senderId)) return true;
	const partner = (qPartnerHandle.get(targetId) as { h: string | null } | undefined)?.h;
	if (partner && partner.toLowerCase() === senderHandle.toLowerCase()) return true;
	if (read) return read.state === 'ok';
	// an old conversation with no read row is an accepted one (chat.ts bootChatData)
	return !!qThreadExists.get(ch);
}

/**
 * Money and relationship requests between players (security audit GROW-6, ECON-5): a few a day each way, and once the
 * same person was asked (money) or said no (relationship), a day before asking them again. The target's own daily cap
 * counts only requests from strangers (not reachable()): five strangers' asks used to use it up, and then a squad-mate,
 * a partner or a friend could not ask at all. Contacts are held by their own per-sender cap and the pair cooldown.
 * Returns whether the asker is a stranger to the target (stored on the row, so the cap can count it).
 */
function askLimits(table: 'money_requests' | 'relations', fromId: number, toId: number, toHandle: string, fromHandle: string): boolean {
	const now = Date.now();
	const since = now - DAY;
	const money = table === 'money_requests';
	// money: one ask per pair a day, whatever the answer; relationships: a no means wait a day (yes moves straight on)
	const pair = money
		? sqlite.prepare('SELECT 1 FROM money_requests WHERE from_id = ? AND to_id = ? AND at > ? LIMIT 1').get(fromId, toId, now - ASKS.pairCooldownMs)
		: sqlite.prepare("SELECT 1 FROM relations WHERE from_id = ? AND to_id = ? AND status = 'declined' AND at > ? LIMIT 1").get(fromId, toId, now - ASKS.pairCooldownMs);
	if (pair) throw new GameError(money ? `You asked @${toHandle} already today. Give them a day.` : `@${toHandle} said no. Give it a day.`);
	const sent = (sqlite.prepare(`SELECT count(*) AS n FROM ${table} WHERE from_id = ? AND at > ?`).get(fromId, since) as { n: number }).n;
	if (sent >= (money ? ASKS.moneyPerSenderPerDay : ASKS.relationPerSenderPerDay)) throw new GameError('That is enough asking for today. Try tomorrow.');
	const stranger = !reachable(toId, fromId, fromHandle);
	if (stranger) {
		const got = (sqlite.prepare(`SELECT count(*) AS n FROM ${table} WHERE to_id = ? AND at > ? AND stranger = 1`).get(toId, since) as { n: number }).n;
		if (got >= (money ? ASKS.moneyPerRecipientPerDay : ASKS.relationPerRecipientPerDay)) throw new GameError(`@${toHandle} has had enough requests today. Try tomorrow.`);
	}
	// answered requests do not need to live forever
	if (Math.random() < 0.02) sqlite.prepare(`DELETE FROM ${table} WHERE status != 'pending' AND at < ?`).run(now - ASKS.keepAnsweredMs);
	return stranger;
}
const markStranger = (table: 'money_requests' | 'relations', id: number) => sqlite.prepare(`UPDATE ${table} SET stranger = 1 WHERE id = ?`).run(id);

/**
 * A block (POST /api/chat/block) closes every pending money and relationship request between the two, both ways, with no
 * refusal and no feed line: a blocked player cannot keep a request hanging in front of the blocker.
 */
export function closeRequestsBetween(a: number, b: number): void {
	sqlite.prepare("UPDATE money_requests SET status = 'closed' WHERE status = 'pending' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))").run(a, b, b, a);
	sqlite.prepare("UPDATE relations SET status = 'declined' WHERE status = 'pending' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))").run(a, b, b, a);
}

// ---------- gist feed ----------
export function postGist(userId: number, body: string, place: string | null) {
	const text = cleanText(body).trim().slice(0, 280);
	if (!text) throw new GameError("What's the gist? Say something.");
	if (!isVerified(userId)) throw new GameError('Verify your email to post gist. It keeps the scammers out.');
	const bad = textProblem(text, false);
	if (bad) throw new GameError(bad);
	const { p } = withPlayer(userId, () => null);
	const at = place && PLACES[p.city].some((x) => x.id === place) ? place : null; // only real places in your city
	db.insert(schema.posts).values({ playerId: p.id, handle: p.handle, city: p.city, place: at, body: text, at: Date.now() }).run();
	if (Math.random() < 0.02) db.run(sql`DELETE FROM posts WHERE id NOT IN (SELECT id FROM posts ORDER BY id DESC LIMIT 2000)`);
}

export function gistFeed(city: City | 'all', viewerPlayerId: number, limit = 40) {
	const rows = (city === 'all' ? db.select().from(schema.posts) : db.select().from(schema.posts).where(eq(schema.posts.city, city))).orderBy(desc(schema.posts.id)).limit(limit).all();
	const liked = new Set(db.select({ postId: schema.postLikes.postId }).from(schema.postLikes).where(eq(schema.postLikes.playerId, viewerPlayerId)).all().map((r) => r.postId));
	const looks = looksFor(rows.map((r) => r.handle));
	return rows.map((r) => ({ ...r, liked: liked.has(r.id), look: looks[r.handle.toLowerCase()] ?? null }));
}

export function likeGist(userId: number, postId: number) {
	if (!Number.isSafeInteger(postId) || postId <= 0) throw new GameError('No such gist.');
	if (!db.select({ id: schema.posts.id }).from(schema.posts).where(eq(schema.posts.id, postId)).get()) throw new GameError('That gist is gone.');
	const { p } = withPlayer(userId, () => null);
	const exists = db.select({ postId: schema.postLikes.postId }).from(schema.postLikes).where(and(eq(schema.postLikes.postId, postId), eq(schema.postLikes.playerId, p.id))).get();
	if (exists) {
		db.delete(schema.postLikes).where(and(eq(schema.postLikes.postId, postId), eq(schema.postLikes.playerId, p.id))).run();
		db.update(schema.posts).set({ likes: sql`max(0, ${schema.posts.likes} - 1)` }).where(eq(schema.posts.id, postId)).run();
	} else {
		db.insert(schema.postLikes).values({ postId, playerId: p.id }).run();
		db.update(schema.posts).set({ likes: sql`${schema.posts.likes} + 1` }).where(eq(schema.posts.id, postId)).run();
	}
}

// ---------- relationships: dating → engaged → married ----------
const NEXT: Record<string, 'dating' | 'engaged' | 'married'> = { date: 'dating', engage: 'engaged', marry: 'married' };
const WEDDING_COST_NAIRA = 2_000_000;
/** 'dating @x', 'engaged to @x', 'married to @x' */
const withWho = (status: string, who: string) => (status === 'dating' ? `dating ${who}` : `${status} to ${who}`);

export function relationAsk(userId: number, toHandle: string, kind: 'date' | 'engage' | 'marry'): LogLine[] {
	if (!Object.hasOwn(NEXT, kind)) throw new GameError('Ask them to date, get engaged or marry.');
	if (!isVerified(userId)) throw new GameError('Verify your email first. Nobody says yes to a stranger with no address.');
	const { p: me } = withPlayer(userId, () => null);
	const them = db.select({ id: schema.players.id, handle: schema.players.handle, state: schema.players.state }).from(schema.players).where(sql`lower(${schema.players.handle}) = lower(${toHandle})`).get();
	if (!them) throw new GameError(`Nobody called @${toHandle}.`);
	if (them.id === me.id) throw new GameError('Self-love is important, but not like this.');
	if (blockedEither(me.id, them.id)) throw new GameError(`You cannot reach @${them.handle}.`);
	// Wave 0.3 (owner default): no dating, engagements or weddings with or between under-18s
	if (isMinor(me, Date.now())) throw new GameError('Dating opens at 18. Everything else in Japa is yours.');
	if (minorById(them.id)) throw new GameError(`You cannot reach @${them.handle}.`);
	const current = me.partner;
	if (kind === 'date' && current) throw new GameError(`You are already ${withWho(current.status, '@' + current.handle)}. Lagos is small.`);
	const theirs = (JSON.parse(them.state) as Pick<PlayerState, 'partner'>).partner ?? null;
	if (kind === 'date' && theirs) throw new GameError(`@${them.handle} is already ${withWho(theirs.status, 'somebody')}. Lagos is small.`);
	if (kind === 'engage' && (!current || current.handle.toLowerCase() !== them.handle.toLowerCase() || current.status !== 'dating')) throw new GameError('Date first. Rings come after rice.');
	if (kind === 'marry' && (!current || current.handle.toLowerCase() !== them.handle.toLowerCase() || current.status !== 'engaged')) throw new GameError('Get engaged first.');
	const pending = db.select({ id: schema.relations.id }).from(schema.relations).where(and(eq(schema.relations.fromId, me.id), eq(schema.relations.toId, them.id), eq(schema.relations.status, 'pending'))).get();
	if (pending) throw new GameError('You already asked. Give them time to reply.');
	const stranger = askLimits('relations', me.id, them.id, them.handle, me.handle);
	const row = db.insert(schema.relations).values({ fromId: me.id, toId: them.id, kind, status: 'pending', at: Date.now() }).returning({ id: schema.relations.id }).get();
	if (stranger) markStranger('relations', row.id);
	// a stranger's request waits on the profile (like a DM request); people they know get the feed line
	if (!stranger)
		insertFeed(db, them.id, [{ kind: 'event', text: `💘 @${me.handle} wants to ${kind === 'date' ? 'date you' : kind === 'engage' ? 'put a ring on it' : 'marry you'}. Answer from your profile.` }], Date.now());
	return [{ kind: 'info', text: `Asked @${them.handle}. Now you wait, like everyone in love.` }];
}

/** Why an accepted request can no longer happen, given both players' current partners. Null if it still fits. */
function staleRelation(kind: string, me: PlayerState, them: PlayerState): string | null {
	// a request row of any other kind (written before the kind was checked) is never a relationship step
	if (!Object.hasOwn(NEXT, kind)) return 'That request makes no sense any more. It has lapsed.';
	if (kind === 'date') {
		if (me.partner) return `You are already ${withWho(me.partner.status, '@' + me.partner.handle)}. That request has lapsed.`;
		if (them.partner) return `@${them.handle} is already ${withWho(them.partner.status, 'somebody else')}. That request has lapsed.`;
		return null;
	}
	const need = kind === 'engage' ? 'dating' : 'engaged';
	const mine = me.partner, theirs = them.partner;
	const together = mine?.handle.toLowerCase() === them.handle.toLowerCase() && theirs?.handle.toLowerCase() === me.handle.toLowerCase();
	if (!together || mine?.status !== need || theirs?.status !== need) return 'Things have changed between you two. That request has lapsed.';
	return null;
}

/** One transaction: a failed wedding leaves the request pending, and nobody ends up in a one-sided relationship. */
export function relationAnswer(userId: number, relationId: number, accept: boolean): LogLine[] {
	return db.transaction(() => relationAnswerTx(userId, relationId, accept));
}
function relationAnswerTx(userId: number, relationId: number, accept: boolean): LogLine[] {
	const { p: me } = withPlayer(userId, () => null);
	const r = Number.isInteger(relationId) ? db.select().from(schema.relations).where(and(eq(schema.relations.id, relationId), eq(schema.relations.toId, me.id), eq(schema.relations.status, 'pending'))).get() : undefined;
	if (!r) throw new GameError('That request is gone.');
	const close = (status: 'accepted' | 'declined') => db.update(schema.relations).set({ status }).where(eq(schema.relations.id, r.id)).run();
	const fromRow = db.select().from(schema.players).where(eq(schema.players.id, r.fromId)).get();
	if (!fromRow) {
		close('declined');
		return [{ kind: 'info', text: 'They left the game. The request is gone.' }];
	}
	// a request from someone either of you blocked closes quietly
	if (blockedEither(me.id, r.fromId)) {
		close('declined');
		return [{ kind: 'info', text: 'Request closed.' }];
	}
	if (!accept) {
		close('declined');
		insertFeed(db, r.fromId, [{ kind: 'bad', text: `💔 @${me.handle} said no. Lagos has 20 million people.` }], Date.now());
		return [{ kind: 'info', text: 'You said no. Gently, we hope.' }];
	}
	const stale = staleRelation(r.kind, me, rowToState(fromRow));
	if (stale) {
		close('declined');
		insertFeed(db, r.fromId, [{ kind: 'bad', text: `💔 Your request to @${me.handle} lapsed. Things changed.` }], Date.now());
		return [{ kind: 'bad', text: stale }];
	}
	close('accepted');
	if (r.kind === 'date') {
		// both are taken now: their other open date requests lapse
		db.update(schema.relations).set({ status: 'declined' }).where(and(eq(schema.relations.kind, 'date'), eq(schema.relations.status, 'pending'), sql`${schema.relations.fromId} IN (${me.id}, ${r.fromId})`)).run();
	}
	const status = NEXT[r.kind];
	const now = Date.now();
	// wedding costs the proposer, naira-denominated
	if (r.kind === 'marry') {
		withPlayer(fromRow.userId, (p, ctx) => {
			const cost = fromNaira(WEDDING_COST_NAIRA * 100, p.currency, ctx.now);
			if (p.cash + p.savings < cost) throw new GameError('The groom cannot afford the hall. The wedding is postponed.');
			if (p.cash >= cost) p.cash -= cost;
			else {
				p.savings -= cost - p.cash;
				p.cash = 0;
			}
			ledgerMark(p, ctx.now, 'social', 'Wedding: the owambe of the year', me.handle);
			p.partner = { handle: me.handle, status, since: now };
			p.vibes = Math.min(100, p.vibes + 30);
			p.pressure = Math.max(0, p.pressure - 25);
			if (!p.milestones.includes('married')) p.milestones.push('married');
			return null;
		});
		insertFeed(db, r.fromId, [{ kind: 'good', text: `💒 @${me.handle} said I DO. Owambe of the year: ${fmtMoney(WEDDING_COST_NAIRA * 100, 'NGN')} gone, pressure gone with it.` }], now);
	} else {
		withPlayer(fromRow.userId, (p) => {
			p.partner = { handle: me.handle, status, since: now };
			p.vibes = Math.min(100, p.vibes + 10);
			return null;
		});
		insertFeed(db, r.fromId, [{ kind: 'good', text: `💘 @${me.handle} said yes. You are now ${status}.` }], now);
	}
	withPlayer(userId, (p) => {
		p.partner = { handle: fromRow.handle, status, since: now };
		p.vibes = Math.min(100, p.vibes + 10);
		if (status === 'married') {
			p.pressure = Math.max(0, p.pressure - 25);
			if (!p.milestones.includes('married')) p.milestones.push('married');
		}
		return null;
	});
	return [{ kind: 'good', text: `You are now ${withWho(status, '@' + fromRow.handle)}.` }];
}

export function relationBreak(userId: number): LogLine[] {
	const { p: me } = withPlayer(userId, () => null);
	if (!me.partner) throw new GameError('You are single. Painfully.');
	const other = db.select().from(schema.players).where(sql`lower(${schema.players.handle}) = lower(${me.partner.handle})`).get();
	withPlayer(userId, (p) => {
		p.partner = null;
		p.vibes = Math.max(0, p.vibes - 15);
		return null;
	});
	if (other) {
		withPlayer(other.userId, (p) => {
			p.partner = null;
			p.vibes = Math.max(0, p.vibes - 20);
			return null;
		});
		insertFeed(db, other.id, [{ kind: 'bad', text: `💔 @${me.handle} ended things. By text.` }], Date.now());
	}
	return [{ kind: 'bad', text: 'It is over. Your mother will ask why at Christmas.' }];
}

/** pending requests to this player, leaving out anyone either side blocked */
export function pendingRelations(playerId: number) {
	return db
		.select({ id: schema.relations.id, kind: schema.relations.kind, at: schema.relations.at, handle: schema.players.handle })
		.from(schema.relations)
		.innerJoin(schema.players, eq(schema.players.id, schema.relations.fromId))
		.where(and(eq(schema.relations.toId, playerId), eq(schema.relations.status, 'pending'), sql`NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.player_id = ${playerId} AND b.blocked_id = ${schema.relations.fromId}) OR (b.player_id = ${schema.relations.fromId} AND b.blocked_id = ${playerId}))`))
		.all();
}

// ---------- squads ----------
export function mySquad(playerId: number) {
	const m = db.select({ squadId: schema.squadMembers.squadId }).from(schema.squadMembers).where(eq(schema.squadMembers.playerId, playerId)).get();
	if (!m) return null;
	const s = db.select().from(schema.squads).where(eq(schema.squads.id, m.squadId)).get();
	if (!s) return null;
	const now = Date.now();
	const members = db
		.select({ handle: schema.players.handle, city: schema.players.city, score: schema.players.score, lastTickAt: schema.players.lastTickAt })
		.from(schema.squadMembers)
		.innerJoin(schema.players, eq(schema.players.id, schema.squadMembers.playerId))
		.where(eq(schema.squadMembers.squadId, s.id))
		.all()
		// squad-mates see when a member was last active the same coarse way as everyone else (AUTHZ-8), never to the millisecond
		.map((m) => ({ ...m, lastTickAt: coarseLastSeen(m.lastTickAt, now) }));
	return { ...s, members };
}

/** the owner tools refuse anyone else with this (the API answers 403) */
export class NotSquadOwnerError extends GameError {}

/** 32 characters with no 0/O or 1/I to misread; 15 of them is 75 random bits, far past guessing (security audit AUTHZ-1) */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 15;
const qCodeTaken = sqlite.prepare('SELECT 1 FROM squads WHERE code = ?');
function freshSquadCode(): string {
	for (let tries = 0; tries < 8; tries++) {
		// 256 is a multiple of 32, so each byte & 31 is an even pick
		const code = Array.from(randomBytes(CODE_LENGTH), (b) => CODE_ALPHABET[b & 31]).join('');
		if (!qCodeTaken.get(code)) return code;
	}
	throw new Error('freshSquadCode: no free code after 8 tries');
}
const squadChannel = (squadId: number) => `squad:${squadId}`;

export function createSquad(userId: number, name: string) {
	const clean = oneLine(name, 30);
	if (clean.length < 2) throw new GameError('Give the squad a name.');
	if (!isVerified(userId)) throw new GameError('Verify your email to start a squad. You can still join one with a code.');
	const bad = textProblem(clean, true);
	if (bad) throw new GameError(bad);
	const { p } = withPlayer(userId, () => null);
	if (mySquad(p.id)) throw new GameError('Leave your current squad first.');
	return db.transaction(() => {
		const code = freshSquadCode();
		const s = db.insert(schema.squads).values({ name: clean, code, ownerId: p.id, createdAt: Date.now() }).returning({ id: schema.squads.id }).get();
		db.insert(schema.squadMembers).values({ squadId: s.id, playerId: p.id, joinedAt: Date.now() }).run();
		return code;
	});
}

/**
 * Join by invite code. Only wrong codes are counted (SQUAD.wrongCodesPerHour per account, and per network for all
 * accounts together), so a player who types the right code never runs out; a guesser runs out fast. The code is looked
 * up before the network's bucket is asked: other accounts on the same carrier NAT or campus Wi-Fi that burned the
 * network's wrong codes no longer stop a player with the right code (AUTHZ-1). With 75-bit codes the per-account bucket
 * is what matters.
 */
export function joinSquad(userId: number, code: string) {
	const { p } = withPlayer(userId, () => null);
	if (mySquad(p.id)) throw new GameError('Leave your current squad first.');
	const net = clientNet();
	const perUser = { key: `squadjoin:${userId}`, rate: SQUAD.wrongCodesPerHour / 3600, burst: SQUAD.wrongCodesPerHour };
	const perNet = net ? { key: `squadjoin-net:${net}`, rate: SQUAD.wrongCodesPerHourPerNetwork / 3600, burst: SQUAD.wrongCodesPerHourPerNetwork } : null;
	const tooMany = 'Too many wrong codes. Try again later, or ask for an invite.';
	if (!hasToken(perUser.key, perUser.rate, perUser.burst)) throw new GameError(tooMany);
	const want = String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32);
	const s = want ? db.select().from(schema.squads).where(eq(schema.squads.code, want)).get() : undefined;
	if (!s) {
		if (perNet && !hasToken(perNet.key, perNet.rate, perNet.burst)) throw new GameError(tooMany);
		spendToken(perUser.key, perUser.rate, perUser.burst);
		if (perNet) spendToken(perNet.key, perNet.rate, perNet.burst);
		throw new GameError('No squad with that code.');
	}
	const memberIds = db.select({ id: schema.squadMembers.playerId }).from(schema.squadMembers).where(eq(schema.squadMembers.squadId, s.id)).all().map((r) => r.id);
	if (memberIds.length >= 12) throw new GameError('That squad is full. Twelve is a football team.');
	// nobody joins a squad with a player who blocked them, or whom they blocked
	if (memberIds.some((id) => blockedEither(p.id, id))) throw new GameError('You cannot join that squad.');
	db.insert(schema.squadMembers).values({ squadId: s.id, playerId: p.id, joinedAt: Date.now() }).run();
	return s.name;
}

/** Leave. The last one out deletes the squad, its messages and read markers; an owner who leaves hands over to the longest-serving member. */
export function leaveSquad(userId: number) {
	const { p } = withPlayer(userId, () => null);
	const s = mySquad(p.id);
	if (!s) throw new GameError('You are not in a squad.');
	const ch = squadChannel(s.id);
	db.transaction(() => {
		db.delete(schema.squadMembers).where(and(eq(schema.squadMembers.squadId, s.id), eq(schema.squadMembers.playerId, p.id))).run();
		sqlite.prepare('DELETE FROM chat_reads WHERE player_id = ? AND channel = ?').run(p.id, ch);
		const next = db.select({ playerId: schema.squadMembers.playerId }).from(schema.squadMembers).where(eq(schema.squadMembers.squadId, s.id)).orderBy(schema.squadMembers.joinedAt, schema.squadMembers.playerId).get();
		if (!next) {
			// security audit GROW-5: a dead channel is never posted to again, so its prune would never run
			db.delete(schema.squads).where(eq(schema.squads.id, s.id)).run();
			sqlite.prepare('DELETE FROM messages WHERE channel = ?').run(ch);
			sqlite.prepare('DELETE FROM chat_reads WHERE channel = ?').run(ch);
		} else if (s.ownerId === p.id) db.update(schema.squads).set({ ownerId: next.playerId }).where(eq(schema.squads.id, s.id)).run();
	});
}

/** the squad this player owns, or NotSquadOwnerError */
function ownedSquad(playerId: number) {
	const s = mySquad(playerId);
	if (!s) throw new GameError('You are not in a squad.');
	if (s.ownerId !== playerId) throw new NotSquadOwnerError('Only the squad owner can do that.');
	return s;
}
/** Owner only: a new invite code. Every old code, including the ones in sent invites, stops working. */
export function rotateSquadCode(userId: number): string {
	const { p } = withPlayer(userId, () => null);
	const s = ownedSquad(p.id);
	const code = freshSquadCode();
	db.update(schema.squads).set({ code }).where(eq(schema.squads.id, s.id)).run();
	return code;
}
/** Owner only: remove a member. The code changes too, so they cannot walk back in with the one they know. */
export function kickFromSquad(userId: number, handle: string): { handle: string; code: string } {
	const { p } = withPlayer(userId, () => null);
	const s = ownedSquad(p.id);
	const them = playerIdByHandle(String(handle ?? '').trim().replace(/^@/, '').slice(0, 40));
	if (them?.id === p.id) throw new GameError('You own the squad. Leave it instead.');
	const member = them ? db.select({ id: schema.squadMembers.playerId }).from(schema.squadMembers).where(and(eq(schema.squadMembers.squadId, s.id), eq(schema.squadMembers.playerId, them.id))).get() : undefined;
	if (!them || !member) throw new GameError(`@${String(handle ?? '').replace(/^@/, '').slice(0, 40)} is not in your squad.`);
	const code = freshSquadCode();
	db.transaction(() => {
		db.delete(schema.squadMembers).where(and(eq(schema.squadMembers.squadId, s.id), eq(schema.squadMembers.playerId, them.id))).run();
		sqlite.prepare('DELETE FROM chat_reads WHERE player_id = ? AND channel = ?').run(them.id, squadChannel(s.id));
		db.update(schema.squads).set({ code }).where(eq(schema.squads.id, s.id)).run();
		insertFeed(db, them.id, [{ kind: 'bad', text: `👥 You are no longer in ${s.name}.` }], Date.now());
	});
	return { handle: them.handle, code };
}

/**
 * The same person starts a new life: the squad and the rented sea plots follow the new player id,
 * and a partner is single again and told. Call inside the restart transaction.
 */
export function moveToNewLife(oldId: number, newId: number, handle: string, partner: PlayerState['partner'], stamps: City[] = []) {
	// SIM-SPEC §8.1, §14 Q6: chats, blocks and passport stamps belong to the person, not the run
	moveChatsToNewLife(oldId, newId, stamps);
	db.update(schema.squadMembers).set({ playerId: newId }).where(eq(schema.squadMembers.playerId, oldId)).run();
	db.update(schema.squads).set({ ownerId: newId }).where(eq(schema.squads.ownerId, oldId)).run();
	db.update(schema.plots).set({ playerId: newId }).where(eq(schema.plots.playerId, oldId)).run();
	// security audit ORPHAN-REPORTS: chat reports belong to the person too, or a restart would wipe the moderator's view
	sqlite.prepare('UPDATE chat_reports SET reporter_id = ? WHERE reporter_id = ?').run(newId, oldId);
	sqlite.prepare('UPDATE chat_reports SET target_id = ? WHERE target_id = ?').run(newId, oldId);
	if (!partner) return;
	const other = db.select().from(schema.players).where(sql`lower(${schema.players.handle}) = lower(${partner.handle})`).get();
	if (!other || rowToState(other).partner?.handle.toLowerCase() !== handle.toLowerCase()) return;
	withPlayer(other.userId, (p) => {
		p.partner = null;
		return null;
	});
	insertFeed(db, other.id, [{ kind: 'bad', text: `💔 @${handle} started a new life. You were not in it.` }], Date.now());
}

// ---------- sea plots ----------
let plotsSweptAt = 0;
/** the live plots in a city; a read, not a write (security review DOS-2): expired rows are swept at most every 10 minutes */
export function plotsFor(city: City) {
	const now = Date.now();
	if (now - plotsSweptAt > 600_000) {
		plotsSweptAt = now;
		db.delete(schema.plots).where(sql`${schema.plots.until} < ${now}`).run();
	}
	return db.select().from(schema.plots).where(and(eq(schema.plots.city, city), gt(schema.plots.until, now))).all();
}

export function rentPlot(userId: number, col: number, row: number): LogLine[] {
	if (!Number.isSafeInteger(col) || !Number.isSafeInteger(row) || col < 0 || row < 0 || col >= SEA_PLOTS.cols || row >= SEA_PLOTS.rows) throw new GameError('No such plot.');
	const now = Date.now();
	// one transaction: the charge and the plot land together, or neither does
	return db.transaction(() => {
		const { p } = withPlayer(userId, (p, ctx) => {
			if (p.city !== 'lagos') throw new GameError('The sea plots are on the Lagos lagoon. Go to Lagos first.');
			const mine = db.select({ n: sql<number>`count(*)` }).from(schema.plots).where(and(eq(schema.plots.playerId, p.id), sql`${schema.plots.until} > ${now}`)).get()?.n ?? 0;
			if (mine >= SEA_PLOTS.maxPerPlayer) throw new GameError(`You already hold ${mine} plots. ${SEA_PLOTS.maxPerPlayer} is the limit; leave some lagoon for other people.`);
			const taken = db.select({ id: schema.plots.id }).from(schema.plots).where(and(eq(schema.plots.city, 'lagos'), eq(schema.plots.col, col), eq(schema.plots.row, row), sql`${schema.plots.until} > ${now}`)).get();
			if (taken) throw new GameError('Somebody is already on that water.');
			const cost = fromNaira(SEA_PLOTS.price, p.currency, ctx.now);
			if (p.cash < cost) throw new GameError(`A plot is ${fmtMoney(cost, p.currency)} for ${SEA_PLOTS.days} days.`);
			p.cash -= cost;
			ledgerMark(p, ctx.now, 'social', 'Sea plot on the lagoon');
			return null;
		});
		db.insert(schema.plots).values({ city: 'lagos', col, row, playerId: p.id, handle: p.handle, until: now + SEA_PLOTS.days * 86_400_000 }).run();
		return [{ kind: 'money', text: `Sea plot ${String.fromCharCode(65 + row)}${col + 1} is yours for ${SEA_PLOTS.days} days. Your name is on the lagoon.` }] as LogLine[];
	});
}

// ---------- governor ----------
/** Deterministic per-week draw, so a tie does not go to whoever registered first. */
function tieBreak(week: number, id: number) {
	let h = Math.imul(week ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(id, 0xc2b2ae35);
	h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
	return (h ^ (h >>> 15)) >>> 0;
}
/** the instant a Lagos week ends (Saturday 00:00 Lagos), the inverse of lagosWeek */
const weekEnd = (week: number) => (week + 1) * WEEK_MS - LAGOS_UTC_OFFSET_MS - 5 * DAY;

/**
 * The ballot for a week, best first. A vote counts if it is not for yourself and (outside dev) the voter verified their
 * email and their account was ELECTION.minAccountDays old when the week closed (a vote with no network tag: when it began). Outside dev, only candidates who meet the
 * same rule stand. Voting itself also checks play history and the per-network cap (govVote).
 */
function ballot(week: number) {
	const aged = weekEnd(week) - ELECTION.minAccountDays * DAY;
	// a vote with no network tag was cast before govVote checked age and network (or written by hand): it counts only if
	// the account was already old enough when the week began, so it was old enough whenever in the week it voted (ECON-3)
	const agedAtStart = aged - WEEK_MS;
	const voterOk = VERIFIED_ONLY ? sql`AND vu.verified = 1 AND vu.created_at <= CASE WHEN v.net IS NULL THEN ${agedAtStart} ELSE ${aged} END` : sql``;
	return db
		.select({
			id: schema.govCandidates.id,
			playerId: schema.govCandidates.playerId,
			handle: schema.govCandidates.handle,
			manifesto: schema.govCandidates.manifesto,
			votes: sql<number>`(select count(*) from gov_votes v join players vp on vp.id = v.voter_id join users vu on vu.id = vp.user_id where v.candidate_id = ${schema.govCandidates.id} AND v.voter_id != ${schema.govCandidates.playerId} ${voterOk})`
		})
		.from(schema.govCandidates)
		.innerJoin(schema.players, eq(schema.players.id, schema.govCandidates.playerId))
		.innerJoin(schema.users, eq(schema.users.id, schema.players.userId))
		.where(and(eq(schema.govCandidates.week, week), VERIFIED_ONLY ? and(eq(schema.users.verified, 1), sql`${schema.users.createdAt} <= ${aged}`) : undefined))
		.all()
		.sort((a, b) => b.votes - a.votes || tieBreak(week, a.id) - tieBreak(week, b.id));
}

/** Last week's winner. Nobody wins with zero votes. */
function winnerOf(week: number) {
	const top = ballot(week)[0];
	return top && top.votes > 0 ? { handle: top.handle, manifesto: top.manifesto, votes: top.votes } : null;
}

export function govState(playerId: number) {
	const week = lagosWeek();
	const candidates = ballot(week);
	const myVote = db.select({ candidateId: schema.govVotes.candidateId }).from(schema.govVotes).where(and(eq(schema.govVotes.week, week), eq(schema.govVotes.voterId, playerId))).get();
	return { week, candidates, myVote: myVote?.candidateId ?? null, governor: winnerOf(week - 1), running: candidates.some((c) => c.playerId === playerId) };
}

export function currentGovernor(): { handle: string; manifesto: string } | null {
	const w = winnerOf(lagosWeek() - 1);
	return w ? { handle: w.handle, manifesto: w.manifesto } : null;
}

export function govRun(userId: number, manifesto: string): LogLine[] {
	const text = oneLine(manifesto, 140);
	if (text.length < 5) throw new GameError('A manifesto, please. Even "light and roads" counts.');
	if (!isVerified(userId)) throw new GameError('Verify your email first. INEC wants to know who you are.');
	const bad = textProblem(text, true);
	if (bad) throw new GameError(bad);
	const week = lagosWeek();
	const { p } = withPlayer(userId, (p, ctx) => {
		const why = electionProblem(userId, p.shiftsWorked, 'run', ctx.now);
		if (why) throw new GameError(why);
		if (p.phase !== 'ng') throw new GameError('You cannot govern Lagos from Croydon.');
		const already = db.select({ id: schema.govCandidates.id }).from(schema.govCandidates).where(and(eq(schema.govCandidates.week, week), eq(schema.govCandidates.playerId, p.id))).get();
		if (already) throw new GameError('You are already on the ballot.');
		const fee = fromNaira(GOV.runFee, p.currency, ctx.now);
		if (p.cash < fee) throw new GameError(`Nomination form is ${fmtMoney(fee, p.currency)}. Democracy is not free.`);
		p.cash -= fee;
		ledgerMark(p, ctx.now, 'fee', 'Nomination form: governor');
		return null;
	});
	db.insert(schema.govCandidates).values({ week, playerId: p.id, handle: p.handle, manifesto: text, at: Date.now() }).run();
	return [{ kind: 'info', text: `You are running for ${GOV.name}. Votes close Saturday midnight, Lagos time.` }];
}

const qNetVotes = sqlite.prepare('SELECT count(*) AS n FROM gov_votes WHERE week = ? AND net = ? AND voter_id != ?');
const qWideVotes = sqlite.prepare('SELECT count(*) AS n FROM gov_votes WHERE week = ? AND wide = ? AND voter_id != ?');
const qCastVote = sqlite.prepare('INSERT INTO gov_votes (week, voter_id, candidate_id, net, wide) VALUES (?, ?, ?, ?, ?) ON CONFLICT (week, voter_id) DO UPDATE SET candidate_id = excluded.candidate_id, net = excluded.net, wide = excluded.wide');
export function govVote(userId: number, candidateId: number): LogLine[] {
	const week = lagosWeek();
	if (!isVerified(userId)) throw new GameError('Verify your email to vote. One person, one PVC.');
	const { p } = withPlayer(userId, () => null);
	const why = electionProblem(userId, p.shiftsWorked, 'vote');
	if (why) throw new GameError(why);
	const c = Number.isInteger(candidateId) ? db.select().from(schema.govCandidates).where(and(eq(schema.govCandidates.id, candidateId), eq(schema.govCandidates.week, week))).get() : undefined;
	if (!c) throw new GameError('That candidate is not on this week\'s ballot.');
	if (c.playerId === p.id) throw new GameError('You cannot vote for yourself. Even in Lagos, that one is too much.');
	// one network (a home, a phone's /64) casts at most ELECTION.votesPerNetworkPerWeek votes, and one IPv6 /48 at most
	// ELECTION.votesPerWideNetworkPerWeek; stored as keyed hashes, not the address. Production fails closed: a vote whose
	// network cannot be told is refused, not cast uncapped (ECON-3).
	const net = TRUST_ENFORCED ? clientNet() : null;
	if (TRUST_ENFORCED && !net) throw new GameError('We could not check where this vote comes from. Try again in a moment.');
	const tag = net ? netTag(net) : null;
	const wide = net ? wideNet(net) : null;
	const wideTag = wide ? netTag(wide) : null;
	if (tag && (qNetVotes.get(week, tag, p.id) as { n: number }).n >= ELECTION.votesPerNetworkPerWeek)
		throw new GameError(`${ELECTION.votesPerNetworkPerWeek} people on your network have already voted this week. One person, one PVC.`);
	if (wideTag && (qWideVotes.get(week, wideTag, p.id) as { n: number }).n >= ELECTION.votesPerWideNetworkPerWeek)
		throw new GameError(`Too many votes from your provider's block this week. One person, one PVC.`);
	qCastVote.run(week, p.id, candidateId, tag, wideTag);
	return [{ kind: 'info', text: `Voted for @${c.handle}. No, you cannot sell your PVC.` }];
}

/** Pays the stipend once per week to the sitting governor, lazily, when they load the game. */
export function claimStipendIfGovernor(userId: number): LogLine[] {
	const gov = currentGovernor();
	if (!gov) return [];
	const week = lagosWeek();
	const { result } = withPlayer(userId, (p, ctx) => {
		if (p.handle.toLowerCase() !== gov.handle.toLowerCase()) return null;
		if ((p.cooldowns.stipendWeek ?? 0) >= week) return null;
		p.cooldowns.stipendWeek = week;
		const pay = fromNaira(GOV.stipend, p.currency, ctx.now);
		p.cash += pay;
		ledgerMark(p, ctx.now, 'gift', "Governor's security vote");
		p.governorWeeks = (p.governorWeeks ?? 0) + 1;
		if (!p.milestones.includes('governor')) p.milestones.push('governor');
		return { kind: 'money', text: `Your Excellency. Security vote for the week: +${fmtMoney(pay, p.currency)}. Please do not build a flyover to nowhere.` } as LogLine;
	});
	return result ? [result] : [];
}

// ---------- direct messages: the chat server lives in chat.ts (SIM-SPEC §8.2); these re-exports stay for one release ----------
export { canUseChannel, dmChannel, dmPartners, PUBLIC_CHANNELS } from './chat.ts';
export function playerIdByHandle(handle: string) {
	return db.select({ id: schema.players.id, handle: schema.players.handle, userId: schema.players.userId }).from(schema.players).where(sql`lower(${schema.players.handle}) = lower(${handle})`).get() ?? null;
}

// ---------- knock, food gift, bail ----------
export function knock(userId: number, handle: string): LogLine[] {
	if (!isVerified(userId)) throw new GameError('Verify your email first. Nobody opens the door to a stranger.');
	const { p: me } = withPlayer(userId, () => null);
	const them = playerIdByHandle(handle);
	if (!them || them.id === me.id) throw new GameError('Knock on somebody else\'s door.');
	if (blockedEither(me.id, them.id)) throw new GameError(`You cannot reach @${them.handle}.`);
	if ((me.cooldowns[`knock:${them.id}`] ?? 0) > Date.now()) throw new GameError('You knocked already. Give them a minute.');
	withPlayer(userId, (p) => {
		p.cooldowns[`knock:${them.id}`] = Date.now() + 6 * 3_600_000;
		p.vibes = Math.min(100, p.vibes + 2);
		return null;
	});
	withPlayer(them.userId, (p) => {
		p.vibes = Math.min(100, p.vibes + 3);
		return null;
	});
	insertFeed(db, them.id, [{ kind: 'event', text: `🚪 @${me.handle} knocked on your door. "I was just passing."` }], Date.now());
	return [{ kind: 'info', text: `You knocked. @${them.handle} will see it.` }];
}
export function foodGift(userId: number, handle: string, priceMinor: number, belle: number): LogLine[] {
	if (!isVerified(userId)) throw new GameError('Verify your email first. The buka wants to know who is paying.');
	const them = playerIdByHandle(handle);
	if (!them || them.userId === userId) throw new GameError('Buy food for somebody else.');
	const { p: me } = withPlayer(userId, (p, ctx) => {
		if (blockedEither(p.id, them.id)) throw new GameError(`You cannot reach @${them.handle}.`);
		const cost = fromNaira(priceMinor, p.currency, ctx.now);
		if (p.cash < cost) throw new GameError(`A plate is ${fmtMoney(cost, p.currency)}.`);
		p.cash -= cost;
		ledgerMark(p, ctx.now, 'social', 'Sent a plate of food', them.handle);
		return null;
	});
	withPlayer(them.userId, (p) => {
		p.belle = Math.min(100, p.belle + belle);
		p.vibes = Math.min(100, p.vibes + 4);
		return null;
	});
	insertFeed(db, them.id, [{ kind: 'good', text: `🍲 @${me.handle} sent you a plate of food. Belle +${belle}. Who did you help?` }], Date.now());
	return [{ kind: 'info', text: `Food sent to @${them.handle}. They will remember this at Christmas.` }];
}
export function bail(userId: number, handle: string, priceMinor: number): LogLine[] {
	const them = playerIdByHandle(handle);
	if (!them) throw new GameError('No such player.');
	if (them.userId === userId) throw new GameError('You cannot bail yourself. That is called escaping.');
	const themState = publicPlayerState(them.id);
	if (!themState || themState.detainedUntil === null || themState.detainedUntil < Date.now()) throw new GameError('They are not detained. Save your money.');
	// a court case (justice.ts) has its own bail, paid by the defendant and returned to them after the case: a friend's money
	// cannot buy a way out of it (the next tick would put them back in the cell, and the friend would be out of pocket)
	if (themState.justice) throw new GameError('This is a court matter now. They post their own bail, or wait for the court date.');
	const { p: me } = withPlayer(userId, (p, ctx) => {
		// a player who blocked you (or whom you blocked) does not want your bail, or your name in their feed
		if (blockedEither(p.id, them.id)) throw new GameError(`You cannot reach @${them.handle}.`);
		const cost = fromNaira(priceMinor, p.currency, ctx.now);
		if (p.cash < cost) throw new GameError(`Bail is ${fmtMoney(cost, p.currency)}. "For the paperwork."`);
		p.cash -= cost;
		ledgerMark(p, ctx.now, 'social', 'Bail for a friend', them.handle);
		return null;
	});
	withPlayer(them.userId, (p) => {
		p.detainedUntil = null;
		p.vibes = Math.min(100, p.vibes + 10);
		return null;
	});
	insertFeed(db, them.id, [{ kind: 'good', text: `🔓 @${me.handle} bailed you out. You owe them a life.` }], Date.now());
	return [{ kind: 'money', text: `You bailed @${them.handle}. The DPO thanked you personally.` }];
}
function publicPlayerState(playerId: number) {
	const row = db.select().from(schema.players).where(eq(schema.players.id, playerId)).get();
	if (!row) return null;
	const s = JSON.parse(row.state) as { detainedUntil: number | null; justice?: unknown };
	return s;
}

// ---------- parties and spraying ----------
/** naira → the payer's currency, rounded up and never zero: a spray can never be free (security audit ECON-6) */
const chargeFor = (nairaMinor: number, cur: PlayerState['currency'], now: number) => Math.max(1, Math.ceil(nairaMinor / fxRate(cur, now)));

export function activeParties(city: City) {
	const now = Date.now();
	return db.select().from(schema.parties).where(and(eq(schema.parties.city, city), sql`${schema.parties.until} > ${now}`)).orderBy(desc(schema.parties.id)).all();
}
/** Spray goes to the guests, so it is money given to other players: the same gate as a transfer (players.ts assertCanGive, MONEY_RULES). */
export function throwParty(userId: number, place: string, sprayMinor: number, fee: number, minSpray: number, hours: number): LogLine[] {
	const owambe = currentPolicy()?.key === 'owambe';
	const { p } = withPlayer(userId, (p, ctx) => {
		if (owambe && p.city === 'lagos') fee = 0; // Lagos law: halls are free this week
		const halls = PLACES[p.city].filter((x) => x.widgets?.includes('party'));
		if (!halls.some((x) => x.id === place)) throw new GameError(`Parties happen at ${halls[0]?.name ?? 'the hall'}. Go there first.`);
		// SIM-SPEC §1.6: you throw it where you stand (?/social's go field travels first)
		requirePlace(p, place, 'The hall');
		if (!Number.isFinite(sprayMinor) || !(sprayMinor >= minSpray)) throw new GameError(`Spray at least ${fmtMoney(fromNaira(minSpray, p.currency, ctx.now), p.currency)} or nobody will come.`);
		const existing = activeParties(p.city).find((x) => x.hostId === p.id);
		if (existing) throw new GameError('Your party is still going. One owambe at a time.');
		assertCanGive(userId, sprayMinor);
		const cost = chargeFor(fee + sprayMinor, p.currency, ctx.now);
		if (p.cash < cost) throw new GameError(`Hall plus spray money is ${fmtMoney(cost, p.currency)}.`);
		p.cash -= cost;
		ledgerMark(p, ctx.now, 'social', 'Party: the hall and the spray money');
		p.vibes = Math.min(100, p.vibes + 10);
		return null;
	});
	const now = Date.now();
	db.insert(schema.parties).values({ hostId: p.id, hostHandle: p.handle, city: p.city, place, pot: sprayMinor, sprayed: sprayMinor, until: now + hours * 3_600_000, createdAt: now }).run();
	db.insert(schema.posts).values({ playerId: p.id, handle: p.handle, city: p.city, place, body: `🎉 Owambe! @${p.handle} is throwing a party. Come and pick money.`, at: now }).run();
	const inPot = p.currency === 'NGN' ? fmtMoney(sprayMinor, 'NGN') : `${fmtMoney(sprayMinor, 'NGN')} (${fmtMoney(fromNaira(sprayMinor, p.currency, now), p.currency)})`;
	return [{ kind: 'good', text: `Party on. ${inPot} is in the pot. Your name is in the gist.` }];
}
export function sprayMore(userId: number, partyId: number, sprayMinor: number): LogLine[] {
	const party = db.select().from(schema.parties).where(eq(schema.parties.id, partyId)).get();
	if (!party || party.until < Date.now()) throw new GameError('That party is over.');
	if (!Number.isFinite(sprayMinor) || !(sprayMinor >= SPRAY.minNaira * 100)) throw new GameError(`Spray at least ${fmtMoney(SPRAY.minNaira * 100, 'NGN')}. The MC does not announce coins.`);
	const amount = Math.floor(sprayMinor);
	withPlayer(userId, (p, ctx) => {
		if (p.id !== party.hostId) throw new GameError('Only the celebrant sprays from the pot. Guests spray on the dance floor.');
		if (p.city === party.city) requirePlace(p, party.place, 'The party');
		assertCanGive(userId, amount);
		const cost = chargeFor(amount, p.currency, ctx.now);
		if (p.cash < cost) throw new GameError('You cannot spray what you do not have.');
		p.cash -= cost;
		ledgerMark(p, ctx.now, 'social', 'Sprayed at your party');
		return null;
	});
	db.update(schema.parties).set({ pot: sql`${schema.parties.pot} + ${amount}`, sprayed: sql`${schema.parties.sprayed} + ${amount}` }).where(eq(schema.parties.id, partyId)).run();
	return [{ kind: 'money', text: 'You sprayed. The MC said your name four times.' }];
}
export function attendParty(userId: number, partyId: number, vibes: number, belle: number, pickMin: number, pickMax: number): LogLine[] {
	const party = db.select().from(schema.parties).where(eq(schema.parties.id, partyId)).get();
	if (!party || party.until < Date.now()) throw new GameError('That party is over. The chairs are stacked.');
	const { p, result } = withPlayer(userId, (p, ctx) => {
		if (p.city !== party.city) throw new GameError('You are not in that city.');
		if (p.id === party.hostId) throw new GameError('You are the celebrant. You cannot pick your own money.');
		requirePlace(p, party.place, 'The party');
		const guest = db.select().from(schema.partyGuests).where(and(eq(schema.partyGuests.partyId, partyId), eq(schema.partyGuests.playerId, p.id))).get();
		if (guest) throw new GameError('You already attended. One pick per guest.');
		const fresh = db.select({ pot: schema.parties.pot }).from(schema.parties).where(eq(schema.parties.id, partyId)).get()!;
		const share = Math.round(fresh.pot * (pickMin + ctx.rng() * (pickMax - pickMin)));
		const local = fromNaira(share, p.currency, ctx.now);
		p.cash += local;
		// money other players sprayed: not pay, so a deposit of it is a lump sum on the proof-of-funds statement
		fundsGift(p, ctx.now, local, party.hostHandle);
		ledgerMark(p, ctx.now, 'gift', 'Picked money at a party', party.hostHandle);
		p.vibes = Math.min(100, p.vibes + vibes);
		p.belle = Math.min(100, p.belle + belle);
		if (!p.skills) p.skills = {};
		p.skills.dance = (p.skills.dance ?? 0) + 1;
		return { share, local };
	});
	db.update(schema.parties).set({ pot: sql`max(0, ${schema.parties.pot} - ${result.share})` }).where(eq(schema.parties.id, partyId)).run();
	db.insert(schema.partyGuests).values({ partyId, playerId: p.id, picked: result.share }).run();
	return [{ kind: 'money', text: `You danced, you ate, you picked ${fmtMoney(result.local, p.currency)} off the floor. Owambe economics.` }];
}

// ---------- radio requests ----------
export function requestSong(userId: number, song: string, feeMinor: number): LogLine[] {
	const text = oneLine(song, 80);
	if (text.length < 3) throw new GameError('Artist and title, please.');
	if (!isVerified(userId)) throw new GameError('Verify your email to request a song. The DJ reads names on air.');
	const bad = textProblem(text, false);
	if (bad) throw new GameError(bad);
	const { p } = withPlayer(userId, (p, ctx) => {
		const cost = fromNaira(feeMinor, p.currency, ctx.now);
		if (p.cash < cost) throw new GameError(`A request is ${fmtMoney(cost, p.currency)}.`);
		p.cash -= cost;
		ledgerMark(p, ctx.now, 'social', 'Song request on the radio');
		p.vibes = Math.min(100, p.vibes + 5);
		if (!p.skills) p.skills = {};
		p.skills.music = (p.skills.music ?? 0) + 1;
		return null;
	});
	db.insert(schema.radioRequests).values({ city: p.city, handle: p.handle, song: text, at: Date.now() }).run();
	if (Math.random() < 0.05) db.run(sql`DELETE FROM radio_requests WHERE id NOT IN (SELECT id FROM radio_requests ORDER BY id DESC LIMIT 500)`);
	return [{ kind: 'good', text: `On air: "${text}", requested by @${p.handle}. The presenter mispronounced your name.` }];
}
export function nowPlaying(city: City) {
	return db.select().from(schema.radioRequests).where(eq(schema.radioRequests.city, city)).orderBy(desc(schema.radioRequests.id)).limit(10).all();
}

// ---------- the governor's policy of the week ----------
export function currentPolicy(): { key: string; name: string; banner: string; handle: string } | null {
	const row = db.select().from(schema.govPolicies).where(eq(schema.govPolicies.week, lagosWeek())).get();
	const pol = row ? policyOf(row.policy) : undefined;
	if (!row || !pol) return null;
	return { key: row.policy, name: pol.name, banner: pol.banner, handle: row.handle };
}
export function setPolicy(userId: number, policy: string): LogLine[] {
	const pol = policyOf(policy);
	if (!pol) throw new GameError('No such policy.');
	const gov = currentGovernor();
	const { p } = withPlayer(userId, () => null);
	if (!gov || gov.handle.toLowerCase() !== p.handle.toLowerCase()) throw new GameError('Only the sitting governor signs laws. Win first.');
	const week = lagosWeek();
	db.insert(schema.govPolicies).values({ week, policy, handle: p.handle, at: Date.now() }).onConflictDoUpdate({ target: schema.govPolicies.week, set: { policy, handle: p.handle, at: Date.now() } }).run();
	db.insert(schema.posts).values({ playerId: p.id, handle: p.handle, city: 'lagos', place: 'stateHouse', body: `📜 Executive order from Governor @${p.handle}: ${pol.banner}`, at: Date.now() }).run();
	return [{ kind: 'good', text: `Signed. ${pol.banner}.` }];
}

const CITY_NAMES: Record<City, string> = { lagos: 'Lagos', abuja: 'Abuja', ph: 'Port Harcourt', london: 'London', toronto: 'Toronto', houston: 'Houston' };

/** Players rent a billboard for a week with in-game naira: 100× the real rate card, which is the joke. */
export function bookBillboard(userId: number, slot: string, headline: string): LogLine[] {
	const def = Object.hasOwn(BILLBOARD_SLOTS, slot) ? BILLBOARD_SLOTS[slot] : undefined;
	if (!def) throw new GameError('No such slot.');
	const text = cleanText(headline).trim();
	if (text.length < 3) throw new GameError('Write a headline. Something catchy, like "Buy my bole".');
	// links, phone numbers, profanity and over-long text are refused, same rule as paid ads
	const bad = headlineProblem(text);
	if (bad) throw new GameError(bad);
	const priceMinor = def.priceNaira * 100 * 100;
	const now = Date.now();
	// one transaction: two players cannot both book the same week, and the charge lands with the booking
	return db.transaction(() => {
		const taken = db.select({ id: schema.billboards.id }).from(schema.billboards).where(and(eq(schema.billboards.slot, slot), sql`${schema.billboards.activeUntil} > ${now}`)).get();
		if (taken) throw new GameError('That board is booked this week. Try another or wait.');
		const { p } = withPlayer(userId, (p, ctx) => {
			if (def.city !== p.city) throw new GameError(`That board is in ${CITY_NAMES[def.city]}. Book one in your own city.`);
			const cost = fromNaira(priceMinor, p.currency, ctx.now);
			if (p.cash < cost) throw new GameError(`A week on ${def.name} is ${fmtMoney(cost, p.currency)} in game money.`);
			p.cash -= cost;
			ledgerMark(p, ctx.now, 'social', `Billboard: ${def.name}`);
			p.vibes = Math.min(100, p.vibes + 8);
			return null;
		});
		db.insert(schema.billboards).values({ slot, advertiser: `@${p.handle}`, headline: text, imageUrl: null, linkUrl: `/u/${p.handle}`, activeUntil: now + 7 * 86_400_000, createdAt: now }).run();
		return [{ kind: 'good', text: `Your face is on ${def.name} for a week. The whole city will see "${text}".` }] as LogLine[];
	});
}

// ---------- black tax between real players ----------
/**
 * Ask another player for money (security audit AUTHZ-3, INJ-1, ECON-5). The asker passes the ask gate (verified in
 * production, and the account as old as sending money needs: MONEY_RULES) and the ask limits; blocks refuse it; the note is cleaned and may hold no link or
 * phone number. Only people the target knows reach their feed and phone, and the push never carries the note. Asking and
 * refusing do not touch anyone's pressure: that is for the scripted black-tax events.
 */
export function askMoney(userId: number, handle: string, naira: number, note: string): LogLine[] {
	const gate = askGateProblem(userId);
	if (gate) throw new GameError(gate);
	const { p: me } = withPlayer(userId, () => null);
	const them = playerIdByHandle(handle);
	if (!them || them.id === me.id) throw new GameError('Ask somebody else.');
	if (blockedEither(me.id, them.id)) throw new GameError(`You cannot reach @${them.handle}.`);
	// Wave 0.3 (owner default): under-18s neither ask other players for money nor get asked
	if (isMinor(me, Date.now())) throw new GameError('Asking other players for money opens at 18. Everything else in Japa is yours.');
	if (minorById(them.id)) throw new GameError(`You cannot reach @${them.handle}.`);
	const amt = Math.floor(naira);
	if (!(amt >= 1000) || amt > 5_000_000) throw new GameError('Between ₦1,000 and ₦5,000,000. Be reasonable, or at least specific.');
	const text = oneLine(note, 120) || 'Please, it is urgent.';
	const bad = textProblem(text, true);
	if (bad) throw new GameError(bad);
	const open = db.select({ id: schema.moneyRequests.id }).from(schema.moneyRequests).where(and(eq(schema.moneyRequests.fromId, me.id), eq(schema.moneyRequests.toId, them.id), eq(schema.moneyRequests.status, 'pending'))).get();
	if (open) throw new GameError('You already asked them. Pressure does not need repeating.');
	const stranger = askLimits('money_requests', me.id, them.id, them.handle, me.handle);
	const row = db.insert(schema.moneyRequests).values({ fromId: me.id, toId: them.id, naira: amt, note: text, status: 'pending', at: Date.now() }).returning({ id: schema.moneyRequests.id }).get();
	if (stranger) markStranger('money_requests', row.id);
	if (stranger) return [{ kind: 'info', text: `Sent. It waits on @${them.handle}'s profile until they look.` }];
	insertFeed(db, them.id, [{ kind: 'event', text: `📲 @${me.handle} is asking for ₦${amt.toLocaleString()}: "${text.slice(0, 60)}" Answer from your profile.` }], Date.now());
	void notifyUser(them.userId, { title: `@${me.handle} needs ₦${amt.toLocaleString()}`, body: 'Open your profile to answer.', url: '/play/me' });
	return [{ kind: 'info', text: `Sent. @${them.handle} now has your problem too.` }];
}
/** pending money requests to this player, leaving out anyone either side blocked */
export function pendingMoneyRequests(playerId: number) {
	return db
		.select({ id: schema.moneyRequests.id, naira: schema.moneyRequests.naira, note: schema.moneyRequests.note, at: schema.moneyRequests.at, handle: schema.players.handle })
		.from(schema.moneyRequests)
		.innerJoin(schema.players, eq(schema.players.id, schema.moneyRequests.fromId))
		.where(and(eq(schema.moneyRequests.toId, playerId), eq(schema.moneyRequests.status, 'pending'), sql`NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.player_id = ${playerId} AND b.blocked_id = ${schema.moneyRequests.fromId}) OR (b.player_id = ${schema.moneyRequests.fromId} AND b.blocked_id = ${playerId}))`))
		.all();
}
export function answerMoney(userId: number, requestId: number, send: boolean): LogLine[] {
	const { p: me } = withPlayer(userId, () => null);
	const r = db.select().from(schema.moneyRequests).where(and(eq(schema.moneyRequests.id, requestId), eq(schema.moneyRequests.toId, me.id), eq(schema.moneyRequests.status, 'pending'))).get();
	if (!r) throw new GameError('That request is gone.');
	const from = db.select({ handle: schema.players.handle, id: schema.players.id }).from(schema.players).where(eq(schema.players.id, r.fromId)).get();
	if (!from) throw new GameError('They left the game.');
	const closeAs = (status: 'refused' | 'sent' | 'closed') => db.update(schema.moneyRequests).set({ status }).where(eq(schema.moneyRequests.id, r.id)).run();
	// a request from someone either of you blocked closes quietly: no money, no feed line
	if (blockedEither(me.id, from.id)) {
		closeAs('closed');
		return [{ kind: 'info', text: 'Request closed.' }];
	}
	if (!send) {
		// security audit ECON-5: refusing a real player costs nothing; the family's pressure comes from scripted events only
		closeAs('refused');
		insertFeed(db, from.id, [{ kind: 'bad', text: `@${me.handle} said they are "managing too". You will remember this.` }], Date.now());
		return [{ kind: 'info', text: 'You refused. They will survive.' }];
	}
	// paying is a transfer: transfer() holds the money gate (verified, account age, gifts stay, the daily cap; MONEY_RULES)
	const local = fromNaira(r.naira * 100, me.currency, Date.now());
	const { logs } = transfer(userId, from.handle, Math.round(local / (1 - 0.02)));
	closeAs('sent');
	// the family's relief comes once a game day: a ring of friends asking each other for ₦1,000 cannot farm it (ECON-4/ECON-5)
	const { result: relieved } = withPlayer(userId, (p, ctx) => {
		p.vibes = Math.min(100, p.vibes + 4);
		if ((p.cooldowns.askRelief ?? 0) > ctx.now) return false;
		p.cooldowns.askRelief = ctx.now + DAY / ctx.timeScale;
		p.pressure = Math.max(0, p.pressure - 15);
		return true;
	});
	return [...logs, { kind: 'good', text: relieved ? 'Black tax paid. "God bless you." Pressure down.' : 'Black tax paid. "God bless you."' }];
}

// ---------- public economy figures, auditable ----------
/**
 * The per-player numbers economy() adds up, read out of the state JSON. The players_econ_v1 index stores exactly these
 * expressions (bootSocialData), so economy() is a scan of that small index: no state is parsed, in JavaScript or in SQLite,
 * on the request (security audit DOS-8). The query must use the same text, so both are built from this one table.
 */
const ECON = {
	cash: "json_extract(state, '$.cash')",
	savings: "json_extract(state, '$.savings')",
	tax: "json_extract(state, '$.taxPaid')",
	currency: "json_extract(state, '$.currency')",
	car: "json_extract(state, '$.car')",
	businesses: "json_array_length(state, '$.businesses')",
	land: "json_extract(state, '$.land')",
	partner: "json_type(state, '$.partner')",
	phase: "json_extract(state, '$.phase')"
} as const;
const ECON_INDEX = `CREATE INDEX IF NOT EXISTS players_econ_v1 ON players(user_id, ${Object.values(ECON).join(', ')}, sent_home_naira)`;
/** Rates are the fixed ones the page has always used (₦ per unit: GBP 2000, CAD 1100, USD 1550). Callers memo it for PUBLIC_TTL.economy. */
const qEconomy = sqlite.prepare(`
	WITH s AS (
		SELECT players.sent_home_naira AS sent, u.verified AS verified,
			coalesce(${ECON.cash}, 0) + coalesce(${ECON.savings}, 0) AS money,
			coalesce(${ECON.tax}, 0) AS tax,
			CASE ${ECON.currency} WHEN 'NGN' THEN 1 WHEN 'GBP' THEN 2000 WHEN 'CAD' THEN 1100 ELSE 1550 END AS rate,
			coalesce(${ECON.car}, '') AS car,
			coalesce(${ECON.businesses}, 0) AS businesses,
			coalesce(${ECON.land}, 0) AS land,
			${ECON.partner} AS partner,
			${ECON.phase} AS phase
		FROM players JOIN users u ON u.id = players.user_id
	)
	SELECT count(*) AS players, coalesce(sum(verified = 1), 0) AS verified,
		coalesce(sum(money / 100.0 * rate), 0) AS supply, coalesce(sum(tax / 100.0 * rate), 0) AS tax,
		coalesce(sum(car NOT IN ('', 0)), 0) AS cars, coalesce(sum(businesses), 0) AS businesses, coalesce(sum(land), 0) AS land,
		coalesce(sum(partner IS NOT NULL AND partner NOT IN ('null', 'false')), 0) AS married,
		coalesce(sum(phase = 'abroad'), 0) AS abroad, coalesce(sum(sent), 0) AS sentHome
	FROM s`);
const qTop = sqlite.prepare('SELECT p.handle AS handle, p.score AS score, p.city AS city FROM players p JOIN users u ON u.id = p.user_id WHERE u.verified = 1 ORDER BY p.score DESC, p.id ASC LIMIT 10');
export function economy() {
	const e = qEconomy.get() as { players: number; verified: number; supply: number; tax: number; cars: number; businesses: number; land: number; married: number; abroad: number; sentHome: number };
	const top = qTop.all() as { handle: string; score: number; city: string }[];
	const ads = db.select({ views: sql<number>`coalesce(sum(${schema.billboards.views}),0)`, clicks: sql<number>`coalesce(sum(${schema.billboards.clicks}),0)`, live: sql<number>`coalesce(sum(case when ${schema.billboards.activeUntil} > ${Date.now()} then 1 else 0 end),0)` }).from(schema.billboards).get();
	return { players: e.players, verified: e.verified, supplyNaira: Math.round(e.supply), taxNaira: Math.round(e.tax), sentHome: e.sentHome, cars: e.cars, businesses: e.businesses, land: e.land, married: Math.round(e.married / 2), abroad: e.abroad, top, ads: ads ?? { views: 0, clicks: 0, live: 0 } };
}

// ---------- the cabinet ----------
export function cabinetFor(week = lagosWeek()) {
	return db.select().from(schema.cabinet).where(eq(schema.cabinet.week, week)).all();
}
export function appoint(userId: number, portfolio: string, handle: string): LogLine[] {
	const pf = portfolioOf(portfolio);
	if (!pf) throw new GameError('No such portfolio.');
	const gov = currentGovernor();
	const { p } = withPlayer(userId, () => null);
	if (!gov || gov.handle.toLowerCase() !== p.handle.toLowerCase()) throw new GameError('Only the governor appoints. Win first.');
	const them = playerIdByHandle(handle.trim().replace(/^@/, ''));
	if (!them) throw new GameError('No such player.');
	if (them.id === p.id) throw new GameError('You cannot appoint yourself. The stipend is already enough.');
	if (blockedEither(p.id, them.id)) throw new GameError(`@${them.handle} is not taking your calls.`);
	// security audit ECON-3: a seat pays ₦100,000 a week, so appointees meet the voters' rule (verified, account aged)
	if (TRUST_ENFORCED) {
		const a = account(them.userId);
		if (!a.verified || a.ageMs < ELECTION.minAccountDays * DAY) throw new GameError(`@${them.handle} cannot serve yet. Commissioners need a verified email and an account ${ELECTION.minAccountDays} days old.`);
	}
	const week = lagosWeek();
	const holds = db.select({ portfolio: schema.cabinet.portfolio }).from(schema.cabinet).where(and(eq(schema.cabinet.week, week), eq(schema.cabinet.playerId, them.id), ne(schema.cabinet.portfolio, portfolio))).get();
	if (holds) throw new GameError(`@${them.handle} is already ${portfolioOf(holds.portfolio)?.name ?? 'in the cabinet'}. One portfolio per person.`);
	// a seat whose holder already drew this week's allowance stays theirs till Saturday: no passing one stipend round the squad
	const seat = db.select({ playerId: schema.cabinet.playerId, handle: schema.cabinet.handle }).from(schema.cabinet).where(and(eq(schema.cabinet.week, week), eq(schema.cabinet.portfolio, portfolio))).get();
	if (seat && seat.playerId !== them.id) {
		const holder = db.select().from(schema.players).where(eq(schema.players.id, seat.playerId)).get();
		if (holder && (rowToState(holder).cooldowns.cabinetWeek ?? 0) >= week) throw new GameError(`@${seat.handle} already drew this week's allowance. The seat is theirs till Saturday.`);
	}
	db.insert(schema.cabinet).values({ week, portfolio, playerId: them.id, handle: them.handle, at: Date.now() }).onConflictDoUpdate({ target: [schema.cabinet.week, schema.cabinet.portfolio], set: { playerId: them.id, handle: them.handle, at: Date.now() } }).run();
	insertFeed(db, them.id, [{ kind: 'good', text: `🏛️ Governor @${p.handle} made you ${pf.name}. ${fmtMoney(CABINET_STIPEND, 'NGN')} a week, and a convoy of one.` }], Date.now());
	return [{ kind: 'good', text: `@${them.handle} is now ${pf.name}.` }];
}
export function myPortfolio(playerId: number) {
	const row = db.select().from(schema.cabinet).where(and(eq(schema.cabinet.week, lagosWeek()), eq(schema.cabinet.playerId, playerId))).get();
	return row ? (portfolioOf(row.portfolio) ?? null) : null;
}
export function claimCabinetStipend(userId: number): LogLine[] {
	const week = lagosWeek();
	const { result } = withPlayer(userId, (p, ctx) => {
		const row = db.select().from(schema.cabinet).where(and(eq(schema.cabinet.week, week), eq(schema.cabinet.playerId, p.id))).get();
		const pf = row ? portfolioOf(row.portfolio) : undefined;
		if (!row || !pf) return null;
		if ((p.cooldowns.cabinetWeek ?? 0) >= week) return null;
		if (currentGovernor()?.handle.toLowerCase() === p.handle.toLowerCase()) return null; // no double stipend from an old self-appointment
		p.cooldowns.cabinetWeek = week;
		const pay = fromNaira(CABINET_STIPEND, p.currency, ctx.now);
		p.cash += pay;
		ledgerMark(p, ctx.now, 'gift', "Commissioner's allowance");
		return { kind: 'money', text: `${pf.emoji} Commissioner's allowance: +${fmtMoney(pay, p.currency)}. Do something about the roads.` } as LogLine;
	});
	return result ? [result] : [];
}

// ---------- who is around: players active in this city in the last 10 minutes ----------
export function peopleIn(city: City, exceptPlayerId: number, limit = 12) {
	const since = Date.now() - 10 * 60 * 1000;
	return db.select({ handle: schema.players.handle, state: schema.players.state })
		.from(schema.players)
		.where(
			and(
				eq(schema.players.city, city),
				gt(schema.players.lastTickAt, since),
				ne(schema.players.id, exceptPlayerId),
				// a block hides both ways (AUTHZ-8): the blocker no longer shows in the blocked player's city list either
				sql`NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.player_id = ${schema.players.id} AND b.blocked_id = ${exceptPlayerId}) OR (b.player_id = ${exceptPlayerId} AND b.blocked_id = ${schema.players.id}))`
			)
		)
		.orderBy(desc(schema.players.lastTickAt))
		.limit(limit)
		.all()
		.map((r) => {
			const st = JSON.parse(r.state) as { avatar?: Partial<Look>; job?: string | null };
			return { handle: r.handle, avatar: normalizeLook(st.avatar), job: st.job ?? null };
		});
}

// ---------- one-time data steps, on every boot (idempotent, after the tables exist) ----------
/**
 * 1. (gov_votes.net is added at the top of this file, before the statements are prepared.)
 * 2. Cabinet seats and laws saved under Object.prototype names before the hasOwn checks (security audit INJ-3) go.
 * 3. Squads still on a short 6-character code get a long one (AUTHZ-1). Invites that carried the old code stop working;
 *    members see the new code in the squad card.
 * 4. Messages and read markers of squads that no longer exist go (GROW-5).
 * 5. The players_econ_v1 index that economy() reads (DOS-8).
 */
function bootSocialData() {
	sqlite.prepare('DELETE FROM cabinet WHERE portfolio NOT IN (SELECT value FROM json_each(?))').run(JSON.stringify(Object.keys(PORTFOLIOS)));
	sqlite.prepare('DELETE FROM gov_policies WHERE policy NOT IN (SELECT value FROM json_each(?))').run(JSON.stringify(Object.keys(POLICIES)));
	const short = sqlite.prepare('SELECT id FROM squads WHERE length(code) < ?').all(CODE_LENGTH - 1) as { id: number }[];
	const setCode = sqlite.prepare('UPDATE squads SET code = ? WHERE id = ?');
	for (const s of short) setCode.run(freshSquadCode(), s.id);
	const dead = "channel >= 'squad:' AND channel < 'squad;' AND CAST(substr(channel, 7) AS INTEGER) NOT IN (SELECT id FROM squads)";
	sqlite.prepare(`DELETE FROM messages WHERE ${dead}`).run();
	sqlite.prepare(`DELETE FROM chat_reads WHERE ${dead}`).run();
	// 5. the economy index (DOS-8). A state that is not JSON would stop it being built: then economy() still works, slower
	try {
		sqlite.exec(ECON_INDEX);
	} catch (e) {
		console.warn(`[social] players_econ_v1 not created: ${(e as Error).message}`);
	}
	// 6. text written before the cleaning (INJ-6): bidi and invisible characters out of what is still on show
	const scrub = (table: string, col: string, where = '') => {
		const rows = sqlite.prepare(`SELECT rowid AS id, ${col} AS v FROM ${table} ${where}`).all() as { id: number; v: string }[];
		const up = sqlite.prepare(`UPDATE ${table} SET ${col} = ? WHERE rowid = ?`);
		for (const r of rows) {
			const clean = cleanText(r.v);
			if (clean !== r.v) up.run(clean.trim() || '…', r.id);
		}
	};
	sqlite.transaction(() => {
		scrub('posts', 'body');
		scrub('radio_requests', 'song');
		scrub('squads', 'name');
		scrub('gov_candidates', 'manifesto', `WHERE week >= ${lagosWeek() - 1}`);
		scrub('money_requests', 'note', "WHERE status = 'pending'");
	})();
}
bootSocialData();
