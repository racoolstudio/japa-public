<script lang="ts">
	/**
	 * /dev/tasks (WORK-SPEC §11.6): every card of a family at a level, in the real task panel, with its grades. The final
	 * button grades on this page's own action (nothing is written). `&card=<id>&dock=1` docks one card like the game.
	 */
	import { deserialize } from '$app/forms';
	import { goto } from '$app/navigation';
	import type { PageProps } from './$types';
	import type { Stars, TaskFamily, TaskResult, TaskView } from '#lib/game/tasks.ts';
	import TaskPanel from '#lib/components/TaskPanel.svelte';

	let { data }: PageProps = $props();
	let results = $state<Record<string, TaskResult | null>>({});
	let errors = $state<Record<string, string | null>>({});
	let busy = $state<string | null>(null);
	const STAR = (s: Stars) => '★'.repeat(s) + '☆'.repeat(3 - s);

	function nav(patch: Record<string, string | number | null>) {
		const u = new URL(location.href);
		for (const [k, v] of Object.entries(patch)) {
			if (v === null) u.searchParams.delete(k);
			else u.searchParams.set(k, String(v));
		}
		results = {};
		errors = {};
		void goto(u.pathname + u.search);
	}
	async function answer(id: string, picks: string[]) {
		busy = id;
		const fd = new FormData();
		fd.set('card', id);
		fd.set('level', String(data.level));
		fd.set('seed', String(data.seed));
		fd.set('city', data.city);
		fd.set('picks', picks.join(','));
		const res = await fetch('?/grade', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } });
		const r = deserialize(await res.text());
		busy = null;
		if (r.type === 'success') {
			results[id] = (r.data as { task: TaskResult }).task;
			errors[id] = null;
		} else if (r.type === 'failure') errors[id] = String((r.data as { error?: string }).error ?? 'Refused.');
	}
	const label = (v: TaskView, id: string) => v.options.find((o) => o.id === id)?.label ?? v.extra?.places?.find((p) => p.id === id)?.label ?? id;
</script>

<svelte:head><title>Tasks gallery</title></svelte:head>

{#if data.dock && data.rows[0]?.view}
	{@const row = data.rows[0]}
	<div class="stage" data-dev-dock>
		<p class="fake">{row.id} · {row.kind} · L{data.level} · {row.city}</p>
		<TaskPanel
			view={row.view!}
			result={results[row.id] ?? null}
			error={errors[row.id] ?? null}
			busy={busy === row.id}
			family={row.family as TaskFamily}
			abroad={!['lagos', 'abuja', 'ph'].includes(row.city)}
			onanswer={(p) => answer(row.id, p)}
			onpass={() => (results[row.id] = null)}
			ondone={() => (results[row.id] = null)}
		/>
	</div>
{:else}
	<main class="gal">
		<h1>Tasks gallery</h1>
		<p class="muted small">Dev only. Cards dealt with a dev salt, as the game deals them. Picks grade here; nothing is saved. Tips on this page are a sample.</p>
		<div class="ctl">
			<label>Family
				<select value={data.family} onchange={(e) => nav({ family: e.currentTarget.value, card: null })}>
					{#each data.families as f (f)}<option value={f}>{f} ({data.counts[f] ?? 0})</option>{/each}
				</select>
			</label>
			<label>Level
				<select value={String(data.level)} onchange={(e) => nav({ level: e.currentTarget.value })}>
					{#each [1, 2, 3, 4, 5] as l (l)}<option value={String(l)}>{l}</option>{/each}
				</select>
			</label>
			<label>City
				<select value={data.city} onchange={(e) => nav({ city: e.currentTarget.value })}>
					{#each ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'] as c (c)}<option value={c}>{c}</option>{/each}
				</select>
			</label>
			<label>Seed <input type="number" min="0" value={data.seed} onchange={(e) => nav({ seed: e.currentTarget.value })} /></label>
		</div>
		<p class="small">{data.rows.length} card{data.rows.length === 1 ? '' : 's'} at level {data.level}.</p>
		{#each data.rows as row (row.id)}
			<section class="crow" data-dev-card={row.id} data-kind={row.kind}>
				<h2><code>{row.id}</code> · {row.kind} · L{row.levels} · {row.cities} · <a href="?family={data.family}&level={data.level}&city={data.city}&seed={data.seed}&card={row.id}&dock=1">dock ›</a></h2>
				{#if row.error}
					<p class="bad">Deal failed: {row.error}</p>
				{:else if row.view}
					<div class="two">
						<TaskPanel
							view={row.view}
							result={results[row.id] ?? null}
							error={errors[row.id] ?? null}
							busy={busy === row.id}
							docked={false}
							family={row.family as TaskFamily}
							abroad={!['lagos', 'abuja', 'ph'].includes(row.city)}
							onanswer={(p) => answer(row.id, p)}
							onpass={() => (results[row.id] = null)}
							ondone={() => (results[row.id] = null)}
						/>
						<div class="grades">
							<p class="small"><b>{row.job}</b> in {row.city}{row.limit !== null ? ` · limit ${row.limit}` : ''}</p>
							{#if row.single}
								<ul>{#each row.view.options as o (o.id)}<li><span class="st">{STAR(row.single[o.id] ?? 0)}</span> {o.label}</li>{/each}</ul>
							{:else}
								<p class="small">3★: {#each row.best as b, k (k)}<span class="best">{b.map((id) => label(row.view!, id)).join(' → ')}</span>{:else}<span class="bad">none found</span>{/each}</p>
							{/if}
							{#if row.react}<ol start="0" class="tiny">{#each row.react as rx, k (k)}<li>{rx}</li>{/each}</ol>{/if}
						</div>
					</div>
				{/if}
			</section>
		{/each}
	</main>
{/if}

<style>
	.gal { max-width: 1100px; margin: 0 auto; padding: 16px; display: grid; gap: 16px; }
	.gal h1 { margin: 0; }
	.ctl { display: flex; flex-wrap: wrap; gap: 10px; }
	.ctl label { display: grid; gap: 4px; font-size: 0.8rem; }
	.ctl select, .ctl input { min-height: 44px; }
	.crow h2 { font-size: 0.95rem; margin: 0 0 8px; overflow-wrap: anywhere; }
	.two { display: grid; grid-template-columns: minmax(0, 412px) minmax(0, 1fr); gap: 16px; align-items: start; }
	@media (max-width: 760px) { .two { grid-template-columns: minmax(0, 1fr); } }
	.grades ul, .grades ol { margin: 4px 0; padding-left: 20px; }
	.grades .st { font-family: ui-monospace, monospace; color: #b7791f; }
	.best { display: block; font-weight: 600; }
	.stage { position: fixed; inset: 0; background: linear-gradient(#253049, #1b2333); }
	.fake { position: absolute; top: 12px; left: 16px; right: 16px; margin: 0; color: #e2e8f0; font-size: 0.8rem; overflow-wrap: anywhere; }
</style>
