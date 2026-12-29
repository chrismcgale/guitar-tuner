/**
 * The real page in headless Chrome, with a WAV file as the microphone. The input is synthetic.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { normalSource, uniformSource } from '../bench/random.js';
import { OPEN_STRINGS, pluckedString, render } from '../bench/strings.js';
import { median } from '../src/app/tracker.js';
import { openChrome, sleep, waitFor } from '../tools/chrome.js';
import { serve } from '../tools/server.mjs';
import { writeWav } from '../tools/wav.js';

/** A different known tuning error for each string, in cents. */
const OFFSETS = [7, -12, 0, 3.3, -25, 18];

let folder;
let server;
before(async () => {
    folder = await mkdtemp(path.join(os.tmpdir(), 'tuner-e2e-'));
    server = await serve(0);
});
after(async () => {
    server.close();
    await rm(folder, { recursive: true, force: true });
});

/** Four seconds of a stiff string. Chrome repeats the file, so there is a new pluck each time. */
function stringSignal(hz, sampleRate) {
    const modes = pluckedString({ hz, b: 1e-4, decay: 0.7 }, uniformSource(Math.round(hz)));
    const x = render(modes, 4 * sampleRate, sampleRate);
    const peak = x.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    return x.map((v) => (0.3 * v) / peak);
}

/**
 * Open the page, start the microphone, and give the page to the check.
 * @param {string} name
 * @param {Float64Array} samples
 * @param {number} sampleRate
 * @param {(page: Awaited<ReturnType<typeof openChrome>>) => Promise<void>} check
 */
async function withTuner(name, samples, sampleRate, check) {
    const file = path.join(folder, `${name}.wav`);
    await writeFile(file, writeWav(samples, sampleRate));
    const page = await openChrome(file);
    const problems = [];
    const requests = [];
    try {
        page.on('Runtime.exceptionThrown', ({ exceptionDetails }) => problems.push(exceptionDetails.text));
        page.on('Log.entryAdded', ({ entry }) => problems.push(`${entry.level}: ${entry.text}`));
        page.on('Network.requestWillBeSent', ({ request }) => requests.push(request.url));
        for (const domain of ['Runtime', 'Log', 'Network', 'Page']) await page.send(`${domain}.enable`);
        await page.send('Page.addScriptToEvaluateOnNewDocument', {
            source: `const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
                const Node = AudioWorkletNode;
                window.AudioWorkletNode = class extends Node {
                    constructor(context, ...rest) {
                        super(context, ...rest);
                        window.audio = { context, node: this };
                    }
                };
                navigator.mediaDevices.getUserMedia = async (constraints) => {
                    const stream = await open(constraints);
                    window.audioTrack = stream.getAudioTracks()[0];
                    window.trackSettings = window.audioTrack.getSettings();
                    return stream;
                };`,
        });
        await page.send('Page.navigate', { url: server.url });
        await waitFor(() => page.evaluate(`document.querySelectorAll('#strings button').length === 6`), 10000, 'the page');
        await sleep(500);
        const loaded = requests.length;
        assert.ok(requests.every((url) => url.startsWith(server.url) || url.startsWith('data:')), requests.join());

        await page.evaluate(`document.getElementById('start').click()`);
        await waitFor(
            () => page.evaluate(`document.getElementById('start').textContent.startsWith('Stop')`),
            10000,
            'the microphone',
        );
        await check(page);
        const later = requests.slice(loaded).filter((url) => !url.startsWith('blob:'));
        assert.deepEqual(later, [], 'the page made a request after it loaded');
        assert.deepEqual(problems, []);
    } finally {
        await page.close();
    }
}

const readDisplay = (page) =>
    page.evaluate(`({
        note: document.getElementById('note').textContent,
        cents: Number(document.getElementById('cents').textContent.replace('−', '-').split(' ')[0]),
        advice: document.getElementById('advice').textContent,
        state: document.body.dataset.state,
    })`);

async function readDisplays(page, count) {
    const displays = [];
    for (let i = 0; i < count; i++) {
        displays.push(await readDisplay(page));
        await sleep(50);
    }
    return displays;
}

