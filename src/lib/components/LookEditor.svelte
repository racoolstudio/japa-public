<script lang="ts">
	import AvatarStage from '#lib/components/AvatarStage.svelte';
	import ActForm from '#lib/components/ActForm.svelte';
	import {
		BEARDS, BROWS, CLOTH_COLORS, DEFAULT_LOOK, dripOf, EYES, FABRICS, FACES, HAIR_COLORS, HAIRSTYLES, HIJAB_COLORS, HIJAB_DEFAULT, HIJAB_FABRICS, isFree, isWrap, MOUTHS, randomLook, SKIN, TIERS, WARDROBE,
		type Beard, type Brows, type Eyes, type FabricKey, type FaceShape, type HairKey, type Look, type Mouth, type Slot
	} from '#lib/game/avatar.ts';
	import { onMount, untrack, type Snippet } from 'svelte';
	import { page } from '$app/state';

	let {
		look = $bindable(),
		winter = false,
		coat = false,
		size = 240,
		/** null at signup: only free items can be chosen */
		owned = null,
		/** shows a price in the player's currency */
		price = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString()}`,
		/** where an item is sold in this city, if anywhere */
		soldAt = (_shops: string[]) => '',
		/** the tab to open on, e.g. 'clothes' when a shop sends you here to try something on */
		startTab = 'body',
		/** a bigger stage in a narrow box (signup: the look is the first thing you make) */
		big = false,
		children
	}: { look: Look; winter?: boolean; coat?: boolean; size?: number; owned?: string[] | null; price?: (kobo: number) => string; soldAt?: (shops: string[]) => string; startTab?: 'body' | 'face' | 'hair' | 'clothes' | 'extras'; big?: boolean; children?: Snippet } = $props();

	type Tab = 'body' | 'face' | 'hair' | 'clothes' | 'extras';
	let tab = $state<Tab>(untrack(() => startTab));
	const TABS: [Tab, string][] = [['body', '🧍 Body'], ['face', '🙂 Face'], ['hair', '💇🏾 Hair'], ['clothes', '👕 Clothes'], ['extras', '🕶️ Extras']];
	const set = <K extends keyof Look>(k: K, v: Look[K]) => {
		const next = { ...look, [k]: v } as Look;
		if (k === 'body') {
			if (HAIRSTYLES[next.hair].body && HAIRSTYLES[next.hair].body !== next.body) next.hair = 'lowcut';
			// (choosing Woman kept the man's default low cut, so she read as a man in every portrait)
			else if (next.body === 'f' && look.body !== 'f' && next.hair === DEFAULT_LOOK.hair) next.hair = 'braids';
			for (const s of ['top', 'bottom', 'shoes', 'hat'] as const) { const it = WARDROBE[next[s]]; if (it.body && it.body !== next.body) next[s] = s === 'top' ? 'tee' : s === 'bottom' ? 'jeans' : s === 'shoes' ? 'sneakers' : 'none'; }
			if (next.body === 'f') next.beard = 'none';
		}
		// one thing on the head: the gele comes off for a hat, and the hat for a gele
		if (k === 'hat' && next.hat !== 'none' && next.hair === 'gele') next.hair = 'lowcut';
		if (k === 'hair' && next.hair === 'gele') next.hat = 'none';
		look = next;
	};
	const isOwned = (k: string) => isFree(k) || (owned?.includes(k) ?? false);
	const wearable = (body: Look['body'], slot: Slot, keys: string[], fallback: string) => keys.find((k) => isOwned(k) && WARDROBE[k]?.slot === slot && (!WARDROBE[k].body || WARDROBE[k].body === body)) ?? fallback;
	/** hair lives in HAIRSTYLES, not the wardrobe, so a preset can still pick braids or a fade */
	const hairFor = (body: Look['body'], keys: HairKey[], fallback: HairKey): HairKey => keys.find((k) => { const h = HAIRSTYLES[k]; return !!h && (!h.body || h.body === body); }) ?? fallback;
	function applyPreset(kind: 'street' | 'native' | 'softlife') {
		const next = { ...look };
		if (kind === 'street') {
			next.face = 'oval'; next.eyes = 'almond'; next.brows = 'bold'; next.mouth = 'grin';
			next.hair = hairFor(next.body, next.body === 'f' ? ['braids', 'cornrows', 'puff'] : ['fade', 'waves', 'lowcut'], 'lowcut');
			next.top = wearable(next.body, 'top', ['hoodie', 'jersey', 'polo', 'tee'], 'tee');
			next.bottom = wearable(next.body, 'bottom', ['joggers', 'jeans'], 'jeans');
			next.shoes = wearable(next.body, 'shoes', ['sneakers', 'slides'], 'sneakers');
			next.hat = wearable(next.body, 'hat', ['cap', 'none'], 'none'); next.topColor = '#22b573'; next.fabric = 'plain';
		} else if (kind === 'native') {
			next.face = 'round'; next.eyes = 'sleepy'; next.brows = 'soft'; next.mouth = 'smile';
			next.hair = hairFor(next.body, next.body === 'f' ? ['braids', 'bun', 'lowcut'] : ['lowcut', 'waves'], 'lowcut');
			next.top = wearable(next.body, 'top', next.body === 'f' ? ['buba', 'senator', 'tee'] : ['senator', 'agbada', 'tee'], 'tee');
			next.bottom = wearable(next.body, 'bottom', next.body === 'f' ? ['iro', 'skirt', 'jeans'] : ['trousers', 'jeans'], 'jeans');
			next.shoes = wearable(next.body, 'shoes', ['loafers', 'slides', 'sneakers'], 'sneakers'); next.hat = 'none'; next.topColor = '#0f766e';
			next.fabric = WARDROBE[next.top]?.fabric ? 'ankara' : 'plain';
		} else {
			next.face = 'square'; next.eyes = 'round'; next.brows = 'arched'; next.mouth = 'smirk';
			next.hair = hairFor(next.body, next.body === 'f' ? ['long', 'curls', 'ponytail', 'braids'] : ['waves', 'fade', 'lowcut'], 'lowcut');
			next.top = wearable(next.body, 'top', next.body === 'f' ? ['dress', 'blazer', 'polo', 'tee'] : ['blazer', 'polo', 'shirtTie', 'tee'], 'tee');
			next.bottom = wearable(next.body, 'bottom', ['trousers', 'jeans'], 'jeans');
			next.shoes = wearable(next.body, 'shoes', ['heels', 'loafers', 'sneakers'], 'sneakers'); next.hat = wearable(next.body, 'hat', ['none', 'bucket'], 'none'); next.topColor = '#2f7de1'; next.fabric = 'plain';
		}
		if (next.body === 'f') next.beard = 'none';
		if (next.hair === 'gele') next.hat = 'none';
		look = next;
	}
	/** at signup nothing is owned: anything can be tried on, and you are born in the free version */
	const SHOP_OF: Record<string, string> = { street: 'Oja Nla', premium: 'Cowrie Court', luxury: 'The Palm Arc Hotel' };
	const items = (slot: Slot) => Object.entries(WARDROBE).filter(([, it]) => it.slot === slot && (!it.body || it.body === look.body));
	/** a slot's items in groups: what you bought, what is free, what the shops sell (try-ons) */
	const groups = (slot: Slot) => {
		const all = items(slot);
		const yours = owned ? all.filter(([k]) => !isFree(k) && owned.includes(k)) : [];
		return ([['Yours', yours], ['Free', all.filter(([k]) => isFree(k))], ['Shop', all.filter(([k]) => !isOwned(k))]] as const).filter(([, l]) => l.length);
	};
	const SLOTS = ['top', 'bottom', 'shoes', 'hat', 'glasses', 'jewelry'] as const;
	const notOwned = $derived(SLOTS.map((s) => look[s]).filter((k) => !isOwned(k)));
	// the last thing you own that you wore in each slot, so the try-ons can come off again
	const wornOwned: Partial<Record<(typeof SLOTS)[number], string>> = {};
	$effect(() => { for (const s of SLOTS) if (isOwned(look[s])) wornOwned[s] = look[s]; });
	const takeOff = () => {
		const next = { ...look };
		for (const s of SLOTS) {
			if (isOwned(next[s])) continue;
			const k = wornOwned[s];
			next[s] = k && (!WARDROBE[k].body || WARDROBE[k].body === next.body) ? k : DEFAULT_LOOK[s];
		}
		look = next;
	};

	// one column in a narrow box (the signup card, a phone): a smaller stage that stays in view while you pick
	let root: HTMLDivElement;
	let narrow = $state(true);
	let stick = $state(0);
	let vh = $state(800);
	// about a fifth of the screen height, so the options keep most of it
	const stageSize = $derived(narrow ? Math.min(size, big ? Math.max(180, Math.min(300, Math.round(vh * 0.3))) : Math.max(150, Math.min(220, Math.round(vh * 0.2)))) : size);
	onMount(() => {
		// the game's header (if any) that sticks to the top of the screen: the stage parks below it
		const header = [...document.querySelectorAll<HTMLElement>('.hudwrap, .hud')].find((e) => getComputedStyle(e).position === 'sticky');
		const ro = new ResizeObserver(() => {
			narrow = root.clientWidth < 560;
			vh = window.innerHeight;
			stick = header ? Math.round(header.getBoundingClientRect().height) : 0;
		});
		ro.observe(root);
		if (header) ro.observe(header);
		const onResize = () => (vh = window.innerHeight);
		window.addEventListener('resize', onResize);
		return () => { ro.disconnect(); window.removeEventListener('resize', onResize); };
	});
	// a saved look gets a cheer: the save button's form result comes back with a fresh `t` and no error
	let celebrate = $state(0);
	let saving = false;
	let seenT = 0;
	$effect(() => {
		const f = page.form as { ok?: boolean; t?: number; error?: string } | null;
		if (!f?.t || f.t === seenT) return;
		seenT = f.t;
		if (saving && f.ok && !f.error) celebrate++;
		saving = false;
	});
	const shuffle = () => {
		let seed = Math.floor(Math.random() * 1e9);
		const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
		const r = randomLook(rnd);
		// keep it to clothes you can wear right now
		for (const s of SLOTS) if (!isOwned(r[s])) r[s] = look[s];
		if (r.hair === 'gele') r.hat = 'none';
		look = r;
	};
</script>

{#snippet grid(slot: Slot)}
	<!-- equal cards in columns, grouped: yours, free, in the shops (a ragged wrap of chips mixed them all) -->
	<div class="grid">
		{#each groups(slot) as [group, list] (group)}
			<p class="tiny muted glbl">{group}</p>
			{#each list as [k, it] (k)}
				{@const on = look[slot as 'top'] === k}
				<button type="button" class="pick {on ? 'on' : ''} {isOwned(k) ? '' : 'locked'}" aria-pressed={on} title="{TIERS[it.tier].name}{it.blurb ? ` · ${it.blurb}` : ''}{it.price ? ` · ${price(it.price)}` : ''}" onclick={() => set(slot as 'top', k)}>
					<span class="emo" aria-hidden="true">{it.emoji}</span>
					<span class="nm">{it.name}</span>
					<i class="tier" style="background: {TIERS[it.tier].color}" aria-hidden="true"></i>
					<span class="meta">{#if !isOwned(k)}🔒&nbsp;{price(it.price)}{:else if isFree(k)}Free{:else}Yours{/if}</span>
				</button>
			{/each}
		{/each}
	</div>
{/snippet}

<div class="look" class:narrow bind:this={root} style="--stick: {stick}px">
	<div class="stagecol">
		<div class="stagewrap">
			<AvatarStage {look} {winter} {coat} size={stageSize} hold={tab === 'face' || tab === 'hair'} {celebrate} />
			<button type="button" class="btn sm shuffle" onclick={shuffle} aria-label="Random look">🔀</button>
			{#if owned !== null}<span class="drip chip">💧 Drip {dripOf(look)}</span>{/if}
		</div>
		<div class="presetbar" aria-label="Style presets">
			<button type="button" class="btn sm" onclick={() => applyPreset('street')}>Street</button>
			<button type="button" class="btn sm" onclick={() => applyPreset('native')}>Native</button>
			<button type="button" class="btn sm" onclick={() => applyPreset('softlife')}>Soft life</button>
		</div>
	</div>
	<div class="stack" style="gap: 10px; min-width: 0">
		<div class="tabs row wrap-row" style="gap: 6px">
			{#each TABS as [k, label] (k)}<button type="button" class="btn sm {tab === k ? 'on' : ''}" onclick={() => (tab = k)}>{label}</button>{/each}
		</div>

		{#if tab === 'body'}
			<div>
				<p class="tiny muted lbl">Body</p>
				<div class="row" style="gap: 6px">
					<button type="button" class="btn sm grow {look.body === 'f' ? 'on' : ''}" onclick={() => set('body', 'f')}>Woman</button>
					<button type="button" class="btn sm grow {look.body === 'm' ? 'on' : ''}" onclick={() => set('body', 'm')}>Man</button>
				</div>
			</div>
			<div>
				<p class="tiny muted lbl">Skin</p>
				<div class="row wrap-row" style="gap: 6px">{#each SKIN as tone, i (tone)}<button type="button" class="swatch {look.skin === i ? 'on' : ''}" style="background: {tone}" aria-label="Skin tone {i + 1}" onclick={() => set('skin', i)}></button>{/each}</div>
			</div>
			<div>
				<p class="tiny muted lbl">Face shape</p>
				<div class="row wrap-row" style="gap: 6px">{#each Object.entries(FACES) as [k, name] (k)}<button type="button" class="btn sm {look.face === k ? 'on' : ''}" onclick={() => set('face', k as FaceShape)}>{name}</button>{/each}</div>
			</div>
		{:else if tab === 'face'}
			<div>
				<p class="tiny muted lbl">Eyes</p>
				<div class="row wrap-row" style="gap: 6px">{#each Object.entries(EYES) as [k, name] (k)}<button type="button" class="btn sm {look.eyes === k ? 'on' : ''}" onclick={() => set('eyes', k as Eyes)}>{name}</button>{/each}</div>
			</div>
			<div>
				<p class="tiny muted lbl">Brows</p>
				<div class="row wrap-row" style="gap: 6px">{#each Object.entries(BROWS) as [k, name] (k)}<button type="button" class="btn sm {look.brows === k ? 'on' : ''}" onclick={() => set('brows', k as Brows)}>{name}</button>{/each}</div>
			</div>
			<div>
				<p class="tiny muted lbl">Mouth</p>
				<div class="row wrap-row" style="gap: 6px">{#each Object.entries(MOUTHS) as [k, name] (k)}<button type="button" class="btn sm {look.mouth === k ? 'on' : ''}" onclick={() => set('mouth', k as Mouth)}>{name}</button>{/each}</div>
			</div>
			{#if look.body === 'm'}
				<div>
					<p class="tiny muted lbl">Beard</p>
					<div class="row wrap-row" style="gap: 6px">{#each Object.entries(BEARDS) as [k, name] (k)}<button type="button" class="btn sm {look.beard === k ? 'on' : ''}" onclick={() => set('beard', k as Beard)}>{name}</button>{/each}</div>
				</div>
			{/if}
		{:else if tab === 'hair'}
			<div>
				<p class="tiny muted lbl">Hairstyle</p>
				<div class="row wrap-row" style="gap: 6px">
					{#each Object.entries(HAIRSTYLES) as [k, h] (k)}{#if !h.body || h.body === look.body}<button type="button" class="btn sm {look.hair === k ? 'on' : ''}" onclick={() => set('hair', k as HairKey)}>{h.name}</button>{/if}{/each}
				</div>
				{#if isWrap(look.hat)}<p class="tiny muted" style="margin-top: 4px">Under your {WARDROBE[look.hat].name.toLowerCase()}: it covers your hair whole, so it shows when you take it off.</p>
				{:else if look.hair === 'gele' || look.hair === 'durag'}<p class="tiny muted" style="margin-top: 4px">The {look.hair} takes your top's colour and fabric.</p>{/if}
			</div>
			<div>
				<p class="tiny muted lbl">Hair colour</p>
				<div class="row wrap-row" style="gap: 6px">{#each HAIR_COLORS as c (c)}<button type="button" class="swatch {look.hairColor === c ? 'on' : ''}" style="background: {c}" aria-label="Hair colour {c}" onclick={() => set('hairColor', c)}></button>{/each}</div>
			</div>
		{:else if tab === 'clothes'}
			{#each [['top', 'Top'], ['bottom', 'Bottoms'], ['shoes', 'Shoes']] as [slot, label] (slot)}
				<div>
					<p class="tiny muted lbl">{label}</p>
					{@render grid(slot as Slot)}
				</div>
				{#if slot === 'top'}
					<div>
						<p class="tiny muted lbl">Top colour</p>
						<div class="row wrap-row" style="gap: 6px">{#each CLOTH_COLORS as c (c)}<button type="button" class="swatch {look.topColor === c ? 'on' : ''}" style="background: {c}" aria-label="Top colour {c}" onclick={() => set('topColor', c)}></button>{/each}</div>
					</div>
					{#if WARDROBE[look.top].fabric}
						<div>
							<p class="tiny muted lbl">Fabric</p>
							<div class="row wrap-row" style="gap: 6px">{#each Object.entries(FABRICS) as [k, fb] (k)}<button type="button" class="btn sm {look.fabric === k ? 'on' : ''}" onclick={() => set('fabric', k as FabricKey)}>{fb.emoji} {fb.name}</button>{/each}</div>
						</div>
					{/if}
				{/if}
				{#if slot === 'bottom'}
					<div>
						<p class="tiny muted lbl">Bottoms colour</p>
						<div class="row wrap-row" style="gap: 6px">{#each CLOTH_COLORS as c (c)}<button type="button" class="swatch {look.bottomColor === c ? 'on' : ''}" style="background: {c}" aria-label="Bottoms colour {c}" onclick={() => set('bottomColor', c)}></button>{/each}</div>
					</div>
				{/if}
			{/each}
		{:else}
			{#each [['hat', 'Hats and head coverings'], ['glasses', 'Glasses'], ['jewelry', 'Jewellery']] as [slot, label] (slot)}
				<div>
					<p class="tiny muted lbl">{label}</p>
					{@render grid(slot as Slot)}
				</div>
				{#if slot === 'hat' && isWrap(look.hat)}
					<!-- the hijab's and the khimar's own colour and print -->
					<div>
						<p class="tiny muted lbl">{WARDROBE[look.hat].name} colour</p>
						<div class="row wrap-row" style="gap: 6px">{#each HIJAB_COLORS as c (c)}<button type="button" class="swatch {(look.hijabColor ?? HIJAB_DEFAULT) === c ? 'on' : ''}" style="background: {c}" aria-label="{WARDROBE[look.hat].name} colour {c}" onclick={() => set('hijabColor', c)}></button>{/each}</div>
					</div>
					<div>
						<p class="tiny muted lbl">{WARDROBE[look.hat].name} fabric</p>
						<div class="row wrap-row" style="gap: 6px">{#each HIJAB_FABRICS as k (k)}<button type="button" class="btn sm {(look.hijabFabric ?? 'plain') === k ? 'on' : ''}" onclick={() => set('hijabFabric', k)}>{FABRICS[k].emoji} {FABRICS[k].name}</button>{/each}</div>
					</div>
				{/if}
			{/each}
		{/if}

		{#if tab === 'clothes' || tab === 'extras'}
			<p class="tiny muted legend">{#each Object.entries(TIERS) as [k, t] (k)}<span><i class="tier" style="background: {t.color}"></i>{t.name}</span>{/each}</p>
		{/if}
		{#if owned === null && notOwned.length}
			<div class="card trying stack" style="gap: 6px">
				<div class="row between" style="gap: 8px">
					<p class="small"><b>Trying on.</b> You are born in free clothes. These you buy in the game:</p>
					<button type="button" class="btn sm" onclick={takeOff}>Take them off</button>
				</div>
				{#each notOwned as k (k)}
					{@const it = WARDROBE[k]}
					<p class="small">{it.emoji} {it.name} <span class="tiny muted">· 🔒 {TIERS[it.tier].name} · {price(it.price)}{SHOP_OF[it.tier] ? ` · unlock at ${SHOP_OF[it.tier]}` : ''}</span></p>
				{/each}
			</div>
		{:else if owned === null}
			<p class="tiny muted">🔒 Street, premium and luxury clothes are bought in the game: Oja Nla for street, Cowrie Court for premium, and The Palm Arc Hotel for luxury (security checks your net worth at the door). Tap one to try it on.</p>
		{:else if notOwned.length}
			<div class="card trying stack" style="gap: 6px">
				<div class="row between" style="gap: 8px">
					<p class="small"><b>Trying on.</b> Buy these to keep them:</p>
					<button type="button" class="btn sm" onclick={takeOff}>Take them off</button>
				</div>
				{#each notOwned as k (k)}
					{@const it = WARDROBE[k]}
					{@const where = soldAt(it.shops ?? [])}
					<div class="row between" style="gap: 8px">
						<span class="small">{it.emoji} {it.name} <span class="tiny muted">· {TIERS[it.tier].name}{where ? ` · ${where}` : ' · not sold in this city'}</span></span>
						<ActForm type="buyCloth" params={{ key: k }} cls="btn sm primary" label="Buy {price(it.price)}" disabled={!where} />
					</div>
				{/each}
			</div>
		{/if}
		{#if children}
			<!-- saving keeps only what you own, so it waits until the try-ons are bought or taken off -->
			<fieldset class="save" disabled={owned !== null && notOwned.length > 0} onsubmit={() => { saving = owned !== null; seenT = (page.form as { t?: number } | null)?.t ?? 0; }}>
				{#if owned !== null && notOwned.length}<p class="tiny muted">Buy or take off the 🔒 items to save this look.</p>{/if}
				{@render children()}
			</fieldset>
		{/if}
	</div>
</div>

<style>
	/* the layout follows the editor's own width, not the window: the signup card is narrow even on a desktop */
	.look { display: grid; grid-template-columns: auto 1fr; align-items: start; gap: 12px; }
	.look.narrow { grid-template-columns: 1fr; }
	.stagewrap { position: relative; width: fit-content; margin: 0 auto; }
	.presetbar { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 6px; }
	.look.narrow .stagecol { position: sticky; top: var(--stick, 0px); z-index: 5; background: var(--card, #fff); padding: 4px 0 2px; box-shadow: 0 6px 8px -8px rgba(16, 24, 40, 0.25); }
	.shuffle { position: absolute; top: 6px; right: 6px; }
	/* under the shuffle button (the stage's view button has the top-left corner) */
	.drip { position: absolute; right: 6px; top: 56px; background: rgba(255, 255, 255, 0.9); }
	.legend { display: flex; flex-wrap: wrap; gap: 4px 10px; margin: 0; }
	.legend span { display: inline-flex; align-items: center; gap: 4px; }
	.legend .tier { width: 6px; height: 6px; border-radius: 50%; display: inline-block; }
	.save { border: 0; padding: 0; margin: 0; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
	.lbl { margin: 0 0 4px; font-weight: 600; }
	.swatch { position: relative; width: 34px; height: 34px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 0 1px var(--line); cursor: pointer; padding: 0; }
	/* 40px tap zone: half the 6px gap on each side, so neighbours' zones touch but never overlap */
	.swatch::after { content: ''; position: absolute; inset: -6px; border-radius: 50%; }
	.swatch.on { box-shadow: 0 0 0 3px var(--accent); }
	/* the item cards: equal columns, at least two on the narrowest phone */
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 6px; }
	.glbl { grid-column: 1 / -1; margin: 2px 0 -2px; font-size: 11px; letter-spacing: 0.02em; text-transform: uppercase; }
	.glbl:first-child { margin-top: 0; }
	/* emoji and name on the first line, the price (or Free / Yours) under them across the card, the tier's dot in the corner */
	.pick { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: 1fr auto; column-gap: 5px; row-gap: 3px; align-items: center; min-height: 56px; min-width: 0; padding: 7px 11px 6px 7px; border: 1px solid var(--line, #e5e7eb); border-radius: 12px; background: var(--card, #fff); color: inherit; font: inherit; text-align: left; cursor: pointer; touch-action: manipulation; }
	.pick .emo { font-size: 16px; line-height: 1; }
	.pick .nm { font-size: 12.5px; font-weight: 600; line-height: 1.2; overflow-wrap: break-word; hyphens: auto; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
	.pick .meta { grid-column: 1 / -1; font-size: 11px; color: var(--muted, #6b7280); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.pick .tier { position: absolute; top: 6px; right: 6px; width: 6px; height: 6px; border-radius: 50%; }
	.pick.on { border-color: var(--accent, #22b573); box-shadow: 0 0 0 1px var(--accent, #22b573); background: color-mix(in srgb, var(--accent, #22b573) 10%, var(--card, #fff)); }
	.pick.locked:not(.on) { border-style: dashed; }
	.pick.locked:not(.on) .nm, .pick.locked:not(.on) .emo { opacity: 0.8; }
	.pick:focus-visible { outline: 2px solid var(--accent, #22b573); outline-offset: 1px; }
	.pick:disabled { opacity: 0.45; cursor: not-allowed; }
	.trying { background: #fffbeb; border-color: #fcd34d; }
</style>
