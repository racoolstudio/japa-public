<script lang="ts" module>
	const ICON = 96;
	const icons = new Map<string, Promise<string>>();
	/**
	 * A catalogue piece's 3D icon (the same picture as the room editor's shop): drawn by the page's one shared
	 * offscreen renderer and cached for the session as a blob: URL. Rejects without WebGL; the row keeps its emoji.
	 */
	function pieceIcon(key: string): Promise<string> {
		const hit = icons.get(key);
		if (hit) return hit;
		const job = (async () => {
			const [{ renderOffscreen }, pieces, rb] = await Promise.all([import('#lib/scene/offscreen.ts'), import('#lib/scene/pieces.ts'), import('three/addons/geometries/RoundedBoxGeometry.js')]);
			pieces.setRoundedBox(rb.RoundedBoxGeometry);
			const blob = await renderOffscreen(
				ICON,
				ICON,
				({ THREE }) => {
					const obj = pieces.buildPiece(THREE, key, { lod: 'high' });
					const scene = new THREE.Scene();
					scene.add(new THREE.HemisphereLight(0xffffff, 0xcdbf9e, 1.1));
					const sun = new THREE.DirectionalLight(0xfffaf0, 1.5);
					sun.position.set(2, 5, 3);
					scene.add(sun, obj);
					obj.updateMatrixWorld(true);
					const box = new THREE.Box3().setFromObject(obj);
					const c = box.getCenter(new THREE.Vector3());
					const r = Math.max(0.12, box.getSize(new THREE.Vector3()).length() / 2) * 1.02;
					const cam = new THREE.OrthographicCamera(-r, r, r, -r, 0.01, 100);
					const yaw = Math.PI / 4, pitch = 0.55;
					cam.position.set(c.x + Math.sin(yaw) * Math.cos(pitch) * 20, c.y + Math.sin(pitch) * 20, c.z + Math.cos(yaw) * Math.cos(pitch) * 20);
					cam.lookAt(c);
					return { scene, camera: cam, dispose: () => pieces.releasePiece(obj) };
				},
				{ type: 'image/png', minCoverage: 0.004 }
			);
			return URL.createObjectURL(blob);
		})();
		icons.set(key, job);
		job.catch(() => icons.delete(key));
		return job;
	}
</script>

