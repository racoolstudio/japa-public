<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	import { BILLBOARD_SLOTS } from '#lib/game/config.ts';
	let { data, form }: PageProps = $props();
</script>

<div class="wrap page stack" style="padding-top: 32px">
	<a href="/" class="muted small back">← Japa</a>
	<h1>Advertise inside the game</h1>
	<p class="muted">In-world billboards that players see while they hustle. Every tap is tracked. You get the numbers.</p>
	<div class="kpi">
		<div class="card"><b>{data.stats.players.toLocaleString()}</b><span class="tiny muted">lives started</span></div>
		<div class="card"><b>{data.stats.verified.toLocaleString()}</b><span class="tiny muted">verified</span></div>
		<div class="card"><b>{data.stats.online.toLocaleString()}</b><span class="tiny muted">online now</span></div>
	</div>
	<div class="card stack" style="gap: 6px">
		<h3>Public campaign stats</h3>
		<p class="small">{data.eco.ads.live} boards live · {data.eco.ads.views.toLocaleString()} views · {data.eco.ads.clicks.toLocaleString()} taps, all time. Verified players: {data.eco.verified.toLocaleString()}. Full numbers on the <a href="/economy">economy page</a> and every live board on the <a href="/sponsors">sponsors page</a>, updated live, no hand-editing.</p>
	</div>
	<div class="card">
		<h3>Rate card</h3>
		<table class="table">
			<thead><tr><th>Slot</th><th>Where</th><th class="num">Per week</th></tr></thead>
			<tbody>
				{#each Object.entries(BILLBOARD_SLOTS) as [k, s] (k)}
					<tr><td>{s.name}</td><td class="muted small">{s.city}</td><td class="num">₦{s.priceNaira.toLocaleString()}</td></tr>
				{/each}
				<tr><td>Landing page sponsor</td><td class="muted small">everyone</td><td class="num">₦50,000</td></tr>
			</tbody>
		</table>
		<p class="tiny muted" style="margin-top: 8px">Diaspora slots (London, Toronto, Houston) reach players who are, in the game, earning in pounds and dollars. Remittance, test prep, shipping, and relocation brands: that is your audience.</p>
	</div>
	{#if form?.ok}
		<div class="card accent"><h3>Got it.</h3><p class="small">We will reply by email with payment details and the creative spec (one headline, one link, an optional square image).</p></div>
	{:else}
		<form method="POST" use:enhance class="card stack">
			{#if form?.error}<p class="bad small">{form.error}</p>{/if}
			<div><label for="business">Business</label><input id="business" name="business" required /></div>
			<div><label for="email">Email</label><input id="email" name="email" type="email" required /></div>
			<div><label for="slot">Slot</label>
				<select id="slot" name="slot">
					{#each Object.entries(BILLBOARD_SLOTS) as [k, s] (k)}<option value={k}>{s.name} · ₦{s.priceNaira.toLocaleString()}/wk</option>{/each}
					<option value="stats">Landing page sponsor · ₦50,000/wk</option>
				</select>
			</div>
			<div><label for="message">What are you promoting?</label><textarea id="message" name="message" rows="3"></textarea></div>
			<button class="btn primary">Request a slot</button>
		</form>
	{/if}
</div>
