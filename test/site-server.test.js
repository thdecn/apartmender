import test from 'node:test';
import { createConnection } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { serveSite } from '../e2e/site.js';

// A browser context can retain a partial request after its page has closed.
test('test server shutdown releases incomplete HTTP connections before browser-context disposal', async () => {
  const site = await serveSite(), endpoint = new URL(site.origin);
  const socket = createConnection({ host: endpoint.hostname, port: Number(endpoint.port) });
  await once(socket, 'connect');
  socket.write('GET / HTTP/1.1\r\nHost: localhost\r\n');
  await delay(50); // Allow the server to accept and parse the incomplete request.
  let timer;
  const closing = site.close();
  try {
    await Promise.race([closing, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('test server close stalled with incomplete HTTP headers')), 500);
    })]);
  } finally { clearTimeout(timer); socket.destroy(); await closing; }
});
