import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ctxNow, loadPlayer } from '#lib/server/players.ts';
import { bankView } from '#lib/server/ledger.ts';
import { allow } from '#lib/server/ratelimit.ts';

/**
 * The Phone's bank statement (src/lib/server/ledger.ts bankView): the logged-in player's own ledger rows for the last 30
 * or 90 game days, newest first, the balances now and before the oldest row, and the proof-of-funds view for their plan.
 * GET /api/bank?days=30|90. Only ever the caller's own rows: the player comes from the session, never from the query.
 */
export const GET: RequestHandler = ({ locals, url }) => {
	if (!locals.user) error(401, 'Log in');
	// the Phone asks on open, on a filter and after a deposit: 2 a second, 10 in a burst is plenty
	if (!allow(`bank:${locals.user.id}`, 2, 10)) error(429, 'Slow down');
	// a tick on the way in (loadPlayer), so the rows include everything due up to now
	const p = loadPlayer(locals.user.id);
	if (!p) error(404, 'No player');
	const days = url.searchParams.get('days') === '90' ? 90 : 30;
	const { now, timeScale } = ctxNow();
	return json(bankView(p, now, days, timeScale), { headers: { 'cache-control': 'no-store' } });
};
