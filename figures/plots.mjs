/**
 * The plots of the README, from the committed results: node figures/plots.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MISMATCHES } from '../bench/cases.js';
import { axes, circle, COLOURS, document, legend, line, polyline, scale, tag, text } from './svg.js';

const OUT = new URL('../docs/img/', import.meta.url);
mkdirSync(OUT, { recursive: true });

function readCsv(file) {
    const [head, ...rows] = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').trim().split('\n');
    const names = head.split(',');
    return rows.map((row) => {
        const cells = row.split(',');
        return Object.fromEntries(names.map((name, i) => [name, cells[i]]));
    });
}

const save = (name, svg) => writeFileSync(new URL(name, OUT), svg);
const number = (v) => (v === '' ? null : Number(v));
const METHODS = ['fit', 'mpm', 'yin', 'fftPeak'];
const DECADES = [0.001, 0.01, 0.1, 1, 10];
const minor = [0.001, 0.01, 0.1, 1].flatMap((d) => [2, 3, 4, 5, 6, 7, 8, 9].map((m) => m * d));

const accuracy = readCsv('bench/results/accuracy.csv');
const select = (signal, window, string, method) =>
    accuracy.filter((r) => r.signal === signal && r.window_samples === String(window) && r.string === string && r.method === method);

/** RMS error against SNR, one panel for each window. */
function accuracyFigure() {
    const [width, height, w, h, top] = [780, 330, 205, 200, 66];
    const parts = legend(width, 18, [...METHODS, 'bound']);
    [[2048, 43], [4096, 85], [8192, 171]].forEach(([window, ms], i) => {
        const x = 64 + i * (w + 33);
        const sx = scale([0, 50], [x + 6, x + w]);
        const sy = scale([0.001, 40], [top + h, top], true);
        parts.push(...axes({
            x, y: top, width: w, height: h, sx, sy,
            xTicks: [0, 10, 20, 30, 40, 50], yTicks: DECADES, minorY: [...minor, 20, 30],
            xLabel: 'SNR [dB]', yLabel: i === 0 ? 'RMS error [cents]' : undefined,
            label: `(${'abc'[i]}) window of ${ms} ms`,
        }));
        for (const method of ['bound', ...METHODS.toReversed()]) {
            const points = select('stiff', window, 'all', method)
                .filter((r) => number(r.gross_rate) === null || Number(r.gross_rate) < 0.05)
                .map((r) => [sx(Number(r.snr_db)), sy(Number(r.rms_cents))]);
            parts.push(polyline(points, COLOURS[method], method === 'bound' ? { 'stroke-dasharray': '6 4' } : {}));
            if (method !== 'bound') parts.push(...points.map(([a, b]) => circle(a, b, 2.4, COLOURS[method])));
        }
    });
    save('accuracy.svg', document(width, height, 'RMS error against SNR for three windows', parts));
}

/** Rate of gross errors for all six strings. */
function grossFigure() {
    const [width, height, w, h, top] = [780, 300, 310, 170, 66];
    const parts = legend(width, 18, METHODS);
    [['stiff', '(a) full spectrum'], ['smallMic', '(b) small microphone, 250 Hz high-pass']].forEach(([signal, label], i) => {
        const x = 64 + i * (w + 60);
        const sx = scale([0, 50], [x + 8, x + w]);
        const sy = scale([0, 60], [top + h, top]);
        parts.push(...axes({
            x, y: top, width: w, height: h, sx, sy, label,
            xTicks: [0, 10, 20, 30, 40, 50], yTicks: [0, 20, 40, 60],
            xLabel: 'SNR [dB]', yLabel: i === 0 ? 'gross errors [%]' : undefined,
        }));
        for (const method of METHODS.toReversed()) {
            const points = select(signal, 4096, 'all', method).map((r) => [sx(Number(r.snr_db)), sy(100 * Number(r.gross_rate))]);
            // The fit starts from MPM and shares its gross errors, so its line has gaps over MPM.
            parts.push(polyline(points, COLOURS[method], { 'stroke-width': 1.8, 'stroke-dasharray': method === 'fit' ? '7 7' : undefined }));
            parts.push(...points.map(([a, b]) => circle(a, b, method === 'fit' ? 2 : 3, COLOURS[method])));
        }
    });
    save('gross-errors.svg', document(width, height, 'Gross error rate against SNR, for all strings', parts));
}

