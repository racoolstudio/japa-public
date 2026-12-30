<script lang="ts">
	/** "⚑ Report" (SIM-SPEC §6.5): a reason, then POST /api/chat/report. A chat report, not "report to immigration". */
	import { CHAT_API, type ReportReason } from '#lib/sim/contract.ts';
	import { postJSON, refusalText } from './chat.ts';

	let { handle, messageId, ondone }: { handle: string; messageId?: number; ondone?: (sent: boolean) => void } = $props();
	const REASONS: [ReportReason, string][] = [
		['child', 'A child may be at risk'],
		['selfharm', 'Someone may hurt themselves'],
		['spam', 'Spam'],
		['abuse', 'Abuse'],
		['scam', 'Scam'],
		['other', 'Something else']
	];
	let busy = $state(false);
	let done = $state(false);
	let err = $state('');
	async function send(reason: ReportReason) {
		if (busy) return;
		busy = true;
		err = '';
		const r = await postJSON<{ ok: true }>(CHAT_API.report, { handle, reason, ...(messageId ? { messageId } : {}) });
		busy = false;
		if (r.ok) {
			done = true;
			ondone?.(true);
		} else err = refusalText(r.error, { handle });
	}
</script>

<div class="rp" role="group" aria-label="Report @{handle}">
	{#if done}
		<p class="small good" role="status">Thanks. A moderator will look.</p>
	{:else}
		<p class="small"><b>Why are you reporting @{handle}?</b></p>
		<div class="reasons">
			{#each REASONS as [k, label] (k)}
				<button type="button" class="btn" disabled={busy} onclick={() => send(k)}>{label}</button>
			{/each}
		</div>
		{#if err}<p class="small bad" role="alert">{err}</p>{/if}
		{#if ondone}<button type="button" class="btn ghost" onclick={() => ondone?.(false)}>Cancel</button>{/if}
	{/if}
</div>

<style>
	.rp { display: grid; gap: 8px; }
	.reasons { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
</style>
