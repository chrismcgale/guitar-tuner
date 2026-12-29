/**
 * The animations and the screenshots of the README: node figures/capture.mjs
 *
 * This needs Chrome or Chromium, and ffmpeg for the GIF files. The app animation is the real page
 * in real time, with a synthetic string as its microphone.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { uniformSource } from '../bench/random.js';
import { pluckedString, render } from '../bench/strings.js';
import { openChrome, sleep, waitFor } from '../tools/chrome.js';
import { serve } from '../tools/server.mjs';
import { writeWav } from '../tools/wav.js';
import { stiffnessFigure, stiffnessFrame } from './stiffness.js';

const OUT = fileURLToPath(new URL('../docs/img/', import.meta.url));
const RATE = 48000;
const E2_HZ = 82.4069;
const FPS = 12.5;
const folder = mkdtempSync(path.join(os.tmpdir(), 'tuner-figures-'));

/** One palette for all frames, so the colours do not flicker. */
function writeGif(pattern, target) {
    const filter = 'split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none';
    const { status, stderr } = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', pattern, '-vf', filter, target]);
    if (status !== 0) throw new Error(`ffmpeg: ${stderr}`);
}

const frameFile = (name, i) => path.join(folder, `${name}-${String(i).padStart(4, '0')}.png`);

async function screenshot(page) {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    return Buffer.from(data, 'base64');
}

async function setSize(page, width, height, scale) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
}

/**
 * The E2 string, plucked each 2 s. The player turns the peg from -40 cents to the pitch.
 * Silence at the start and at the end makes a clean loop.
 */
function tunedUpString() {
    const errorAt = (t) => (t < 1.4 ? -40 : t < 5.6 ? -40 * (1 - (t - 1.4) / 4.2) ** 1.5 : 0);
    const x = new Float64Array(9.5 * RATE);
    const start = 0.8;
    for (let pluck = 0; pluck < 4; pluck++) {
        const from = start + 1.9 * pluck;
        // The integral of the frequency ratio is the time that the phase must use.
        let warped = 0;
        const times = Float64Array.from({ length: 1.9 * RATE + 1 }, (_, n) => {
            const now = warped;
            warped += 2 ** (errorAt(from - start + n / RATE) / 1200) / RATE;
            return now;
        });
        const modes = pluckedString({ hz: E2_HZ, b: 1e-4, decay: 1.2 }, uniformSource(pluck));
        const note = render(modes, 1.9 * RATE, RATE, (t) => times[Math.round(t * RATE)]);
        note.forEach((v, n) => {
            const release = Math.min(1, (note.length - n) / (0.02 * RATE));
            x[Math.round(from * RATE) + n] += 0.2 * release * v;
        });
    }
    return x;
}

async function openTuner(url, samples, theme, width, height, scale) {
    const wav = path.join(folder, 'input.wav');
    writeFileSync(wav, writeWav(samples, RATE));
    const page = await openChrome(wav);
    await page.send('Page.enable');
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    await setSize(page, width, height, scale);
    await page.send('Emulation.setScrollbarsHidden', { hidden: true });
    await page.send('Page.navigate', { url });
    await waitFor(() => page.evaluate(`document.querySelectorAll('#strings button').length === 6`), 10000, 'the page');
    await page.evaluate(`document.getElementById('start').click()`);
    await waitFor(() => page.evaluate(`document.getElementById('start').textContent.startsWith('Stop')`), 10000, 'the microphone');
    return page;
}

async function captureTuning(url) {
    const page = await openTuner(url, tunedUpString(), 'light', 390, 760, 1);
    try {
        const shots = [];
        const start = performance.now();
        while (performance.now() - start < 9000) {
            const time = (performance.now() - start) / 1000;
            shots.push({ time, png: await screenshot(page) });
            await sleep(20);
        }
        // The GIF has a constant rate. Each of its frames is the last screenshot before that time.
        for (let i = 0; i < 9 * FPS; i++) {
            writeFileSync(frameFile('app', i), (shots.findLast((s) => s.time <= i / FPS) ?? shots[0]).png);
        }
        console.log(`tuning.gif: ${(shots.length / 9).toFixed(0)} screenshots in each second`);
    } finally {
        await page.close();
    }
    writeGif(path.join(folder, 'app-%04d.png'), path.join(OUT, 'tuning.gif'));
}

