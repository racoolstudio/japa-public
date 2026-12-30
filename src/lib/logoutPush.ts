/**
 * Logging out also turns this browser's alerts off (INJ-2): a push subscription belongs to the browser, not to the
 * session, so without this a shared or borrowed phone kept showing the account's DM previews after "Log out".
 * Every logout form posts to /logout (the logout page, the phone sheet, /play/me), so one capture-phase listener on
 * the document covers them all: it holds the submit, tells the server to forget this browser's endpoint
 * (/api/push/unsubscribe) and drops the subscription (giving up after a moment, so logging out never hangs), then
 * sends the same form on with the same button ("everywhere" included). The server also deletes the session's
 * subscriptions on logout by itself, so a click before the page has started up is still covered there.
 */
const GIVE_UP_MS = 1500;

async function dropSubscription() {
	try {
		const reg = await navigator.serviceWorker.getRegistration();
		const sub = await reg?.pushManager?.getSubscription();
		if (!sub) return;
		// the server forgets this endpoint first (the endpoint is the proof), then the browser drops it
		await fetch('/api/push/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }), keepalive: true }).catch(() => {});
		await sub.unsubscribe();
	} catch {
		// no service worker, no permission, or a browser without push: nothing to drop
	}
}

const isLogout = (form: HTMLFormElement) => {
	if (form.method.toLowerCase() !== 'post') return false;
	try {
		return new URL(form.action, location.href).pathname === '/logout';
	} catch {
		return false;
	}
};

/** Installs the listener; returns the remover. */
export function unsubscribePushOnLogout(): () => void {
	if (typeof document === 'undefined' || !('serviceWorker' in navigator)) return () => {};
	let resubmitting = false;
	const onSubmit = (e: SubmitEvent) => {
		const form = e.target;
		if (resubmitting || !(form instanceof HTMLFormElement) || !isLogout(form)) return;
		e.preventDefault();
		e.stopPropagation();
		const submitter = e.submitter instanceof HTMLElement ? e.submitter : null;
		const send = () => {
			resubmitting = true;
			try {
				if (submitter) form.requestSubmit(submitter);
				else form.requestSubmit();
			} finally {
				resubmitting = false;
			}
		};
		// sent on from a fresh task: when there is nothing to drop the promise settles in microtasks, still inside this
		// submit event, and Chromium silently ignores a requestSubmit made while a submit event is being dispatched
		void Promise.race([dropSubscription(), new Promise((r) => setTimeout(r, GIVE_UP_MS))]).finally(() => setTimeout(send, 0));
	};
	document.addEventListener('submit', onSubmit, true);
	return () => document.removeEventListener('submit', onSubmit, true);
}
