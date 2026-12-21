import { appendFileSync } from 'node:fs';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const cloudflare = adapter();

export default defineConfig({
	// svelte-clerk imports SvelteKit internals; pre-bundling it creates a second
	// copy of @sveltejs/kit whose errors and redirects SvelteKit can't recognize.
	optimizeDeps: { exclude: ['svelte-clerk'] },
	ssr: { optimizeDeps: { exclude: ['svelte-clerk', '@sveltejs/kit'] } },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: {
				...cloudflare,
				async adapt(builder) {
					await cloudflare.adapt(builder);
					// Wrangler requires Durable Object classes as named exports on the entry module.
					// A star re-export keeps Wrangler types independent of whether a build already exists.
					appendFileSync(builder.getBuildDirectory('cloudflare') + '/_worker.js',
						"\nexport * from '../../src/lib/server/page-state.ts';\n");
				}
			},
			// SvelteKit's CSRF check runs before the server hook and would reject
			// form-encoded POSTs to /oauth/token from MCP clients, which send no Origin.
			// The hook applies the same check to everything else. See crossSiteForm.
			csrf: { trustedOrigins: ['*'] }
		})
	]
});
