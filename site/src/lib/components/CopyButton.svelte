<script lang="ts">
	let { text, label = 'Copy' }: { text: string; label?: string } = $props();

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function copy() {
		await navigator.clipboard.writeText(text);
		copied = true;
		clearTimeout(timer);
		timer = setTimeout(() => (copied = false), 1600);
	}
</script>

<button class="btn small copy" type="button" onclick={copy} aria-live="polite">
	<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
		{#if copied}
			<path d="M3 8.5 6.5 12 13 4.5" />
		{:else}
			<rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
			<path d="M10.5 3.5V3A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5" />
		{/if}
	</svg>
	{copied ? 'Copied' : label}
</button>

<style>
	.copy {
		background: var(--ink-raised);
	}

	svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
