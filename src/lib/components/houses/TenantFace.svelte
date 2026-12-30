<script lang="ts">
	/** A tenant's or applicant's face: the portrait kit with a look drawn from their public `look` seed (PROPERTY-SPEC §5.1). */
	import Portrait from '#lib/components/Portrait.svelte';
	import { randomLook } from '#lib/game/avatar.ts';
	import { NAME_BODY } from './fmt.ts';

	let { seed, name = '', size = 40 }: { seed: number; name?: string; size?: number } = $props();
	/** mulberry32: the same seed, the same face, on every screen */
	const rng = (s: number) => () => {
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	/** randomLook draws the body first (< 0.5 is 'f'): a name that reads as one gender answers that first draw, Obinna gets no bun */
	const look = $derived.by(() => {
		const r = rng(seed >>> 0);
		const body = NAME_BODY[name];
		if (!body) return randomLook(r);
		let first = true;
		return randomLook(() => {
			if (!first) return r();
			first = false;
			r();
			return body === 'f' ? 0.25 : 0.75;
		});
	});
</script>

<Portrait {look} {size} handle={name} />
