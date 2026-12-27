// node serve.mjs [port]  ->  opens the page at http://127.0.0.1:5312
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const TYPES = { html: 'text/html; charset=utf-8', mjs: 'text/javascript; charset=utf-8', webp: 'image/webp', png: 'image/png', mp3: 'audio/mpeg', mp4: 'video/mp4' };

const HERE = new URL('./', import.meta.url);

/** Serve pages, modules and pictures from this folder, after any other `folders` (file URLs ending in a slash). */
export function serve(port = 5312, folders = []) {
  return new Promise((ready, fail) => {
    const server = createServer(async (request, response) => {
      const path = new URL(request.url, 'http://localhost').pathname.slice(1) || 'index.html';
      const known = /^(?:pictures\/|samples\/|sounds\/)?[a-z0-9-]+\.(html|mjs|webp|png|mp3|mp4)$/.exec(path);
      let body = null;
      if (known) for (const folder of [...folders, HERE]) if ((body = await readFile(new URL(path, folder)).catch(() => null))) break;
      if (!body) return response.writeHead(404).end();
      response.writeHead(200, { 'content-type': TYPES[known[1]], 'cache-control': 'no-store' });
      response.end(body);
    });
    server.on('error', fail);
    server.listen(port, '127.0.0.1', () => ready(server));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await serve(Number(process.argv[2] ?? 5312));
  console.log(`http://127.0.0.1:${server.address().port}`);
}
