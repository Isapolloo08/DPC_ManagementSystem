import assert from 'node:assert/strict';
import { request } from 'node:http';
import { hostname } from 'node:os';
import { createServer as createTcpServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createServer } from 'vite';

test('LAN device names can serve the app while unrelated hosts stay blocked', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const availablePort = await new Promise((resolve, reject) => {
    const probe = createTcpServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
  const server = await createServer({ root, configFile: `${root}/vite.config.ts`, optimizeDeps: { noDiscovery: true, include: [] }, server: { host: '127.0.0.1', port: availablePort, strictPort: true, open: false, watch: null }, logLevel: 'silent' });
  try {
    await server.listen();
    const port = server.httpServer.address().port;
    const get = host => new Promise((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, path: '/', agent: false, headers: { Host: `${host}:${port}`, Accept: 'text/html' } }, response => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { body += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      });
      req.on('error', reject); req.end();
    });
    for (const host of new Set(['leaveserver', 'leaveserver.local', hostname().toLowerCase(), `${hostname().toLowerCase()}.local`, 'localhost', '192.168.1.20'])) {
      const response = await get(host);
      assert.equal(response.status, 200, `${host} should serve the app; got ${response.status}: ${response.body.slice(0, 180)}`);
      assert.match(response.body, /<html/i);
    }
    assert.equal((await get('untrusted.example')).status, 403);
    assert.equal((await get('leaveserver.untrusted.example')).status, 403);
  } finally {
    await server.close();
  }
});