/** The signals that break the model: RMS error and gross errors, MPM against the fit. */
function mismatchFigure() {
    const rows = readCsv('bench/results/mismatch.csv').filter((r) => r.string === 'all');
    const keys = Object.keys(MISMATCHES);
    const [width, height, x, w, top, step] = [780, 372, 226, 330, 52, 28];
    const bottom = top + keys.length * step;
    const sx = scale([0.1, 30], [x, x + w], true);
    const gx = 600;
    const sg = scale([0, 50], [gx, gx + 150]);
    const parts = legend(width, 14, METHODS);
    for (const [from, to] of [[x, x + w], [gx, gx + 150]]) parts.push(line(from, bottom, to, bottom));
    for (const v of [0.1, 0.3, 1, 3, 10, 30]) {
        parts.push(line(sx(v), bottom, sx(v), bottom - 5), text(sx(v), bottom + 17, v, { 'text-anchor': 'middle', 'font-size': 13 }));
    }
    for (const v of [0, 25, 50]) {
        parts.push(line(sg(v), bottom, sg(v), bottom - 5), text(sg(v), bottom + 17, v, { 'text-anchor': 'middle', 'font-size': 13 }));
    }
    parts.push(text(x + w / 2, bottom + 38, 'RMS error [cents]', { 'text-anchor': 'middle' }));
    parts.push(text(gx + 75, bottom + 38, 'gross errors [%]', { 'text-anchor': 'middle' }));
    parts.push(text(x, top - 8, '(a)'), text(gx, top - 8, '(b)'));
    keys.forEach((key, i) => {
        const y = top + (i + 0.5) * step;
        parts.push(text(x - 14, y + 4.5, MISMATCHES[key].label.replace('-10', '−10'), { 'text-anchor': 'end' }));
        for (const method of METHODS.toReversed()) {
            const row = rows.find((r) => r.signal === key && r.method === method);
            const dy = { fit: 0, mpm: 0, yin: 5, fftPeak: -5 }[method];
            const size = ['fit', 'mpm'].includes(method) ? 4.5 : 2.6;
            parts.push(circle(sx(Number(row.rms_cents)), y + dy, size, COLOURS[method]));
            parts.push(circle(sg(100 * Number(row.gross_rate)), y + dy, size, COLOURS[method]));
        }
    });
    save('mismatch.svg', document(width, height, 'Errors for signals that do not follow the string model', parts));
}

/** Step curve of the fraction of notes with a value of at most v. Gross errors stay above the axis. */
function cumulative(values, sx, sy, limit) {
    const sorted = values.toSorted((a, b) => a - b);
    const points = [[sx(0), sy(0)]];
    sorted.filter((v) => v <= limit).forEach((v) => {
        points.push([sx(v), points.at(-1)[1]]);
        points.push([sx(v), sy((sorted.indexOf(v) + 1) / sorted.length)]);
    });
    return [...points, [sx(limit), points.at(-1)[1]]];
}

