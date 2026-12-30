/** Idempotent schema. Keep in sync with schema.ts. */
export const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  handle TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  verify_token TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE,
  handle TEXT NOT NULL,
  state TEXT NOT NULL,
  phase TEXT NOT NULL,
  city TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  sent_home_naira INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  japa_at INTEGER,
  finished_at INTEGER,
  last_tick_at INTEGER NOT NULL,
  energy_full_at INTEGER,
  energy_notified INTEGER NOT NULL DEFAULT 0,
  decision_at INTEGER,
  decision_notified INTEGER NOT NULL DEFAULT 0,
  room_style INTEGER NOT NULL DEFAULT 0,
  room_rank INTEGER NOT NULL DEFAULT 0,
  houses INTEGER NOT NULL DEFAULT 0,
  units_let INTEGER NOT NULL DEFAULT 0,
  props_sig TEXT NOT NULL DEFAULT '',
  notice_at INTEGER,
  notice_notified INTEGER NOT NULL DEFAULT 0,
  at TEXT NOT NULL DEFAULT 'home',
  stamps TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS players_score ON players(score);
CREATE INDEX IF NOT EXISTS players_phase ON players(phase);
CREATE TABLE IF NOT EXISTS feed (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS feed_player ON feed(player_id, at);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  handle TEXT NOT NULL,
  channel TEXT NOT NULL,
  body TEXT NOT NULL,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  meta TEXT
);
CREATE INDEX IF NOT EXISTS messages_channel ON messages(channel, id);
CREATE TABLE IF NOT EXISTS transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_player_id INTEGER NOT NULL,
  to_player_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  received INTEGER NOT NULL,
  received_currency TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS billboards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slot TEXT NOT NULL,
  advertiser TEXT NOT NULL,
  headline TEXT NOT NULL,
  image_url TEXT,
  link_url TEXT NOT NULL,
  active_until INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS push_subs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  session_id TEXT
);
CREATE TABLE IF NOT EXISTS ad_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business TEXT NOT NULL,
  email TEXT NOT NULL,
  slot TEXT NOT NULL,
  message TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL,
  handle TEXT NOT NULL,
  city TEXT NOT NULL,
  place TEXT,
  body TEXT NOT NULL,
  likes INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_city ON posts(city, id);
