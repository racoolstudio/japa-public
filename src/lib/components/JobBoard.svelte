<script lang="ts" module>
	import type { Sector } from '#lib/game/lotTypes.ts';
	/** the board's header words: "📋 Job board · finance, tech" */
	export const SECTOR_WORD: Record<Sector, string> = {
		street: 'street',
		food: 'food',
		beauty: 'beauty',
		security: 'security',
		finance: 'finance',
		tech: 'tech',
		health: 'health',
		education: 'teaching',
		energy: 'energy'
	};
</script>

<script lang="ts">
	/**
	 * The job board of a lot (CITY-ALIVE-SPEC §3.5, §9 E): this city's jobs in the lot's sectors, nearest workplace first.
	 * Nigeria: "Take job" is a phone call (takeJob runs here, nothing travels). Abroad: "Clock in there" travels to the
	 * workplace first (work with go and to = the job's place), then the shift view opens there. The board is a notice
	 * board: it works when the lot is closed. No job's place changes; a lot hosts the board, never the shift.
	 */
	import ActForm from '#lib/components/ActForm.svelte';
	import { ABROAD_JOBS, CAMPUS, ITEMS, NG_JOBS } from '#lib/game/config.ts';
	import { aCareer, careerFamily, studentShiftCap } from '#lib/game/engine.ts';
	import { quitLine } from '#lib/client/shiftWords.ts';
	import { autoRefusal, commuteQuote, modeShort, placeName, roadKm } from '#lib/game/location.ts';
	import { jobsFor } from '#lib/game/lots.ts';
	import { fmtMoney } from '#lib/game/money.ts';
	import type { PlayerState } from '#lib/game/types.ts';

	let { p, sectors, now, blocked = null }: { p: PlayerState; sectors: readonly Sector[]; now: number; blocked?: string | null } = $props();

	const ng = $derived(p.phase === 'ng');
	const own = <T,>(t: Record<string, T> | undefined, k: string): T | undefined => (t && Object.hasOwn(t, k) ? t[k] : undefined);
	const km = (place: string) => {
		try {
			return roadKm(p.city, p.at ?? 'home', place);
		} catch {
			return Infinity;
		}
	};
	const rows = $derived.by(() => {
		let list: ReturnType<typeof jobsFor> = [];
		try {
			list = jobsFor(p.city, sectors, p.phase);
		} catch {
			list = [];
		}
		return list.map((r) => ({ ...r, km: km(r.place) })).sort((a, b) => a.km - b.km || a.name.localeCompare(b.name));
	});
	// a library lists every sector: say so in three words, not a chip that runs off the card (gate)
	const words = $derived.by(() => {
		const all = [...new Set(sectors.map((s) => SECTOR_WORD[s]))];
		return all.length >= 4 ? 'every line of work' : all.join(', ');
	});
	const mine = $derived(ng && p.job ? own(NG_JOBS, p.job) : undefined);
	const waived = $derived(p.uni?.done ? (CAMPUS.depts[p.uni.dept]?.waives ?? []) : []);
	/** the switch confirm names what you lose, as shifts (WORK-SPEC §5.3): never a star count */
	const quits = $derived(mine ? quitLine(p, mine.name) : '');
	/** WORK-SPEC §6.12: no job switch on shift (the server refuses it too) */
	const onShift = $derived(!!p.shift);
	const canCareer = $derived(p.status !== 'student' && p.status !== 'none');
	const fare = (q: { fare: number; cur: Parameters<typeof fmtMoney>[1]; pass?: boolean; mode: string; km: number }) => (q.mode === 'walk' ? `${q.km.toFixed(1)} km` : q.pass ? 'pass' : q.fare ? fmtMoney(q.fare, q.cur) : 'free');
	const kmText = (x: number) => (Number.isFinite(x) ? `${x.toFixed(1)} km` : '');
</script>

