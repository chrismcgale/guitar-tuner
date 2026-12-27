/**
 * Download the recordings: node recordings/fetch.mjs <folder>
 * The total is approximately 570 MB. The recordings are not part of this repo.
 */
import { createWriteStream } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { RECORDINGS, TERMS_PAGE } from './files.js';

const folder = process.argv[2];
if (!folder) {
    console.error('Usage: node recordings/fetch.mjs <folder>');
    process.exit(2);
}
await mkdir(folder, { recursive: true });
console.log(`Terms of use: ${TERMS_PAGE}`);
for (const { file, url } of RECORDINGS) {
    const target = path.join(folder, file);
    if (await stat(target).catch(() => null)) {
        console.log(`${file}: present`);
        continue;
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: status ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(`${target}.part`));
    await rename(`${target}.part`, target);
    console.log(`${file}: ${((await stat(target)).size / 1e6).toFixed(1)} MB`);
}
