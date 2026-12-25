import { integer, sqliteTable, text, index, primaryKey } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	email: text('email').notNull().unique(),
	handle: text('handle').notNull().unique(),
	passwordHash: text('password_hash').notNull(),
	verified: integer('verified').notNull().default(0),
	verifyToken: text('verify_token'),
	isAdmin: integer('is_admin').notNull().default(0),
	createdAt: integer('created_at').notNull(),
	lastSeenAt: integer('last_seen_at').notNull(),
	/** where the signup came from: 'score', 'score:s', 'c-refused'… (added by ensureColumn) */
	source: text('source'),
	/** place chats (PLACE-CHAT-SPEC §5.1): 0 off, else when voice notes were turned on (consent); added by ensureColumn */
	voiceOn: integer('voice_on').notNull().default(0),
	/** the voice-note notice version shown when they were turned on (PLACE_CHAT.noticeVersion) */
	voiceNotice: integer('voice_notice').notNull().default(0)
});

export const sessions = sqliteTable('sessions', {
	id: text('id').primaryKey(),
	userId: integer('user_id').notNull(),
	expiresAt: integer('expires_at').notNull()
});

export const players = sqliteTable(
	'players',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id').notNull().unique(),
		handle: text('handle').notNull(),
		/** full PlayerState as JSON; the columns below are denormalised for queries */
		state: text('state').notNull(),
		phase: text('phase').notNull(),
		city: text('city').notNull(),
		score: integer('score').notNull().default(0),
		sentHomeNaira: integer('sent_home_naira').notNull().default(0),
		createdAt: integer('created_at').notNull(),
		japaAt: integer('japa_at'),
		finishedAt: integer('finished_at'),
		lastTickAt: integer('last_tick_at').notNull(),
		energyFullAt: integer('energy_full_at'),
		energyNotified: integer('energy_notified').notNull().default(0),
		decisionAt: integer('decision_at'),
		decisionNotified: integer('decision_notified').notNull().default(0),
		/** Japa Home (HOME-SPEC §5.6, §7): Style 0-100 of the room in `city`, and its rank (0 squat/couch .. 3 flat) */
		roomStyle: integer('room_style').notNull().default(0),
		roomRank: integer('room_rank').notNull().default(0),
		/** Japa Houses (PROPERTY-SPEC §1.5): homes owned and units let (profile chip, landing count, Rich List) */
		houses: integer('houses').notNull().default(0),
		unitsLet: integer('units_let').notNull().default(0),
		/** a hash of what the properties rows show; the rows are re-synced only when it changes */
		propsSig: text('props_sig').notNull().default(''),
		/** push 24 h (÷ TIME_SCALE) before a quit notice ends, once per notice */
		noticeAt: integer('notice_at'),
		noticeNotified: integer('notice_notified').notNull().default(0),
		/** Japa Sim (SIM-SPEC §8.1): denorm of state.at (people here, place counts) and state.stamps as a comma list (the chat gate) */
		at: text('at').notNull().default('home'),
		stamps: text('stamps').notNull().default('')
	},
	(t) => [index('players_score').on(t.score), index('players_phase').on(t.phase), index('players_room').on(t.city, t.roomRank, t.roomStyle), index('players_at').on(t.city, t.at, t.lastTickAt)]
);

/** the bank statement: one row per change to cash or savings (src/lib/server/ledger.ts; migrate.ts has the why) */
export const ledger = sqliteTable(
	'ledger',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		playerId: integer('player_id').notNull(),
		at: integer('at').notNull(),
		gameAt: integer('game_at').notNull(),
		amount: integer('amount').notNull(),
		dCash: integer('d_cash').notNull(),
		dSavings: integer('d_savings').notNull(),
		currency: text('currency').notNull(),
		kind: text('kind').notNull(),
		label: text('label').notNull(),
		who: text('who'),
		cash: integer('cash').notNull(),
		savings: integer('savings').notNull()
	},
	(t) => [index('ledger_player').on(t.playerId, t.id), index('ledger_at').on(t.at)]
);

export const feed = sqliteTable(
	'feed',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		playerId: integer('player_id').notNull(),
		at: integer('at').notNull(),
		kind: text('kind').notNull(),
		text: text('text').notNull()
	},
	(t) => [index('feed_player').on(t.playerId, t.at)]
);

