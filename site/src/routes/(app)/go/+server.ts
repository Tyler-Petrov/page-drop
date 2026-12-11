import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/** Where sign-in lands by default. Kept as its own URL so older links still work. */
export const GET: RequestHandler = () => redirect(303, '/dashboard');
