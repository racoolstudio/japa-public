<script lang="ts">
	import type { Letter } from '#lib/game/types.ts';
	import type { CardMe, ShareSource } from '#lib/share/share.ts';
	import ShareSheet from '#lib/components/ShareSheet.svelte';

	/**
	 * "Your letters" (BLUEPRINT-GAPS §3.E): the last 12 letters as little paper thumbnails, drawn in
	 * CSS so the page loads nothing extra. Tapping one opens the share preview, which is when the
	 * card kit is imported.
	 */
	let { letters, me, empty = '' }: { letters: Letter[] | undefined; me: CardMe; empty?: string } = $props();
	let open = $state<ShareSource | null>(null);
	const list = $derived((letters ?? []).slice(0, 12));
	// draw the card's face while the page is idle, so the first Share or preview prints the portrait
	$effect(() => {
		const look = me.look;
		if (!list.length || !look) return;
		let alive = true;
		const go = () => alive && import('#lib/game/portrait.ts').then((m) => m.portrait(look, 240)).catch(() => {});
		const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
		const t = idle ? idle(go, { timeout: 4000 }) : setTimeout(go, 1500);
		return () => {
			alive = false;
			if (!idle) clearTimeout(t as ReturnType<typeof setTimeout>);
		};
	});

	type Look = { cls: string; word: string; tag: string; ink: string };
	const LOOK: Record<Letter['kind'], Look> = {
		granted: { cls: 'paper', word: 'GRANTED', tag: 'Visa letter', ink: '#137d4b' },
		refused: { cls: 'paper', word: 'REFUSED', tag: 'Visa letter', ink: '#c0262d' },
		scammed: { cls: 'legal', word: 'SWORN', tag: 'Affidavit of loss', ink: '#283c8f' },
		deported: { cls: 'pass', word: 'REMOVED', tag: 'Boarding pass', ink: '#c0262d' },
		turnedBack: { cls: 'pass back', word: 'REFUSED ENTRY', tag: 'Boarding pass', ink: '#c0262d' },
		landed: { cls: 'page', word: 'ARRIVED', tag: 'Passport page', ink: '#5b2a86' },
		fx: { cls: 'news', word: 'NAIRA ▼', tag: 'Breaking news', ink: '#d61f26' },
		quit: { cls: 'legal quit', word: 'QUIT', tag: 'Quit notice', ink: '#c0262d' },
		keys: { cls: 'legal keys', word: 'REGISTERED', tag: 'Keys', ink: '#137d4b' },
		bayo: { cls: 'legal bayo', word: 'AUDITED', tag: 'Audit of Uncle', ink: '#283c8f' }
	};
	const FLAG: Record<string, string> = { uk: '🇬🇧', ca: '🇨🇦', us: '🇺🇸' };
	const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
	const SYM: Record<string, string> = { NGN: '₦', GBP: '£', CAD: 'C$', USD: '$' };
	/** −₦800k, −£346, −₦1.2m */
	function short(minor: number | undefined, cur = 'NGN'): string {
		if (minor === undefined) return '';
		const v = Math.abs(minor) / 100;
		const n = v >= 1e9 ? `${+(v / 1e9).toFixed(1)}bn` : v >= 1e6 ? `${+(v / 1e6).toFixed(1)}m` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : Math.round(v).toLocaleString('en-GB');
		return `−${SYM[cur] ?? ''}${n}`;
	}
	const CITY: Record<string, string> = { london: 'London', toronto: 'Toronto', houston: 'Houston' };
	/** what the thumbnail is, in two or three words: "UK · refused", "−₦800k", "Toronto" */
	function label(l: Letter): string {
		const at = l.dest ? l.dest.toUpperCase() : '';
		switch (l.kind) {
			case 'granted': return `${at || 'Visa'} · granted`;
			case 'refused': return `${at || 'Visa'} · refused`;
			case 'scammed': return short(l.amount, l.cur) || 'Scammed';
			case 'deported': return `Removed${at ? ` · ${at}` : ''}`;
			case 'turnedBack': return `Turned back${at ? ` · ${at}` : ''}`;
			case 'landed': return (l.city && CITY[l.city]) || 'Landed';
			case 'fx': return short(l.amount, l.cur ?? 'GBP') || 'Naira ▼';
			case 'quit': return `Quit · ${short(l.notice?.arrears ?? l.amount, l.cur ?? 'NGN').replace('−', '') || 'owed'}`;
			case 'keys': return l.house?.how === 'mummy' ? "Mummy's house" : `Keys · ${l.house?.area ?? 'home'}`;
			case 'bayo': return `Bayo · ${short(Math.max(0, (l.bayo?.found ?? 0) - (l.bayo?.said ?? 0)), 'NGN').replace('−', '') || 'clean'}`;
		}
	}
	const describe = (l: Letter) => `${LOOK[l.kind].tag}: ${label(l)}, ${date(l.at)}. Open to share.`;
</script>