function recordingsFigure() {
    const notes = readCsv('recordings/results/notes.csv').filter((n) => Math.abs(Number(n.microphones_cents)) <= 1);
    const value = (n, column) => (n[column] === '' ? Infinity : Number(n[column]));
    const [width, height, w, h, top] = [780, 320, 310, 190, 66];
    const parts = legend(width, 18, METHODS);
    const panels = [
        { label: '(a) difference from partial 1', limit: 12, ticks: [0, 2, 4, 6, 8, 10, 12], of: (n, m) => Math.abs(value(n, `${m}_clean_cents`)), xLabel: '|difference| [cents]' },
        { label: '(b) change when noise is added, 20 dB', limit: 3, ticks: [0, 1, 2, 3], of: (n, m) => {
            const change = Math.abs(value(n, `${m}_noisy_cents`) - value(n, `${m}_clean_cents`));
            // A gross error is not a usable result, although it can repeat.
            return Math.abs(value(n, `${m}_clean_cents`)) > 50 || Number.isNaN(change) ? Infinity : change;
        }, xLabel: '|change| [cents]' },
    ];
    panels.forEach(({ label, limit, ticks, of, xLabel }, i) => {
        const x = 64 + i * (w + 60);
        const sx = scale([0, limit], [x, x + w]);
        const sy = scale([0, 1], [top + h, top]);
        parts.push(...axes({
            x, y: top, width: w, height: h, sx, sy, label, xLabel,
            xTicks: ticks, yTicks: [0, 0.25, 0.5, 0.75, 1], yLabel: i === 0 ? 'fraction of notes' : undefined,
        }));
        for (const method of METHODS.toReversed()) {
            parts.push(polyline(cumulative(notes.map((n) => of(n, method)), sx, sy, limit), COLOURS[method]));
        }
    });
    save('recordings.svg', document(width, height, 'Cumulative differences for the recorded notes', parts));
}

/** Block diagram of the page. */
function chainFigure() {
    const boxes = [
        ['Microphone', 'voice', 'processing off'],
        ['AudioWorklet', 'collects', '1024 samples'],
        ['High-pass', '40 Hz,', '4th order'],
        ['MPM', 'period of an', '85 ms frame'],
        ['Partial peaks', 'up to 20,', 'Hann window'],
        ['Line fit', '(_f_ₕ/_h_)² against _h_²', 'gives _f_₀ and _B_'],
        ['Display', 'median of', '5 frames'],
    ];
    const [width, height, w, h, gap, y] = [900, 150, 104, 66, 25, 40];
    const at = (i) => 11 + i * (w + gap);
    const parts = [
        tag('defs', {}, tag('marker', { id: 'arrow', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' }, tag('path', { d: 'M0 0.8 L8 4 L0 7.2 z' }))),
        tag('rect', { x: at(2) - 9, y: y - 28, width: 4 * w + 3 * gap + 18, height: h + 62, rx: 6, fill: '#f2f2f2', stroke: '#7f7f7f', 'stroke-width': 0.9, 'stroke-dasharray': '5 4' }),
        text(at(2), y - 11, 'Worker', { 'font-size': 13 }),
        text(at(1) + w / 2, y - 11, 'audio thread', { 'font-size': 13, 'text-anchor': 'middle' }),
        text(at(6) + w / 2, y - 11, 'page', { 'font-size': 13, 'text-anchor': 'middle' }),
    ];
    boxes.forEach((rows, i) => {
        parts.push(tag('rect', { x: at(i), y, width: w, height: h, rx: 4, fill: 'white', stroke: 'black', 'stroke-width': 0.9 }));
        rows.forEach((row, k) => parts.push(text(at(i) + w / 2, y + 20 + 17 * k, row, { 'text-anchor': 'middle', 'font-size': k ? 12 : 14 })));
        if (i > 0) parts.push(line(at(i) - gap + 1, y + h / 2, at(i) - 1, y + h / 2, { 'marker-end': 'url(#arrow)' }));
    });
    const under = y + h + 14;
    parts.push(polyline([[at(3) + w / 2, y + h], [at(3) + w / 2, under], [at(6) + w / 2, under], [at(6) + w / 2, y + h + 1]], 'black', { 'stroke-width': 0.9, 'stroke-dasharray': '5 4', 'marker-end': 'url(#arrow)' }));
    parts.push(text((at(3) + at(6) + w) / 2, under + 14, 'if there is no plausible fit', { 'text-anchor': 'middle', 'font-size': 12 }));
    save('signal-chain.svg', document(width, height, 'Signal chain of the tuner', parts));
}

accuracyFigure();
grossFigure();
mismatchFigure();
recordingsFigure();
chainFigure();
