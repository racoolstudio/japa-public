<script lang="ts">
	import { enhance } from '$app/forms';
	import type { Snippet } from 'svelte';
	import { toast } from '#lib/components/ui.ts';

	let {
		type,
		params = {},
		label = '',
		cls = 'btn',
		disabled = false,
		confirmText = '',
		action = '?/act',
		title = undefined,
		children
	}: {
		type: string;
		params?: Record<string, string | number>;
		label?: string;
		cls?: string;
		disabled?: boolean;
		/** when set, the first tap arms the button and shows this text; the second tap submits */
		confirmText?: string;
		action?: string;
		/** tooltip, e.g. why the button is disabled */
		title?: string;
		children?: Snippet;
	} = $props();

	let busy = $state(false);
	let armed = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** a retry from the "No network" toast skips the confirm step: the player already confirmed */
	let retrying = false;
</script>

<form
	method="POST"
	{action}
	style="display: contents"
	use:enhance={({ cancel, formElement, submitter }) => {
		if (confirmText && !armed && !retrying) {
			armed = true;
			clearTimeout(timer);
			timer = setTimeout(() => (armed = false), 4000);
			cancel();
			return;
		}
		retrying = false;
		armed = false;
		clearTimeout(timer);
		const retry = () => {
			retrying = true;
			formElement.requestSubmit(submitter ?? undefined);
		};
		if (typeof navigator !== 'undefined' && navigator.onLine === false) {
			// do not let SvelteKit swap the game for an error page; offer a retry instead
			cancel();
			toast('bad', 'No network. Tap to retry.', retry);
			return;
		}
		busy = true;
		return async ({ result, update }) => {
			try {
				if (result.type === 'error') {
					const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
					const status = (result as { status?: number }).status;
					toast('bad', offline || !status ? 'No network. Tap to retry.' : `Server wahala (${status}). Tap to retry.`, retry);
					return;
				}
				await update({ reset: false, navigate: false });
			} catch {
				toast('bad', 'No network. Tap to retry.', retry);
			} finally {
				busy = false;
			}
		};
	}}
>
	<input type="hidden" name="type" value={type} />
	{#each Object.entries(params) as [k, v] (k)}
		<input type="hidden" name={k} value={v} />
	{/each}
	<button class="{cls} {armed ? 'armed' : ''}" disabled={disabled || busy} {title}>
		{#if armed}{confirmText}{:else if children}{@render children()}{:else}{label}{/if}
	</button>
</form>