{#if list.length}
	<div class="strip" role="list" aria-label="Your letters">
		{#each list as l (l.id)}
			{@const k = LOOK[l.kind]}
			<div role="listitem">
				<button type="button" class="th {k.cls}" style="--ink: {k.ink}" onclick={() => (open = { type: 'letter', letter: l, me })} aria-label={describe(l)} data-letter={l.id}>
					<span class="top" aria-hidden="true">
						{#if k.cls === 'paper'}<i class="seal"></i><b>EMBASSY OF YOUR DREAMS</b>
						{:else if k.cls.startsWith('legal')}<b>{l.kind === 'quit' ? 'NOTICE TO QUIT' : l.kind === 'keys' ? (l.house?.title === 'cofo' ? 'C OF O' : l.house?.title === 'receipt' ? 'RECEIPT' : 'DEED OF ASSIGNMENT') : l.kind === 'bayo' ? 'AUDIT OF UNCLE' : 'AFFIDAVIT OF LOSS'}</b>
						{:else if k.cls.startsWith('pass')}<b class="band">{l.kind === 'deported' ? 'REMOVAL' : 'RETURN'}</b>
						{:else if k.cls === 'page'}<b>VISAS</b>
						{:else}<b class="red">BREAKING</b>{/if}
					</span>
					<span class="lines" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
					<span class="stamp" class:long={k.word.length > 9} aria-hidden="true">{k.word}</span>
					<span class="flag" aria-hidden="true">{l.dest ? FLAG[l.dest] : ''}</span>
				</button>
				<span class="tiny muted when" title={date(l.at)}>{label(l)}</span>
			</div>
		{/each}
	</div>
{:else if empty}
	<p class="tiny muted">{empty}</p>
{/if}

<ShareSheet source={open} onclose={() => (open = null)} />

<style>
	.strip { display: flex; gap: 10px; overflow-x: auto; padding: 4px 2px 6px; scroll-snap-type: x proximity; -webkit-overflow-scrolling: touch; }
	.strip > div { display: flex; flex-direction: column; align-items: center; gap: 4px; scroll-snap-align: start; flex: none; }
	.th { position: relative; width: 84px; height: 112px; padding: 8px 7px; border-radius: 6px; border: 1px solid var(--line); background: #f7f3e8; cursor: pointer; display: flex; flex-direction: column; gap: 6px; overflow: hidden; text-align: left; box-shadow: 0 2px 6px rgba(16, 24, 40, 0.12); transition: transform 0.12s ease; font: inherit; color: #1d2420; }
	.th:hover { transform: translateY(-2px) rotate(-1deg); }
	.th:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 70%, transparent); outline-offset: 2px; }
	.top { display: flex; align-items: center; gap: 4px; min-height: 14px; }
	.top b { font: 800 0.42rem/1.1 'Plus Jakarta Sans', system-ui, sans-serif; letter-spacing: 0.04em; color: #1f3566; }
	.top b.red { color: #fff; background: #d61f26; padding: 2px 4px; border-radius: 2px; }
	.seal { width: 14px; height: 14px; flex: none; border-radius: 50%; border: 2px solid #1f3566; box-shadow: inset 0 0 0 2px #f7f3e8, inset 0 0 0 3px #1f3566; }
	.lines { display: flex; flex-direction: column; gap: 5px; margin-top: 2px; }
	.lines i { display: block; height: 3px; border-radius: 2px; background: rgba(29, 36, 32, 0.18); }
	.lines i:nth-child(2) { width: 82%; }
	.lines i:nth-child(4) { width: 64%; }
	.stamp { position: absolute; left: 50%; top: 62%; transform: translate(-50%, -50%) rotate(-10deg); border: 2px double var(--ink); color: var(--ink); padding: 2px 5px; font: 900 0.6rem/1 'Plus Jakarta Sans', system-ui, sans-serif; letter-spacing: 0.04em; white-space: nowrap; opacity: 0.88; border-radius: 3px; }
	.flag { position: absolute; right: 5px; bottom: 3px; font-size: 0.8rem; }
	.legal { background: #f3ead3; }
	.legal .stamp { border-radius: 50%; padding: 9px 4px; }
	/* the quit notice: a grey photocopy with a square rubber stamp, not the affidavit's round one */
	.legal.quit { background: #e7e5de; }
	.legal.quit .stamp { border-radius: 3px; padding: 4px 6px; }
	/* the keys: a deed on green-ruled legal paper; Uncle Bayo's audit: two WhatsApp columns' worth of blue ink */
	.legal.keys { background: #eef3e6; }
	.legal.keys .stamp { border-radius: 3px; padding: 4px 5px; }
	.legal.bayo { background: #e9eef6; }
	.legal.bayo .stamp { border-radius: 3px; padding: 4px 6px; }
	.pass { background: #fbfaf6; padding-top: 0; }
	.pass .top { margin: 0 -7px; padding: 6px 7px; background: #b3242a; }
	.pass.back .top { background: #4c2a85; }
	.pass .top b { color: #fff; }
	.page { background: #eef0e4; }
	.page .stamp { border-radius: 4px; }
	.news { background: #111; color: #fff; }
	.news .lines i { background: rgba(255, 255, 255, 0.28); }
	.news .stamp { border: 0; background: #facc15; color: #111; transform: translate(-50%, -50%); width: calc(100% + 2px); text-align: center; border-radius: 0; }
	.stamp.long { font-size: 0.46rem; letter-spacing: 0.02em; padding: 2px 3px; }
	.when { font-size: 0.75rem; max-width: 92px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	@media (prefers-reduced-motion: reduce) { .th { transition: none; } .th:hover { transform: none; } }
</style>
