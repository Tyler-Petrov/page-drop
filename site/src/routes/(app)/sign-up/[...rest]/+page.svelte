<script lang="ts">
	import { SignUp } from 'svelte-clerk';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Sign up · Page Drop</title>
</svelte:head>

<SiteHeader signedIn={false} />

<main class="wrap">
	<div class="intro">
		<h1>Sign up</h1>
		<p class="hint">Next you'll pick your address, and you can start publishing right away.</p>
	</div>
	<SignUp routing="path" path="/sign-up" signInUrl="/sign-in" forceRedirectUrl={data.welcome} signInForceRedirectUrl="/go" />
</main>

<style>
	main {
		display: grid;
		justify-items: center;
		gap: 28px;
		padding-block: clamp(24px, 6vw, 72px);
	}

	.intro {
		text-align: center;
		max-width: 28rem;
	}

	h1 {
		font-size: clamp(32px, 5vw, 44px);
	}

	.intro p {
		margin: 12px 0 0;
	}
</style>
