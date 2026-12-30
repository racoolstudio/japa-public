/**
 * Asking for the verification link from a page (the verify banner, the buttons where a refusal says "verify your email",
 * the Me page): one call of the existing resendVerify action, which keeps its server limits, and honest words for what
 * it answered. Small on purpose: Toasts and the Hud are on /play's first load, the banner and the button load when shown.
 */
import { deserialize } from '$app/forms';

/** the mail's sender, as the player will see it in the inbox */
export const VERIFY_FROM = 'noreply@japa.example';
export const SENT_TEXT = `Sent. Check Inbox and Spam. It comes from ${VERIFY_FROM}`;
/** the button is "Send again" a minute after a send */
export const COOLDOWN_MS = 60_000;

const SENT_KEY = 'japa:verify-sent';
/** localStorage: the local date the banner was closed on (e2e helpers set it for specs that are not about the banner) */
export const CLOSED_KEY = 'japa:verify-closed';
const today = () => new Date().toLocaleDateString('en-CA');

/** when a link was last sent from this tab (sessionStorage: the cooldown follows the player from page to page) */
export function lastSent(): number {
	try {
		return Number(sessionStorage.getItem(SENT_KEY)) || 0;
	} catch {
		return 0;
	}
}
export function noteSent(at = Date.now()): void {
	try {
		sessionStorage.setItem(SENT_KEY, String(at));
	} catch {
		/* private mode: the cooldown lasts this page */
	}
}
/** the banner was closed today on this device (it is not shown again the same day, whoever logs in) */
export function closedToday(): boolean {
	try {
		return localStorage.getItem(CLOSED_KEY) === today();
	} catch {
		return false;
	}
}
export function closeToday(): void {
	try {
		localStorage.setItem(CLOSED_KEY, today());
	} catch {
		/* private mode: closed for this page only */
	}
}

export type LinkResult = { ok: boolean; text: string };
/**
 * POST /play/me?/resendVerify with the page the player is on (the link brings them back to it). `ok`: a mail went out;
 * otherwise `text` is what the server said (already sent, could not send, a cap) or why the call never arrived.
 */
export async function requestLink(): Promise<LinkResult> {
	let res: Response;
	try {
		res = await fetch('/play/me?/resendVerify', {
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true', accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ next: `${location.pathname}${location.search}` }),
			credentials: 'same-origin'
		});
	} catch {
		return { ok: false, text: 'No network. Try again.' };
	}
	try {
		const r = deserialize(await res.text());
		if (r.type === 'success') {
			const logs = (r.data as { logs?: unknown[] } | undefined)?.logs;
			return Array.isArray(logs) && logs.length ? { ok: true, text: SENT_TEXT } : { ok: true, text: 'Your email is already verified.' };
		}
		if (r.type === 'failure') return { ok: false, text: String((r.data as { error?: string } | undefined)?.error ?? 'Could not send it right now. Check spam, or try again in an hour.') };
		if (r.type === 'redirect') return { ok: false, text: 'Log in again to send the link.' };
	} catch {
		/* not an action answer: a proxy's page, a crash */
	}
	return { ok: false, text: 'Could not send it right now. Check spam, or try again in an hour.' };
}
