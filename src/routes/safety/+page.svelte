<script lang="ts">
	/**
	 * "Where to get help" (PLACE-CHAT-SPEC §9.4 step 2, §3.6, §3.11): free helplines for someone thinking of hurting
	 * themselves, and for a child at risk, in the four countries Japa's players come from or move to. Every number was
	 * checked on the service's own website (or an official health or government page) on the date below; each line links
	 * its source. Long phone numbers are not written here: those lines open the service's own page. These services are not part of Japa. Static: no data, no tracking, open without an account.
	 */
	const CHECKED = '14 October 2026';

	interface Way {
		/** what the button does, read out in full: "Call 116 123" */
		label: string;
		href: string;
	}
	interface Line {
		name: string;
		what: string;
		ways: Way[];
		when: string;
		/** the service's own page (first), and any official page that adds a detail */
		source: string[];
	}
	interface Country {
		id: string;
		flag: string;
		name: string;
		emergency: { number: string; source: string };
		help: Line[];
		child: Line[];
	}

	const COUNTRIES: Country[] = [
		{
			id: 'ng',
			flag: '🇳🇬',
			name: 'Nigeria',
			emergency: { number: '112', source: 'https://www.ncc.gov.ng/about/servicom-charter/departmental-charters/special-duties-department-service-charter' },
			help: [
				{
					name: 'SURPIN (Suicide Research and Prevention Initiative)',
					what: 'Trained counsellors to talk to if you are thinking of suicide or are in crisis, or worried about someone who is.',
					ways: [
						{ label: 'See the numbers to call (one is free)', href: 'https://www.surpinng.com/' }
					],
					when: 'The free line is open 24 hours. There is a line in Hausa too, with Jos University Teaching Hospital.',
					source: ['https://www.surpinng.com/', 'https://lifeline-international.com/member/nigeria-surpin/']
				}
			],
			child: [
				{
					name: 'Cece Yara Child Helpline',
					what: 'For a child who is being sexually abused or is at risk, or anyone worried about one.',
					ways: [{ label: 'See the free number to call', href: 'https://ceceyara.org/' }],
					when: 'Open 24 hours.',
					source: ['https://ceceyara.org/']
				}
			]
		},
		{
			id: 'uk',
			flag: '🇬🇧',
			name: 'United Kingdom',
			emergency: { number: '999', source: 'https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/behaviours/help-for-suicidal-thoughts/' },
			help: [
				{
					name: 'Samaritans',
					what: 'Someone to talk to about anything, whatever you are going through.',
					ways: [{ label: 'Call 116 123 (free)', href: 'tel:116123' }],
					when: 'Open 24 hours, every day.',
					source: ['https://www.samaritans.org/how-we-can-help/contact-samaritan/']
				},
				{
					name: 'Shout',
					what: 'If you would rather text than talk.',
					ways: [{ label: 'Text SHOUT to 85258', href: 'sms:85258' }],
					when: 'Open 24 hours, every day.',
					source: ['https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/behaviours/help-for-suicidal-thoughts/']
				}
			],
			child: [
				{
					name: 'Childline',
					what: 'For anyone under 19, about anything. Free, and it does not show on the phone bill.',
					ways: [{ label: 'Call 0800 1111 (free)', href: 'tel:08001111' }],
					when: 'Open 24 hours, every day.',
					source: ['https://www.childline.org.uk/get-support/contacting-childline/', 'https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/behaviours/help-for-suicidal-thoughts/']
				},
				{
					name: 'CEOP (National Crime Agency)',
					what: 'To report online sexual abuse, or someone online talking to a child in a way that worries you.',
					ways: [{ label: 'Report to CEOP online', href: 'https://www.ceop.police.uk/Safety-Centre/' }],
					when: 'Online form. If a child is in danger now, call 999.',
					source: ['https://www.ceop.police.uk/Safety-Centre/']
				}
			]
		},
		{
			id: 'ca',
			flag: '🇨🇦',
			name: 'Canada',
			emergency: { number: '911', source: 'https://988.ca/' },
			help: [
				{
					name: '9-8-8 Suicide Crisis Helpline',
					what: 'If you are thinking about suicide, or worried about someone who is.',
					ways: [
						{ label: 'Call 988', href: 'tel:988' },
						{ label: 'Text 988', href: 'sms:988' }
					],
					when: 'Open 24 hours, every day of the year.',
					source: ['https://988.ca/']
				}
			],
			child: [
				{
					name: 'Kids Help Phone',
					what: 'For young people, about anything.',
					ways: [
						{ label: 'See the free number to call', href: 'https://kidshelpphone.ca/' },
						{ label: 'Text CONNECT to 686868', href: 'sms:686868' }
					],
					when: 'Open 24 hours, every day.',
					source: ['https://kidshelpphone.ca/']
				},
				{
					name: 'Cybertip.ca (Canadian Centre for Child Protection)',
					what: "Canada's tipline for reporting the online sexual exploitation of a child.",
					ways: [{ label: 'Report to Cybertip.ca online', href: 'https://www.cybertip.ca/en/' }],
					when: 'Online form. If a child is in danger now, call 911.',
					source: ['https://www.cybertip.ca/en/']
				}
			]
		},
		{
			id: 'us',
			flag: '🇺🇸',
			name: 'United States',
			emergency: { number: '911', source: 'https://www.samhsa.gov/mental-health/988/faqs' },
			help: [
				{
					name: '988 Suicide & Crisis Lifeline',
					what: 'If you are thinking about suicide, are in emotional distress, or are worried about someone.',
					ways: [
						{ label: 'Call 988', href: 'tel:988' },
						{ label: 'Text 988', href: 'sms:988' }
					],
					when: 'Open 24 hours, every day. Chat at 988lifeline.org too.',
					source: ['https://988lifeline.org/']
				}
			],
			child: [
				{
					name: 'Childhelp National Child Abuse Hotline',
					what: 'For a child who is being hurt, or anyone worried about one.',
					ways: [{ label: 'See the number to call or text', href: 'https://www.childhelphotline.org/' }],
					when: 'You can also text GO to the number on that page.',
					source: ['https://www.childhelphotline.org/']
				},
				{
					name: 'NCMEC CyberTipline',
					what: 'To report a child being exploited online, or sexual messages or pictures sent to a child.',
					ways: [
						{ label: 'See the number to call', href: 'https://www.missingkids.org/gethelpnow/cybertipline' },
						{ label: 'Report online', href: 'https://report.cybertip.org/' }
					],
					when: 'The phone line is open 24 hours. If a child is in danger now, call 911.',
					source: ['https://www.missingkids.org/gethelpnow/cybertipline', 'https://report.cybertip.org/']
				}
			]
		}
	];
	const host = (u: string) => new URL(u).hostname.replace(/^www\./, '');
