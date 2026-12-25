/**
 * The /play side of the shared justice path (payBail / court / jailAct). Presentation only: the server decides the
 * verdict; this file posts the calls on /play?/act (JSON back, never a navigation) and holds what came back.
 */
import { deserialize } from '$app/forms';
import { goto, invalidateAll } from '$app/navigation';
import type { JailActionKey } from '#lib/game/justice.ts';
import type { LogLine } from '#lib/game/types.ts';
import { toast } from '#lib/components/ui.ts';

type Posted = { ok: true; data: Record<string, unknown> } | { ok: false; error: string; status: number };

/** one call on /play's ?/act: JSON back */
async function post(fields: Record<string, string | number>): Promise<Posted> {
	if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, error: 'offline', status: 0 };
	try {
		const fd = new FormData();
		for (const [k, v] of Object.entries(fields)) fd.set(k, String(v));
		const res = await fetch('/play?/act', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } });
		const r = deserialize(await res.text());
		if (r.type === 'success') return { ok: true, data: (r.data ?? {}) as Record<string, unknown> };
		if (r.type === 'failure') return { ok: false, error: String((r.data as { error?: string } | undefined)?.error ?? 'Refused.'), status: r.status };
		if (r.type === 'redirect') {
			await goto(r.location);
			return { ok: false, error: 'redirect', status: 303 };
		}
		return { ok: false, error: `Server wahala (${res.status}).`, status: res.status };
	} catch {
		return { ok: false, error: 'offline', status: 0 };
	}
}

/** the court's words after a plea: the log lines the server wrote, and what they mean */
export interface Verdict {
	guilty: boolean;
	lines: string[];
	at: number;
}

export class JusticeUi {
	busy = $state<null | 'bail' | 'court' | 'jail'>(null);
	/** server clock minus this device's clock, from the last load (ms) */
	skew = $state(0);
	/** the court's verdict, shown on the justice screen until dismissed */
	verdict = $state<Verdict | null>(null);
	/** the last jail action's line */
	jailLine = $state('');
	/** an error from the justice calls (a refusal in the server's own words) */
	justiceError = $state('');
	/** the justice screen is open (it opens by itself when a stage begins; the map's card opens it again) */
	justiceOpen = $state(false);

	/** server time now, on this device's clock plus the last offset */
	now(): number {
		return Date.now() + this.skew;
	}

	/** post bail from the cell (cash, then savings) */
	async payBail(): Promise<boolean> {
		return this.#justice('bail', { type: 'payBail' });
	}
	/** the court case: a plea, a defence, and (foolishly) an envelope */
	async court(plea: 'guilty' | 'notGuilty', defence: 'legalAid' | 'lawyer', bribe: boolean): Promise<boolean> {
		return this.#justice('court', { type: 'court', plea, defence, ...(bribe ? { bribe: 1 } : {}) });
	}
	async jailAct(key: JailActionKey): Promise<boolean> {
		return this.#justice('jail', { type: 'jailAct', key });
	}
	async #justice(kind: 'bail' | 'court' | 'jail', fields: Record<string, string | number>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = kind;
		this.justiceError = '';
		const r = await post(fields);
		this.busy = null;
		if (!r.ok) {
			if (r.error === 'offline') toast('bad', 'No network. Try again.');
			else if (r.error !== 'redirect') this.justiceError = r.error;
			await invalidateAll();
			return false;
		}
		const lines = ((r.data.logs as LogLine[] | undefined) ?? []).map((l) => l.text);
		if (kind === 'court') {
			const text = lines.join(' ');
			this.verdict = { guilty: /GUILTY/.test(text) && !/NOT GUILTY/.test(text), lines, at: Date.now() };
		} else if (kind === 'jail') this.jailLine = lines.join(' ');
		await invalidateAll();
		return true;
	}
	closeVerdict() {
		this.verdict = null;
	}
}

/** the page's one controller */
export const justiceUi = new JusticeUi();