<section class="board" data-job-board aria-label="Job board">
	<div class="row between head">
		<h3>📋 Job board</h3>
		{#if words}<span class="chip">{words}</span>{/if}
	</div>
	<p class="tiny muted">{ng ? 'Taking a job is a phone call. Nothing travels; you clock in at the workplace.' : 'Clock in there: the ride first, then the shift starts at the workplace.'}</p>
	<div class="list">
		{#each rows as r (r.key)}
			{#if ng}
				{@const j = own(NG_JOBS, r.key)}
				{@const missing = (j?.needs ?? []).filter((n) => !p.items.includes(n) && !waived.includes(n))}
				{@const isMine = p.job === r.key}
				<div class="item" data-job-row={r.key}>
					<div class="grow">
						<p><b>{r.emoji} {r.name}</b>{#if isMine}{' '}<span class="chip good">your job</span>{/if}</p>
						<p class="tiny muted">{fmtMoney(r.pay, 'NGN')} a shift · at {placeName(p.city, r.place)}{kmText(r.km) ? `, ${kmText(r.km)}` : ''}{(j?.needs ?? []).length ? ` · needs ${(j?.needs ?? []).map((n) => own(ITEMS, n)?.name ?? n).join(', ')}` : ''}</p>
						{#if missing.length}<p class="tiny bad">You do not have it yet.</p>{/if}
					</div>
					{#if !isMine}
						<ActForm type="takeJob" params={{ key: r.key }} cls="btn sm" label={mine ? 'Switch job' : 'Take job'} confirmText={quits} disabled={missing.length > 0 || !!blocked || onShift} title={onShift ? 'Clock out first' : (blocked ?? undefined)} />
					{/if}
				</div>
			{:else}
				{@const j = own(ABROAD_JOBS[p.city], r.key)}
				{@const locked = !!j && !j.partTime && (!canCareer || j.career !== careerFamily(p.job))}
				{@const capped = !!j && j.partTime && p.status === 'student' && p.weekShifts >= studentShiftCap(p, now)}
				{@const there = p.at === r.place}
				{@const q = !there && j ? commuteQuote(p, r.place, now, j.energy) : null}
				<div class="item" data-job-row={r.key}>
					<div class="grow">
						<p><b>{r.name}</b>{#if j}{' '}<span class="chip">{j.partTime ? 'part-time' : 'career'}</span>{/if}</p>
						<p class="tiny muted">{fmtMoney(r.pay, p.currency)} a shift · at {placeName(p.city, r.place)}{kmText(r.km) ? `, ${kmText(r.km)}` : ''}{j ? ` · −${j.energy}⚡` : ''}</p>
						{#if locked}<p class="tiny bad">{p.status === 'student' ? 'Not on a student visa.' : `Needs ${aCareer(j?.career)} background.`}</p>{/if}
						{#if capped}<p class="tiny bad">Student visa: this week's shifts are done.</p>{/if}
					</div>
					{#if there}
						<ActForm type="work" params={{ job: r.key, at: r.place }} cls="btn sm primary" label="Clock in" disabled={locked || capped || !!blocked || !!p.shift} title={blocked ?? undefined} />
					{:else if q}
						<ActForm type="work" params={{ job: r.key, go: q.mode, to: r.place }} cls="btn sm primary" label="Clock in there · {modeShort(p, q.mode)} {fare(q)}" disabled={locked || capped || !!blocked || !!p.shift} title={blocked ?? `${q.emoji} ${modeShort(p, q.mode)} to ${placeName(p.city, r.place)}, about ${q.minutes} min`} />
					{:else}
						<ActForm type="work" params={{ job: r.key, go: 'auto', to: r.place }} cls="btn sm" label={autoRefusal(p, r.place, now).split('. ')[0] || 'No way there now'} disabled={true} />
					{/if}
				</div>
			{/if}
		{:else}
			<p class="tiny muted">Nothing on the board in this line of work here.</p>
		{/each}
	</div>
</section>

<style>
	.board {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-bottom: 16px;
	}
	.head {
		gap: 8px;
		flex-wrap: wrap;
	}
	.head h3 {
		white-space: nowrap;
	}
	.head .chip {
		min-width: 0;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.board :global(.btn.sm) {
		white-space: normal;
		text-align: center;
		line-height: 1.2;
		max-width: 46%;
	}
</style>
