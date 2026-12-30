/**
 * Dead-end fixes (fix3): the three sheets that a refusal or a banner opens from anywhere in /play (the age question, the
 * pending event, "Lift your vibes"), and what they share. They live in the play layout, so they open over the map, an
 * interior (VenueStage) and the room alike; each is opened by a window event, so a toast, a banner and a button reach it.
 */
import type { SubmitFunction } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { toast } from '#lib/components/ui.ts';

export const EV_AGE = 'japa:age';
export const EV_EVENT = 'japa:event';
export const EV_VIBES = 'japa:vibes';

/** `then` runs once the question is answered (or the event dealt with): the refused tap, replayed */
export interface AgeDetail {
	then?: () => void;
}

/** opens the one-time age question over whatever the player is doing */
export function askAge(then?: () => void) {
	window.dispatchEvent(new CustomEvent<AgeDetail>(EV_AGE, { detail: { then } }));
}
/** opens the ringing phone (the pending event) over whatever the player is doing */
export function openEvent() {
	window.dispatchEvent(new CustomEvent(EV_EVENT));
}
/** opens "Lift your vibes" */
export function openVibes() {
	window.dispatchEvent(new CustomEvent(EV_VIBES));
}

/**
 * `use:enhance={actDone(...)}` for a form posted to `/play?/act` from a sheet that can sit over any page: the action's
 * own lines and refusals come up as toasts (page.form is only set on the page that owns the action), then the data
 * reloads. `done(ok)` runs after a success (true) or a refusal (false).
 */
export function actDone(opts: { busy?: (b: boolean) => void; done?: (ok: boolean) => void | Promise<void> } = {}): SubmitFunction {
	return () => {
		opts.busy?.(true);
		return async ({ result }) => {
			opts.busy?.(false);
			if (result.type === 'success') {
				const data = result.data as { logs?: { kind?: string; text: string }[] } | undefined;
				for (const l of data?.logs ?? []) toast(l.kind ?? 'info', l.text);
				await invalidateAll();
				await opts.done?.(true);
			} else if (result.type === 'failure') {
				toast('bad', String((result.data as { error?: string } | undefined)?.error ?? 'That did not save. Try again.'));
				await opts.done?.(false);
			} else toast('bad', 'No network. Try again.');
		};
	};
}
