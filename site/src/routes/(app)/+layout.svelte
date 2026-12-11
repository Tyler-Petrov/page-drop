<script lang="ts">
	import { ClerkProvider } from 'svelte-clerk';
	import { clerkAppearance } from '#lib/clerk-appearance.ts';
	import type { LayoutProps } from './$types';

	// Clerk loads only on pagedrop.page itself, never on account subdomains.
	let { children }: LayoutProps = $props();
</script>

<ClerkProvider appearance={clerkAppearance} signInUrl="/sign-in" signUpUrl="/sign-up" afterSignOutUrl="/">
	{@render children()}
</ClerkProvider>