export const messages = sqliteTable(
	'messages',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id').notNull(),
		handle: text('handle').notNull(),
		channel: text('channel').notNull(),
		body: text('body').notNull(),
		at: integer('at').notNull(),
		/** SIM-SPEC §8.1: 'text' | 'squadInvite' */
		kind: text('kind').notNull().default('text'),
		/** JSON: { code, squad } for invites */
		meta: text('meta')
	},
	(t) => [index('messages_channel').on(t.channel, t.id), index('messages_user').on(t.userId)]
);

export const transfers = sqliteTable('transfers', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	fromPlayerId: integer('from_player_id').notNull(),
	toPlayerId: integer('to_player_id').notNull(),
	amount: integer('amount').notNull(),
	currency: text('currency').notNull(),
	received: integer('received').notNull(),
	receivedCurrency: text('received_currency').notNull(),
	at: integer('at').notNull()
});

export const billboards = sqliteTable('billboards', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	slot: text('slot').notNull(),
	advertiser: text('advertiser').notNull(),
	headline: text('headline').notNull(),
	imageUrl: text('image_url'),
	linkUrl: text('link_url').notNull(),
	activeUntil: integer('active_until').notNull(),
	createdAt: integer('created_at').notNull(),
	clicks: integer('clicks').notNull().default(0),
	views: integer('views').notNull().default(0)
});

export const pushSubs = sqliteTable('push_subs', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	endpoint: text('endpoint').notNull().unique(),
	p256dh: text('p256dh').notNull(),
	auth: text('auth').notNull(),
	createdAt: integer('created_at').notNull(),
	/** the session that turned these alerts on: logging out of it removes the row (INJ-2); null on rows from before */
	sessionId: text('session_id')
});

export const adRequests = sqliteTable('ad_requests', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	business: text('business').notNull(),
	email: text('email').notNull(),
	slot: text('slot').notNull(),
	message: text('message'),
	createdAt: integer('created_at').notNull(),
	/** new, replied, booked or declined (added by ensureColumn; src/lib/server/adRequests.ts) */
	status: text('status').notNull().default('new')
});

export const posts = sqliteTable(
	'posts',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		playerId: integer('player_id').notNull(),
		handle: text('handle').notNull(),
		city: text('city').notNull(),
		place: text('place'),
		body: text('body').notNull(),
		likes: integer('likes').notNull().default(0),
		at: integer('at').notNull()
	},
	(t) => [index('posts_city').on(t.city, t.id)]
);

export const postLikes = sqliteTable('post_likes', {
	postId: integer('post_id').notNull(),
	playerId: integer('player_id').notNull()
});

export const reports = sqliteTable('reports', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	reporterId: integer('reporter_id').notNull(),
	targetId: integer('target_id').notNull(),
	outcome: text('outcome').notNull(),
	at: integer('at').notNull()
});

export const relations = sqliteTable('relations', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	fromId: integer('from_id').notNull(),
	toId: integer('to_id').notNull(),
	kind: text('kind').notNull(),
	status: text('status').notNull(),
	at: integer('at').notNull()
});

export const squads = sqliteTable('squads', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	name: text('name').notNull(),
	code: text('code').notNull().unique(),
	ownerId: integer('owner_id').notNull(),
	createdAt: integer('created_at').notNull()
});

export const squadMembers = sqliteTable('squad_members', {
	squadId: integer('squad_id').notNull(),
	playerId: integer('player_id').notNull(),
	joinedAt: integer('joined_at').notNull()
});

export const plots = sqliteTable('plots', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	city: text('city').notNull(),
	col: integer('col').notNull(),
	row: integer('row').notNull(),
	playerId: integer('player_id').notNull(),
	handle: text('handle').notNull(),
	until: integer('until').notNull()
});

export const govCandidates = sqliteTable('gov_candidates', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	week: integer('week').notNull(),
	playerId: integer('player_id').notNull(),
	handle: text('handle').notNull(),
	manifesto: text('manifesto').notNull(),
	at: integer('at').notNull()
});

export const govVotes = sqliteTable('gov_votes', {
	week: integer('week').notNull(),
	voterId: integer('voter_id').notNull(),
	candidateId: integer('candidate_id').notNull()
});

export const parties = sqliteTable('parties', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	hostId: integer('host_id').notNull(),
	hostHandle: text('host_handle').notNull(),
	city: text('city').notNull(),
	place: text('place').notNull(),
	pot: integer('pot').notNull().default(0),
	sprayed: integer('sprayed').notNull().default(0),
	until: integer('until').notNull(),
	createdAt: integer('created_at').notNull()
});

export const partyGuests = sqliteTable('party_guests', {
	partyId: integer('party_id').notNull(),
	playerId: integer('player_id').notNull(),
	picked: integer('picked').notNull().default(0)
});

