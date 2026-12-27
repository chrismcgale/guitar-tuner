/**
 * McLeod pitch method (MPM). P. McLeod and G. Wyvill, "A smarter way to find pitch", ICMC 2005.
 */
import { autocorrelation } from './fft.js';
import { DEFAULT_RANGE, parabolaVertex, withoutMean } from './common.js';

/** @typedef {import('./common.js').PitchEstimate} PitchEstimate */

/**
 * Normalized square difference function, n[tau] = 2 r[tau] / m[tau], with
 * m[tau] = sum_{j=0}^{W-1-tau} (x[j]^2 + x[j+tau]^2). Its values are from -1 to 1.
 * @param {Float64Array} x
 * @param {number} maxLag
 * @returns {Float64Array}
 */
export function normalizedSquareDifference(x, maxLag) {
    const r = autocorrelation(x, maxLag);
    const nsdf = new Float64Array(maxLag + 1);
    let m = 0;
    for (const v of x) m += 2 * v * v;
    // Sums below this limit are rounding error, not signal.
    const smallest = m * 1e-12;
    for (let tau = 0; tau <= maxLag; tau++) {
        nsdf[tau] = m > smallest ? (2 * r[tau]) / m : 0;
        const first = x[tau];
        const last = x[x.length - 1 - tau];
        m -= first * first + last * last;
    }
    return nsdf;
}

/**
 * The key maxima: the highest point between each upward zero crossing and the next downward one.
 * The lobe at lag 0 has no upward crossing, so it is not a candidate.
 * @param {Float64Array} nsdf
 * @returns {number[]} lags
 */
export function keyMaxima(nsdf) {
    const lags = [];
    let best = -1;
    let inLobe = false;
    for (let tau = 1; tau < nsdf.length - 1; tau++) {
        if (nsdf[tau - 1] <= 0 && nsdf[tau] > 0) inLobe = true;
        if (nsdf[tau] <= 0) {
            if (best >= 0) lags.push(best);
            best = -1;
            inLobe = false;
        }
        const isPeak = nsdf[tau] > nsdf[tau - 1] && nsdf[tau] >= nsdf[tau + 1];
        if (inLobe && isPeak && (best < 0 || nsdf[tau] > nsdf[best])) best = tau;
    }
    if (best >= 0) lags.push(best);
    return lags;
}

/**
 * @param {ArrayLike<number>} frame
 * @param {number} sampleRate
 * @param {{ k?: number, range?: import('./common.js').PitchRange }} [options]
 *     k: the first key maximum above k times the highest one is the period. The paper uses 0.8 to 1.
 * @returns {PitchEstimate | null} null if the frame has no periodic part
 */
export function mpm(frame, sampleRate, { k = 0.9, range = DEFAULT_RANGE } = {}) {
    const x = withoutMean(frame);
    const maxLag = Math.min(Math.ceil(sampleRate / range.minHz) + 1, x.length - 1);
    const nsdf = normalizedSquareDifference(x, maxLag);
    const peaks = keyMaxima(nsdf)
        .map((lag) => {
            const { offset, value } = parabolaVertex(nsdf[lag - 1], nsdf[lag], nsdf[lag + 1]);
            return { lag: lag + offset, value };
        })
        .filter(({ lag }) => sampleRate / lag <= range.maxHz && sampleRate / lag >= range.minHz);
    if (peaks.length === 0) return null;
    const threshold = k * Math.max(...peaks.map((p) => p.value));
    const chosen = peaks.find((p) => p.value >= threshold);
    return { hz: sampleRate / chosen.lag, clarity: Math.min(1, chosen.value) };
}