OPEN_STRINGS.forEach(({ name, hz }, i) => {
    // The two sample rates make sure that the page does not assume one.
    const sampleRate = i % 2 ? 44100 : 48000;
    test(`${name} with an error of ${OFFSETS[i]} cents, WAV file at ${sampleRate} Hz`, async () => {
        const signal = stringSignal(hz * 2 ** (OFFSETS[i] / 1200), sampleRate);
        await withTuner(name, signal, sampleRate, async (page) => {
            await waitFor(async () => (await readDisplay(page)).state !== 'none', 5000, 'a pitch');
            const displays = await readDisplays(page, 60);
            const withPitch = displays.filter((d) => d.state !== 'none');
            assert.ok(withPitch.length >= 55, `a pitch in ${withPitch.length} of 60 readings`);
            assert.ok(withPitch.every((d) => d.note === name), withPitch.map((d) => d.note).join());
            const shown = median(withPitch.map((d) => d.cents));
            assert.ok(Math.abs(shown - OFFSETS[i]) <= 1, `the page shows ${shown} cents`);
            const advice = Math.abs(OFFSETS[i]) <= 5 ? /In tune/ : OFFSETS[i] < 0 ? /Tune up/ : /Tune down/;
            assert.match(withPitch.at(-1).advice, advice);
            console.log(`    ${name}: true ${OFFSETS[i]} cents, shown ${shown} cents`);
        });
    });
});

const isQuiet = (d) => d.state === 'none' && d.note === '–' && d.advice === 'No signal';

test('silence shows "No signal"', async () => {
    await withTuner('silence', new Float64Array(96000), 48000, async (page) => {
        await sleep(1000);
        assert.ok((await readDisplays(page, 20)).every(isQuiet));
    });
});

test('white noise shows "No signal", and the voice functions of the browser are off', async () => {
    const normal = normalSource(uniformSource(3));
    const noise = Float64Array.from({ length: 96000 }, () => 0.05 * normal());
    await withTuner('noise', noise, 48000, async (page) => {
        await sleep(1000);
        assert.ok((await readDisplays(page, 20)).every(isQuiet));
        const settings = await page.evaluate('window.trackSettings');
        assert.equal(settings.echoCancellation, false);
        assert.equal(settings.noiseSuppression, false);
        assert.equal(settings.autoGainControl, false);
    });
});

test('the display goes to "No signal" when the sound stops', async () => {
    const tone = stringSignal(110, 48000).slice(0, 96000);
    const signal = new Float64Array(4 * 48000);
    signal.set(tone);
    await withTuner('stop', signal, 48000, async (page) => {
        await waitFor(async () => (await readDisplay(page)).state !== 'none', 6000, 'a pitch');
        await waitFor(async () => isQuiet(await readDisplay(page)), 4000, 'no signal');
    });
});

/**
 * Each way for the audio to stop while the page shows "In tune". The display must clear.
 */
for (const [name, interrupt, resume] of [
    ['the audio context is suspended', 'window.audio.context.suspend()', 'window.audio.context.resume()'],
    ['the device is muted', "window.audioTrack.dispatchEvent(new Event('mute'))", "window.audioTrack.dispatchEvent(new Event('unmute'))"],
    // No event at all: only the absence of frames shows it.
    ['the frames stop', 'window.saved = window.audio.node.port.onmessage; window.audio.node.port.onmessage = null', 'window.audio.node.port.onmessage = window.saved'],
]) {
    test(`"In tune" does not stay when ${name}`, async () => {
        await withTuner('interrupt', stringSignal(110, 48000), 48000, async (page) => {
            const isTuned = async () => (await readDisplay(page)).state === 'tuned';
            await waitFor(isTuned, 6000, 'in tune');
            await page.evaluate(`{ ${interrupt}; }`);
            await sleep(1000);
            const after = await readDisplays(page, 20);
            assert.ok(after.every((d) => d.state === 'none' && d.note === '–' && !/In tune/.test(d.advice)), JSON.stringify(after[0]));
            assert.equal(await page.evaluate(`document.getElementById('cents').textContent`), '');
            await page.evaluate(`{ ${resume}; }`);
            await waitFor(isTuned, 6000, 'in tune again');
        });
    });
}

