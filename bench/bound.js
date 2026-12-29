/**
 * Cramer-Rao bound on the frequency of partial 1 of a stiff string.
 *
 * Signal: x[n] = sum_h exp(-d_h t) (a_h cos(2 pi f_h t) + b_h sin(2 pi f_h t)) + white Gaussian
 * noise, with f_h = f1 h sqrt((1 + B h^2) / (1 + B)). The unknowns are f1, B, and a_h and b_h for
 * each partial. The decay rates d_h and the noise power are known.
 *
 * The result is a reference for unbiased estimates of this signal. It is not a strict limit for the
 * fit of the tuner, which has a prior on B and the condition B >= 0, and thus can have a bias.
 */

/**
 * @param {import('./strings.js').Mode[]} modes  the partials of one string
 * @param {number} b
 * @param {number} length
 * @param {number} sampleRate
 * @param {number} noisePower
 * @returns {number} the smallest standard deviation of an unbiased estimate of f1, in cents
 */
export function boundCents(modes, b, length, sampleRate, noisePower) {
    // Columns of the Jacobian. The column of f1 is for a relative change, so its result is a ratio.
    const byPitch = new Float64Array(length);
    const byB = new Float64Array(length);
    const amplitudes = [];
    for (const { h, hz, amplitude, phase, decay } of modes) {
        const cos = new Float64Array(length);
        const sin = new Float64Array(length);
        // (df_h / dB) / f_h
        const slope = 0.5 * ((h * h) / (1 + b * h * h) - 1 / (1 + b));
        for (let n = 0; n < length; n++) {
            const t = n / sampleRate;
            const envelope = Math.exp(-decay * t);
            const angle = 2 * Math.PI * hz * t;
            cos[n] = envelope * Math.cos(angle);
            sin[n] = envelope * Math.sin(angle);
            const relative = -angle * amplitude * envelope * Math.sin(angle + phase);
            byPitch[n] += relative;
            byB[n] += slope * relative;
        }
        amplitudes.push(cos, sin);
    }
    // f1 is last, so its variance is one over the square of the last pivot.
    const columns = [...amplitudes, byB, byPitch];
    const information = columns.map((u) => columns.map((v) => dot(u, v) / noisePower));
    return 1200 / Math.LN2 / lastPivot(information);
}

/** @param {Float64Array} u @param {Float64Array} v */
function dot(u, v) {
    let sum = 0;
    for (let n = 0; n < u.length; n++) sum += u[n] * v[n];
    return sum;
}

/**
 * The last diagonal value of the Cholesky factor of a matrix. Its inverse square is the last
 * diagonal value of the inverse matrix.
 * @param {number[][]} matrix
 */
function lastPivot(matrix) {
    const size = matrix.length;
    // A diagonal of ones keeps the factor accurate when the units of the unknowns differ.
    const scale = matrix.map((row, i) => Math.sqrt(row[i]));
    const factor = matrix.map((row, i) => row.map((v, j) => v / (scale[i] * scale[j])));
    for (let j = 0; j < size; j++) {
        for (let k = 0; k < j; k++) factor[j][j] -= factor[j][k] ** 2;
        factor[j][j] = Math.sqrt(factor[j][j]);
        for (let i = j + 1; i < size; i++) {
            for (let k = 0; k < j; k++) factor[i][j] -= factor[i][k] * factor[j][k];
            factor[i][j] /= factor[j][j];
        }
    }
    return factor[size - 1][size - 1] * scale[size - 1];
}