<script lang="ts">
	/**
	 * The furniture shop inside a venue (update 3, builder V): only this shop's pieces (interiors.ts shopItems,
	 * from the catalogue's `shops`), each with its price, what it does and a confirm per purchase. Buying
	 * never leaves the venue: the stage posts the room editor's own engine path (homeEdit: a buy and a box in
	 * one commit), so the piece waits in your home storage, and a link opens your room to place it.
	 * Locks mirror the server's (room.ts buyGate and the caps); the server still has the last word.
	 */
	import { tick } from 'svelte';
	import { HOME, HOME_CATALOG, itemOf, layerOf, type HomeItem } from '#lib/game/home.ts';
	import { housingKey, rankOf } from '#lib/game/room.ts';
	import { netWorthNaira } from '#lib/game/engine.ts';
	import { fmtMoney } from '#lib/game/money.ts';
	import { shopItems } from '#lib/game/interiors.ts';
	import { isNgCity, type PlayerState } from '#lib/game/types.ts';
	import { LAGOS_UTC_OFFSET_MS } from '#lib/game/config.ts';

	let {
		player,
		place,
		title,
		now,
		wide = false,
		buy,
		onclose
	}: {
		player: PlayerState;
		place: string;
		/** 'Furniture · Balogun Market' */
		title: string;
		now: number;
		wide?: boolean;
		/** posts the purchase; resolves once it has landed (toast, page data) */
		buy: (key: string) => Promise<{ ok: boolean; error?: string }>;
		onclose: () => void;
	} = $props();

	const CATS: Record<string, string> = { sleep: 'Sleep', sit: 'Seats', store: 'Storage', kitchen: 'Kitchen', power: 'Power', cooling: 'Cooling', fun: 'Fun', light: 'Lights', decor: 'Decor', wall: 'Walls', rug: 'Rugs', culture: 'Culture', abroad: 'Diaspora' };
	const RANK_NEED_NG = ['', 'Needs your own room', 'Needs a self-con', 'Needs a flat'];
	const RANK_NEED_AB = ['', 'Needs your own room', 'Needs a private room', 'Needs a studio'];

	const cur = $derived(player.currency);
	const items = $derived(shopItems(player, place));
	const cats = $derived([...new Set(items.map((x) => x.it.cat))]);
	let cat = $state<string | null>(null);
	const list = $derived(cat ? items.filter((x) => x.it.cat === cat) : items);

	const rank = $derived(rankOf(player.city, housingKey(player.city, player.housing)));
	const mine = $derived((player.pieces ?? []).filter((c) => c.city === player.city));
	// the room cap counts what the server counts (room.ts applyHomeOps): every piece here but utilities
	const counted = $derived(mine.filter((c) => layerOf(itemOf(c.key) ?? HOME_CATALOG.plant) !== 'utility').length);
	const worth = $derived(netWorthNaira(player, now) / 100);

	/** why it cannot be bought now (the server's own gates, in its order), or null */
	function lockOf(key: string, it: HomeItem, price: number): string | null {
		if (rank < it.min) return rank === 0 ? 'Get a room first: you are squatting' : (isNgCity(player.city) ? RANK_NEED_NG : RANK_NEED_AB)[it.min];
		const n = it.needs;
		if (n?.milestone && !player.milestones.includes(n.milestone)) return 'Earn it first';
		if (n?.minNetWorthNaira && worth < n.minNetWorthNaira) return `Net worth ₦${n.minNetWorthNaira >= 1e6 ? `${n.minNetWorthNaira / 1e6}m` : n.minNetWorthNaira.toLocaleString()} and up`;
		if (n?.months && !n.months.includes(new Date(now + LAGOS_UTC_OFFSET_MS).getUTCMonth())) return 'Not in season';
		if (n?.jet && !player.jet) return 'Jet owners only';
		const max = it.max ?? 2;
		if (mine.filter((c) => c.key === key).length >= max) return max === 1 ? 'You have one' : `You have ${max}: the most a home takes`;
		if (layerOf(it) !== 'utility' && counted >= HOME.capByRank[rank]) return `Your room holds ${HOME.capByRank[rank]} things: sell one first`;
		if (player.cash < price) return `You have ${fmtMoney(player.cash, cur)}`;
		return null;
	}
	/** a few words on what a piece does at home */
	function fxLine(it: HomeItem): string {
		const fx = (player.phase === 'abroad' && it.fxAbroad) || it.fx;
		const out: string[] = [];
		if (fx.sleep) out.push(`+${fx.sleep}⚡ max energy`);
		if (fx.seats) out.push(`${fx.seats} seat${fx.seats === 1 ? '' : 's'}`);
		if (fx.vibes) out.push(`+${fx.vibes}✨ a week`);
		if (fx.cookFree) out.push('cook for free');
		else if (fx.cook) out.push('better cooking');
		if (fx.belleSlow) out.push('food keeps longer');
		if (fx.hs) out.push('you stay fresh longer');
		if (fx.heating) out.push('warm in winter');
		if (fx.study) out.push('study faster');
		if (fx.bathe) out.push('better baths');
		if (fx.net) out.push('no mosquitoes');
		if (fx.noBill) out.push('no estimated bills');
		if (fx.light) out.push('light');
		if (fx.party) out.push('parties');
		if (it.src) out.push(`powers ${it.src.W} W`);
		return out.slice(0, 3).join(' · ');
	}

	let armed = $state<string | null>(null);
	let buying = $state<string | null>(null);
	let errors = $state<Record<string, string>>({});
	let done = $state<{ name: string; emoji: string } | null>(null);
	let iconUrl = $state<Record<string, string>>({});
	let sheet = $state<HTMLElement | null>(null);

	// the 3D icons, a few at a time as the list shows them (the emoji until each is drawn)
	$effect(() => {
		const keys = list.map((x) => x.key);
		let gone = false;
		(async () => {
			for (const k of keys) {
				if (gone) return;
				if (iconUrl[k]) continue;
				try {
					const u = await pieceIcon(k);
					if (!gone) iconUrl = { ...iconUrl, [k]: u };
				} catch {
					/* no WebGL: the emoji stays */
				}
			}
		})();
		return () => { gone = true; };
	});
	$effect(() => {
		void sheet;
		tick().then(() => sheet?.querySelector<HTMLElement>('.x')?.focus({ preventScroll: true }));
	});

	async function tap(key: string, it: HomeItem) {
		if (buying) return;
		if (armed !== key) { armed = key; return; }
		armed = null;
		buying = key;
		if (errors[key]) errors = Object.fromEntries(Object.entries(errors).filter(([k]) => k !== key));
		try {
			const r = await buy(key);
			if (r.ok) done = { name: it.name, emoji: it.emoji };
			else errors = { ...errors, [key]: r.error ?? 'Refused.' };
		} finally {
			buying = null;
		}
	}
