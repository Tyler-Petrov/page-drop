/** Shared state for the current Page Drop page. All visitors can read and change it. */
(() => {
	const script = document.currentScript ?? document.querySelector('script[data-pagedrop-id]');
	const pageId = script?.dataset.pagedropId;
	const names = script?.dataset.states?.split(/\s+/) ?? [];

	function state(nameOrDefaults = {}, defaults = {}) {
		if (!pageId) throw new Error('Shared state is unavailable. Publish this page with the Page Drop client script.');
		const url = new URL('/_pagedrop/state', location.origin);
		url.searchParams.set('path', location.pathname);
		if (typeof nameOrDefaults === 'string') {
			if (!nameOrDefaults || !names.includes(nameOrDefaults)) throw new Error('Declare this name in data-states on the Page Drop script.');
			url.searchParams.set('name', nameOrDefaults);
		} else {
			defaults = nameOrDefaults;
		}
		const socketUrl = new URL(url);
		socketUrl.searchParams.set('id', pageId);
		socketUrl.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';

		const listeners = new Set();
		let socket, timer, snapshot;
		let delay = 1000;
		let closed = false;

		function notify(listener) {
			try {
				listener(structuredClone({ ...defaults, ...snapshot.values }));
			} catch (error) {
				console.error(error);
			}
		}

		function receive(next) {
			if (closed) return;
			// HTTP replies and WebSocket broadcasts can arrive in either order.
			if (snapshot && next.version <= snapshot.version) return;
			snapshot = next;
			for (const listener of listeners) notify(listener);
		}

		function connect() {
			socket = new WebSocket(socketUrl);
			socket.onmessage = (event) => {
				delay = 1000;
				receive(JSON.parse(event.data));
			};
			socket.onclose = (event) => {
				if (closed || event.code === 4001) return close();
				timer = setTimeout(connect, delay + Math.random() * 500);
				delay = Math.min(delay * 2, 30000);
			};
		}

		function close() {
			closed = true;
			clearTimeout(timer);
			socket.close();
			listeners.clear();
		}

		async function write(operation) {
			if (closed) throw new Error('Page Drop state is closed.');
			if (!snapshot) throw new Error('Wait for the first shared state update before writing.');
			const response = await fetch(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-pagedrop-state': pageId },
				body: JSON.stringify(operation)
			});
			if (!response.ok) throw new Error(await response.text());
			receive(await response.json());
		}

		connect();
		return {
			subscribe(listener) {
				listeners.add(listener);
				if (snapshot) notify(listener);
				return () => listeners.delete(listener);
			},
			set: (key, value) => write({ op: 'set', key, value }),
			remove: (key) => write({ op: 'remove', key }),
			increment: (key, value = 1) => write({ op: 'increment', key, value, initial: defaults[key] }),
			close
		};
	}

	window.PageDrop = { state };
})();
