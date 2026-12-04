import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
const args = process.argv.slice(2), host = args[args.indexOf('--host') + 1] || '127.0.0.1';
const root = new URL('../.build/site/', import.meta.url).pathname;
const port = Number(process.env.EAR_SPIKE_PORT || 8780);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = resolve(root, '.' + path, path.endsWith('/') ? 'index.html' : '');
  if (!file.startsWith(resolve(root) + sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
  }
  catch { res.writeHead(404).end(); }
}).listen(port, host, () => console.log(`Playback spike: http://${host}:${port}/ear-training-spike/`));
