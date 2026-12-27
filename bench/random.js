/**
 * Seeded random numbers, so each benchmark run gives the same data.
 */

/**
 * SplitMix32: a counter, then a mixing function of 32 bits.
 * @param {number} seed
 * @returns {() => number} uniform values in [0, 1)
 */
export function uniformSource(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x9e3779b9) >>> 0;
        let z = state;
        z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
        z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
        return ((z ^ (z >>> 15)) >>> 0) / 2 ** 32;
    };
}

/**
 * Standard normal values, by the Box-Muller transform.
 * @param {() => number} uniform
 * @returns {() => number}
 */
export function normalSource(uniform) {
    return () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}
