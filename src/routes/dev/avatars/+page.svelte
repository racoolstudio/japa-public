<script lang="ts">
	import { onMount } from 'svelte';
	import { normalizeLook, randomLook, describeLook, type Look } from '#lib/game/avatar.ts';

	const LOOKS: { name: string; look: Partial<Look>; winter?: boolean; coat?: boolean }[] = [
		{ name: 'Default man', look: {} },
		{ name: 'Default woman', look: { body: 'f', hair: 'braids', mouth: 'grin' } },
		{ name: 'Agbada, aso-oke, fila', look: { top: 'agbada', fabric: 'asooke', topColor: '#7c2d12', hat: 'fila', bottom: 'trousers', shoes: 'loafers', beard: 'full', jewelry: 'beads' } },
		{ name: 'Ankara dress, gele', look: { body: 'f', hair: 'gele', top: 'dress', fabric: 'ankara', topColor: '#f59e0b', shoes: 'heels', jewelry: 'earrings' } },
		{ name: 'Senator, adire', look: { top: 'senator', fabric: 'adire', topColor: '#2f7de1', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', hair: 'waves', beard: 'goatee' } },
		{ name: 'Buba and iro', look: { body: 'f', hair: 'long', hairColor: '#4a2b17', top: 'buba', fabric: 'ankara', topColor: '#14b8a6', bottom: 'iro', bottomColor: '#14b8a6', shoes: 'slides' } },
		{ name: 'Jersey, Jordans, afro', look: { top: 'jersey', bottom: 'joggers', bottomColor: '#1d2433', shoes: 'jordans', hair: 'afro', mouth: 'grin' } },
		{ name: 'Blazer, shades, chain', look: { top: 'blazer', topColor: '#7c2d12', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', glasses: 'shades', jewelry: 'chain', hair: 'fade', beard: 'stubble' } },
		{ name: 'Hoodie, cap, locs', look: { top: 'hoodie', topColor: '#6b7280', bottom: 'joggers', hat: 'cap', hair: 'locs', mouth: 'smirk' } },
		{ name: 'Graduation gown', look: { body: 'f', hair: 'puff', top: 'gown', topColor: '#1d2433', shoes: 'heels', glasses: 'round' } },
		{ name: 'Winter, coat bought', look: { hair: 'cornrows' }, winter: true, coat: true },
		{ name: 'Winter, no coat', look: { body: 'f', hair: 'ponytail' }, winter: true, coat: false },
		{ name: 'Odogwu: crown, Rolex, designer', look: { top: 'designer', bottom: 'trousers', bottomColor: '#111827', shoes: 'jordans', hat: 'crown', jewelry: 'rolex', glasses: 'shades', beard: 'full', hair: 'waves' } },
		{ name: 'Singlet, shorts, slides', look: { top: 'singlet', bottom: 'shorts', shoes: 'slides', hair: 'bald', eyes: 'sleepy', mouth: 'neutral' } },
		{ name: 'Durag, polo', look: { hair: 'durag', top: 'polo', topColor: '#1d2433', bottom: 'jeans', glasses: 'square' } },
		{ name: 'Bucket hat, curls', look: { body: 'f', hair: 'curls', hat: 'bucket', top: 'tee', fabric: 'stripes', topColor: '#ec4899', bottom: 'skirt', bottomColor: '#1d2433' } },
		// clipping checks: hats over hair, hoods under long hair, oval and square heads
		{ name: 'Gele chosen, then a cap', look: { body: 'f', hair: 'gele', hat: 'cap', top: 'buba', fabric: 'ankara', topColor: '#ef4444', bottom: 'iro' } },
		{ name: 'Gown over an afro', look: { hair: 'afro', top: 'gown', topColor: '#1d2433', beard: 'goatee' } },
		{ name: 'Long weave, hoodie', look: { body: 'f', hair: 'long', top: 'hoodie', topColor: '#8b5cf6', face: 'oval', brows: 'arched' } },
		{ name: 'Agbada and Rolex', look: { top: 'agbada', fabric: 'adire', topColor: '#2f7de1', jewelry: 'rolex', hair: 'cornrows', face: 'square', skin: 6, mouth: 'grin' } }
	];
	let seed = 11;
	const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const crowd = Array.from({ length: 8 }, (_, i) => ({ name: `Crowd ${i + 1}`, look: randomLook(rnd) as Partial<Look> }));
	const all: { name: string; look: Partial<Look>; winter?: boolean; coat?: boolean }[] = [...LOOKS, ...crowd];
	let full = $state<string[]>([]);
	let heads = $state<string[]>([]);
	let done = $state(false);
	onMount(async () => {
		const { portrait } = await import('#lib/game/portrait.ts');
		for (const x of all) {
			full = [...full, await portrait(x.look, 260, 'full', x.winter, x.coat)];
			heads = [...heads, await portrait(x.look, 120, 'head', x.winter, x.coat)];
		}
		done = true;
	});
</script>

<div class="grid" data-done={done}>
	{#each all as x, i (x.name)}
		<figure>
			{#if full[i]}<img src={full[i]} alt={x.name} width="260" height="390" />{/if}
			{#if heads[i]}<img class="head" src={heads[i]} alt="" width="72" height="72" />{/if}
			<figcaption><b>{x.name}</b><br /><span>{describeLook(normalizeLook(x.look))}</span></figcaption>
		</figure>
	{/each}
</div>

<style>
	:global(body) { background: #eef2f7; margin: 0; }
	.grid { display: grid; grid-template-columns: repeat(5, 290px); gap: 10px; padding: 12px; font: 13px 'Plus Jakarta Sans', system-ui, sans-serif; }
	figure { margin: 0; background: #fff; border-radius: 14px; padding: 6px; position: relative; }
	.head { position: absolute; bottom: 64px; right: 8px; border-radius: 50%; background: #e8eef7; }
	figcaption { padding: 4px; color: #1d2433; }
	figcaption span { color: #6b7280; font-size: 12px; }
</style>
