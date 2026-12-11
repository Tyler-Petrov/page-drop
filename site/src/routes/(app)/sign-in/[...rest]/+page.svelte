<script lang="ts">
	import { SignIn } from 'svelte-clerk';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Sign in · Page Drop</title>
</svelte:head>

<SiteHeader signedIn={false} />

<main class="wrap">
	<div class="intro">
		<h1>Sign in</h1>
		<p class="hint">You'll land on your own address, where your files and tokens are.</p>
	</div>
	<!-- A Google account that is new to Page Drop signs up on the way, then picks an address. -->
	<SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" forceRedirectUrl={data.next} signUpForceRedirectUrl={data.welcome} />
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
