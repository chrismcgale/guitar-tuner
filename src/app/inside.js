/**
 * The graphs under or beside the tuner: draws the intermediate results of the Worker on canvases. Each mark comes
 * from those numbers.
 */
import { cents } from '../pitch/common.js';
import { MAX_SHOWN_HZ } from './analysis.js';
import { TRACKER } from './tracker.js';

/** Okabe-Ito colours, one for each of the first six partials. */
const PARTIAL_COLOURS = ['#0072b2', '#d55e00', '#009e73', '#e69f00', '#cc79a7', '#56b4e9'];
const SPECTROGRAM = { columns: 240, rows: 256, floorDb: -90, topDb: -15 };
const DECAY_SECONDS = 6;
const SPECTRUM_FLOOR_DB = -100;

const $ = (id) => document.getElementById(id);

export function createInside() {
    /** The newest frame, and the newest frame with a clear pitch. */
    let latest = null;
    let note = null;
    /** @type {{ t: number, db: (number | null)[] }[]} */
    let decay = [];
    let elapsed = 0;
    let isDirty = false;
    /** True while the graphs show the built-in example and not the input. */
    let isExample = false;
    let drawMs = 0;

    const image = document.createElement('canvas');
    image.width = SPECTROGRAM.columns;
    image.height = SPECTROGRAM.rows;
    const imageContext = image.getContext('2d');

    function colours() {
        const style = getComputedStyle(document.documentElement);
        const get = (name) => style.getPropertyValue(name).trim();
        return { page: get('--page'), ink: get('--ink'), quiet: get('--quiet'), line: get('--line'), accent: get('--accent') };
    }

    /** Add one column to the right of the spectrogram, and move the older ones to the left. */
    function addColumn({ spectrum, binHz }) {
        const { columns, rows, floorDb, topDb } = SPECTROGRAM;
        const { accent } = colours();
        imageContext.globalCompositeOperation = 'copy';
        imageContext.drawImage(image, -1, 0);
        imageContext.globalCompositeOperation = 'source-over';
        imageContext.clearRect(columns - 1, 0, 1, rows);
        imageContext.fillStyle = accent;
        const rowHz = MAX_SHOWN_HZ / rows;
        for (let row = 0; row < rows; row++) {
            const low = (rows - 1 - row) * rowHz;
            let most = -Infinity;
            for (let k = Math.floor(low / binHz); k <= (low + rowHz) / binHz && k < spectrum.length; k++) {
                most = Math.max(most, spectrum[k]);
            }
            imageContext.globalAlpha = Math.min(1, Math.max(0, (most - floorDb) / (topDb - floorDb)));
            imageContext.fillRect(columns - 1, row, 1, 1);
        }
        imageContext.globalAlpha = 1;
    }

    /** @param {{ clarity: number, levelDb: number, inside: ReturnType<import('./analysis.js').inspectFrame> }} frame */
    function push({ clarity, levelDb, inside }, example = false) {
        isExample = example;
        // Half of each frame is new.
        const step = inside.wave.length / 2 / inside.sampleRate;
        elapsed += step;
        latest = inside;
        const isClear = clarity >= TRACKER.minClarity && levelDb >= TRACKER.minLevelDb && inside.partials.length > 0;
        if (isClear) note = { ...inside, clarity };
        const levels = PARTIAL_COLOURS.map((_, i) => (isClear ? (inside.partials.find((p) => p.h === i + 1)?.db ?? null) : null));
        decay.push({ t: elapsed, db: levels });
        while (decay.length > 0 && decay[0].t < elapsed - DECAY_SECONDS) decay.shift();
        addColumn(inside);
        isDirty = true;
    }

    function clear() {
        latest = note = null;
        isExample = false;
        decay = [];
        imageContext.clearRect(0, 0, image.width, image.height);
        isDirty = true;
    }

    /**
     * Axes in the style of a lab plot. It returns the maps from data to pixels.
     * @param {HTMLCanvasElement} canvas
     */
    function plot(canvas, { x, y, xTicks, yTicks, xLabel, yLabel }, colour) {
        const ratio = window.devicePixelRatio || 1;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
        }
        const g = canvas.getContext('2d');
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
        g.clearRect(0, 0, width, height);
        const box = { left: 40, right: width - 16, top: 22, bottom: height - 30 };
        const toX = (v) => box.left + ((v - x[0]) / (x[1] - x[0])) * (box.right - box.left);
        const toY = (v) => box.bottom - ((v - y[0]) / (y[1] - y[0])) * (box.bottom - box.top);
        g.strokeStyle = colour.ink;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(box.left, box.top);
        g.lineTo(box.left, box.bottom);
        g.lineTo(box.right, box.bottom);
        for (const v of xTicks) {
            g.moveTo(toX(v), box.bottom);
            g.lineTo(toX(v), box.bottom - 4);
        }
        for (const v of yTicks) {
            g.moveTo(box.left, toY(v));
            g.lineTo(box.left + 4, toY(v));
        }
        g.stroke();
        g.fillStyle = colour.quiet;
        g.font = `12px ${getComputedStyle(document.body).fontFamily}`;
        g.textAlign = 'center';
        for (const v of xTicks) g.fillText(String(v).replace('-', '−'), toX(v), box.bottom + 14);
        g.textAlign = 'right';
        g.fillText(xLabel, box.right, box.bottom + 28);
        for (const v of yTicks) g.fillText(String(v).replace('-', '−'), box.left - 5, toY(v) + 4);
        g.textAlign = 'left';
        g.fillText(yLabel, 4, 11);
        if (isExample) {
            g.font = `italic ${g.font}`;
            g.fillText('example', 4, height - 2);
        }
        return { g, box, toX, toY };
    }

    /** Draw a sampled curve inside the axes. */
    function trace({ g, box, toX, toY }, values, xOf, colour, width = 1.25) {
        g.save();
        g.beginPath();
        g.rect(box.left, box.top, box.right - box.left, box.bottom - box.top);
        g.clip();
        g.strokeStyle = colour;
        g.lineWidth = width;
        g.beginPath();
        let isPenDown = false;
        for (let i = 0; i < values.length; i++) {
            if (values[i] === null) {
                isPenDown = false;
                continue;
            }
            g[isPenDown ? 'lineTo' : 'moveTo'](toX(xOf(i)), toY(values[i]));
            isPenDown = true;
        }
        g.stroke();
        g.restore();
    }

    function dot(g, x, y, colour, radius = 3.5) {
        g.fillStyle = colour;
        g.beginPath();
        g.arc(x, y, radius, 0, 2 * Math.PI);
        g.fill();
    }

    function drawWave(colour) {
        const wave = latest?.wave;
        const ms = wave ? (1000 * wave.length) / latest.sampleRate : 85;
        const peak = wave ? wave.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-4) : 1;
        const top = Number(peak.toPrecision(1)) >= peak ? Number(peak.toPrecision(1)) : Number((1.2 * peak).toPrecision(1));
        const p = plot($('wave'), { x: [0, ms], y: [-top, top], xTicks: [0, 20, 40, 60, 80], yTicks: [-top, 0, top], xLabel: 'time [ms]', yLabel: 'level, 1 is full scale' }, colour);
        if (wave) trace(p, wave, (i) => (1000 * i) / latest.sampleRate, colour.ink, 1);
    }

    /** A number at the top of a graph, left of its help button. It is also the label for screen readers. */
    function value({ g, box }, canvas, name, text, colour) {
        g.fillStyle = colour.ink;
        g.textAlign = 'right';
        g.fillText(text, box.right - 30, 11);
        const label = text ? `${name}: ${text}` : name;
        if (canvas.getAttribute('aria-label') !== label) canvas.setAttribute('aria-label', label);
    }

    function drawPeriod(colour) {
        const nsdf = note?.nsdf;
        const lagMs = (i) => (1000 * i) / note.sampleRate;
        const maxMs = note ? Math.min(Math.ceil(lagMs(nsdf.length - 1)), Math.ceil((2600 / note.mpmHz) * 1)) : 15;
        const step = maxMs > 10 ? 5 : 2;
        const p = plot($('period'), { x: [0, maxMs], y: [-1, 1], xTicks: Array.from({ length: Math.floor(maxMs / step) + 1 }, (_, i) => i * step), yTicks: [-1, 0, 1], xLabel: 'shift [ms]', yLabel: 'likeness' }, colour);
        value(p, $('period'), 'Period', note ? `${(1000 / note.mpmHz).toFixed(2)} ms = ${note.mpmHz.toFixed(2)} Hz` : '', colour);
        if (!note) return;
        trace(p, nsdf, lagMs, colour.ink);
        const lag = note.sampleRate / note.mpmHz;
        const x = p.toX(lagMs(lag));
        p.g.strokeStyle = colour.accent;
        p.g.setLineDash([4, 3]);
        p.g.beginPath();
        p.g.moveTo(x, p.box.top);
        p.g.lineTo(x, p.box.bottom);
        p.g.stroke();
        p.g.setLineDash([]);
        dot(p.g, x, p.toY(nsdf[Math.round(lag)]), colour.accent);
    }

    /** The frequency range that holds the first partials of the note. */
    const spectrumTop = () => Math.min(MAX_SHOWN_HZ, Math.max(1000, Math.ceil((14 * (note?.mpmHz ?? 110)) / 500) * 500));

    function drawSpectrum(colour) {
        const top = spectrumTop();
        const step = top > 2000 ? 1000 : 500;
        const p = plot($('spectrum'), { x: [0, top], y: [SPECTRUM_FLOOR_DB, 0], xTicks: Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step), yTicks: [-100, -50, 0], xLabel: 'frequency [Hz]', yLabel: 'level [dB]' }, colour);
        const shown = note ?? latest;
        if (!shown) return;
        if (note) {
            // Where the partials would be if they were exact multiples of partial 1.
            p.g.strokeStyle = colour.line;
            p.g.beginPath();
            for (let h = 1; h * note.fit.hz < top; h++) {
                p.g.moveTo(p.toX(h * note.fit.hz), p.box.top);
                p.g.lineTo(p.toX(h * note.fit.hz), p.box.bottom);
            }
            p.g.stroke();
        }
        trace(p, shown.spectrum, (i) => i * shown.binHz, colour.ink, 1);
        for (const { h, hz, db } of note?.partials ?? []) {
            // A peak below the floor of the graph has no place inside the axes.
            if (hz < top && db > SPECTRUM_FLOOR_DB) dot(p.g, p.toX(hz), p.toY(db), PARTIAL_COLOURS[h - 1] ?? colour.ink);
        }
    }

    function drawStiffness(colour) {
        const offset = (h, hz) => cents(hz, h * note.fit.hz);
        const curve = (h) => 600 * Math.log2((1 + note.fit.b * h * h) / (1 + note.fit.b));
        const hMax = Math.max(12, ...(note?.partials.map((p) => p.h) ?? []));
        const most = note ? Math.max(curve(hMax), ...note.partials.map((p) => Math.abs(offset(p.h, p.hz)))) : 10;
        const top = [5, 10, 20, 50, 100].find((v) => v >= most) ?? 100;
        const p = plot($('stiff'), { x: [0, hMax + 1], y: [-top, top], xTicks: Array.from({ length: hMax }, (_, i) => i + 1).filter((h) => h === 1 || h % 4 === 0), yTicks: [-top, 0, top], xLabel: 'partial number h', yLabel: 'above h × partial 1 [cents]' }, colour);
        value(p, $('stiff'), 'Stiffness', note ? `${note.fit.hz.toFixed(2)} Hz, B ${(1e4 * note.fit.b).toFixed(2)}×10⁻⁴` : '', colour);
        if (!note) return;
        trace(p, [0, 0], (i) => i * (hMax + 1), colour.line);
        trace(p, Array.from({ length: 4 * hMax + 1 }, (_, i) => curve(i / 4)), (i) => i / 4, colour.accent, 1.5);
        for (const { h, hz } of note.partials) {
            const value = Math.max(-top, Math.min(top, offset(h, hz)));
            dot(p.g, p.toX(h), p.toY(value), PARTIAL_COLOURS[h - 1] ?? colour.ink);
        }
    }

    function drawRidges(colour) {
        const step = SPECTROGRAM.columns * (latest ? latest.wave.length / 2 / latest.sampleRate : 0.0427);
        const p = plot($('ridges'), { x: [-step, 0], y: [0, MAX_SHOWN_HZ], xTicks: [-8, -6, -4, -2, 0], yTicks: [0, 1000, 2000, 3000, 4000], xLabel: 'time before now [s]', yLabel: 'frequency [Hz]' }, colour);
        p.g.drawImage(image, p.box.left + 1, p.box.top, p.box.right - p.box.left - 1, p.box.bottom - p.box.top - 1);
    }

    function drawDecay(colour) {
        const p = plot($('decay'), { x: [-DECAY_SECONDS, 0], y: [SPECTRUM_FLOOR_DB, 0], xTicks: [-6, -4, -2, 0], yTicks: [-100, -50, 0], xLabel: 'time before now [s]', yLabel: 'level [dB]' }, colour);
        PARTIAL_COLOURS.forEach((partial, h) => {
            trace(p, decay.map((d) => d.db[h]), (i) => decay[i].t - elapsed, partial, 1.5);
            // The key: the number of each partial in its colour, above the axes.
            p.g.fillStyle = partial;
            p.g.textAlign = 'center';
            p.g.fillText(String(h + 1), p.box.right - 110 + 15 * h, 11);
        });
    }

    function draw() {
        const started = performance.now();
        const colour = colours();
        $('inside').dataset.example = String(isExample);
        for (const part of [drawWave, drawPeriod, drawSpectrum, drawStiffness, drawRidges, drawDecay]) part(colour);
        drawMs = performance.now() - started;
    }

    /** Draw at most one time for each screen refresh, and only when something changed. */
    function loop() {
        if (isDirty) {
            isDirty = false;
            draw();
            $('inside').dataset.drawMs = drawMs.toFixed(1);
        }
        requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);

    return {
        push,
        clear,
        redraw: () => {
            isDirty = true;
        },
    };
}
