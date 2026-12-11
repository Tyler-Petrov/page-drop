import { fail, redirect } from '@sveltejs/kit';
import { createAccount, subdomainTaken } from '#lib/server/db.ts';
import { rootDomain, subdomainProblem } from '#lib/server/site.ts';
import { loadViewer } from '#lib/server/viewer.ts';
import { suggestSubdomain } from '#lib/site.ts';
import { safeReturn } from '#lib/navigation.ts';
import { allowed, clientIp } from '#lib/server/limits.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const requested = (url.searchParams.get('sub') ?? '').toLowerCase().trim();
	const viewer = await loadViewer(locals);
	if (!viewer) redirect(303, `/sign-up${requested ? `?sub=${encodeURIComponent(requested)}` : ''}`);
	const next = safeReturn(url.searchParams.get('next'));
	if (viewer.account) redirect(303, next);
	const suggested = requested && requested !== 'yourname' && !subdomainProblem(requested) ? requested : suggestSubdomain(viewer.email);
	return { email: viewer.email, suggested, root: rootDomain(), next };
};

export const actions: Actions = {
	default: async ({ locals, request }) => {
		const form = await request.formData();
		const next = safeReturn(String(form.get('next') ?? ''));
		const viewer = await loadViewer(locals);
		if (!viewer) redirect(303, '/sign-up');
		if (viewer.account) redirect(303, next);

		const subdomain = String(form.get('subdomain') ?? '').toLowerCase().trim();
		const note = null;
		if (!(await allowed('AUTH_LIMITER', `welcome:${clientIp(request)}`))) {
			return fail(429, { subdomain, note, problem: 'Too many sign-ups from this network. Try again in a minute.' });
		}
		const host = `${subdomain}.${rootDomain()}`;

		if (!viewer.email) {
			return fail(400, { subdomain, note, problem: 'Your Google account needs a verified email address to sign up.' });
		}
		const problem = subdomainProblem(subdomain);
		if (problem) return fail(400, { subdomain, note, problem });
		if (await subdomainTaken(subdomain)) return fail(409, { subdomain, note, problem: `${host} is taken. Pick another name.` });

		try {
			await createAccount({
				userId: viewer.userId,
				email: viewer.email,
				name: viewer.name,
				subdomain,
				note,
				status: 'active'
			});
		} catch (error) {
			if (String(error).includes('UNIQUE')) return fail(409, { subdomain, note, problem: `${host} was just taken. Pick another name.` });
			throw error;
		}
		redirect(303, next);
	}
};
