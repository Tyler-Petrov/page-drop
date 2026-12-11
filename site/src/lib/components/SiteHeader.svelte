<script lang="ts">
	import { UserButton } from 'svelte-clerk';
	import { page } from '$app/state';

	let { signedIn, isAdmin = false }: { signedIn: boolean; isAdmin?: boolean } = $props();
</script>

<header class="wrap">
	<a class="mark" href="/" aria-label="Page Drop home">
		<span>page</span><i aria-hidden="true"></i><span>drop</span>
	</a>
	<nav>
		{#if signedIn}
			{#if isAdmin}<a class="link" href="/admin">Accounts</a>{/if}
			{#if page.url.pathname !== '/dashboard'}<a class="btn small" href="/dashboard">Your dashboard</a>{/if}
			<!-- Switching accounts reloads the dashboard for the account you switch to. -->
			<div class="user"><UserButton afterSwitchSessionUrl="/dashboard" /></div>
		{:else}
			<a class="link" href="/sign-in">Sign in</a>
			<a class="btn small primary" href="/sign-up">Sign up</a>
		{/if}
	</nav>
</header>

<style>
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding-block: 20px;
	}

	.mark {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		font: 500 17px/1 var(--font-mono);
		letter-spacing: -0.01em;
		text-decoration: none;
		color: var(--paper);
	}

	.mark i {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--amber);
		translate: 0 3px;
	}

	nav {
		display: flex;
		align-items: center;
		gap: 18px;
	}

	.link {
		font-size: 15px;
		text-decoration: none;
		color: var(--muted);
	}

	.link:hover {
		color: var(--paper);
	}

	.user {
		display: flex;
		min-width: 28px;
		min-height: 28px;
	}
</style>