CREATE TABLE IF NOT EXISTS post_likes (
  post_id INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  PRIMARY KEY (post_id, player_id)
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL,
  to_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS squads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  owner_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS squad_members (
  squad_id INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (squad_id, player_id)
);
CREATE TABLE IF NOT EXISTS plots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  col INTEGER NOT NULL,
  row INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  handle TEXT NOT NULL,
  until INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gov_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  handle TEXT NOT NULL,
  manifesto TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gov_votes (
  week INTEGER NOT NULL,
  voter_id INTEGER NOT NULL,
  candidate_id INTEGER NOT NULL,
  PRIMARY KEY (week, voter_id)
);
CREATE TABLE IF NOT EXISTS parties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  host_id INTEGER NOT NULL,
  host_handle TEXT NOT NULL,
  city TEXT NOT NULL,
  place TEXT NOT NULL,
  pot INTEGER NOT NULL DEFAULT 0,
  sprayed INTEGER NOT NULL DEFAULT 0,
  until INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS party_guests (
  party_id INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  picked INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (party_id, player_id)
);
CREATE TABLE IF NOT EXISTS radio_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city TEXT NOT NULL,
  handle TEXT NOT NULL,
  song TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gov_policies (
  week INTEGER PRIMARY KEY,
  policy TEXT NOT NULL,
  handle TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS money_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL,
  to_id INTEGER NOT NULL,
  naira INTEGER NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cabinet (
  week INTEGER NOT NULL,
  portfolio TEXT NOT NULL,
  player_id INTEGER NOT NULL,
  handle TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (week, portfolio)
);
CREATE TABLE IF NOT EXISTS metrics (
  day TEXT NOT NULL,
  key TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, key)
);
-- Wave 0.1 (ROADMAP §4.1): retention and the arc funnel. Per-user rows, read only as aggregates, kept 13 months
CREATE TABLE IF NOT EXISTS active_days (
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  actions INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 1,
  active_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS active_days_day ON active_days(day);
CREATE TABLE IF NOT EXISTS progress_events (
  user_id INTEGER NOT NULL,
  life INTEGER NOT NULL,
  key TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, life, key)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS progress_events_key ON progress_events(key, at);
CREATE TABLE IF NOT EXISTS tallies (
  user_id INTEGER NOT NULL,
  year INTEGER NOT NULL,
  key TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, year, key)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS activity_daily (
  day TEXT PRIMARY KEY,
  users INTEGER NOT NULL DEFAULT 0,
  actions INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 0,
  active_ms INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS progress_daily (
  day TEXT NOT NULL,
  key TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, key)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS properties (
  player_id INTEGER NOT NULL,
  prop_id INTEGER NOT NULL,
  city TEXT NOT NULL,
  area TEXT NOT NULL,
  kind TEXT NOT NULL,
  use TEXT NOT NULL,
  units INTEGER NOT NULL,
  let_units INTEGER NOT NULL,
  title TEXT NOT NULL,
  sign INTEGER NOT NULL DEFAULT 0,
  value_naira INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  since INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, prop_id)
);
CREATE INDEX IF NOT EXISTS properties_city ON properties(city, use);
CREATE TABLE IF NOT EXISTS chat_reads (
  player_id INTEGER NOT NULL,
  channel TEXT NOT NULL,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'ok',
  muted INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, channel)
);
CREATE TABLE IF NOT EXISTS dm_threads (
  channel TEXT PRIMARY KEY,
  a_id INTEGER NOT NULL,
  b_id INTEGER NOT NULL,
  started_by INTEGER NOT NULL,
  last_id INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  last_from INTEGER NOT NULL,
  last_body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dm_threads_a ON dm_threads(a_id, last_at);
CREATE INDEX IF NOT EXISTS dm_threads_b ON dm_threads(b_id, last_at);
CREATE TABLE IF NOT EXISTS blocks (
  player_id INTEGER NOT NULL,
  blocked_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (player_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id);
CREATE TABLE IF NOT EXISTS chat_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL,
  message_id INTEGER,
  channel TEXT,
  reason TEXT NOT NULL,
  at INTEGER NOT NULL
);
-- security audit GROW-6: one report per reporter, target and message a day (a repeat is dropped quietly, so a few
-- throwaway accounts cannot bury the moderator's newest-100 list), and reports older than 180 days expire
CREATE INDEX IF NOT EXISTS chat_reports_pair ON chat_reports(reporter_id, target_id, at);
CREATE INDEX IF NOT EXISTS chat_reports_at ON chat_reports(at);
CREATE TRIGGER IF NOT EXISTS chat_reports_dedup BEFORE INSERT ON chat_reports
WHEN EXISTS (SELECT 1 FROM chat_reports r WHERE r.reporter_id = NEW.reporter_id AND r.target_id = NEW.target_id AND r.message_id IS NEW.message_id AND r.at > NEW.at - 86400000)
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS chat_reports_expire AFTER INSERT ON chat_reports
BEGIN DELETE FROM chat_reports WHERE at < NEW.at - 15552000000; END;
-- the money and request caps (trust.ts, social.ts) count these per player and per day
CREATE INDEX IF NOT EXISTS transfers_from_at ON transfers(from_player_id, at);
CREATE INDEX IF NOT EXISTS parties_host ON parties(host_id, created_at);
CREATE INDEX IF NOT EXISTS money_requests_to ON money_requests(to_id, at);
CREATE INDEX IF NOT EXISTS money_requests_from ON money_requests(from_id, to_id, at);
CREATE INDEX IF NOT EXISTS relations_to ON relations(to_id, at);
CREATE INDEX IF NOT EXISTS relations_from ON relations(from_id, to_id, at);
-- Place chats (docs/PLACE-CHAT-SPEC.md §5.1). These tables are backed up, so they hold no place-chat words, audio, note
-- ids or keys: the chats themselves live in data/placechat/ (src/lib/server/placechat/store.ts), never backed up.
-- A place_rooms row exists only while the owner has switched a room (a row made on the first post would be a timestamp
-- of activity at a place, in the backups).
CREATE TABLE IF NOT EXISTS place_rooms (
  channel TEXT PRIMARY KEY,
  voice TEXT NOT NULL DEFAULT 'on',
  text TEXT NOT NULL DEFAULT 'on',
  note TEXT,
  changed_by INTEGER NOT NULL,
  changed_at INTEGER NOT NULL
);
-- mute a person (rooms and place chats); player ids, moved with blocks on a new life (chat.ts moveChatsToNewLife)
CREATE TABLE IF NOT EXISTS chat_mutes (
  player_id INTEGER NOT NULL,
  muted_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (player_id, muted_id)
);
-- scope: 'voice' | 'place' (no posting in place chats) | 'chat' (no posting anywhere); until null: until lifted;
-- reason 'underage' = "treat as under 18" (fails every place-chat age check); by_user_id null: the automatic pause
CREATE TABLE IF NOT EXISTS chat_bans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  scope TEXT NOT NULL,
  until INTEGER,
  reason TEXT NOT NULL,
  by_user_id INTEGER,
  at INTEGER NOT NULL,
  lifted_at INTEGER
);
CREATE INDEX IF NOT EXISTS chat_bans_user ON chat_bans(user_id, scope);
-- global switches: 'voice' (off, staff, listen, on) and 'place' (on, readonly, off); no row: on in dev, off live
CREATE TABLE IF NOT EXISTS app_flags (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL, by_user_id INTEGER);
-- the moderators' log: which account, which action, when; never the words of a message (admin_user_id 0: the system)
CREATE TABLE IF NOT EXISTS mod_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_user_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  target_user_id INTEGER,
  case_ref TEXT,
  note TEXT,
  at INTEGER NOT NULL
);
-- the bank statement (src/lib/server/ledger.ts): one row per change to a player's cash or savings, written by players.ts
-- persist(), the one save path. at: real time of the write; game_at: when the money moved in the game. Amounts are minor
-- units of currency; cash and savings are the balances after the row. who: the other player's handle (P2P money only).
-- Rows older than 180 days (real time) are pruned by the scheduler (push.ts startScheduler).
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  game_at INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  d_cash INTEGER NOT NULL,
  d_savings INTEGER NOT NULL,
  currency TEXT NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  who TEXT,
  cash INTEGER NOT NULL,
  savings INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ledger_player ON ledger(player_id, id);
CREATE INDEX IF NOT EXISTS ledger_at ON ledger(at);
-- erase scrubs a handle from other players' rows (P2P rows only carry one: the index stays small)
CREATE INDEX IF NOT EXISTS ledger_who ON ledger(lower(who)) WHERE who IS NOT NULL;
`;
