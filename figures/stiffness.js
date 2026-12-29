/**
 * The figure that shows why stiffness matters: how sharp each partial is, against its number.
 */
import { SAMPLE_RATE } from '../bench/cases.js';
import { normalSource, uniformSource } from '../bench/random.js';
import { addNoise, pluckedString, render } from '../bench/strings.js';
import { cents, mpm } from '../src/pitch/index.js';
import { findPartials, fitStiffString } from '../src/pitch/partials.js';
import { axes, circle, COLOURS, document, line, polyline, scale, text } from './svg.js';

const HZ = 110;

/** Measure one synthetic frame of the A2 string, 85 ms, 40 dB, with a bright tone. */
export function measureSynthetic(b) {
    const uniform = uniformSource(12);
    const clean = render(pluckedString({ hz: HZ, b, tilt: 1 }, uniform), 4096, SAMPLE_RATE);
    const frame = addNoise(clean, 40, normalSource(uniform));
    const seed = mpm(frame, SAMPLE_RATE);
    const partials = findPartials(frame, SAMPLE_RATE, seed.hz);
    return { partials, fit: fitStiffString(partials), mpmHz: seed.hz };
}

/**
 * One panel. Each point is the frequency of a partial, divided by its number, in cents from the
 * fitted partial 1. For exact harmonics all of the points are on the dashed line.
 */
export function stiffnessPanel({ x, y, width, height, partials, fit, mpmHz, label, yLabel, maxH, maxCents, minCents = -8, yTicks }) {
    const sx = scale([0, maxH + 0.6], [x, x + width]);
    const sy = scale([minCents, maxCents], [y + height, y]);
    const sharpness = (h) => cents(fit.f0 * Math.sqrt(1 + fit.b * h * h), fit.hz);
    const curve = Array.from({ length: 10 * maxH - 9 }, (_, i) => 1 + i / 10);
    const parts = axes({
        x, y, width, height, sx, sy, label, yLabel, yTicks,
        xTicks: Array.from({ length: Math.floor(maxH / 2) }, (_, i) => 2 * i + 2),
        xLabel: 'partial number _h_',
        yFormat: (v) => String(v).replace('-', '−'),
    });
    parts.push(line(x, sy(0), x + width, sy(0), { 'stroke-dasharray': '6 4' }));
    if (mpmHz) {
        const bias = sy(cents(mpmHz, fit.hz));
        parts.push(line(x, bias, x + width, bias, { stroke: COLOURS.mpm, 'stroke-width': 1.8 }));
    }
    parts.push(polyline(curve.map((h) => [sx(h), sy(sharpness(h))]), COLOURS.fit, { 'stroke-width': 1.8 }));
    for (const { h, hz } of partials.filter((p) => p.h <= maxH)) {
        parts.push(circle(sx(h), sy(cents(hz / h, fit.hz)), 3.6, 'white', { stroke: 'black', 'stroke-width': 1.2 }));
    }
    return parts;
}

const KEYS = [
    ['measured partials', (x, y) => circle(x + 13, y, 3.6, 'white', { stroke: 'black', 'stroke-width': 1.2 })],
    ['fitted string', (x, y) => line(x, y, x + 26, y, { stroke: COLOURS.fit, 'stroke-width': 1.8 })],
    ['MPM', (x, y) => line(x, y, x + 26, y, { stroke: COLOURS.mpm, 'stroke-width': 1.8 })],
    ['exact harmonics', (x, y) => line(x, y, x + 26, y, { 'stroke-dasharray': '6 4' })],
];

export function stiffnessLegend(width, y) {
    const widths = KEYS.map(([name]) => 64 + 6.4 * name.length);
    let x = (width - widths.reduce((a, b) => a + b, 0)) / 2;
    return KEYS.flatMap(([name, sample], i) => {
        const parts = [sample(x, y), text(x + 32, y + 4.5, name)];
        x += widths[i];
        return parts;
    });
}

const superscript = (b) => `${(1e4 * b).toFixed(1)}·10⁻⁴`;

/** One frame of the animation. */
export function stiffnessFrame(b) {
    const { partials, fit, mpmHz } = measureSynthetic(b);
    const error = (hz) => `${cents(hz, HZ) < -0.005 ? '−' : '+'}${Math.abs(cents(hz, HZ)).toFixed(2)}`;
    return document(640, 400, 'Partials of a stiff string', [
        ...stiffnessLegend(640, 18),
        ...stiffnessPanel({
            x: 66, y: 74, width: 550, height: 270, partials, fit, mpmHz,
            label: `_B_ = ${superscript(b)}, error of MPM: ${error(mpmHz)} cents, error of the fit: ${error(fit.hz)} cents`,
            yLabel: 'sharpness [cents]', maxH: 14, maxCents: 85, yTicks: [0, 20, 40, 60, 80],
        }),
    ]);
}

/** The still figure: a synthetic string beside a recorded one. */
export function stiffnessFigure(example) {
    const synthetic = measureSynthetic(2e-4);
    const recorded = fitStiffString(example.partials);
    const shared = { y: 66, width: 310, height: 190, maxH: 14, minCents: -8, maxCents: 32, yTicks: [0, 10, 20, 30] };
    return document(780, 320, 'Sharpness of the partials of a synthetic and a recorded string', [
        ...stiffnessLegend(780, 18),
        ...stiffnessPanel({ ...shared, ...synthetic, x: 64, label: `(a) synthetic, _B_ = ${superscript(2e-4)}`, yLabel: 'sharpness [cents]' }),
        ...stiffnessPanel({ ...shared, x: 434, partials: example.partials, fit: recorded, mpmHz: example.mpmHz, label: `(b) recorded ${example.string} string, _B_ = ${superscript(recorded.b)}` }),
    ]);
}
