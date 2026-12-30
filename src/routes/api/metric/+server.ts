import type { RequestHandler } from './$types';
import { allow, clientNetwork } from '#lib/server/ratelimit.ts';
import { METRIC } from '#lib/server/publicLimits.ts';
import { bump, clientMetricKeyOk } from '#lib/server/db/metrics.ts';

const reply = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

/**
 * POST { k } counts one anonymous event (BLUEPRINT-GAPS §13). `k` must be on the browser allowlist in
 * metrics.ts (clientMetricKeyOk: shares, the score quiz, arrivals). The server-side keys (score:signup and
 * the engine's prop:*) are refused here, so nobody can forge them (AUTHZ-7). Nothing about the sender is
 * stored: no cookie is read or set, and the IP (its network) is only the in-memory rate-limit bucket.
 */
export const POST: RequestHandler = async ({ request, getClientAddress }) => {
	if (!allow(`metric:${clientNetwork(getClientAddress())}`, METRIC.perNet.rate, METRIC.perNet.burst)) return reply(429);
	const body = await request.text().catch(() => '');
	if (!body || body.length > 200) return reply(400);
	let k: unknown;
	try {
		k = (JSON.parse(body) as { k?: unknown } | null)?.k;
	} catch {
		return reply(400);
	}
	if (!clientMetricKeyOk(k)) return reply(400);
	bump(k);
	return reply(204);
};
