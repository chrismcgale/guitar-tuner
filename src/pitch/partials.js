/**
 * Pitch from the partials of a stiff string.
 *
 * Stiffness makes the partials of a string sharp: f_h = h f0 sqrt(1 + B h^2). Thus the signal is not
 * periodic, and a period estimate is biased. The square is linear in the two unknowns,
 * (f_h / h)^2 = f0^2 + f0^2 B h^2, so a weighted line fit gives f0 and B.
 */
import { nextPowerOfTwo, powerSpectrum } from './fft.js';
import { cents, DEFAULT_RANGE, hannWindow, parabolaVertex, withoutMean } from './common.js';
import { mpm } from './mpm.js';

/**
 * @typedef {object} Partial
 * @property {number} h      partial number
 * @property {number} hz     measured frequency
 * @property {number} sigma  standard deviation of hz
 */

/**
 * @typedef {object} StringFit
 * @property {number} f0        Hz, of the same string without stiffness
 * @property {number} b         inharmonicity coefficient B
 * @property {number} hz        frequency of partial 1, f0 sqrt(1 + B)
 * @property {number} sigmaCents  standard deviation of hz that the weights predict
 */

export const FIT_LIMITS = Object.freeze({
    /** Partials above this number are weak, and other sounds can hide them. */
    maxPartials: 20,
    /** A peak must be 10 dB above the floor between the partials. */
    minPeakToFloor: 10,
    /** Real partials do not agree with the model exactly. This term limits the weight of a strong one. */
    modelCents: 0.5,
    /**
     * B of a guitar string is approximately 1e-5 to 5e-4. This is the standard deviation of a
     * normal prior with mean 0. It decides B when there are few partials, and has almost no effect
     * when there are many.
     */
    priorB: 3e-4,
    /** The fit corrects MPM by less than a quarter tone. A larger correction shows a wrong fit. */
    maxCorrectionCents: 50,
    /** If the fit is less certain than this, keep the result of MPM. */
    maxSigmaCents: 10,
});

/**
 * Standard deviation of the peak frequency of a Hann window in white noise, in units of fs / N.
 * To first order, var(omega) = (Pn / P) / 2 * [S(w^2 n^2) / S(w^2)] * [S(w) / S(w n^2)]^2,
 * where S is a sum over the frame, n is the time from its centre, P is the peak power and Pn is
 * the noise power at the peak. For long frames the sums become integrals, which give 0.2374.
 * @param {number} peakToFloor P / Pn
 */
export function peakSigmaBins(peakToFloor) {
    return Math.sqrt(0.2374 / peakToFloor);
}

/**
 * Weighted least squares for (f_h / h)^2 = p + q h^2. Huber weights limit the effect of a partial
 * that is far from the line, for example a partial of another string.
 * @param {Partial[]} partials
 * @returns {StringFit}
 */
export function fitStiffString(partials) {
    const rows = partials.map(({ h, hz, sigma }) => {
        const total = Math.hypot(sigma, (hz * FIT_LIMITS.modelCents * Math.LN2) / 1200);
        return { x: h * h, y: (hz / h) ** 2, w: ((h * h) / (2 * hz * total)) ** 2 };
    });
    let line = solveLine(rows);
    for (let pass = 0; pass < 10; pass++) {
        const reweighted = rows.map((row) => {
            const deviation = Math.abs(row.y - line.p - line.q * row.x) * Math.sqrt(row.w);
            return { ...row, w: row.w * Math.min(1, 1.345 / deviation) };
        });
        line = solveLine(reweighted);
    }
    const b = line.q / line.p;
    const f0 = Math.sqrt(line.p);
    const hz = f0 * Math.sqrt(1 + b);
    // From hz^2 = p + q, sigma(hz) = sigma(p + q) / (2 hz).
    const sigmaCents = (1200 / Math.LN2) * (Math.sqrt(line.variance) / (2 * hz * hz));
    return { f0, b, hz, sigmaCents };
}

/**
 * Minimize sum w (y - p - q x)^2 + (q / (p priorB))^2. The slope q cannot be negative, because B is
 * not negative. If the free slope is negative, the best permitted line has q = 0.
 * @param {{ x: number, y: number, w: number }[]} rows
 * @returns {{ p: number, q: number, variance: number }} variance of the line at x = 1
 */
function solveLine(rows) {
    let sw = 0;
    let sx = 0;
    let sy = 0;
    for (const { x, y, w } of rows) {
        sw += w;
        sx += w * x;
        sy += w * y;
    }
    const mx = sx / sw;
    const my = sy / sw;
    // In the prior term, my is near enough to p.
    let sxx = 1 / (my * FIT_LIMITS.priorB) ** 2;
    let sxy = 0;
    for (const { x, y, w } of rows) {
        sxx += w * (x - mx) ** 2;
        sxy += w * (x - mx) * (y - my);
    }
    const q = Math.max(0, sxy / sxx);
    return { p: my - q * mx, q, variance: 1 / sw + (1 - mx) ** 2 / sxx };
}

