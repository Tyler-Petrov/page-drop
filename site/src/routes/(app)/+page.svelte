<script lang="ts">
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let sub = $state('yourname');
	const shown = $derived(sub || 'yourname');

	function clean(event: Event & { currentTarget: HTMLInputElement }) {
		const input = event.currentTarget;
		sub = input.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32);
		input.value = sub;
	}

	const steps = [
		{ title: 'Claim your address', body: 'Sign up with Google and pick a name. You can publish right away.' },
		{
			title: 'Paste one prompt into your agent',
			body: 'Your dashboard has a setup prompt. Paste it into Claude Code, Codex, Cursor, or OpenCode, and your agent adds Page Drop as an MCP server. Nothing to install.'
		},
		{
			title: 'Sign in from the link',
			body: 'The first time your agent connects, it opens pagedrop.page. Sign in with the same Google account and click Allow. No tokens to copy.'
		},
		{
			title: 'Ask for a link',
			body: 'Your agent publishes, edits, lists, and deletes pages for you. Each one is a plain URL anyone can open.'
		}
	];
</script>

<svelte:head>
	<title>Page Drop: let your coding agent publish to the web</title>
	<meta
		name="description"
		content="Page Drop is an MCP server that lets Claude Code, Codex, Cursor, and OpenCode put a page on the web and hand you the link. Everything lives at your own pagedrop.page address."
	/>
</svelte:head>

<SiteHeader signedIn={data.signedIn} />

<main>
	<section class="hero wrap">
		<h1>Let your coding agent publish to the web.</h1>
		<p class="lede">
			Ask Claude Code, Codex, Cursor, or OpenCode for a report, a mockup, or a chart, and it hands you back a link. Page
			Drop is an MCP server that puts what your agent makes online, all at your own address.
		</p>

		<form class="claim panel" action="/sign-up" method="GET">
			<label class="eyebrow" for="sub">Your address</label>
			<div class="address">
				<span class="dim">https://</span><input
					id="sub"
					name="sub"
					type="text"
					value={sub}
					oninput={clean}
					autocomplete="off"
					autocapitalize="off"
					spellcheck="false"
					maxlength="32"
					aria-describedby="claim-note"
					style:width="{Math.max(shown.length, 3) + 0.4}ch"
				/><span>.pagedrop.page</span><span class="dim">/summary</span>
			</div>
			<div class="claim-foot">
				<button class="btn primary" type="submit">Sign up and claim it</button>
				<p id="claim-note" class="hint">Sign up with Google. Each address gets 1 GB.</p>
			</div>
		</form>
	</section>

	<section class="how wrap" aria-labelledby="how-title">
		<h2 id="how-title" class="eyebrow">What it looks like</h2>
		<div class="grid">
			<figure class="chat panel" aria-label="Example conversation with a coding agent">
				<div class="msg you">
					<span class="who">You</span>
					<p>Turn these meeting notes into a one-page summary and publish it.</p>
				</div>
				<div class="msg agent">
					<span class="who">Agent</span>
					<p>Here's a one-page summary with the decisions, owners, and dates.</p>
					<pre class="run"><code><b>pagedrop</b> publish  key: "summary"
