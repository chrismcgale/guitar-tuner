/**
 * A headless Chrome or Chromium with a WAV file as its microphone, through the DevTools protocol.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const NAMES = ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser'];

/** @returns {string} the path in the variable CHROME, or the first browser in PATH */
function findChrome() {
    if (process.env.CHROME) return process.env.CHROME;
    const folders = (process.env.PATH ?? '').split(path.delimiter);
    const found = NAMES.flatMap((name) => folders.map((folder) => path.join(folder, name))).find(existsSync);
    if (!found) throw new Error('No Chrome or Chromium found. Set the variable CHROME to its path.');
    return found;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {() => Promise<any>} attempt @param {number} timeoutMs @param {string} what */
export async function waitFor(attempt, timeoutMs, what) {
    const end = performance.now() + timeoutMs;
    for (;;) {
        const value = await attempt().catch(() => null);
        if (value) return value;
        if (performance.now() > end) throw new Error(`Time limit: ${what}`);
        await sleep(50);
    }
}

/**
 * @param {string} wavPath
 * @returns {Promise<{
 *     send: (method: string, params?: object) => Promise<any>,
 *     on: (method: string, handler: (params: any) => void) => void,
 *     evaluate: (expression: string) => Promise<any>,
 *     close: () => Promise<void>,
 * }>}
 */
export async function openChrome(wavPath) {
    const profile = await mkdtemp(path.join(os.tmpdir(), 'tuner-chrome-'));
    const browser = spawn(
        findChrome(),
        [
            '--headless=new',
            '--remote-debugging-port=0',
            `--user-data-dir=${profile}`,
            '--no-first-run',
            '--disable-background-networking',
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
            `--use-file-for-fake-audio-capture=${wavPath}`,
            'about:blank',
        ],
        { stdio: 'ignore' },
    );
    const exited = new Promise((resolve) => browser.once('exit', resolve));
    const close = async () => {
        browser.kill();
        await exited;
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    };
    try {
        const port = await waitFor(
            async () => (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0],
            20000,
            'the start of Chrome',
        );
        const page = await waitFor(
            async () => {
                const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
                return targets.find((t) => t.type === 'page');
            },
            10000,
            'the first page',
        );
        return { ...(await connect(page.webSocketDebuggerUrl)), close };
    } catch (error) {
        await close();
        throw error;
    }
}

/** @param {string} url */
async function connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
        socket.onopen = resolve;
        socket.onerror = () => reject(new Error('No connection to Chrome'));
    });
    let nextId = 1;
    const pending = new Map();
    const handlers = new Map();
    socket.onmessage = ({ data }) => {
        const { id, result, error, method, params } = JSON.parse(data);
        if (id === undefined) {
            handlers.get(method)?.(params);
            return;
        }
        const { resolve, reject } = pending.get(id);
        pending.delete(id);
        if (error) reject(new Error(error.message));
        else resolve(result);
    };
    const send = (method, params = {}) =>
        new Promise((resolve, reject) => {
            pending.set(nextId, { resolve, reject });
            socket.send(JSON.stringify({ id: nextId, method, params }));
            nextId += 1;
        });
    const evaluate = async (expression) => {
        const { result, exceptionDetails } = await send('Runtime.evaluate', {
            expression,
            awaitPromise: true,
            returnByValue: true,
            userGesture: true,
        });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
    };
    return { send, evaluate, on: (method, handler) => handlers.set(method, handler) };
}