export const radioRequests = sqliteTable('radio_requests', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	city: text('city').notNull(),
	handle: text('handle').notNull(),
	song: text('song').notNull(),
	at: integer('at').notNull()
});

export const govPolicies = sqliteTable('gov_policies', {
	week: integer('week').primaryKey(),
	policy: text('policy').notNull(),
	handle: text('handle').notNull(),
	at: integer('at').notNull()
});

export const moneyRequests = sqliteTable('money_requests', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	fromId: integer('from_id').notNull(),
	toId: integer('to_id').notNull(),
	naira: integer('naira').notNull(),
	note: text('note').notNull(),
	status: text('status').notNull(),
	at: integer('at').notNull()
});

export const cabinet = sqliteTable('cabinet', {
	week: integer('week').notNull(),
	portfolio: text('portfolio').notNull(),
	playerId: integer('player_id').notNull(),
	handle: text('handle').notNull(),
	at: integer('at').notNull()
});

/** Anonymous daily counters: shares, quiz runs, arrivals from shared links. No user, no IP. */
export const metrics = sqliteTable('metrics', {
	day: text('day').notNull(),
	key: text('key').notNull(),
	n: integer('n').notNull().default(0)
});

/**
 * Wave 0.1 (ROADMAP §4.1): one row per account and Lagos day it was active. A gap of more than 30 min starts a new session;
 * active_ms adds each gap capped at 5 min, so an idle tab does not count. Written by metrics.ts noteActive (players.ts calls
 * it on actions and page loads). Per-user rows are kept 13 months, then rolled into activity_daily (metrics.ts prune);
 * read only as aggregates (the /admin Retention tab), never per person.
 */
export const activeDays = sqliteTable(
	'active_days',
	{
		userId: integer('user_id').notNull(),
		/** Lagos YYYY-MM-DD */
		day: text('day').notNull(),
		firstAt: integer('first_at').notNull(),
		lastAt: integer('last_at').notNull(),
		actions: integer('actions').notNull().default(0),
		sessions: integer('sessions').notNull().default(1),
		activeMs: integer('active_ms').notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.userId, t.day] }), index('active_days_day').on(t.day)]
);
/** Wave 0.1: each step of the arc once per life (`life` is the life's players.id); the engine names the steps (PROGRESS_KEYS) */
export const progressEvents = sqliteTable(
	'progress_events',
	{
		userId: integer('user_id').notNull(),
		life: integer('life').notNull(),
		key: text('key').notNull(),
		at: integer('at').notNull()
	},
	(t) => [primaryKey({ columns: [t.userId, t.life, t.key] }), index('progress_events_key').on(t.key, t.at)]
);
/** Wave 0.1: what Japa Wrapped reads, per account and Lagos year (shifts, plates, owambes, black tax, refusals by reason) */
export const tallies = sqliteTable(
	'tallies',
	{
		userId: integer('user_id').notNull(),
		year: integer('year').notNull(),
		key: text('key').notNull(),
		n: integer('n').notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.userId, t.year, t.key] })]
);
/** Wave 0.1, owner question 13: active_days past 13 months, rolled up per Lagos day (no user) before the rows are deleted */
export const activityDaily = sqliteTable('activity_daily', {
	day: text('day').primaryKey(),
	users: integer('users').notNull().default(0),
	actions: integer('actions').notNull().default(0),
	sessions: integer('sessions').notNull().default(0),
	activeMs: integer('active_ms').notNull().default(0)
});
/** Wave 0.1: progress_events past 13 months, counted per Lagos day and step (no user) before the rows are deleted */
export const progressDaily = sqliteTable(
	'progress_daily',
	{
		day: text('day').notNull(),
		key: text('key').notNull(),
		n: integer('n').notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.day, t.key] })]
);

/**
 * Japa Houses (PROPERTY-SPEC §1.5): one row per property, denormalised from the player's state (which is the truth)
 * for map pins and aggregates only. Rewritten by players.ts persist() when props_sig changes. No money per row is shown.
 */
