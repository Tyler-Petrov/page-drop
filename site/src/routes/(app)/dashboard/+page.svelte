<script lang="ts">
	import { enhance } from '$app/forms';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import { formatBytes, formatDate } from '#lib/navigation.ts';
	import { setupPrompt } from '#lib/setup-prompt.ts';
	import { formatPerDay } from '#lib/file-stats.ts';
	import { formatQuota } from '#lib/quota.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const host = $derived(data.origin.replace(/^https?:\/\//, ''));
	const active = $derived(data.account.status === 'active');
	const prompt = $derived(setupPrompt(data.mcpUrl));
	const usedPercent = $derived(Math.min(100, (data.account.bytes_used / data.quota) * 100));

	function confirmed(message: string) {
		return ({ cancel }: { cancel: () => void }) => {
			if (!confirm(message)) cancel();
		};
	}
</script>

<svelte:head>
	<title>{host} · Page Drop</title>
</svelte:head>

<SiteHeader signedIn={true} isAdmin={data.isAdmin} />

<main class="wrap">
	<div class="top">
		<h1 class="address" class:muted={!active}>{host}</h1>
		{#if active}
			<a class="btn small" href={data.origin}>Visit <span aria-hidden="true">↗</span></a>
		{:else}
			<span class="status removed">Access removed</span>
		{/if}
	</div>

	{#if !active}
		<section class="panel notice">
			<h2>Access removed</h2>
			<p>Publishing to {host} has been turned off, and its files are no longer served.</p>
		</section>
	{:else}
		<section class="connect" aria-labelledby="connect-title">
			<h2 id="connect-title">Connect your agent</h2>
			<div class="prompt-box">
				<!-- The box scrolls, so keyboard users need to be able to focus it. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<pre class="prompt" tabindex="0" aria-label="Setup prompt">{prompt}</pre>
				<div class="copy-corner"><CopyButton text={prompt} /></div>
			</div>
		</section>
	{/if}

	{#if data.connections.length}
		<section aria-labelledby="apps-title">
			<h2 id="apps-title">Connected apps</h2>
			<ul class="rows">
				{#each data.connections as connection (connection.id)}
					<li>
						<strong>{connection.client_name}</strong>
						<span class="hint">Connected {formatDate(connection.created_at)} · last used {formatDate(connection.last_used_at)}</span>
						<form method="POST" action="?/disconnect" use:enhance={confirmed(`Disconnect ${connection.client_name}? It loses access right away.`)}>
							<input type="hidden" name="id" value={connection.id} />
							<button class="btn small danger" type="submit">Disconnect</button>
						</form>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if active}
		<section aria-labelledby="files-title">
			<h2 id="files-title">Files</h2>
			<dl class="stats">
				<div class="stat">
					<dt>Files</dt>
					<dd class="value">{data.stats.files.toLocaleString('en-US')}</dd>
				</div>
				<div class="stat">
					<dt>New per day</dt>
					<dd class="value">{formatPerDay(data.stats.perDay)}</dd>
					<dd class="note">{data.stats.windowDays === 1 ? 'so far today' : `average, last ${data.stats.windowDays} days`}</dd>
				</div>
				<div class="stat">
					<dt>Last 7 days</dt>
					<dd class="value">{data.stats.lastWeek.toLocaleString('en-US')}</dd>
					<dd class="note">new {data.stats.lastWeek === 1 ? 'file' : 'files'}</dd>
				</div>
				<div class="stat">
					<dt>Storage</dt>
					<dd class="value">{formatBytes(data.account.bytes_used)}</dd>
					<dd class="note">
						of {formatQuota(data.quota)}
						<span class="meter" aria-hidden="true"><span style:width="{usedPercent}%"></span></span>
					</dd>
				</div>
			</dl>
			<p class="hint files-hint">
				{#if data.stats.files === 0}
					Nothing published yet. A file published as <code>index</code> becomes the page everyone sees at {host}.
				{:else}
					To see, change, or delete files, ask your agent: “List my Page Drop files.”
				{/if}
			</p>
		</section>
	{/if}

	<section aria-labelledby="account-title">
		<h2 id="account-title">Account</h2>
		<dl class="facts">
			<div><dt>Email</dt><dd>{data.account.email}</dd></div>
			{#if data.account.name}<div><dt>Name</dt><dd>{data.account.name}</dd></div>{/if}
			<div><dt>Signed up</dt><dd>{formatDate(data.account.requested_at)}</dd></div>
		</dl>
	</section>
</main>

<style>
	main {
		padding-block: clamp(16px, 4vw, 40px) 80px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: clamp(32px, 5vw, 48px);
	}

	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 16px;
	}

	.address {
		font: 500 clamp(22px, 4.4vw, 40px) / 1.15 var(--font-mono);
		letter-spacing: -0.02em;
		color: var(--amber);
		overflow-wrap: anywhere;
	}

	.muted {
		color: var(--muted);
	}

	.status {
		padding: 3px 10px;
		border-radius: 999px;
		border: 1px solid rgb(255 138 122 / 0.4);
		font-size: 13px;
		color: var(--bad);
		white-space: nowrap;
	}

	h2 {
		font-size: clamp(22px, 3vw, 28px);
		margin-bottom: 16px;
	}

	.notice {
		padding: clamp(18px, 3vw, 28px);
		max-width: 46rem;
	}

	.notice h2 {
		margin-bottom: 10px;
	}

	.notice p {
		color: var(--muted);
		margin: 0;
	}

	.connect {
		max-width: 46rem;
	}

	.prompt-box {
		position: relative;
	}

	.prompt {
		margin: 0;
		padding: 14px 96px 14px 16px;
		background: var(--ink-sunk);
		border: 1px solid var(--line);
		border-radius: var(--radius);
		color: var(--muted);
		font-size: 13px;
		line-height: 1.6;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		max-height: 10.5rem;
		overflow: auto;
	}

	.prompt:focus-visible {
		outline: 2px solid var(--amber);
		outline-offset: 2px;
	}

	.copy-corner {
		position: absolute;
		top: 8px;
		right: 8px;
	}

	.rows {
		margin: 0;
		padding: 0;
		list-style: none;
		border-top: 1px solid var(--line);
	}

	.rows li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 6px 20px;
		padding: 12px 0;
		border-bottom: 1px solid var(--line);
	}

	.rows strong {
		font-weight: 500;
		overflow-wrap: anywhere;
	}

	.stats {
		margin: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		border: 1px solid var(--line);
		border-radius: var(--radius);
		overflow: hidden;
		gap: 1px;
		background: var(--line);
	}

	.stat {
		display: grid;
		align-content: start;
		gap: 6px;
		padding: 18px 20px;
		background: var(--ink);
	}

	.stat dt,
	.facts dt {
		font-size: 13px;
		color: var(--muted);
	}

	.stat dd {
		margin: 0;
	}

	.value {
		font: 500 clamp(26px, 3.4vw, 34px) / 1.1 var(--font-mono);
		letter-spacing: -0.02em;
		font-variant-numeric: tabular-nums;
	}

	.note {
		font-size: 13px;
		color: var(--muted);
	}

	.meter {
		display: block;
		margin-top: 8px;
		height: 6px;
		max-width: 12rem;
		border-radius: 3px;
		background: var(--line);
		overflow: hidden;
	}

	.meter span {
		display: block;
		height: 100%;
		min-width: 2px;
		background: var(--amber);
	}

	.files-hint {
		margin: 14px 0 0;
	}

	.facts {
		margin: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
		gap: 16px 32px;
		max-width: 46rem;
	}

	.facts dd {
		margin: 4px 0 0;
		overflow-wrap: anywhere;
	}

	@media (max-width: 640px) {
		.rows li {
			grid-template-columns: minmax(0, 1fr) auto;
		}

		.rows li .hint {
			grid-column: 1;
			grid-row: 2;
		}

		.rows li form {
			grid-column: 2;
			grid-row: 1 / span 2;
		}
	}
</style>
