import { redirect } from '@sveltejs/kit';
import { accountByUser, deleteGrant, filesCreatedSince, listConnections } from '#lib/server/db.ts';
import { accountOrigin } from '#lib/server/site.ts';
import { mcpUrl } from '#lib/server/oauth.ts';
import { isAdmin } from '#lib/server/viewer.ts';
import { STORAGE_QUOTA_BYTES } from '#lib/server/limits.ts';
import { fileStats, statsStartDay } from '#lib/file-stats.ts';
import type { Actions, PageServerLoad } from './$types';

async function requireAccount(locals: App.Locals) {
	const { userId } = locals.auth();
	if (!userId) redirect(303, '/sign-in?next=/dashboard');
	const account = await accountByUser(userId);
	if (!account) redirect(303, '/welcome');
	return account;
}

export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });
	const account = await requireAccount(locals);
	const now = Date.now();

	// Counts come from D1, kept current on every write, so this stays cheap however many files there are.
	const [days, connections] = await Promise.all([
		filesCreatedSince(account.clerk_user_id, statsStartDay(now)),
		listConnections(account.clerk_user_id)
	]);

	return {
		account: {
			subdomain: account.subdomain,
			email: account.email,
			name: account.name,
			status: account.status,
			requested_at: account.requested_at,
			bytes_used: account.bytes_used
		},
		stats: { files: account.file_count, ...fileStats(days, account.requested_at, now) },
		quota: STORAGE_QUOTA_BYTES,
		origin: accountOrigin(account.subdomain, url),
		isAdmin: isAdmin(account.clerk_user_id, account.email),
		mcpUrl: mcpUrl(url),
		connections
	};
};

export const actions: Actions = {
	disconnect: async ({ locals, request }) => {
		const account = await requireAccount(locals);
		const id = String((await request.formData()).get('id') ?? '');
		await deleteGrant(account.clerk_user_id, id);
		return { disconnected: true };
	}
};