test('automatic mode gives no instruction for a 1000 Hz tone', async () => {
    const tone = Float64Array.from({ length: 4 * 48000 }, (_, n) => 0.2 * Math.sin((2 * Math.PI * 1000 * n) / 48000));
    await withTuner('far', tone, 48000, async (page) => {
        await waitFor(async () => (await readDisplay(page)).advice === 'Not near a string', 5000, 'the message');
        const shown = await readDisplays(page, 20);
        assert.ok(shown.every((d) => d.note === '–' && d.state === 'none'), JSON.stringify(shown[0]));
    });
});

test('nothing overlaps and nothing is too wide at 360 pixels', async () => {
    await withTuner('narrow', stringSignal(110, 48000), 48000, async (page) => {
        await page.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
        await waitFor(async () => (await readDisplay(page)).state !== 'none', 6000, 'a pitch');
        for (const open of [false, true]) {
            const layout = await page.evaluate(`{
                document.querySelector('details').open = ${open};
                const boxes = ['h1', '#note', '.ruler', '#advice', '#cents', '#strings', '#auto', '.sources', 'details']
                    .map((s) => document.querySelector(s).getBoundingClientRect());
                ({
                    wide: document.documentElement.scrollWidth,
                    overlaps: boxes.filter((b, i) => i > 0 && b.top < boxes[i - 1].bottom - 0.5).length,
                })
            }`);
            assert.ok(layout.wide <= 360, `${layout.wide} pixels wide`);
            assert.equal(layout.overlaps, 0);
        }
    });
});

test('the graphs draw the test string without the microphone, also at 360 pixels, and their help opens', async () => {
    const file = path.join(folder, 'unused.wav');
    await writeFile(file, writeWav(new Float64Array(48000), 48000));
    const page = await openChrome(file);
    const problems = [];
    try {
        page.on('Runtime.exceptionThrown', ({ exceptionDetails }) => problems.push(exceptionDetails.text));
        for (const domain of ['Runtime', 'Page']) await page.send(`${domain}.enable`);
        await page.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
        await page.send('Page.navigate', { url: server.url });
        await waitFor(() => page.evaluate(`document.querySelectorAll('#strings button').length === 6`), 10000, 'the page');
        await page.evaluate(`document.getElementById('synth').click()`);
        const label = (id) => page.evaluate(`document.getElementById('${id}').getAttribute('aria-label')`);
        // The page plucks A2 at -12 cents.
        await waitFor(async () => /^Stiffness: 109\.2\d Hz, B 1\.0\d/.test(await label('stiff')), 6000, 'the fit');
        const inked = await page.evaluate(`[...document.querySelectorAll('canvas')].map((c) =>
            c.getContext('2d').getImageData(0, 0, c.width, c.height).data.filter((v, i) => i % 4 === 3 && v > 0).length)`);
        assert.equal(inked.length, 6);
        assert.ok(inked.every((count) => count > 500), inked.join());

        // Each help is one line inside the screen. A tap opens it, and a second tap closes it.
        const help = await page.evaluate(`[...document.querySelectorAll('.help')].map((button) => {
            const tip = button.nextElementSibling;
            const shown = () => getComputedStyle(tip).visibility === 'visible';
            const before = shown();
            button.click();
            const box = tip.getBoundingClientRect();
            const open = shown();
            button.click();
            button.blur();
            return { before, open, closed: !shown(), left: box.left, right: box.right, height: box.height };
        })`);
        assert.equal(help.length, 6);
        for (const tip of help) {
            assert.ok(!tip.before && tip.open && tip.closed, JSON.stringify(tip));
            assert.ok(tip.left >= 0 && tip.right <= 360 && tip.height < 32, JSON.stringify(tip));
        }
        assert.ok((await page.evaluate('document.documentElement.scrollWidth')) <= 360);
        assert.deepEqual(problems, []);
    } finally {
        await page.close();
    }
});

