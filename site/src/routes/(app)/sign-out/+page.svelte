<script lang="ts">
	import { useClerkContext } from 'svelte-clerk';
	import SiteHeader from '#lib/components/SiteHeader.svelte';

	// Signing out on an account subdomain ends that session there, then comes here to end the Clerk session.
	const ctx = useClerkContext();
	let started = false;

	$effect(() => {
		if (!ctx.isLoaded || started) return;
		started = true;
		if (ctx.clerk?.user) void ctx.clerk.signOut({ redirectUrl: '/' });
		else location.replace('/');
	});
</script>

<svelte:head>
	<title>Signing out · Page Drop</title>
</svelte:head>

<SiteHeader signedIn={false} />

<main class="wrap">
	<p class="hint" role="status">Signing out… If nothing happens, <a href="/">go to the home page</a>.</p>
</main>

<style>
	main {
		padding-block: clamp(24px, 6vw, 72px);
	}
</style>
