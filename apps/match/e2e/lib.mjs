// Helpers for the end-to-end scripts that talk to a running server over plain sockets.
import http from 'node:http';

/** A socket client with an inbox it can wait on. */
export function client(base, path) {
  const ws = new WebSocket(base.replace(/^http/, 'ws') + path);
  const inbox = [];
  const all = [];
  let wake = () => {};
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    inbox.push(message);
    all.push(message);
    wake();
  });
  const opened = new Promise((resolve) => ws.addEventListener('open', resolve));
  const closed = new Promise((resolve) => ws.addEventListener('close', resolve));
  ws.addEventListener('error', () => {});
  /** Resolves with the next message of type t, discarding older ones. */
  async function until(t, ms = 10000) {
    const deadline = Date.now() + ms;
    for (;;) {
      const at = inbox.findIndex((message) => message.t === t);
      if (at >= 0) return inbox.splice(0, at + 1).at(-1);
      if (Date.now() > deadline) throw new Error(`${path.split('?')[0]} waited ${ms} ms for ${t}; got ${all.map((m) => m.t).join(', ') || 'nothing'}`);
      await new Promise((resolve) => {
        wake = resolve;
        setTimeout(resolve, 50);
      });
    }
  }
  return { ws, all, until, opened, closed, say: (message) => ws.send(JSON.stringify(message)) };
}

/** One plain HTTP request with full control of its headers, which fetch and WebSocket do not give. */
export function raw(base, method, path, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const request = http.request(base + path, { method, headers }, (response) => {
      response.resume();
      resolve({ status: response.statusCode, headers: response.headers });
    });
    request.on('upgrade', (response, socket) => {
      socket.destroy();
      resolve({ status: response.statusCode, headers: response.headers });
    });
    request.on('error', reject);
    request.end(body);
  });
}

/** The opening request of a socket, optionally claiming to come from a page at `origin`. Resolves with its status. */
export const handshake = (base, path, origin) =>
  raw(base, 'GET', path, { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'c3F1aXJyZWwtaG9hcmRlbQ==', ...(origin ? { Origin: origin } : {}) });

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
