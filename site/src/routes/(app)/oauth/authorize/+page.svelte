<script lang="ts">
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Connect an app · Page Drop</title>
</svelte:head>

<SiteHeader signedIn={true} />

<main class="wrap">
	{#if data.problem}
		<section class="panel card">
			<h1>Can't connect</h1>
			<p class="hint">{data.problem}</p>
		</section>
	{:else}
		<!-- Plain form posts: the answer redirects to the app, which may be a localhost port or an app link. -->
		<form class="panel card" method="POST">
			{#each data.fields as field (field.name)}
				<input type="hidden" name={field.name} value={field.value} />
			{/each}
			<p class="eyebrow">Connect an app</p>
			<h1><span class="app">{data.clientName}</span> wants to publish to <span class="addr">{data.address}</span></h1>
			<ul>
				<li>Publish, edit, read, and delete files at your address.</li>
				<li>Everything it publishes is public to anyone with the link.</li>
				<li>Disconnect it any time from your dashboard.</li>
			</ul>
			{#if data.status !== 'active'}
				<p class="note">Publishing is turned off for this account, so the app won't be able to publish.</p>
			{/if}
			<p class="hint small">Only allow this if you just started connecting {data.clientName}. You'll go back to {data.returnsTo}.</p>
			<div class="actions">
				<button class="btn primary" type="submit" formaction="?/allow">Allow</button>
				<button class="btn" type="submit" formaction="?/deny">Cancel</button>
			</div>
		</form>
	{/if}
</main>

<style>
	main {
		display: grid;
		justify-items: center;
		padding-block: clamp(24px, 7vw, 80px);
	}

	.card {
		width: min(100%, 34rem);
		padding: clamp(20px, 4vw, 32px);
		display: grid;
		gap: 18px;
	}

	.card > * {
		margin: 0;
	}

	h1 {
		font-size: clamp(24px, 4vw, 32px);
		line-height: 1.2;
		overflow-wrap: anywhere;
	}

	.app {
		color: var(--paper);
	}

	.addr {
		font-family: var(--font-mono);
		font-weight: 500;
		font-size: 0.86em;
		color: var(--amber);
	}

	ul {
		padding-left: 1.1em;
		display: grid;
		gap: 6px;
		color: var(--muted);
	}

	.note {
		padding: 10px 14px;
		border: 1px solid rgb(255 180 84 / 0.4);
		border-radius: var(--radius);
		background: var(--amber-soft);
		font-size: 15px;
	}

	.small {
		font-size: 14px;
	}

	.actions {
		display: flex;
		gap: 10px;
	}
</style>
