import { safeReturn } from '#lib/navigation.ts';
import type { PageServerLoad } from './$types';

// No redirect when already signed in: with multi-session on, this page is
// also where Clerk's "Add account" goes. Clerk redirects on its own otherwise.
export const load: PageServerLoad = ({ url }) => {
	const next = safeReturn(url.searchParams.get('next'));
	// A new Google account picks an address first, then continues to the same place.
	return { next, welcome: next === '/go' ? '/welcome' : `/welcome?next=${encodeURIComponent(next)}` };
};