/** A phone in portrait with the dark theme, and a laptop with the light theme. */
async function captureScreens(url) {
    const steady = (hz) => render(pluckedString({ hz, b: 1e-4, decay: 0.3 }, uniformSource(2)), 6 * RATE, RATE).map((v) => 0.2 * v);
    for (const [name, theme, hz, width, height, scale] of [
        ['phone', 'dark', 110 * 2 ** (-14.2 / 1200), 390, 844, 2],
        ['laptop', 'light', 146.8324 * 2 ** (0.6 / 1200), 1440, 900, 1],
    ]) {
        const page = await openTuner(url, steady(hz), theme, width, height, scale);
        try {
            await waitFor(() => page.evaluate(`document.body.dataset.state !== 'none'`), 5000, 'a pitch');
            await sleep(600);
            const [wide, tall] = await page.evaluate(
                '[document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]',
            );
            if (wide > 0 || tall > 0) throw new Error(`${name}: the page is ${wide} by ${tall} pixels too large`);
            writeFileSync(path.join(OUT, `app-${name}.png`), await screenshot(page));
        } finally {
            await page.close();
        }
    }
}

/** The "Look inside" view with the built-in synthetic string, after two plucks. The whole page. */
async function captureInside(url) {
    for (const [name, theme, width, height, scale] of [
        ['inside-phone', 'dark', 390, 844, 1.5],
        ['inside-laptop', 'light', 1440, 900, 1],
    ]) {
        const wav = path.join(folder, 'silence.wav');
        writeFileSync(wav, writeWav(new Float64Array(RATE), RATE));
        const page = await openChrome(wav);
        try {
            await page.send('Page.enable');
            await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
            await setSize(page, width, height, scale);
            await page.send('Page.navigate', { url: `${url}#inside` });
            await waitFor(() => page.evaluate(`document.querySelectorAll('#strings button').length === 6`), 10000, 'the page');
            await page.evaluate(`document.getElementById('synth').click()`);
            await sleep(7200);
            const wide = await page.evaluate('document.documentElement.scrollWidth - innerWidth');
            if (wide > 0) throw new Error(`${name}: the page is ${wide} pixels too wide`);
            console.log(`${name}: one draw of the graphs takes ${await page.evaluate(`document.getElementById('inside').dataset.drawMs`)} ms`);
            const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
            writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
        } finally {
            await page.close();
        }
    }
}

async function captureStiffness() {
    const example = JSON.parse(readFileSync(new URL('../recordings/results/example.json', import.meta.url), 'utf8'));
    writeFileSync(path.join(OUT, 'stiffness.svg'), stiffnessFigure(example));
    const wav = path.join(folder, 'silence.wav');
    writeFileSync(wav, writeWav(new Float64Array(RATE), RATE));
    const page = await openChrome(wav);
    try {
        await setSize(page, 640, 400, 1.25);
        const count = 7 * FPS;
        for (let i = 0; i < count; i++) {
            // B goes up and down one time, and stays at each end for a moment.
            const phase = Math.min(1, Math.max(0, 0.5 - 0.58 * Math.cos((2 * Math.PI * i) / count)));
            const svg = Buffer.from(stiffnessFrame(5e-4 * phase)).toString('base64');
            await page.send('Page.navigate', { url: `data:image/svg+xml;base64,${svg}` });
            await waitFor(() => page.evaluate(`document.readyState === 'complete'`), 5000, 'a frame');
            writeFileSync(frameFile('stiff', i), await screenshot(page));
        }
    } finally {
        await page.close();
    }
    writeGif(path.join(folder, 'stiff-%04d.png'), path.join(OUT, 'stiffness.gif'));
}

const server = await serve(0);
try {
    await captureTuning(server.url);
    await captureScreens(server.url);
    await captureInside(server.url);
    await captureStiffness();
} finally {
    server.close();
    rmSync(folder, { recursive: true, force: true });
}
