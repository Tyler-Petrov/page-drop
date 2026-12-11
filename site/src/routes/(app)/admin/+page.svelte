<script lang="ts">
	import { enhance } from '$app/forms';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import { formatBytes, formatDate } from '#lib/navigation.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// Sign-up is open, so this page is only for removing access from abusive accounts.
	type Row = (typeof data.accounts)[number];
	const groups = $derived([
		{ status: 'active', title: 'Active', rows: data.accounts.filter((a: Row) => a.status === 'active') },
		{ status: 'removed', title: 'Access removed', rows: data.accounts.filter((a: Row) => a.status !== 'active') }
	]);

	function confirmed(message: string) {
		return ({ cancel }: { cancel: () => void }) => {
			if (!confirm(message)) cancel();
		};
	}
</script>

<svelte:head>
	<title>Accounts · Page Drop</title>
</svelte:head>

<SiteHeader signedIn={true} />

<main class="wrap">
	<h1>Accounts</h1>
	{#if form && 'problem' in form}<p class="error" role="alert">{form.problem}</p>{/if}

	{#each groups as group (group.status)}
		<section aria-labelledby="{group.status}-title">
			<h2 id="{group.status}-title">{group.title} <span class="muted">{group.rows.length}</span></h2>
			{#if group.rows.length === 0}
				<p class="hint">None.</p>
			{:else}
				<ul>
					{#each group.rows as row (row.clerk_user_id)}
						<li class="panel">
							<div class="who">
								<code class="sub">{row.subdomain}.pagedrop.page</code>
								<span>{row.name ?? 'No name'} · {row.email}</span>
								<span class="hint">
									Signed up {formatDate(row.requested_at)} · {row.file_count.toLocaleString('en-US')} {row.file_count === 1 ? 'file' : 'files'}, {formatBytes(row.bytes_used)}
									{#if row.status !== 'active' && row.decided_at} · removed {formatDate(row.decided_at)}{/if}
								</span>
							</div>
							{#if row.clerk_user_id !== data.self}
								<div class="actions">
									{#if row.status === 'active'}
										<form
											method="POST"
											action="?/revoke"
											use:enhance={confirmed(`Remove access for ${row.subdomain}? Their files stop being served and their connected apps are disconnected.`)}
										>
											<input type="hidden" name="user" value={row.clerk_user_id} />
											<button class="btn small danger" type="submit">Remove access</button>
										</form>
									{:else}
										<form method="POST" action="?/restore" use:enhance>
											<input type="hidden" name="user" value={row.clerk_user_id} />
											<button class="btn small" type="submit">Restore</button>
										</form>
										<form
											method="POST"
											action="?/forget"
											use:enhance={confirmed(`Delete the account for ${row.subdomain}? The name becomes available again. Stored files are not deleted.`)}
										>
											<input type="hidden" name="user" value={row.clerk_user_id} />
											<button class="btn small danger" type="submit">Delete account</button>
										</form>
									{/if}
								</div>
							{:else}
								<span class="hint">You</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/each}
</main>

<style>
	main {
		padding-block: clamp(24px, 5vw, 56px) 80px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 36px;
	}

	h1 {
		font-size: clamp(32px, 5vw, 44px);
	}

	h2 {
		font-size: 22px;
		margin-bottom: 14px;
	}

	.muted {
		color: var(--muted);
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 10px;
	}

	li {
		display: flex;
		flex-wrap: wrap;
		align-items: start;
		justify-content: space-between;
		gap: 14px 24px;
		padding: 16px 18px;
	}

	.who {
		display: grid;
		gap: 4px;
		min-width: 0;
	}

	.sub {
		color: var(--amber);
		font-size: 15px;
		overflow-wrap: anywhere;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.hint {
		margin: 0;
	}
</style>
