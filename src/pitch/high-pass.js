/**
 * Fourth-order Butterworth high-pass filter for a stream of samples.
 *
 * MPM finds the period between zero crossings of the correlation. Rumble below the lowest string
 * can lift the correlation above zero, and then there is no crossing. The filter removes it. It
 * does not change the frequency of a steady partial.
 */

const CUTOFF_HZ = 40;
/** The two pole pairs of the filter have Q = 1 / (2 cos(pi / 8)) and Q = 1 / (2 cos(3 pi / 8)). */
const QS = [1, 3].map((k) => 1 / (2 * Math.cos((k * Math.PI) / 8)));

/**
 * @param {number} sampleRate
 * @param {number} [cutoffHz]
 * @returns {(block: ArrayLike<number>) => Float64Array} the filter, which keeps its state
 */
export function createHighPass(sampleRate, cutoffHz = CUTOFF_HZ) {
    // Bilinear transform of s^2 / (s^2 + s / Q + 1), where the cutoff has the exact frequency.
    const k = Math.tan((Math.PI * cutoffHz) / sampleRate);
    const sections = QS.map((q) => {
        const gain = 1 / (1 + k / q + k * k);
        return {
            gain,
            a1: 2 * (k * k - 1) * gain,
            a2: (1 - k / q + k * k) * gain,
            z1: 0,
            z2: 0,
        };
    });
    return (block) => {
        const out = Float64Array.from(block);
        for (const section of sections) {
            const { gain, a1, a2 } = section;
            for (let n = 0; n < out.length; n++) {
                const x = gain * out[n];
                const y = x + section.z1;
                section.z1 = -2 * x - a1 * y + section.z2;
                section.z2 = x - a2 * y;
                out[n] = y;
            }
        }
        return out;
    };
}