</script>

<div class="shop" class:wide role="dialog" aria-modal="false" aria-label={title} bind:this={sheet} data-shop={place}>
	<header class="sh">
		<div class="st">
			<h3>{`🛋️ ${title}`}</h3>
			<p class="tiny muted">{`Only this shop's pieces. Delivered to your home storage · You have ${fmtMoney(player.cash, cur)}`}</p>
		</div>
		<button type="button" class="x" aria-label="Close the shop" onclick={onclose}>✕</button>
	</header>

	{#if done}
		<div class="done" role="status">
			<span class="de" aria-hidden="true">{done.emoji}</span>
			<p class="small"><b>{`Delivered home: ${done.name}.`}</b>{' '}It is in your storage: open your room to place it.</p>
			<a class="btn sm primary" href="/play/home" data-open-room>Open your room ›</a>
		</div>
	{/if}

	{#if cats.length > 1}
		<div class="cats" role="group" aria-label="Kinds of things">
			<button type="button" class="cat" class:on={cat === null} aria-pressed={cat === null} onclick={() => (cat = null)}>{`All (${items.length})`}</button>
			{#each cats as c (c)}
				<button type="button" class="cat" class:on={cat === c} aria-pressed={cat === c} onclick={() => (cat = c)}>{CATS[c] ?? c}</button>
			{/each}
		</div>
	{/if}

	<ul class="rows">
		{#each list as x (x.key)}
			{@const lock = lockOf(x.key, x.it, x.price)}
			{@const isArmed = armed === x.key}
			<li class="row" class:armed={isArmed} class:locked={!!lock} data-piece={x.key}>
				<span class="ic" aria-hidden="true">{#if iconUrl[x.key]}<img src={iconUrl[x.key]} alt="" width="56" height="56" />{:else}<span class="emo">{x.it.emoji}</span>{/if}</span>
				<span class="tx">
					<b class="nm">{x.it.name}</b>
					<span class="fx">{fxLine(x.it) || x.it.blurb}</span>
					{#if isArmed}<span class="ask">{`Buy it for ${fmtMoney(x.price, cur)}? It goes to your home storage.`}</span>{/if}
					{#if errors[x.key]}<span class="err" role="alert">{errors[x.key]}</span>{:else if lock}<span class="lk">{lock}</span>{/if}
				</span>
				<span class="act">
					<button type="button" class="buy" class:yes={isArmed} disabled={!!lock || (!!buying && buying !== x.key)} aria-busy={buying === x.key} onclick={() => tap(x.key, x.it)}>
						{buying === x.key ? 'Buying…' : buying ? 'Wait…' : isArmed ? `Yes, buy · ${fmtMoney(x.price, cur)}` : `Buy · ${fmtMoney(x.price, cur)}`}
					</button>
					{#if isArmed}<button type="button" class="no" onclick={() => (armed = null)}>Cancel</button>{/if}
				</span>
			</li>
		{/each}
	</ul>
</div>

<style>
	.shop {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 72%;
		z-index: 9;
		display: flex;
		flex-direction: column;
		background: var(--card, #fff);
		color: var(--fg, #1d2433);
		border-radius: 20px 20px 0 0;
		box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.35);
		-webkit-user-select: text;
		user-select: text;
	}
	.shop.wide { left: auto; top: 0; width: 360px; height: auto; border-radius: 0; }
	.sh { display: flex; align-items: flex-start; gap: 8px; padding: 14px 8px 8px 16px; border-bottom: 1px solid var(--line, #e3e8ef); }
	.st { flex: 1; min-width: 0; }
	.st h3 { margin: 0; font: 800 1.05rem/1.25 var(--font-display, system-ui); overflow-wrap: anywhere; }
	.st p { margin: 2px 0 0; }
	.x { flex: none; min-width: 44px; min-height: 44px; border: 0; background: transparent; font-size: 1.15rem; color: inherit; cursor: pointer; }
	.done { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 10px; align-items: center; margin: 10px 12px 0; padding: 10px 12px; border-radius: 12px; background: #ecfdf5; border: 1px solid #a7f3d0; }
	.done .de { font-size: 1.6rem; grid-row: span 2; }
	.done p { margin: 0; }
	.done .btn { justify-self: start; }
	.cats { display: flex; gap: 6px; padding: 10px 12px 2px; overflow-x: auto; scrollbar-width: none; flex: none; }
	.cats::-webkit-scrollbar { display: none; }
	.cat { flex: none; min-height: 44px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line, #e3e8ef); background: var(--bg-2, #f6f8fb); color: inherit; font: 600 0.85rem/1 var(--font-body, system-ui); cursor: pointer; }
	.cat.on { background: var(--fg, #1d2433); color: #fff; border-color: transparent; }
	.rows { list-style: none; margin: 0; padding: 8px 12px calc(16px + env(safe-area-inset-bottom)); overflow-y: auto; overscroll-behavior: contain; flex: 1; display: grid; gap: 8px; align-content: start; }
	/* icon | what it is | its button: every row on the same three columns */
	.row { display: grid; grid-template-columns: 56px minmax(0, 1fr) 128px; gap: 10px; align-items: center; padding: 8px; border-radius: 14px; border: 1px solid var(--line, #e3e8ef); background: var(--bg-2, #f6f8fb); }
	.row.armed { border-color: var(--accent, #137d4b); background: #f0fdf4; }
	.row.locked .ic, .row.locked .nm { opacity: 0.6; }
	.ic { width: 56px; height: 56px; border-radius: 12px; background: #fff; display: grid; place-items: center; overflow: hidden; }
	.ic img { width: 56px; height: 56px; object-fit: contain; }
	.emo { font-size: 1.8rem; line-height: 1; }
	.tx { display: grid; gap: 2px; min-width: 0; }
	.nm { font-size: 0.9rem; line-height: 1.2; overflow-wrap: anywhere; }
	.fx { font-size: 0.76rem; color: var(--muted, #5b6472); line-height: 1.25; }
	.ask { font-size: 0.78rem; font-weight: 700; color: var(--accent, #137d4b); }
	.lk, .err { font-size: 0.76rem; font-weight: 600; color: var(--bad, #c4262c); }
	.act { display: grid; gap: 4px; justify-items: stretch; }
	.buy { min-height: 44px; padding: 6px 8px; border: 0; border-radius: 10px; background: var(--accent, #137d4b); color: #fff; font: 800 0.8rem/1.15 var(--font-body, system-ui); cursor: pointer; text-align: center; }
	.buy.yes { background: #0b5d37; box-shadow: 0 0 0 3px rgba(19, 125, 75, 0.25); }
	.buy:disabled { background: #cbd5e1; color: #475569; cursor: default; }
	.no { min-height: 44px; border: 1px solid var(--line, #e3e8ef); border-radius: 10px; background: #fff; color: inherit; font: 600 0.8rem/1 var(--font-body, system-ui); cursor: pointer; }
	@media (max-width: 360px) {
		.row { grid-template-columns: 44px minmax(0, 1fr) 112px; }
		.ic, .ic img { width: 44px; height: 44px; }
	}
</style>
