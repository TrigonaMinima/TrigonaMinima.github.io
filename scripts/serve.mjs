// Serve the built site like GitHub Pages does: gzip, and a 10-minute cache. 
// Usage: node scripts/serve.mjs [port]. Without a port, the system picks a free one.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { config } from './config.mjs';

const root = fileURLToPath(new URL(`../${config.siteDir}/`, import.meta.url));
/** @type {Record<string, string>} */
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.xml': 'application/xml',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.woff2': 'font/woff2',
};
const compressible = new Set(['.html', '.css', '.js', '.xml', '.svg']);

const server = createServer(async (request, response) => {
  try {
    let file = path.join(root, decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname));
    if (!file.startsWith(root)) throw new Error('outside the site');
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const extension = path.extname(file).toLowerCase();
    const body = await readFile(file);
    const zip = compressible.has(extension);
    response.writeHead(200, {
      'content-type': types[extension] ?? 'application/octet-stream',
      'cache-control': 'max-age=600',
      ...(zip && { 'content-encoding': 'gzip' }),
    });
    response.end(zip ? gzipSync(body) : body);
  } catch {
    response.writeHead(404).end('Not found');
  }
});
server.listen(Number(process.argv[2] ?? 0), '127.0.0.1', () => {
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  console.log(`http://127.0.0.1:${port}/`);
});
