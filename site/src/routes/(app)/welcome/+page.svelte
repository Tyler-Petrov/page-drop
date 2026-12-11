<script lang="ts">
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let subdomain = $derived(form?.subdomain ?? data.suggested);

	const SUBDOMAIN_PATTERN = '[a-z0-9][a-z0-9\\-]{1,30}[a-z0-9]';
</script>

<svelte:head>
	<title>Pick your address · Page Drop</title>
</svelte:head>

<SiteHeader signedIn={true} />

<main class="wrap">
	<h1>Pick your address</h1>
	<p class="hint lede">
		This is where everything you publish lives, and where you'll land each time you sign in.
		{#if data.email}Signed in as <strong>{data.email}</strong>.{/if}
	</p>

	<!-- A plain form post: the action redirects to the dashboard, or back to an app being connected. -->
	<form class="panel" method="POST">
		<input type="hidden" name="next" value={data.next} />
		<div class="field">
			<label for="subdomain">Address</label>
			<div class="address">
				<span class="dim">https://</span>
				<input
					id="subdomain"
					name="subdomain"
					type="text"
					bind:value={subdomain}
					required
					minlength="3"
					maxlength="32"
					pattern={SUBDOMAIN_PATTERN}
					autocomplete="off"
					autocapitalize="off"
					spellcheck="false"
					placeholder="yourname"
					aria-describedby="subdomain-hint"
				/>
				<span>.{data.root}</span>
			</div>
			<p id="subdomain-hint" class="hint">3 to 32 lowercase letters, numbers, or hyphens. It can't be changed later.</p>
		</div>

		{#if form?.problem}
			<p class="error" role="alert">{form.problem}</p>
		{/if}

		<div class="foot">
			<button class="btn primary" type="submit">Claim this address</button>
			<p class="hint">You can start publishing as soon as it's claimed.</p>
		</div>
	</form>
</main>

<style>
	main {
		max-width: 42rem;
		padding-block: clamp(24px, 6vw, 64px);
	}

	h1 {
		font-size: clamp(32px, 5vw, 44px);
	}

	.lede {
		margin: 12px 0 28px;
		font-size: 16px;
	}

	.lede strong {
		color: var(--paper);
		font-weight: 500;
	}

	form {
		display: grid;
		gap: 22px;
		padding: clamp(18px, 3vw, 28px);
	}

	.field .hint {
		margin: 8px 0 0;
	}

	.address {
		display: flex;
		align-items: center;
		background: var(--ink-sunk);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		font-family: var(--font-mono);
		padding-left: 0.85em;
	}

	.address:focus-within {
		border-color: var(--amber);
	}

	.address input {
		border: none;
		background: transparent;
		font-family: var(--font-mono);
		color: var(--amber);
		padding-inline: 0;
		min-width: 0;
	}

	.address span {
		color: var(--muted);
		white-space: nowrap;
	}

	.address span:last-child {
		padding-right: 0.85em;
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px 18px;
	}

	.foot p {
		margin: 0;
		flex: 1 1 16rem;
	}

	@media (max-width: 480px) {
		.address .dim {
			display: none;
		}
	}
</style>
