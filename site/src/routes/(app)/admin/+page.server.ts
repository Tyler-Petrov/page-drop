import { error, fail, redirect } from '@sveltejs/kit';
import { accountByUser, deleteAccountRow, listAccounts, setStatus, type AccountStatus } from '#lib/server/db.ts';
import { loadViewer } from '#lib/server/viewer.ts';
import type { Actions, PageServerLoad } from './$types';

async function requireAdmin(locals: App.Locals) {
	const viewer = await loadViewer(locals);
	if (!viewer) redirect(303, '/sign-in?next=/admin');
	if (!viewer.isAdmin) error(404, 'Not found');
	return viewer;
}

export const load: PageServerLoad = async ({ locals }) => {
	const viewer = await requireAdmin(locals);
	return { accounts: await listAccounts(), self: viewer.userId };
};

function statusAction(status: AccountStatus) {
	return async ({ locals, request }: { locals: App.Locals; request: Request }) => {
		const viewer = await requireAdmin(locals);
		const userId = String((await request.formData()).get('user') ?? '');
		if (userId === viewer.userId && status !== 'active') return fail(400, { problem: "You can't remove your own access." });
		if (!(await accountByUser(userId))) return fail(404, { problem: 'That account no longer exists.' });
		await setStatus(userId, status);
		return { done: status };
	};
}

export const actions: Actions = {
	restore: statusAction('active'),
	revoke: statusAction('revoked'),
	forget: async ({ locals, request }) => {
		const viewer = await requireAdmin(locals);
		const userId = String((await request.formData()).get('user') ?? '');
		if (userId === viewer.userId) return fail(400, { problem: "You can't delete your own account." });
		await deleteAccountRow(userId);
		return { done: 'deleted' };
	}
};
