import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const sub = (url.searchParams.get('sub') ?? '').toLowerCase().trim();
	const welcome = sub ? `/welcome?sub=${encodeURIComponent(sub)}` : '/welcome';
	if (locals.auth().userId) redirect(303, welcome);
	return { welcome };
};
