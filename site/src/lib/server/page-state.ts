import { DurableObject } from 'cloudflare:workers';
import { applyOperation, StateError, type Values } from '../state.ts';

interface Snapshot {
	version: number;
	values: Values;
}

/** Only the host Worker can reach this object. Sockets receive snapshots, never write. */
export class PageState extends DurableObject {
	private snapshot(): Snapshot {
		return this.ctx.storage.kv.get<Snapshot>('state') ?? { version: 0, values: {} };
	}

	async fetch(request: Request) {
		const id = new URL(request.url).pathname.slice(1);
		if (request.method === 'DELETE') {
			// A named document can still be in use on other pages.
			for (const socket of this.ctx.getWebSockets(id)) socket.close(4001, 'Shared state disabled');
			if (!request.headers.has('x-named-state')) await this.ctx.storage.deleteAll();
			return new Response(null, { status: 204 });
		}
		if (request.headers.get('upgrade') === 'websocket') {
			if (this.ctx.getWebSockets().length >= 128) return new Response('Page is full.', { status: 429 });
			const { 0: client, 1: server } = new WebSocketPair();
			this.ctx.acceptWebSocket(server, [id]);
			server.send(JSON.stringify(this.snapshot()));
			return new Response(null, { status: 101, webSocket: client });
		}
		if (request.method === 'GET') return Response.json(this.snapshot());
		if (request.method !== 'POST') return new Response(null, { status: 405 });
		const operation = await request.json().catch(() => null);
		// No awaits between read, write and broadcast. The SQLite-backed synchronous
		// KV API serializes simultaneous increments, even across hibernation.
		const current = this.snapshot();
		let values: Values;
		try {
			values = applyOperation(current.values, operation);
		} catch (error) {
			if (error instanceof StateError) return new Response(error.message, { status: 400 });
			throw error;
		}
		const next = { version: current.version + 1, values };
		this.ctx.storage.kv.put('state', next);
		const message = JSON.stringify(next);
		for (const socket of this.ctx.getWebSockets()) {
			try {
				socket.send(message);
			} catch {
				// A disconnect can't undo a committed write or interrupt the other subscribers.
			}
		}
		return new Response(message, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
	}

	webSocketClose(socket: WebSocket, code: number) {
		// Hibernating sockets require an explicit reply to the peer's close frame.
		if (code !== 1006) socket.close();
	}

	webSocketMessage(socket: WebSocket) {
		socket.close(1008, 'Use HTTP for writes');
	}
}
