/**
 * Shared bits of the chat and players JSON API (SIM-SPEC §8.3): who is asking, the JSON POST guard (same Origin,
 * application/json: SvelteKit's CSRF check covers form posts only), rate limits and the refusal shape { error, code }.
 */
import { json } from '@sveltejs/kit';
import { sqlite } from '#lib/server/db/index.ts';
import { allow } from '#lib/server/ratelimit.ts';
import { ChatError } from '#lib/server/chat.ts';
import type { ChatRefusal } from '#lib/sim/contract.ts';

export interface Who {
	user: NonNullable<App.Locals['user']>;
	playerId: number;
}
const qPid = sqlite.prepare('SELECT id FROM players WHERE user_id = ?');
/** the logged-in user and their player, or a 401 / 404 response */
export function who(locals: App.Locals): Who | Response {
	const user = locals.user;
	if (!user) return json({ error: 'Log in first.', code: 'locked' }, { status: 401 });
	const row = qPid.get(user.id) as { id: number } | undefined;
	if (!row) return json({ error: 'No player yet.', code: 'notFound' }, { status: 404 });
	return { user, playerId: row.id };
}
/** a refusal as JSON with its status */
export const refuse = (e: ChatError) => json(e.toBody(), { status: e.status });
export const refuseCode = (code: ChatRefusal, error: string, status: number, retryMs?: number) => json(retryMs !== undefined ? { error, code, retryMs } : { error, code }, { status });
/** a token from this bucket, or the 429 to send */
export function limit(key: string, perSec: number, burst: number): Response | null {
	if (allow(key, perSec, burst)) return null;
	const retryMs = Math.ceil(1000 / Math.max(perSec, 1e-6));
	return refuseCode('slow', `Slow down small. Try again in ${Math.max(1, Math.round(retryMs / 1000))} s.`, 429, Math.min(retryMs, 3_600_000));
}
/** the body of a JSON POST from this site, or the response that refuses it */
export async function body(request: Request, url: URL): Promise<Record<string, unknown> | Response> {
	const origin = request.headers.get('origin');
	if (origin !== url.origin) return json({ error: 'Cross-site request refused.', code: 'locked' }, { status: 403 });
	if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return json({ error: 'Send JSON.', code: 'empty' }, { status: 415 });
	try {
		const b = (await request.json()) as unknown;
		return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
	} catch {
		return json({ error: 'Bad JSON.', code: 'empty' }, { status: 400 });
	}
}
export const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v) : '');
/** wraps a handler: ChatError → its JSON refusal */
export function guard(fn: () => Response | Promise<Response>): Promise<Response> {
	return Promise.resolve()
		.then(fn)
		.catch((e: unknown) => {
			if (e instanceof ChatError) return refuse(e);
			throw e;
		});
}