/**
 * Follow the partials upward. Each accepted peak improves the prediction for the next one, so the
 * search interval can stay narrow although the high partials are sharp.
 * @param {ArrayLike<number>} frame
 * @param {number} sampleRate
 * @param {number} seedHz
 * @returns {Partial[]}
 */
export function findPartials(frame, sampleRate, seedHz) {
    const n = frame.length;
    const window = hannWindow(n);
    const x = withoutMean(frame).map((v, i) => v * window[i]);
    const size = 4 * nextPowerOfTwo(n);
    const power = powerSpectrum(x, size);
    const binHz = sampleRate / size;
    const reach = Math.min((1.5 * sampleRate) / n, 0.3 * seedHz);

    /** @type {Partial[]} */
    const partials = [];
    let model = { f0: seedHz, b: 0 };
    for (let h = 1; h <= FIT_LIMITS.maxPartials; h++) {
        const expected = h * model.f0 * Math.sqrt(1 + model.b * h * h);
        if (expected + seedHz > sampleRate / 2) break;
        const peak = highestPeak(power, (expected - reach) / binHz, (expected + reach) / binHz);
        if (!peak) continue;
        const peakToFloor = peak.power / floorPower(power, peak.bin, seedHz / binHz);
        if (!(peakToFloor >= FIT_LIMITS.minPeakToFloor)) continue;
        partials.push({
            h,
            hz: peak.bin * binHz,
            sigma: (peakSigmaBins(peakToFloor) * sampleRate) / n,
        });
        model = fitStiffString(partials);
    }
    return partials;
}

/**
 * The highest local maximum of the power in [from, to], with a parabola through the log power.
 * @param {Float64Array} power
 * @param {number} from
 * @param {number} to
 * @returns {{ bin: number, power: number } | null}
 */
function highestPeak(power, from, to) {
    let best = -1;
    for (let k = Math.max(1, Math.ceil(from)); k <= Math.min(power.length - 2, to); k++) {
        const isPeak = power[k] > power[k - 1] && power[k] >= power[k + 1];
        if (isPeak && (best < 0 || power[k] > power[best])) best = k;
    }
    if (best < 0) return null;
    const { offset, value } = parabolaVertex(
        Math.log(power[best - 1]),
        Math.log(power[best]),
        Math.log(power[best + 1]),
    );
    return { bin: best + offset, power: Math.exp(value) };
}

/**
 * Mean power halfway to the partials on each side. It holds the noise, and also the leakage from
 * other partials, which moves a peak in the same way.
 * @param {Float64Array} power
 * @param {number} bin
 * @param {number} spacing
 */
function floorPower(power, bin, spacing) {
    let sum = 0;
    let count = 0;
    for (const side of [-1, 1]) {
        const a = bin + side * 0.4 * spacing;
        const b = bin + side * 0.6 * spacing;
        const last = Math.min(power.length - 1, Math.floor(Math.max(a, b)));
        for (let k = Math.max(1, Math.ceil(Math.min(a, b))); k <= last; k++) {
            sum += power[k];
            count += 1;
        }
    }
    return sum / count;
}

/**
 * @typedef {object} PartialFit
 * @property {number | null} b           inharmonicity coefficient, null if the result is that of MPM
 * @property {number | null} sigmaCents  predicted standard deviation, null if the result is that of MPM
 * @property {number} partials           number of partials found
 */

/**
 * MPM, then the fit of the partials. If there is no partial, or the fit breaks a limit, the result
 * is that of MPM.
 * @param {ArrayLike<number>} frame
 * @param {number} sampleRate
 * @param {{ range?: import('./common.js').PitchRange }} [options]
 * @returns {(import('./common.js').PitchEstimate & PartialFit) | null}
 */
export function mpmWithPartials(frame, sampleRate, { range = DEFAULT_RANGE } = {}) {
    const seed = mpm(frame, sampleRate, { range });
    if (!seed) return null;
    const partials = findPartials(frame, sampleRate, seed.hz);
    const unfitted = { ...seed, b: null, sigmaCents: null, partials: partials.length };
    if (partials.length === 0) return unfitted;
    const { hz, b, sigmaCents } = fitStiffString(partials);
    const isPlausible =
        sigmaCents <= FIT_LIMITS.maxSigmaCents &&
        Math.abs(cents(hz, seed.hz)) <= FIT_LIMITS.maxCorrectionCents;
    return isPlausible ? { ...unfitted, hz, b, sigmaCents } : unfitted;
}