<span class="url">Published https://{shown}.pagedrop.page/summary</span></code></pre>
					<p>It's live at <span class="url">{shown}.pagedrop.page/summary</span>. Want me to change anything?</p>
				</div>
			</figure>

			<ol class="steps">
				{#each steps as step (step.title)}
					<li>
						<h3>{step.title}</h3>
						<p>{step.body}</p>
					</li>
				{/each}
			</ol>
		</div>
	</section>

</main>

<footer class="wrap">
	<span>Page Drop is MIT licensed.</span>
	<a href="https://github.com/Tyler-Petrov/page-drop">GitHub</a>
</footer>

<style>
	.hero {
		padding-top: clamp(40px, 9vw, 110px);
		padding-bottom: clamp(48px, 8vw, 96px);
	}

	h1 {
		font-size: clamp(40px, 7.2vw, 88px);
		max-width: 15ch;
		font-variation-settings: 'wdth' 92;
	}

	.lede {
		max-width: 40rem;
		margin: 24px 0 0;
		font-size: clamp(17px, 2vw, 20px);
		color: var(--muted);
	}

	.claim {
		margin-top: clamp(32px, 5vw, 52px);
		padding: clamp(18px, 3vw, 28px);
		max-width: 52rem;
	}

	.address {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		margin-top: 14px;
		font: 500 clamp(19px, 3.6vw, 36px) / 1.25 var(--font-mono);
		letter-spacing: -0.02em;
		overflow-wrap: anywhere;
	}

	.address .dim {
		color: var(--muted);
	}

	.address input {
		font: inherit;
		letter-spacing: inherit;
		color: var(--amber);
		background: var(--amber-soft);
		border: none;
		border-bottom: 2px solid var(--amber);
		border-radius: 6px 6px 0 0;
		padding: 0 0.2ch;
		min-width: 3ch;
		max-width: 100%;
		caret-color: var(--amber);
	}

	.address input:focus {
		outline: none;
		background: rgb(255 180 84 / 0.22);
	}

	.claim-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px 18px;
		margin-top: 22px;
	}

	.claim-foot p {
		margin: 0;
	}

	.how {
		padding-bottom: clamp(56px, 8vw, 100px);
	}

	.how h2 {
		margin-bottom: 18px;
	}

	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
		gap: clamp(20px, 4vw, 48px);
		align-items: start;
	}

	.chat {
		margin: 0;
		display: grid;
		gap: 20px;
		padding: clamp(18px, 3vw, 26px);
		background: var(--ink-sunk);
	}

	.msg {
		display: grid;
		gap: 8px;
		animation: appear 420ms ease-out both;
	}

	.msg.agent {
		animation-delay: 450ms;
	}

	.msg p {
		margin: 0;
	}

	.who {
		font: 500 12px/1 var(--font-mono);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--muted);
	}

	.you p {
		justify-self: start;
		padding: 10px 14px;
		border-radius: var(--radius);
		background: var(--ink-raised);
		border: 1px solid var(--line);
	}

	.run {
		margin: 2px 0;
		padding: 12px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		font-size: 13.5px;
		line-height: 1.7;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.run b {
		color: var(--muted);
		font-weight: 400;
	}

	.url {
		color: var(--amber);
		overflow-wrap: anywhere;
	}

	.run .url {
		display: inline-block;
		animation: drop 420ms ease-out 1000ms both;
	}

	@keyframes appear {
		from {
			opacity: 0;
			translate: 0 6px;
		}
	}

	@keyframes drop {
		from {
			opacity: 0;
			translate: 0 -10px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.msg,
		.run .url {
			animation: none;
		}
	}

	.steps {
		margin: 0;
		padding: 0;
		list-style: none;
		counter-reset: step;
		display: grid;
		gap: 18px;
	}

	.steps li {
		counter-increment: step;
		position: relative;
		padding: 0 0 18px 40px;
		border-bottom: 1px solid var(--line);
	}

	.steps li:last-child {
		border-bottom: none;
		padding-bottom: 0;
	}

	.steps li::before {
		content: counter(step);
		position: absolute;
		left: 0;
		top: 0;
		width: 26px;
		height: 26px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		border: 1px solid var(--line-strong);
		font: 500 13px/1 var(--font-mono);
		color: var(--muted);
	}

	.steps h3 {
		font-size: 19px;
		line-height: 1.35;
	}

	.steps p {
		margin: 6px 0 0;
		color: var(--muted);
		font-size: 15px;
	}

	footer {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		padding-block: 28px 40px;
		border-top: 1px solid var(--line);
		color: var(--muted);
		font-size: 14px;
	}

	@media (max-width: 820px) {
		.grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
