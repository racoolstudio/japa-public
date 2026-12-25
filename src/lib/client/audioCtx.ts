/**
 * The page's one AudioContext, shared by the game's sounds (sound.svelte.ts, audio.ts) and the voice notes
 * (voice/support.ts re-exports it). Client only. Created on first use, inside a tap (never at load: Chrome warns about a
 * context made outside a gesture, and iOS starts it suspended). One context for the page's life: iOS allows only a few.
 */
let ctx: AudioContext | null = null;

/** the page's AudioContext, made now if there is none; null where the browser has no Web Audio */
export function audioContext(): AudioContext | null {
	if (typeof window === 'undefined') return null;
	if (ctx && ctx.state !== 'closed') return ctx;
	const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!C) return null;
	try {
		ctx = new C();
	} catch {
		ctx = null;
	}
	return ctx;
}

/** the context if one was made already (never makes one) */
export const contextIfAny = (): AudioContext | null => (ctx && ctx.state !== 'closed' ? ctx : null);
