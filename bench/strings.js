/**
 * Synthetic plucked strings. Each partial is a cosine with an exponential decay.
 */

export const OPEN_STRINGS = Object.freeze([
    { name: 'E2', hz: 82.4069 },
    { name: 'A2', hz: 110 },
    { name: 'D3', hz: 146.8324 },
    { name: 'G3', hz: 195.9977 },
    { name: 'B3', hz: 246.9417 },
    { name: 'E4', hz: 329.6276 },
]);

/**
 * @typedef {object} Mode
 * @property {number} h          partial number
 * @property {number} hz
 * @property {number} amplitude  at the start of the frame
 * @property {number} phase      rad
 * @property {number} decay      1/s
 */

/**
 * The partials of a stiff string, plucked at a fraction p of its length. The amplitude is
 * |sin(pi h p)| / h^tilt. For an ideal pluck, tilt = 2 is the displacement of the string and
 * tilt = 1 is its velocity, which a magnetic pickup senses.
 * @param {object} string
 * @param {number} string.hz          frequency of partial 1, the pitch to find
 * @param {number} [string.b]         inharmonicity coefficient B
 * @param {number} [string.pluck]     position of the pluck, from 0 to 1
 * @param {number} [string.tilt]      2 for a soft tone, 1 for a bright tone
 * @param {number} [string.decay]     decay rate of partial 1, 1/s
 * @param {number} [string.count]     number of partials
 * @param {number} [string.maxHz]     partials above this frequency are absent
 * @param {() => number} uniform      source of the random phases
 * @returns {Mode[]}
 */
export function pluckedString(
    { hz, b = 0, pluck = 0.2, tilt = 2, decay = 1, count = 20, maxHz = 20000 },
    uniform,
) {
    const f0 = hz / Math.sqrt(1 + b);
    const modes = [];
    for (let h = 1; h <= count; h++) {
        const mode = {
            h,
            hz: h * f0 * Math.sqrt(1 + b * h * h),
            amplitude: Math.abs(Math.sin(Math.PI * h * pluck)) / h ** tilt,
            phase: 2 * Math.PI * uniform(),
            decay: decay * (1 + 0.02 * h * h),
        };
        // At a pluck position of 1/5, partials 5, 10, 15 and 20 are zero.
        if (mode.hz < maxHz && mode.amplitude > 1e-9) modes.push(mode);
    }
    return modes;
}

/**
 * Gain of a second-order Butterworth high-pass filter: a model of a small microphone.
 * @param {number} hz
 * @param {number} cutoffHz
 */
export function highPassGain(hz, cutoffHz) {
    return 1 / Math.sqrt(1 + (cutoffHz / hz) ** 4);
}

/**
 * @param {Mode[]} modes
 * @param {number} length
 * @param {number} sampleRate
 * @param {(t: number) => number} [warp] time that a pitch glide gives to the phase
 * @returns {Float64Array}
 */
export function render(modes, length, sampleRate, warp = (t) => t) {
    const x = new Float64Array(length);
    const warped = Float64Array.from(x, (_, n) => 2 * Math.PI * warp(n / sampleRate));
    for (const { hz, amplitude, phase, decay } of modes) {
        const ratio = Math.exp(-decay / sampleRate);
        let gain = amplitude;
        for (let n = 0; n < length; n++) {
            x[n] += gain * Math.cos(hz * warped[n] + phase);
            gain *= ratio;
        }
    }
    return x;
}

/** @param {ArrayLike<number>} x */
export function meanPower(x) {
    let sum = 0;
    for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
    return sum / x.length;
}

/**
 * White noise from 0 Hz to half of the sample rate. The SNR is the ratio of the mean powers in
 * this frame.
 * @param {Float64Array} x
 * @param {number} snrDb
 * @param {() => number} normal
 */
export function addNoise(x, snrDb, normal) {
    const sigma = Math.sqrt(meanPower(x) / 10 ** (snrDb / 10));
    return x.map((v) => v + sigma * normal());
}
