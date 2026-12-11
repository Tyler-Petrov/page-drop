import { defineEnvVars } from '@sveltejs/kit/env';
import { clerkEnvVars } from 'svelte-clerk/env';

export const variables = defineEnvVars({
	...clerkEnvVars(),
	ROOT_DOMAIN: {
		// Public so the universal reroute hook can tell account hosts apart in the browser too.
		public: true,
		description: 'Apex domain. The app runs here and each account gets <subdomain>.ROOT_DOMAIN.',
		schema: (value) => value || 'pagedrop.page'
	},
	MCP_URL: {
		description:
			'Public URL of the MCP endpoint when it is reached through a proxy, like the dev server behind https://pagedrop.worktreeproxy.dev/mcp. Defaults to /mcp on the apex.',
		schema: (value) => value || ''
	},
	ADMIN_USER_IDS: {
		description: 'Comma-separated Clerk user IDs that can remove accounts at /admin.',
		schema: (value) => value || ''
	},
	SECRETS_KEY: {
		description: 'Base64 of 32 random bytes. Encrypts the secrets that page backends read (src/lib/server/secrets.ts).',
		schema: (value) => value || ''
	},
	ADMIN_EMAILS: {
		description: 'Comma-separated verified emails that can remove accounts at /admin.',
		schema: (value) => value || ''
	}
});
