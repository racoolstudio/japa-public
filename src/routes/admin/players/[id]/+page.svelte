<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	// the e2e waits for this before it types: a field filled before hydration is emptied again
	let mounted = $state(false);
	onMount(() => (mounted = true));
	const v = $derived(data.view);
	/** the answer of the last form: shown at the top, and the card it belongs to opens */
	const msg = $derived(form as { ok?: string; error?: string; which?: string } | null);
	const when = (t: number | null | undefined) =>
		t ? new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' }) : '–';
	const REASON_WORDS: Record<string, string> = { child: 'a child may be at risk', selfharm: 'self-harm', sexual: 'sexual', abuse: 'abuse', scam: 'scam', spam: 'spam', underage: 'seems under 18', other: 'something else' };
	const SCOPE: Record<string, string> = { chat: 'Chat', place: 'Place chats', voice: 'Voice notes' };
	let busy = $state('');
	/**
	 * a form that runs once: its button is off until the answer is back (a double tap cannot send it twice), and a form that
	 * worked is emptied (the amount and the reason are gone, so a second press has nothing to send). A refusal keeps what was typed.
	 */
	const once = (which: string) => () => {
		busy = which;
		return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: true });
			busy = '';
		};
	};
</script>

<svelte:head><title>@{v.handle} · Players · Japa admin</title></svelte:head>

