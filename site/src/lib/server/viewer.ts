import { ADMIN_EMAILS, ADMIN_USER_IDS } from '$app/env/private';
import { clerkClient } from 'svelte-clerk/server';
import { accountByUser, type Account } from './db.ts';

export interface Viewer {
	userId: string;
	email: string | null;
	name: string | null;
	isAdmin: boolean;
	account: Account | null;
}

const list = (value: string) =>
	new Set(
		value
			.split(',')
			.map((entry) => entry.trim().toLowerCase())
			.filter(Boolean)
	);

/** Loads the signed-in person's verified email and account row. Null when signed out. */
export async function loadViewer(locals: App.Locals): Promise<Viewer | null> {
	const { userId } = locals.auth();
	if (!userId) return null;

	const [user, account] = await Promise.all([clerkClient.users.getUser(userId), accountByUser(userId)]);
	const primary = user.emailAddresses.find((entry) => entry.id === user.primaryEmailAddressId);
	const email = primary?.verification?.status === 'verified' ? primary.emailAddress.toLowerCase() : null;
	const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || null;

	return { userId, email, name, isAdmin: isAdmin(userId, email), account };
}

export function isAdmin(userId: string, email: string | null) {
	return list(ADMIN_USER_IDS).has(userId.toLowerCase()) || (email !== null && list(ADMIN_EMAILS).has(email.toLowerCase()));
}
