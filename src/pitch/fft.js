/**
 * Radix-2 FFT, and the autocorrelation that it makes possible in O(N log N).
 */

/** @typedef {{ size: number, cos: Float64Array, sin: Float64Array, reversed: Uint32Array }} FftPlan */

/** @type {Map<number, FftPlan>} */
const plans = new Map();

/** @param {number} n @returns {number} the smallest power of two that is at least n */
export function nextPowerOfTwo(n) {
    let size = 1;
    while (size < n) size *= 2;
    return size;
}

/**
 * Twiddle factors exp(-2 pi i k / N) and the bit-reversed index of each sample.
 * @param {number} size
 * @returns {FftPlan}
 */
function planFor(size) {
    const known = plans.get(size);
    if (known) return known;
    if (size < 1 || nextPowerOfTwo(size) !== size) {
        throw new RangeError(`FFT size ${size} is not a power of two`);
    }
    const cos = new Float64Array(size / 2);
    const sin = new Float64Array(size / 2);
    for (let k = 0; k < size / 2; k++) {
        cos[k] = Math.cos((2 * Math.PI * k) / size);
        sin[k] = -Math.sin((2 * Math.PI * k) / size);
    }
    const reversed = new Uint32Array(size);
    for (let i = 1; i < size; i++) {
        reversed[i] = (reversed[i >> 1] >> 1) | (i & 1 ? size / 2 : 0);
    }
    const plan = { size, cos, sin, reversed };
    plans.set(size, plan);
    return plan;
}

/**
 * Forward transform in place: X[k] = sum_n x[n] exp(-2 pi i n k / N).
 * @param {Float64Array} re
 * @param {Float64Array} im
 */
export function fft(re, im) {
    const { size, cos, sin, reversed } = planFor(re.length);
    for (let i = 0; i < size; i++) {
        const j = reversed[i];
        if (j > i) {
            [re[i], re[j]] = [re[j], re[i]];
            [im[i], im[j]] = [im[j], im[i]];
        }
    }
    for (let half = 1; half < size; half *= 2) {
        const step = size / (2 * half);
        for (let k = 0; k < half; k++) {
            const wr = cos[k * step];
            const wi = sin[k * step];
            for (let a = k; a < size; a += 2 * half) {
                const b = a + half;
                const tr = re[b] * wr - im[b] * wi;
                const ti = re[b] * wi + im[b] * wr;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
    }
}

/**
 * Inverse transform in place, from ifft(X) = conj(fft(conj(X))) / N.
 * @param {Float64Array} re
 * @param {Float64Array} im
 */
export function ifft(re, im) {
    const n = re.length;
    for (let i = 0; i < n; i++) im[i] = -im[i];
    fft(re, im);
    for (let i = 0; i < n; i++) {
        re[i] /= n;
        im[i] /= -n;
    }
}

/**
 * Power spectrum |X[k]|^2 for k = 0..N/2 of a real signal, with zeros added to size N.
 * @param {ArrayLike<number>} x
 * @param {number} size
 * @returns {Float64Array}
 */
export function powerSpectrum(x, size) {
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    re.set(x);
    fft(re, im);
    const power = new Float64Array(size / 2 + 1);
    for (let k = 0; k <= size / 2; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    return power;
}

/**
 * Autocorrelation r[tau] = sum_{j=0}^{W-1-tau} x[j] x[j+tau] for tau = 0..maxLag.
 * The zeros at the end stop the circular correlation from wrapping into these lags.
 * @param {ArrayLike<number>} x
 * @param {number} maxLag
 * @returns {Float64Array}
 */
export function autocorrelation(x, maxLag) {
    const size = nextPowerOfTwo(x.length + maxLag + 1);
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    re.set(x);
    fft(re, im);
    for (let k = 0; k < size; k++) {
        re[k] = re[k] * re[k] + im[k] * im[k];
        im[k] = 0;
    }
    ifft(re, im);
    return re.slice(0, maxLag + 1);
}
