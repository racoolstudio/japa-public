<script lang="ts">
	import { LEGAL_UPDATED, SUPPORT_EMAIL } from '#lib/game/legal.ts';
</script>

<svelte:head><title>Terms · Japa</title></svelte:head>

<div class="wrap page stack" style="max-width: 640px; padding-top: 24px; padding-bottom: 80px" data-terms>
	<a href="/" class="muted small back">← Japa</a>
	<h1>Terms</h1>
	<p class="muted small">The rules of Japa, in plain words. Updated {LEGAL_UPDATED}. By starting a life you agree to them.</p>

	<div class="card stack" id="age">
		<h3>18 and over</h3>
		<p class="small">Japa accounts are for people aged <b>18 and over</b>. You tell us the year you were born when you start a life; if you are not 18, you cannot have an account. Lying about it can get an account closed.</p>
	</div>

	<div class="card stack" id="play-fair">
		<h3>Play fairly</h3>
		<ul class="small list">
			<li>One person, one life at a time, and one account per email inbox. No bots, scripts, automation, or running many accounts to farm money or the boards.</li>
			<li>No cheating: no exploiting bugs on purpose, and tell us when you find one instead. No attacks on the server or other players' accounts.</li>
			<li>Be decent to other players: no harassment, hate, threats, sexual content, scams, spam, or sharing anyone's private details. Place chats are for the people at that place for 24 hours; the rules are in the chat, and a report goes to a moderator.</li>
			<li>Your handle is public. No handle that pretends to be the Japa team, a real person, or a real organisation.</li>
		</ul>
	</div>

	<div class="card stack" id="no-trading">
		<h3>Nothing here is worth real money</h3>
		<p class="small">Naira, pounds, dollars, visas, cars, houses and everything else in Japa are <b>game things</b>. They have no real-world value, and they stay that way: <b>no selling, buying, swapping or giving game money, items, accounts or progress for real money</b> or anything of real value, on or off Japa. Nothing in Japa is for sale, and nobody is allowed to sell it for us. The casino and betting are play-money for adults only.</p>
	</div>

	<div class="card stack" id="moderation">
		<h3>Moderation and bans</h3>
		<p class="small">Moderators can remove messages, hide them while they check a report, pause a chat, and ban an account from place chats, voice notes or the game for a time or for good. We keep a note of why. If you think a decision was wrong, email <a href="mailto:{SUPPORT_EMAIL}">{SUPPORT_EMAIL}</a> and a person will look again. We may close accounts that break these terms, and accounts that are plainly abandoned or abusive may lose their progress.</p>
	</div>

	<div class="card stack" id="as-is">
		<h3>As is</h3>
		<p class="small">Japa is a game made by a small team. It is provided <b>as is</b>, with no promise that it will always be up, that nothing will break, or that your progress is kept forever (we back it up every night and try hard). To the extent the law allows, we are not responsible for losses from using it, and nothing here limits what the law does not let us limit. We may change the game and these terms; when a change matters, you will see it in What's new, and carrying on playing means you accept it.</p>
	</div>

	<div class="card stack" id="contact">
		<h3>Contact</h3>
		<p class="small">Questions, a decision to appeal, a bug, or a request to delete your account or see your data: <a href="mailto:{SUPPORT_EMAIL}">{SUPPORT_EMAIL}</a>. What we keep about you is on the <a href="/privacy">privacy page</a>.</p>
	</div>

	<p class="tiny muted"><a href="/privacy">Privacy</a> · <a href="/safety">Where to get help</a> · <a href="/economy">The economy, in public</a></p>
</div>

<style>
	.back { min-width: var(--tap); }
	.list { margin: 0; padding-left: 18px; display: grid; gap: 6px; }
</style>
