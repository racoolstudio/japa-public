/**
 * The place-chat refusal and its guard (docs/PLACE-CHAT-SPEC.md §5.3). Today's api/chat/http.ts `guard()` catches only
 * ChatError, whose status map covers only the old codes, so a place refusal would become a 500: every place route wraps
 * its handler in `placeGuard` and throws `PlaceError`. Refusals keep the chat shape `{ error, code, retryMs? }`.
 */
import { json } from '@sveltejs/kit';
import { PLACE_STATUS, placeText, type PlaceRefusal, type PlaceRefusalCode } from '#lib/sim/placeChat.ts';

export class PlaceError extends Error {
	readonly code: PlaceRefusalCode;
	readonly retryMs?: number;
	constructor(code: PlaceRefusalCode, message?: string, retryMs?: number) {
		super(message ?? placeText(code));
		this.name = 'PlaceError';
		this.code = code;
		if (retryMs !== undefined) this.retryMs = Math.max(0, Math.ceil(retryMs));
	}
	get status(): number {
		return PLACE_STATUS[this.code];
	}
	toBody(): PlaceRefusal {
		return this.retryMs !== undefined ? { error: this.message, code: this.code, retryMs: this.retryMs } : { error: this.message, code: this.code };
	}
}
/** a PlaceError from a PLACE_TEXT key ('slow.day', 'age.minor', …) with its fill */
export function placeError(code: PlaceRefusalCode, key: string = code, fill: Record<string, string | number> = {}, retryMs?: number): PlaceError {
	return new PlaceError(code, placeText(key, fill), retryMs);
}
/** a refusal as its JSON response (with Retry-After for `slow` and `full`) */
export function refusePlace(e: PlaceError): Response {
	const headers: Record<string, string> = { 'Cache-Control': 'private, no-store' };
	if (e.retryMs !== undefined && (e.code === 'slow' || e.code === 'full')) headers['Retry-After'] = String(Math.max(1, Math.ceil(e.retryMs / 1000)));
	return json(e.toBody(), { status: e.status, headers });
}
/** wraps a place route: PlaceError → its JSON refusal; anything else is a real error */
export function placeGuard(fn: () => Response | Promise<Response>): Promise<Response> {
	return Promise.resolve()
		.then(fn)
		.catch((e: unknown) => {
			if (e instanceof PlaceError) return refusePlace(e);
			throw e;
		});
}
