/**
 * YIN. A. de Cheveigne and H. Kawahara, "YIN, a fundamental frequency estimator for speech and
 * music", J. Acoust. Soc. Am. 111(4), 2002. The step numbers are those of the paper.
 */
import { DEFAULT_RANGE, parabolaVertex } from './common.js';

/** @typedef {import('./common.js').PitchEstimate} PitchEstimate */

/**
 * Step 2. d[tau] = sum_{j=start}^{start+W-1} (x[j] - x[j+tau])^2 for tau = 0..maxLag.
 * @param {ArrayLike<number>} x
 * @param {number} start
 * @param {number} width
 * @param {number} maxLag
 * @returns {Float64Array}
 */
export function differenceFunction(x, start, width, maxLag) {
    const d = new Float64Array(maxLag + 1);
    for (let tau = 1; tau <= maxLag; tau++) {
        let sum = 0;
        for (let j = start; j < start + width; j++) {
            const diff = x[j] - x[j + tau];
            sum += diff * diff;
        }
        d[tau] = sum;
    }
    return d;
}

/**
 * Step 3. d'[tau] = d[tau] / ((1/tau) sum_{j=1}^{tau} d[j]), and d'[0] = 1.
 * @param {Float64Array} d
 * @param {Float64Array} [out]
 * @returns {Float64Array}
 */
export function cumulativeMeanNormalized(d, out = new Float64Array(d.length)) {
    out[0] = 1;
    let sum = 0;
    for (let tau = 1; tau < d.length; tau++) {
        sum += d[tau];
        out[tau] = sum > 0 ? (d[tau] * tau) / sum : 1;
    }
    return out;
}

/**
 * Steps 4 and 5. The first dip of d' below the threshold, or the lowest dip if there is none. The
 * parabola of d' gives the depth. The parabola of the raw d gives the lag, because the slope of
 * the normalization moves the minimum of d'.
 * @param {Float64Array} d
 * @param {Float64Array} normalized
 * @param {{ threshold: number, minLag: number, maxLag: number }} limits
 * @returns {{ lag: number, depth: number } | null}
 */
function selectDip(d, normalized, { threshold, minLag, maxLag }) {
    let lowest = null;
    for (let tau = Math.max(1, minLag); tau <= Math.min(maxLag, d.length - 2); tau++) {
        if (normalized[tau] >= normalized[tau - 1] || normalized[tau] > normalized[tau + 1]) continue;
        const depth = parabolaVertex(normalized[tau - 1], normalized[tau], normalized[tau + 1]).value;
        if (!lowest || depth < lowest.depth) lowest = { tau, depth };
        if (depth < threshold) break;
    }
    if (!lowest) return null;
    // The dip of d can be one sample away from the dip of d'.
    let { tau } = lowest;
    if (d[tau - 1] < d[tau]) tau -= 1;
    else if (tau + 2 < d.length && d[tau + 1] < d[tau]) tau += 1;
    const { offset } = parabolaVertex(d[tau - 1], d[tau], d[tau + 1]);
    return { lag: tau + Math.max(-1, Math.min(1, offset)), depth: Math.max(0, lowest.depth) };
}

/**
 * How one frame is divided. The integration width is at least the longest lag. The samples that
 * remain let step 6 move the analysis, up to one longest period in total.
 * @param {number} length
 * @param {number} maxLag
 */
function layout(length, maxLag) {
    const span = Math.min(maxLag, length - 2 * maxLag);
    return { span, width: length - maxLag - span };
}

/**
 * @param {ArrayLike<number>} frame
 * @param {number} sampleRate
 * @param {{ threshold?: number, range?: import('./common.js').PitchRange }} [options]
 * @returns {PitchEstimate | null} null if the frame is silent or shorter than two longest periods
 */
export function yin(frame, sampleRate, { threshold = 0.1, range = DEFAULT_RANGE } = {}) {
    const maxLag = Math.ceil(sampleRate / range.minHz) + 1;
    const minLag = Math.floor(sampleRate / range.maxHz);
    const { span, width } = layout(frame.length, maxLag);
    if (span < 0) return null;

    // Step 6. Find the start time, near the centre, where d' has its deepest dip.
    const d = differenceFunction(frame, 0, width, maxLag);
    const normalized = new Float64Array(d.length);
    let best = null;
    for (let start = 0; start <= span; start++) {
        cumulativeMeanNormalized(d, normalized);
        const dip = selectDip(d, normalized, { threshold, minLag, maxLag });
        if (dip && (!best || dip.depth < best.depth)) best = dip;
        if (start === span) break;
        // Move the window by one sample: remove the first term and add the next one.
        for (let tau = 1; tau <= maxLag; tau++) {
            const out = frame[start] - frame[start + tau];
            const into = frame[start + width] - frame[start + width + tau];
            d[tau] += into * into - out * out;
        }
    }
    if (!best) return null;

    // Steps 1 to 5 again at the centre, in a range of 20% on each side of the best local estimate.
    const centre = differenceFunction(frame, Math.floor(span / 2), width, maxLag);
    const final = selectDip(centre, cumulativeMeanNormalized(centre), {
        threshold,
        minLag: Math.max(minLag, Math.floor(0.8 * best.lag)),
        maxLag: Math.min(maxLag, Math.ceil(1.2 * best.lag)),
    });
    if (!final) return null;
    return { hz: sampleRate / final.lag, clarity: Math.max(0, 1 - final.depth) };
}
