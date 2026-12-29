/**
 * Static file server for local use: node tools/server.mjs [port]
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
};

/**
 * Serve the page and its source files to this computer only.
 * @param {number} port  0 for any free port
 * @returns {Promise<{ url: string, close: () => void }>}
 */
export async function serve(port) {
    const server = createServer(async (request, response) => {
        const { pathname } = new URL(request.url, 'http://localhost');
        const file = pathname === '/' ? 'index.html' : pathname.slice(1);
        const type = TYPES[path.extname(file)];
        const isPublic = /^(index\.html|style\.css|src\/[\w/-]+\.js)$/.test(file);
        try {
            if (!isPublic || !type) throw new Error('not a file of the page');
            const content = await readFile(path.join(ROOT, file));
            response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(content);
        } catch {
            response.writeHead(404).end('Not found');
        }
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
    });
    return { url: `http://localhost:${server.address().port}/`, close: () => server.close() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const { url } = await serve(Number(process.argv[2] ?? 8000));
    console.log(`Open ${url}`);
}