</script>

<svelte:head><title>Where to get help · Japa</title></svelte:head>

<div class="wrap page stack safety" style="padding-top: 24px" data-safety>
	<a href="/" class="muted small back">← Japa</a>
	<h1>Where to get help</h1>
	<div class="card accent stack lead">
		<p><b>If you are thinking about hurting yourself, or someone is in danger, talk to someone now.</b></p>
		<p class="small">These services are free, they are real people, and they are not part of Japa. You don't have to give your name. If someone could be hurt right now, call the emergency number where you are.</p>
	</div>

	<nav class="card" aria-label="Emergency numbers">
		<h2 class="h3">In an emergency, right now</h2>
		<ul class="sos">
			{#each COUNTRIES as c (c.id)}
				<li>
					<span>{c.flag} {c.name}</span>
					<a class="btn primary" href="tel:{c.emergency.number}" aria-label="Call {c.emergency.number}, emergency services in {c.name}">Call {c.emergency.number}</a>
				</li>
			{/each}
		</ul>
	</nav>

	<nav class="jump" aria-label="Countries">
		{#each COUNTRIES as c (c.id)}<a class="btn sm" href="#{c.id}">{c.flag} {c.name}</a>{/each}
		<a class="btn sm" href="#japa">In Japa</a>
	</nav>

	{#each COUNTRIES as c (c.id)}
		<section class="stack country" id={c.id} aria-labelledby="h-{c.id}">
			<h2 id="h-{c.id}">{c.flag} {c.name}</h2>
			{#each [{ title: 'Thinking of hurting yourself', lines: c.help }, { title: 'A child at risk', lines: c.child }] as group (group.title)}
				<h3 class="small group">{group.title}</h3>
				{#each group.lines as l (l.name)}
					<article class="card stack line">
						<h4>{l.name}</h4>
						<p class="small">{l.what}</p>
						<div class="ways">
							{#each l.ways as w (w.href)}
								<a class="btn" href={w.href} rel={w.href.startsWith('http') ? 'noreferrer' : undefined}>{w.label}</a>
							{/each}
						</div>
						<p class="tiny muted">{l.when} Source: {#each l.source as u, i (u)}{i ? ', ' : ''}<a href={u} rel="noreferrer">{host(u)}</a>{/each}</p>
					</article>
				{/each}
			{/each}
			<p class="tiny muted">Emergency number {c.emergency.number}. Source: <a href={c.emergency.source} rel="noreferrer">{host(c.emergency.source)}</a></p>
		</section>
	{/each}

	<section class="card stack" id="japa" aria-labelledby="h-japa">
		<h2 id="h-japa" class="h3">In Japa</h2>
		<p class="small">If someone in a place chat worries you, tap ⋯ beside their message and choose a reason. "A child may be at risk" and "Someone may hurt themselves" go to the top of the moderator's list. The message is hidden for you at once. Block them too if you like: their messages vanish for you, and yours for them.</p>
		<p class="small">Japa's moderators read reports at least once a day. That is not fast enough for an emergency: if someone could be hurt now, call the numbers above.</p>
		<p class="small">Think a moderator got it wrong? Email <a href="mailto:support@japa.example">support@japa.example</a> with the code from your feed.</p>
	</section>

	<p class="tiny muted">Every number here was checked on the service's own website, or an official health or government page, on {CHECKED}. Numbers change: if one doesn't work, use the emergency number.</p>
</div>

<style>
	.safety .back { min-width: var(--tap); } /* "← Japa" is narrower than a thumb on its own */
	.safety h2 { font-size: 1.25rem; margin: 8px 0 0; }
	.safety h2.h3 { font-size: 1.05rem; margin: 0 0 6px; }
	.safety h4 { margin: 0; font-size: 1rem; }
	.safety p { margin: 0; }
	.lead { gap: 6px; }
	.group { margin: 4px 0 -4px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted, inherit); }
	.line { gap: 8px; }
	.sos { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
	.sos li { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; }
	.sos li span { min-width: 0; }
	.jump { display: flex; flex-wrap: wrap; gap: 8px; }
	.ways { display: flex; flex-wrap: wrap; gap: 8px; }
	.ways .btn { white-space: normal; text-align: center; max-width: 100%; }
	.country { gap: 10px; scroll-margin-top: 16px; }
	#japa { scroll-margin-top: 16px; }
	.safety a:not(.btn) { overflow-wrap: anywhere; }
</style>
