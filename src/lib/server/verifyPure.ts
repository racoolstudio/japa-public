/** The pure parts of the verify flow (scripts/admin-rules.ts checks them): the masked address and the safe return path. */

/** "ri•••@gmail.example": two letters of the name (one when it is short), three dots, the whole domain */
export function maskEmail(email: string): string {
	const at = email.lastIndexOf('@');
	if (at < 1) return '•••';
	const name = email.slice(0, at);
	return `${name.slice(0, name.length > 3 ? 2 : 1)}•••${email.slice(at)}`;
}

/**
 * Where the verify link brings the player back to: a path on this site (one slash, then not another slash or a
 * backslash), no control character, at most 200 characters, and no scheme or host once parsed. Anything else is /play.
 */
export function safeNext(raw: unknown): string {
	const fallback = '/play';
	if (typeof raw !== 'string' || raw.length < 1 || raw.length > 200) return fallback;
	if (!/^\/(?![/\\])[^\s\u0000-\u001f\u007f\\]*$/.test(raw)) return fallback;
	try {
		const u = new URL(raw, 'http://japa.invalid');
		if (u.origin !== 'http://japa.invalid' || u.pathname.startsWith('//')) return fallback;
		return `${u.pathname}${u.search}${u.hash}`;
	} catch {
		return fallback;
	}
}

/** the link in the verify mail: back to `next` afterwards unless that is the default */
export function verifyLinkFor(origin: string, token: string, next?: string): string {
	const n = next ? safeNext(next) : '/play';
	return `${origin}/verify?token=${token}${n !== '/play' ? `&next=${encodeURIComponent(n)}` : ''}`;
}

