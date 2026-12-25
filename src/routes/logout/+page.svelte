<script lang="ts">
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<div class="wrap page stack" style="max-width: 420px; padding: 60px 16px 96px">
	<h1>Log out, @{data.handle}?</h1>
	<p class="muted">Lost a phone or used a friend's laptop? Log out everywhere and every other device is kicked out too.</p>
	<form method="POST" class="stack">
		<button class="btn primary block">Log out here</button>
		<button class="btn ghost block" name="everywhere" value="1">Log out of every device</button>
	</form>
	<a class="btn ghost" href="/play">Back to the game</a>
</div>
