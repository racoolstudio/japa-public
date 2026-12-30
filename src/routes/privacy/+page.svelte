<script lang="ts">
	import { TRUST_PROMISE } from '#lib/game/config.ts';
	import { BACKUP_KEEP, LEGAL_UPDATED, STORED_IN, SUPPORT_EMAIL } from '#lib/game/legal.ts';
</script>

<svelte:head><title>Privacy · Japa</title></svelte:head>

<div class="wrap page stack" style="max-width: 640px; padding-top: 24px; padding-bottom: 80px" data-privacy>
	<a href="/" class="muted small back">← Japa</a>
	<h1>Privacy</h1>
	<p class="muted small">In plain words, what Japa keeps about you, why, for how long, and how to make it go. Updated {LEGAL_UPDATED}. Nothing in the game has real-world value, and we sell nothing: not your data, not your attention.</p>

	<div class="card stack" id="account">
		<h3>Your account</h3>
		<p class="small">An account holds a <b>handle</b> (made up, and public: everybody sees it), an <b>email address</b>, and either a <b>password</b> (kept only as a salted argon2 hash: we cannot read it) or a <b>Google sign-in</b> (below). It holds your game: your life, your money, your room, your look. We keep whether you are 18 or over; <b>your birth year is never stored</b>. We use your email to verify it, to send a login link when a new network tries your account, and for the notices you can see in the game. We do not send marketing.</p>
	</div>

	<div class="card stack" id="google">
		<h3>Continue with Google</h3>
		<p class="small">If you use <b>Continue with Google</b>, Google tells us three things: your <b>name</b>, your <b>email address</b> (only when Google has verified it) and your <b>Google account id</b> (a number that is yours and no one else's). We ask for nothing else: not your contacts, your files, your calendar or your photos. We keep the <b>email</b> (it is your account's address, as if you had typed it) and the <b>Google account id</b> (so that next time Google's "yes" signs you in). Your <b>name</b> is shown once, on the sign-up screen, and is deleted from our server when you finish or after 15 minutes. A Google account has no password with us. Your Google account is between you and Google; Google's own privacy policy covers what it knows about you. Japa never loads a Google script on its pages: the sign-in happens by sending your browser to Google and back.</p>
		<p class="small">If somebody started an account with your email address and never verified it, then signing in with Google (which proves the address is yours) gives you that account, verified, with its password removed and every session it had ended, so nobody else keeps a way into it.</p>
	</div>

	<div class="card stack" id="play">
		<h3>What Japa records about play</h3>
		<ul class="small list">
			<li><b>Days you played</b>: when you first and last played that day, how many actions, how many sessions and roughly how many minutes (an idle tab does not count). It tells us whether people come back.</li>
			<li><b>Steps of a life</b>: the first time each life reaches a step (a job, the passport, the visa, landing) and when. It shows where the story loses people.</li>
			<li><b>Your year in numbers</b>: shifts, plates, owambes, black tax paid or refused, refusals by reason. For the year-end recap.</li>
			<li><b>Anonymous counters</b>: shares, quiz runs, arrivals from shared links, trips, casino spins. No names, no accounts.</li>
		</ul>
		<p class="small">Nobody sees these per person: the team sees totals only. Per-player rows are kept 13 months, then folded into daily totals. <b>No IP addresses are stored</b> and there are no third-party trackers or ad scripts. We use one cookie, the one that keeps you logged in (and a short-lived one while you sign in with Google).</p>
		<ul class="small list promise">
			{#each TRUST_PROMISE as line (line)}<li>✓ {line}</li>{/each}
		</ul>
	</div>

	<div class="card stack" id="place-chats">
		<h3>Place chats and voice notes</h3>
		<p class="small">Every building, except homes, has a chat for the people there. What you say in it, typed or as a voice note, can be read or heard by anyone who comes to that place in the next <b>24 hours</b>, and is then <b>deleted</b>. It is never in our backups. Only players who said they are 18 or over can read it. A voice note is stored encrypted on our server in {STORED_IN}, and only players at that place can play it; voice notes are off until you turn them on, and turning them off deletes your voice notes from the last 24 hours. We do not transcribe voice notes, analyse them or recognise voices, and we do not sell or give place-chat messages or voice notes to anyone. They pass through Cloudflare, our network provider, which does not keep them. You can delete your own messages and voice notes at any time.</p>
		<p class="small">If someone reports one, a copy, with the messages just before and after it, is kept for up to <b>14 days</b> (30 for a report about a child's safety) so a moderator can check it, then deleted, unless the law requires us to keep it for the police. We keep a note of who reported whom and what we decided, without the message, for 180 days. Bans and the moderators' log (which account, which action, when; never the message) are kept with your account. The full table of what, why and how long is on <a href="/economy#place-chats">the economy page</a>.</p>
	</div>

	<div class="card stack" id="backups">
		<h3>Backups, and where the server is</h3>
		<p class="small">Your account and progress are backed up every night: {BACKUP_KEEP}. After you delete your account, its data disappears from the backups as they roll over, within about 60 days. Place chats and voice notes are not in them. The server is in <b>{STORED_IN}</b>. The email that verifies your address is sent by our email provider (Resend), which sees your address and the message.</p>
	</div>

	<div class="card stack" id="rights">
		<h3>Your data: see it, correct it, delete it</h3>
		<p class="small">To <b>delete your account</b>, or to <b>ask for a copy of your data</b>, or to correct something, email <a href="mailto:{SUPPORT_EMAIL}">{SUPPORT_EMAIL}</a> from the address on the account (or from Google, if you sign in with it) and say what you want. We will answer within 30 days; deleting takes your account, your life, your room and your messages with it. You can also start a new life any time without deleting anything, and Me → Log out everywhere ends every session. If you think a decision about you was wrong, email the same address.</p>
	</div>

	<div class="card stack" id="age">
		<h3>Age</h3>
		<p class="small">Japa is for people aged <b>18 and over</b>. When you start a life we ask the year you were born, keep only whether you are 18, and refuse the account if you are not. If we learn that an account belongs to someone under 18 we close its place chat, betting and casino access, and delete the account on request. Everyone, of any age, can take <a href="/score">the Japa score quiz</a>. If you are thinking of hurting yourself, or a child is at risk: <a href="/safety">where to get help</a>.</p>
	</div>

	<div class="card stack" id="sound">
		<h3>Sound and music</h3>
		<p class="small">Your sound settings (on or off, and the volumes) stay on your device; we never see them. Sounds are downloaded from our server the first time the game plays them, and nothing at all while sound is off. Every sound and track is free to use (CC0 or public domain): <a href="/credits">who made them, and their licences</a>.</p>
	</div>

	<p class="tiny muted"><a href="/terms">Terms</a> · <a href="/economy">The economy, in public</a> · <a href="/credits">Sound credits</a> · <a href="mailto:{SUPPORT_EMAIL}">{SUPPORT_EMAIL}</a></p>
</div>

<style>
	.back { min-width: var(--tap); }
	.list { margin: 0; padding-left: 18px; display: grid; gap: 6px; }
	.promise { list-style: none; padding-left: 0; }
</style>