export const properties = sqliteTable(
	'properties',
	{
		playerId: integer('player_id').notNull(),
		propId: integer('prop_id').notNull(),
		city: text('city').notNull(),
		area: text('area').notNull(),
		/** PROPERTIES key */
		kind: text('kind').notNull(),
		use: text('use').notNull(),
		units: integer('units').notNull(),
		letUnits: integer('let_units').notNull(),
		title: text('title').notNull(),
		sign: integer('sign').notNull().default(0),
		/** quick-sale value, naira major units; aggregates only, never shown per row */
		valueNaira: integer('value_naira').notNull(),
		hidden: integer('hidden').notNull().default(0),
		since: integer('since').notNull(),
		updatedAt: integer('updated_at').notNull()
	},
	(t) => [primaryKey({ columns: [t.playerId, t.propId] }), index('properties_city').on(t.city, t.use)]
);

// ---------- Japa Sim chat (SIM-SPEC §8.1) ----------
/** one row per player and thread they have read (or been asked into) */
export const chatReads = sqliteTable(
	'chat_reads',
	{
		playerId: integer('player_id').notNull(),
		channel: text('channel').notNull(),
		lastReadId: integer('last_read_id').notNull().default(0),
		/** ok | request | archived */
		state: text('state').notNull().default('ok'),
		muted: integer('muted').notNull().default(0),
		updatedAt: integer('updated_at').notNull()
	},
	(t) => [primaryKey({ columns: [t.playerId, t.channel] })]
);
/** one row per DM pair: dm:a:b with a < b (player ids) */
export const dmThreads = sqliteTable(
	'dm_threads',
	{
		channel: text('channel').primaryKey(),
		aId: integer('a_id').notNull(),
		bId: integer('b_id').notNull(),
		startedBy: integer('started_by').notNull(),
		lastId: integer('last_id').notNull(),
		lastAt: integer('last_at').notNull(),
		lastFrom: integer('last_from').notNull(),
		lastBody: text('last_body').notNull()
	},
	(t) => [index('dm_threads_a').on(t.aId, t.lastAt), index('dm_threads_b').on(t.bId, t.lastAt)]
);
export const blocks = sqliteTable(
	'blocks',
	{
		playerId: integer('player_id').notNull(),
		blockedId: integer('blocked_id').notNull(),
		at: integer('at').notNull()
	},
	(t) => [primaryKey({ columns: [t.playerId, t.blockedId] }), index('blocks_blocked').on(t.blockedId)]
);
/** chat reports for a moderator (the admin page lists them); separate from the game's report to immigration */
export const chatReports = sqliteTable('chat_reports', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	reporterId: integer('reporter_id').notNull(),
	targetId: integer('target_id').notNull(),
	messageId: integer('message_id'),
	channel: text('channel'),
	reason: text('reason').notNull(),
	at: integer('at').notNull()
});

// ---------------------------------------------------------------- place chats (PLACE-CHAT-SPEC §5.1; migrate.ts)
// No place-chat words, audio, note ids or keys in japa.db: those live in data/placechat/ (never backed up).

/** a row only while the owner has switched a room */
export const placeRooms = sqliteTable('place_rooms', {
	channel: text('channel').primaryKey(),
	voice: text('voice').notNull().default('on'),
	text: text('text').notNull().default('on'),
	note: text('note'),
	changedBy: integer('changed_by').notNull(),
	changedAt: integer('changed_at').notNull()
});
/** mute a person (player ids, like blocks) */
export const chatMutes = sqliteTable(
	'chat_mutes',
	{
		playerId: integer('player_id').notNull(),
		mutedId: integer('muted_id').notNull(),
		at: integer('at').notNull()
	},
	(t) => [primaryKey({ columns: [t.playerId, t.mutedId] })]
);
/** bans by account: scope voice | place | chat; reason underage = "treat as under 18"; byUserId null = the automatic pause */
export const chatBans = sqliteTable(
	'chat_bans',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: integer('user_id').notNull(),
		scope: text('scope').notNull(),
		until: integer('until'),
		reason: text('reason').notNull(),
		byUserId: integer('by_user_id'),
		at: integer('at').notNull(),
		liftedAt: integer('lifted_at')
	},
	(t) => [index('chat_bans_user').on(t.userId, t.scope)]
);
/** global switches: voice (off, staff, listen, on), place (on, readonly, off) */
export const appFlags = sqliteTable('app_flags', {
	key: text('key').primaryKey(),
	value: text('value').notNull(),
	at: integer('at').notNull(),
	byUserId: integer('by_user_id')
});
/** the moderators' log (adminUserId 0: the system); never the words of a message */
export const modActions = sqliteTable('mod_actions', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	adminUserId: integer('admin_user_id').notNull(),
	action: text('action').notNull(),
	targetUserId: integer('target_user_id'),
	caseRef: text('case_ref'),
	note: text('note'),
	at: integer('at').notNull()
});