<div class="wrap page stack" style="padding-top: 24px; padding-bottom: 56px" data-admin-player={v.id} data-mounted={mounted} data-sveltekit-preload-data="off">
	<a href="/admin/players" class="muted small back" data-back-players>← Players</a>
	<div class="row between wrap-row head">
		<h1 data-handle>@{v.handle}</h1>
		<span class="row wrap-row chips">
			{#if v.banned}<span class="chip bad" data-chip="banned">banned from the game</span>{/if}
			{#if v.isAdmin}<span class="chip" data-chip="admin">admin</span>{/if}
			<span class="chip" class:good={v.verified}>{v.verified ? 'email checked' : 'email not checked'}</span>
		</span>
	</div>

	{#if msg?.error}<p class="card danger small" role="alert" data-notice="error" data-which={msg.which}>{msg.error}</p>{/if}
	{#if msg?.ok}<p class="card accent small" role="status" data-notice="ok" data-which={msg.which}>{msg.ok}</p>{/if}

	<section class="card stack" data-card="account" aria-labelledby="h-account">
		<h3 id="h-account">Account</h3>
		<dl class="facts">
			<div><dt>Email</dt><dd data-fact="email">{v.email.includes('.') ? v.email : 'none we can mail'}{#if v.emailClaim}<span class="tiny muted"> (typed {v.emailClaim} at signup, but that inbox already had an account)</span>{/if}</dd></div>
			<div><dt>Joined</dt><dd data-fact="joined">{when(v.joinedAt)}</dd></div>
			<div><dt>Last seen</dt><dd data-fact="last-seen">{when(v.lastSeenAt)}</dd></div>
			<div><dt>Email checked</dt><dd data-fact="verified">{v.verified ? 'yes' : 'no'}</dd></div>
			<div><dt>Signs in with</dt><dd data-fact="sign-in">{v.signIn}</dd></div>
			<div><dt>18+ answer</dt><dd data-fact="age">{v.age}</dd></div>
		</dl>
		{#if v.banned}
			<p class="small bad" data-banned-info>Banned {when(v.banned.at)}{v.banned.by ? ` by @${v.banned.by}` : ''}. Reason the player sees: “{v.banned.reason}”.</p>
		{/if}
	</section>

	<section class="card stack" data-card="game" aria-labelledby="h-game">
		<h3 id="h-game">In the game</h3>
		{#if v.player}
			{@const p = v.player}
			<dl class="facts">
				<div><dt>City</dt><dd data-fact="city">{p.city}</dd></div>
				<div><dt>Where now</dt><dd data-fact="where">{p.where}</dd></div>
				<div><dt>Job</dt><dd data-fact="job">{p.job} · level {p.level}</dd></div>
				<div><dt>Cash</dt><dd data-fact="cash" class="money">{p.cash}</dd></div>
				<div><dt>Savings</dt><dd data-fact="savings" class="money">{p.savings}</dd></div>
				<div><dt>Net worth</dt><dd data-fact="net-worth">{p.netWorth}</dd></div>
				<div><dt>Passport stamps</dt><dd data-fact="stamps">{p.stamps.join(', ') || 'none'}</dd></div>
				<div><dt>Current shift</dt><dd data-fact="shift">{p.shift}</dd></div>
				<div><dt>Housing</dt><dd data-fact="housing">{p.housing}</dd></div>
			</dl>
			<p class="tiny muted">As saved at {when(p.tickedAt)}. Money is in {p.currency === 'NGN' ? 'naira' : p.currency}.</p>
		{:else if v.playerError}
			<p class="small bad" data-player-error>{v.playerError}</p>
		{:else}
			<p class="small muted" data-no-save>No game save: this account never started a life, or it was erased.</p>
		{/if}
	</section>

	<section class="card stack" data-card="safety" aria-labelledby="h-safety">
		<h3 id="h-safety">Chat restrictions and reports</h3>
		{#each v.chatBans as b (b.id)}
			<p class="small" data-chat-ban={b.scope}><b>{SCOPE[b.scope] ?? b.scope}: {b.until === null ? 'banned until lifted' : `muted until ${when(b.until)}`}</b> <span class="tiny muted">({b.reason}{b.by ? `, by @${b.by}` : ', automatic'}, {when(b.at)})</span></p>
		{:else}
			<p class="small muted" data-no-chat-bans>No chat ban or mute is running.</p>
		{/each}
		<p class="small" data-reports>
			Chat reports against them: <b>{v.reports.chat}</b>{v.reports.chatOpen ? ` (${v.reports.chatOpen} still open)` : ''}.
			{#each v.reports.recent as r, i (i)}<span class="chip">{REASON_WORDS[r.reason] ?? r.reason}</span> {/each}
		</p>
		<p class="small muted">In-game reports to immigration: {v.reports.immigration}.{v.reports.place !== null ? ` Place-chat cases: ${v.reports.place}.` : ''} Muted by {v.mutedBy} {v.mutedBy === 1 ? 'player' : 'players'}, blocked by {v.blockedBy}.</p>
	</section>

	<section class="card stack" data-card="actions" aria-labelledby="h-actions">
		<h3 id="h-actions">Actions</h3>
		<p class="small muted">Each action asks you to open it, give a reason (at least {data.reasonMin} characters; it goes in the moderators' log), and press the button that starts with "Yes". {#if v.isAdmin}This is an admin account: admin is managed on the server, so only the password reset is open here.{/if}</p>

		{#if !v.isAdmin}
			<!-- ============================================================ ban / unban -->
			{#if v.banned}
				<details class="act" data-act="unban" open={msg?.which === 'unban' && !!msg.error}>
					<summary>Unban from the game</summary>
					<form method="POST" action="?/unban" class="stack" use:enhance={once('unban')}>
						<p class="small muted">@{v.handle} can log in and play again. They have no session now, so they log in with their password. The ban stays in the log.</p>
						<div><label for="unban-reason">Reason</label><textarea id="unban-reason" name="reason" rows="2" required minlength={data.reasonMin} maxlength={data.reasonMax}></textarea></div>
						<button class="btn primary" name="confirm" value="yes" disabled={busy === 'unban'} data-confirm="unban">Yes, unban @{v.handle}</button>
					</form>
				</details>
			{:else}
				<details class="act" data-act="ban" open={msg?.which === 'ban' && !!msg.error}>
					<summary>Ban from the game</summary>
					<form method="POST" action="?/ban" class="stack" use:enhance={once('ban')}>
						<p class="small muted">@{v.handle} cannot log in or play, and every session of theirs ends now. When they try to log in they see a ban page with <b>the reason you type here</b> and {data.support}. You can unban them later.</p>
						<div><label for="ban-reason">Reason (the player will read it)</label><textarea id="ban-reason" name="reason" rows="2" required minlength={data.reasonMin} maxlength={data.reasonMax}></textarea></div>
						<button class="btn danger" name="confirm" value="yes" disabled={busy === 'ban'} data-confirm="ban">Yes, ban @{v.handle} from the game</button>
					</form>
				</details>
			{/if}

			<!-- ============================================================ log out everywhere -->
			<details class="act" data-act="logout" open={msg?.which === 'logout' && !!msg.error}>
				<summary>Log out everywhere</summary>
				<form method="POST" action="?/logout" class="stack" use:enhance={once('logout')}>
					<p class="small muted">Every session and push alert of @{v.handle} ends now: a lost phone, a shared laptop. They log in again with their password.</p>
					<div><label for="logout-reason">Reason</label><textarea id="logout-reason" name="reason" rows="2" required minlength={data.reasonMin} maxlength={data.reasonMax}></textarea></div>
					<button class="btn danger" name="confirm" value="yes" disabled={busy === 'logout'} data-confirm="logout">Yes, log @{v.handle} out everywhere</button>
				</form>
			</details>
		{/if}

		<!-- ============================================================ password reset -->
		<details class="act" data-act="reset" open={msg?.which === 'reset' && !!msg.error}>
			<summary>Send password reset</summary>
			<form method="POST" action="?/reset" class="stack" use:enhance={once('reset')}>
				<p class="small muted">Mails @{v.handle} the same "Reset your Japa password" link as <i>Forgot password?</i>, to {v.email.includes('.') ? v.email : 'the address on the account'}. It works once and lasts 30 minutes. The same limits apply (3 an hour, 6 a day for the account, the player's own asks included). Using the link signs out every other device.</p>
				<div><label for="reset-reason">Reason</label><textarea id="reset-reason" name="reason" rows="2" required minlength={data.reasonMin} maxlength={data.reasonMax}></textarea></div>
				<button class="btn" name="confirm" value="yes" disabled={busy === 'reset'} data-confirm="reset">Yes, send the reset link</button>
			</form>
		</details>

		{#if v.cash && !v.isAdmin}
			<!-- ============================================================ fix cash -->
			<details class="act" data-act="cash" open={msg?.which === 'cash' && !!msg.error}>
				<summary>Fix cash</summary>
				<form method="POST" action="?/cash" class="stack" use:enhance={once('cash')}>
					<input type="hidden" name="cur" value={v.player?.currency ?? ''} />
					<p class="small muted">Their cash is <b>{v.player?.cash}</b>. Type the change in <b>{v.player?.currency === 'NGN' ? 'naira' : v.player?.currency}</b> with a sign: <b>+5000</b> adds, <b>-5000</b> takes away. At most {v.cash.perAction} (or its equivalent) a time and {v.cash.perDay} a day for this player, plus and minus together ({v.cash.usedToday} used in the last 24 hours, {v.cash.leftToday} left). Cash never goes below zero. They see “Adjusted by Japa support: your reason” in their feed, so write it for them. Money you add spends but cannot be sent on to other players.</p>
					<div><label for="cash-amount">Amount, with + or − ({v.cash.symbol})</label><input id="cash-amount" name="amount" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="+5000" required maxlength="24" /></div>
					<div><label for="cash-reason">Reason (the player will read it)</label><textarea id="cash-reason" name="reason" rows="2" required minlength={data.reasonMin} maxlength={data.reasonMax}></textarea></div>
					<button class="btn danger" name="confirm" value="yes" disabled={busy === 'cash'} data-confirm="cash">Yes, change their cash</button>
				</form>
			</details>
		{/if}

		{#if !v.isAdmin}
			<!-- ============================================================ erase -->
			<details class="act erase" data-act="erase" open={msg?.which === 'erase' && !!msg.error}>
				<summary>Erase account (a data request)</summary>
				<form method="POST" action="?/erase" class="stack" use:enhance={once('erase')}>
					<p class="small muted"><b>This cannot be undone.</b> It deletes @{v.handle}'s account, sessions, push alerts, game save and everything tied to the save (feed, posts, requests, houses, plots, votes), their lines in rooms and squads, and their place-chat messages. DMs they sent stay in the other person's thread reading “deleted”. The only thing kept in the log is one entry with a hash of the handle and no handle; older log rows about them are removed. Place-chat reports where they wrote the reported message keep its text until the case closes (their name is removed), and backups made before the erase hold the account until they are rotated out. Do this only for a real data request.</p>
					<div><label for="erase-typed">Type their handle, @{v.handle}, to confirm</label><input id="erase-typed" name="typed" autocomplete="off" autocapitalize="off" spellcheck="false" required maxlength="40" /></div>
					<div><label for="erase-reason">Reason (do not type their handle or email: it is removed from the log)</label><textarea id="erase-reason" name="reason" rows="2" required minlength={data.reasonMin} maxlength={data.reasonMax}></textarea></div>
					<button class="btn danger" name="confirm" value="yes" disabled={busy === 'erase'} data-confirm="erase">Yes, erase @{v.handle} for good</button>
				</form>
			</details>
		{/if}
	</section>

	<section class="card stack" data-card="log" aria-labelledby="h-log">
		<h3 id="h-log">Recent admin actions on them</h3>
		{#each v.actions as a (a.id)}
			<div class="logrow" data-logged={a.action}>
				<p class="small"><b>{a.label}</b> <span class="tiny muted">by {a.admin ? `@${a.admin}` : 'the system'} · {when(a.at)}</span></p>
				{#if a.note}<p class="tiny muted">{a.note}</p>{/if}
			</div>
		{:else}
			<p class="tiny muted">Nothing yet.</p>
		{/each}
		<p class="tiny muted" data-views>Page opened by: {#each v.views as w, i (i)}{i ? '; ' : ''}{w.admin ? `@${w.admin}` : 'unknown'} {when(w.at)}{/each}</p>
	</section>
</div>

<style>
	.head { gap: 8px; }
	h1 { overflow-wrap: anywhere; font-size: clamp(1.6rem, 6.5vw, 2.4rem); }
	.chips { gap: 6px; }
	.facts { display: grid; gap: 8px; margin: 0; }
	.facts > div { display: grid; grid-template-columns: 7.2rem minmax(0, 1fr); gap: 10px; align-items: baseline; }
	.facts dt { color: var(--muted); font-size: 0.8125rem; }
	.facts dd { margin: 0; overflow-wrap: anywhere; }
	.logrow { display: grid; gap: 3px; padding-bottom: 8px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
	.logrow:last-of-type { border-bottom: 0; }
	.logrow p { margin: 0; }
	.act { border: 1px solid var(--line); border-radius: 12px; padding: 0 12px; background: var(--bg-2); }
	.act[open] { padding-bottom: 12px; }
	.act > summary { min-height: var(--tap); display: flex; align-items: center; cursor: pointer; font-weight: 600; }
	.act > form { margin-top: 4px; }
	.act.erase > summary { color: var(--bad); }
	textarea { width: 100%; resize: vertical; }
	.small, .tiny { overflow-wrap: anywhere; }
</style>