test('the graphs show an example on load, with no microphone and no sound, and keep live data after a stop', async () => {
    const file = path.join(folder, 'unused.wav');
    await writeFile(file, writeWav(new Float64Array(48000), 48000));
    const page = await openChrome(file);
    try {
        for (const domain of ['Runtime', 'Page']) await page.send(`${domain}.enable`);
        await page.send('Page.addScriptToEvaluateOnNewDocument', {
            source: `window.used = [];
                const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
                navigator.mediaDevices.getUserMedia = (c) => (window.used.push('microphone'), open(c));
                const Context = AudioContext;
                window.AudioContext = class extends Context {
                    constructor() {
                        super();
                        window.used.push('audio');
                    }
                };`,
        });
        await page.send('Page.navigate', { url: server.url });
        const state = () =>
            page.evaluate(`({
                example: document.getElementById('inside')?.dataset.example,
                fit: document.getElementById('stiff')?.getAttribute('aria-label'),
                advice: document.getElementById('advice')?.textContent,
                used: window.used.join(),
            })`);
        await waitFor(async () => /109\.2\d Hz/.test((await state()).fit), 8000, 'the example');
        assert.deepEqual({ ...(await state()), fit: '' }, { example: 'true', fit: '', advice: 'Not listening', used: '' });

        await page.evaluate(`document.getElementById('strings').children[2].click()`);
        await page.evaluate(`document.getElementById('synth').click()`);
        // D3 at -12 cents is 145.82 Hz.
        await waitFor(async () => /145\.\d\d Hz/.test((await state()).fit), 6000, 'the live data');
        assert.equal((await state()).example, 'false');
        await page.evaluate(`document.getElementById('start').click()`);
        await sleep(800);
        const after = await state();
        assert.equal(after.example, 'false');
        assert.match(after.fit, /145\.\d\d Hz/);
        assert.equal(after.advice, 'Not listening');
    } finally {
        await page.close();
    }
});

test('a laptop screen of 1440 by 900 pixels needs no scrolling', async () => {
    await withTuner('wide', stringSignal(110, 48000), 48000, async (page) => {
        await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        await sleep(300);
        const [wide, tall, tuner] = await page.evaluate(`[document.documentElement.scrollWidth, document.documentElement.scrollHeight,
            document.querySelector('.tuner').scrollHeight - document.querySelector('.tuner').clientHeight]`);
        assert.ok(wide <= 1440 && tall <= 900 && tuner <= 0, `${wide} by ${tall}, tuner ${tuner}`);
    });
});

test('the keyboard, the tuning and A4 change the target', async () => {
    await withTuner('controls', stringSignal(110, 48000), 48000, async (page) => {
        const press = async (key) => {
            await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key });
            await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key });
        };
        const text = (id) => page.evaluate(`document.getElementById('${id}').textContent`);
        const change = (id, value) =>
            page.evaluate(`{ const e = document.getElementById('${id}'); e.value = '${value}'; e.dispatchEvent(new Event('change')); }`);
        await press('1');
        assert.equal(await text('note'), 'E4');
        assert.equal(await text('target'), '329.63 Hz');
        await press('6');
        assert.equal(await text('note'), 'E2');
        await change('tuning', 'dropD');
        await press('6');
        assert.equal(await text('target'), '73.42 Hz');
        await press('0');
        await change('a4', '442');
        await sleep(300);
        assert.equal(await text('note'), 'A2');
        assert.equal(await text('target'), '110.50 Hz');
        // 1200 log2(440 / 442) = -7.85 cents.
        assert.ok(Math.abs((await readDisplay(page)).cents + 7.85) < 1);
        await change('a4', '9999');
        assert.equal(await page.evaluate(`document.getElementById('a4').value`), '442');
        await change('theme', 'dark');
        assert.equal(await page.evaluate(`document.documentElement.dataset.theme`), 'dark');
    });
});
