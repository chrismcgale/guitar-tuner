/**
 * Definitions that all of the pitch methods share.
 */

/**
 * @typedef {object} PitchRange
 * @property {number} minHz
 * @property {number} maxHz
 */

/**
 * @typedef {object} PitchEstimate
 * @property {number} hz       frequency of partial 1
 * @property {number} clarity  how periodic the frame is, from 0 to 1
 */

/** Range of the fundamental. It covers a low string at B1 - 2 semitones and fret 19 on E4. */
export const DEFAULT_RANGE = Object.freeze({ minHz: 55, maxHz: 1000 });

/** @param {number} hz @param {number} referenceHz @returns {number} */
export function cents(hz, referenceHz) {
    return 1200 * Math.log2(hz / referenceHz);
}

/**
 * Vertex of the parabola through (-1, a), (0, b) and (1, c).
 * @param {number} a
 * @param {number} b
 * @param {number} c
 * @returns {{ offset: number, value: number }}
 */
export function parabolaVertex(a, b, c) {
    const curvature = a - 2 * b + c;
    if (curvature === 0) return { offset: 0, value: b };
    const offset = (0.5 * (a - c)) / curvature;
    return { offset, value: b - 0.25 * (a - c) * offset };
}

/**
 * A copy of the frame with zero mean. A microphone can add a constant offset, which has no pitch.
 * @param {ArrayLike<number>} x
 * @returns {Float64Array}
 */
export function withoutMean(x) {
    const y = Float64Array.from(x);
    let mean = 0;
    for (const v of y) mean += v / y.length;
    for (let i = 0; i < y.length; i++) y[i] -= mean;
    return y;
}

/**
 * Hann window of length N, symmetric about the centre (N-1)/2.
 * @param {number} n
 * @returns {Float64Array}
 */
export function hannWindow(n) {
    return Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n));
}
