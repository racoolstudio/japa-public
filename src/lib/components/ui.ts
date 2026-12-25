/** Small client-side helpers shared by the /play shell: a toast bus, modal focus handling, shortcut prefs, haptics. */
import type { SubmitFunction } from '$app/forms';

export type ToastKind = 'info' | 'good' | 'bad' | 'money' | 'event';
export interface ToastDetail {
	kind: ToastKind | string;
	text: string;
	/** when set, tapping the toast runs this instead of only dismissing it */
	retry?: () => void;
}

/** Push a toast from anywhere; Toasts.svelte listens. */
export function toast(kind: ToastDetail['kind'], text: string, retry?: () => void) {
	if (typeof window === 'undefined') return;
	window.dispatchEvent(new CustomEvent<ToastDetail>('japa:toast', { detail: { kind, text, retry } }));
}

/**
 * `use:enhance={safe()}`: like the default enhance, but a dropped connection or a server crash
 * shows a "Tap to retry" toast instead of replacing the game with an error page.
 */
export function safe(opts: { after?: () => void; reset?: boolean; navigate?: boolean } = {}): SubmitFunction {
	return ({ cancel, formElement, submitter }) => {
		const retry = () => formElement.requestSubmit(submitter ?? undefined);
		if (typeof navigator !== 'undefined' && navigator.onLine === false) {
			cancel();
			toast('bad', 'No network. Tap to retry.', retry);
			return;
		}
		return async ({ result, update }) => {
			if (result.type === 'error') {
				const status = (result as { status?: number }).status;
				toast('bad', navigator.onLine === false || !status ? 'No network. Tap to retry.' : `Server wahala (${status}). Tap to retry.`, retry);
				return;
			}
			try {
				await update({ reset: opts.reset, navigate: opts.navigate });
			} catch {
				toast('bad', 'No network. Tap to retry.', retry);
				return;
			}
			opts.after?.();
		};
	};
}

/** Light haptics where the device supports it. Never throws. */
export function buzz(pattern: number | number[]) {
	try {
		if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern);
	} catch {
		/* no vibration motor, or blocked */
	}
}

export function isTyping(e: Event) {
	const t = e.target as HTMLElement | null;
	if (!t || !t.tagName) return false;
	const tag = t.tagName;
	if (tag === 'INPUT') return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color'].includes((t as HTMLInputElement).type);
	return tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

const KEYS_PREF = 'japa:shortcuts';
/** Single-key shortcuts can be switched off (WCAG 2.1.4). On by default. */
export function shortcutsOn(): boolean {
	try {
		return localStorage.getItem(KEYS_PREF) !== 'off';
	} catch {
		return true;
	}
}
export function setShortcuts(on: boolean) {
	try {
		localStorage.setItem(KEYS_PREF, on ? 'on' : 'off');
	} catch {
		/* private mode */
	}
	window.dispatchEvent(new CustomEvent('japa:shortcuts', { detail: on }));
}

const inertCount = new WeakMap<Element, number>();
/**
 * Makes everything matching `selectors` inert (no focus, no clicks) until the returned
 * function runs. Reference-counted, so a phone opened over a sheet does not un-inert the map.
 */
export function inertOthers(selectors: string[]): () => void {
	const els = selectors.flatMap((s) => [...document.querySelectorAll(s)]);
	for (const el of els) {
		inertCount.set(el, (inertCount.get(el) ?? 0) + 1);
		el.setAttribute('inert', '');
	}
	return () => {
		for (const el of els) {
			const n = (inertCount.get(el) ?? 1) - 1;
			inertCount.set(el, n);
			if (n <= 0) el.removeAttribute('inert');
		}
	};
}

/** Remembers what had focus, focuses `target`, and returns a function that puts focus back. */
export function moveFocus(target: HTMLElement | null | undefined): () => void {
	const before = document.activeElement as HTMLElement | null;
	queueMicrotask(() => target?.focus({ preventScroll: true }));
	return () => {
		if (before && document.contains(before) && !before.closest('[inert]')) before.focus({ preventScroll: true });
	};
}
