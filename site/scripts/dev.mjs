// `npm run dev` runs this worktree's dev server and puts its MCP endpoint on the
// shared dev URL, https://pagedrop.worktreeproxy.dev/mcp, so an agent keeps one
// "pagedrop-dev" server across worktrees. `npm run dev claim` takes the URL back
// for this worktree after another one claimed it.
//
// The worktree proxy only reaches public URLs, so a Cloudflare quick tunnel
// exposes the dev server. Only /mcp goes through the proxy: its sign-in pages
// and tokens are served straight from http://localhost:<port>.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const stateFile = join(root, '.dev-server.json');
const PROXY = 'https://pagedrop.worktreeproxy.dev';
const MCP_URL = `${PROXY}/mcp`;
// /mcp is what agents call. The metadata paths are where clients look when they
// don't follow the sign-in pointer in /mcp's 401.
const CLAIMS = ['/mcp', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource'];
const RENEW_MS = 30_000;

const env = existsSync(join(root, '.env.local')) ? parseEnv(readFileSync(join(root, '.env.local'), 'utf8')) : {};
const key = process.env.WORKTREE_PROXY_KEY || env.WORKTREE_PROXY_KEY;
const label = execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).trim() || 'page-drop';

async function proxy(method, endpoint, url) {
	const response = await fetch(`${PROXY}/_proxy${endpoint}`, {
		method,
		headers: { authorization: `Bearer ${key}` },
		body: JSON.stringify({ url, label }),
		signal: AbortSignal.timeout(5_000)
	});
	if (!response.ok) throw new Error(`${method} ${endpoint}: ${response.status} ${await response.text()}`);
	return (await response.json()).routes;
}

async function claim(url) {
	let routes = [];
	for (const path of CLAIMS) routes = await proxy('POST', `/claim${path}`, url);
	return routes;
}

if (process.argv[2] === 'claim') {
	if (!key) fail('WORKTREE_PROXY_KEY is missing from .env.local.');
	if (!existsSync(stateFile)) fail('No dev server is running in this worktree. Start one with `npm run dev`.');
	const { tunnel } = JSON.parse(readFileSync(stateFile, 'utf8'));
	await claim(tunnel);
	console.log(`${MCP_URL} now goes to this worktree (${label}).`);
	process.exit(0);
} else if (process.argv[2]) {
	fail(`Unknown command: ${process.argv[2]}. Use \`npm run dev\` or \`npm run dev claim\`.`);
}

const port = await freePort(5173);
const local = `http://localhost:${port}`;
const children = [];

execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'pagedrop', '--local'], { cwd: root, stdio: 'ignore' });

const vite = spawn('npx', ['vite', 'dev', '--port', String(port), '--strictPort'], {
	cwd: root,
	stdio: 'inherit',
	env: { ...process.env, ...(key ? { MCP_URL } : {}) }
});
children.push(vite);
vite.on('exit', (code) => shutdown(code ?? 1));

let tunnel = null;
let renewal = null;
if (!key) {
	console.log(`\nWORKTREE_PROXY_KEY isn't in .env.local, so ${MCP_URL} won't reach this server. MCP is at ${local}/mcp.\n`);
} else {
	tunnel = await openTunnel(port);
	writeFileSync(stateFile, JSON.stringify({ port, tunnel }, null, '\t'));
	// A lease a crashed run left behind would otherwise hold the claims.
	await proxy('DELETE', '/lease', tunnel).catch(() => {});
	await proxy('POST', '/lease', tunnel);
	await claim(tunnel);
	renewal = setInterval(async () => {
		try {
			const routes = await proxy('POST', '/lease', tunnel);
			if (!routes.includes('/mcp')) console.log(`\nAnother worktree took ${MCP_URL}. Run \`npm run dev claim\` to take it back.\n`);
		} catch (error) {
			console.log(`\nWorktree proxy lease renewal failed: ${error.message}\n`);
		}
	}, RENEW_MS);
	console.log(`\nPage Drop dev server for ${label}`);
	console.log(`  App:  ${local}`);
	console.log(`  MCP:  ${MCP_URL} (claimed by this worktree)`);
	console.log(`  Add it once: claude mcp add --transport http --scope user pagedrop-dev ${MCP_URL}\n`);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

let stopping = false;
async function shutdown(code) {
	if (stopping) return;
	stopping = true;
	clearInterval(renewal);
	if (tunnel) await proxy('DELETE', '/lease', tunnel).catch(() => {});
	rmSync(stateFile, { force: true });
	for (const child of children) child.kill('SIGTERM');
	process.exit(code);
}

/** Starts a Cloudflare quick tunnel and resolves to its https://*.trycloudflare.com URL. */
function openTunnel(port) {
	// Vite only answers known hosts, so requests arrive looking local: the app
	// then builds its URLs from localhost, the way the browser sees it.
	// An empty config, because ~/.cloudflared/config.yml's ingress rules would
	// otherwise answer every request instead of --url.
	const config = join(tmpdir(), 'pagedrop-dev-cloudflared.yml');
	writeFileSync(config, '');
	const args = ['tunnel', '--config', config, '--no-autoupdate', '--url', `http://localhost:${port}`, '--http-host-header', `localhost:${port}`];
	const child = spawn('cloudflared', args, { stdio: ['ignore', 'ignore', 'pipe'] });
	children.push(child);
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('cloudflared did not print a tunnel URL within 30 seconds.')), 30_000);
		let output = '';
		child.stderr.on('data', (chunk) => {
			output += chunk;
			const url = output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0];
			if (url) {
				clearTimeout(timer);
				resolve(url);
			}
		});
		child.on('exit', (code) => reject(new Error(`cloudflared exited with ${code}:\n${output}`)));
	});
}

/** The first free port at or after `start`, so several worktrees can run at once. */
async function freePort(start) {
	for (let port = start; port < start + 100; port++) {
		const free = await new Promise((resolve) => {
			const server = createServer()
				.once('error', () => resolve(false))
				.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
		});
		if (free) return port;
	}
	fail(`No free port between ${start} and ${start + 99}.`);
}

function fail(message) {
	console.error(message);
	process.exit(1);
}
