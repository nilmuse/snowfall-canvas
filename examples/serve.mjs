import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/examples/demo.js', ['demo.js', 'text/javascript']],
  ['/dist/index.js', ['../dist/index.js', 'text/javascript']],
]);
createServer(async (request, response) => {
  const file = files.get(new URL(request.url, 'http://localhost').pathname);
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL(file[0], import.meta.url));
    response.writeHead(200, { 'Content-Type': file[1] }).end(body);
  } catch {
    response.writeHead(500).end('Run npm run build before opening the demo.');
  }
}).listen(4173, '127.0.0.1', () => console.log('Playground: http://127.0.0.1:4173'));
