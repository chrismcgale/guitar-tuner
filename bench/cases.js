/**
 * The test signals. Each function makes one frame and the pitch that a method must find.
 */
import { highPassGain, meanPower, OPEN_STRINGS, pluckedString, render } from './strings.js';

export const SAMPLE_RATE = 48000;

/**
 * @typedef {object} Frame
 * @property {Float64Array} clean
 * @property {number} hz                             true frequency of partial 1
 * @property {import('./strings.js').Mode[]} [modes] the partials, if the model of the fit holds
 * @property {number} [b]
 */

/** @typedef {{ uniform: () => number, normal: () => number }} Random */

/** Tones that obey the stiff-string model of the fit. */
export const TONES = {
    ideal: { label: 'ideal string', b: 0, tilt: 2 },
    stiff: { label: 'stiff string', b: 1e-4, tilt: 2 },
    bright: { label: 'stiff string, bright tone', b: 1e-4, tilt: 1 },
    smallMic: { label: 'stiff string, small microphone', b: 1e-4, tilt: 2, cutoffHz: 250 },
};

/**
 * @param {keyof typeof TONES} name
 * @param {number} hz
 * @param {number} length
 * @param {Random} random
 * @returns {Frame}
 */
export function toneFrame(name, hz, length, { uniform }) {
    const { b, tilt, cutoffHz } = TONES[name];
    const modes = pluckedString({ hz, b, tilt }, uniform).map((mode) => ({
        ...mode,
        amplitude: mode.amplitude * (cutoffHz ? highPassGain(mode.hz, cutoffHz) : 1),
    }));
    return { clean: render(modes, length, SAMPLE_RATE), hz, modes, b };
}

const STIFF = { b: 1e-4, tilt: 2 };

/** @param {object} change  parameters of the string that differ from STIFF */
const variant = (change) => (hz, length, { uniform }) => {
    const modes = pluckedString({ hz, ...STIFF, ...change }, uniform);
    return { clean: render(modes, length, SAMPLE_RATE), hz };
};

/** Independent errors of the partials, with the given standard deviation. */
const withOffsets = (deviationCents) => (hz, length, { uniform, normal }) => {
    const modes = pluckedString({ hz, ...STIFF }, uniform).map((mode) => ({
        ...mode,
        hz: mode.hz * 2 ** ((deviationCents * normal()) / 1200),
    }));
    return { clean: render(modes, length, SAMPLE_RATE), hz: modes[0].hz };
};

/** Add a second sound with a power 10 dB below that of the string. */
function addAtMinus10dB(string, other) {
    const gain = Math.sqrt((0.1 * meanPower(string)) / meanPower(other));
    return string.map((v, n) => v + gain * other[n]);
}

/** A different open string rings also, with a random tuning error of up to 50 cents. */
function withNeighbour(hz, length, { uniform }) {
    const main = render(pluckedString({ hz, ...STIFF }, uniform), length, SAMPLE_RATE);
    const others = OPEN_STRINGS.filter((s) => Math.abs(Math.log2(s.hz / hz)) > 0.1);
    const other = others[Math.floor(uniform() * others.length)];
    const detuned = other.hz * 2 ** ((uniform() - 0.5) / 12);
    const second = render(pluckedString({ hz: detuned, ...STIFF }, uniform), length, SAMPLE_RATE);
    return { clean: addAtMinus10dB(main, second), hz };
}

/** Mains hum at 60 Hz. */
function withHum(hz, length, { uniform }) {
    const main = render(pluckedString({ hz, ...STIFF }, uniform), length, SAMPLE_RATE);
    const hum = { h: 1, hz: 60, amplitude: 1, phase: 2 * Math.PI * uniform(), decay: 0 };
    return { clean: addAtMinus10dB(main, render([hum], length, SAMPLE_RATE)), hz };
}

/**
 * The string vibrates in two planes with slightly different frequencies, so each partial beats.
 * The stronger line is the reference. The weaker one is 6 dB lower and 5 cents higher.
 */
function twoPlanes(hz, length, { uniform }) {
    const strong = pluckedString({ hz, ...STIFF }, uniform);
    const weak = pluckedString({ hz: hz * 2 ** (5 / 1200), ...STIFF }, uniform);
    const modes = [...strong, ...weak.map((m) => ({ ...m, amplitude: 0.5 * m.amplitude }))];
    return { clean: render(modes, length, SAMPLE_RATE), hz };
}

/**
 * After a hard pluck the pitch falls. It starts 20 cents sharp, with a time constant of 0.15 s.
 * The reference is the mean frequency of partial 1 in the frame.
 */
function withGlide(hz, length, { uniform }) {
    const tau = 0.15;
    const depth = 2 ** (20 / 1200) - 1;
    const warp = (t) => t + depth * tau * (1 - Math.exp(-t / tau));
    const duration = length / SAMPLE_RATE;
    const modes = pluckedString({ hz, ...STIFF }, uniform);
    return { clean: render(modes, length, SAMPLE_RATE, warp), hz: (hz * warp(duration)) / duration };
}

/** The first row obeys the model of the fit. Each other row breaks it or removes information. */
export const MISMATCHES = {
    reference: { label: 'model holds', make: variant({}) },
    offsets2: { label: 'partials off by 2 cents', make: withOffsets(2) },
    offsets5: { label: 'partials off by 5 cents', make: withOffsets(5) },
    fastDecay: { label: 'fast decay, 50 ms', make: variant({ decay: 20 }) },
    threePartials: { label: 'three partials only', make: variant({ count: 3 }) },
    twoPlanes: { label: 'beats, 5 cents apart', make: twoPlanes },
    glide: { label: 'pitch glide of 20 cents', make: withGlide },
    hum: { label: '60 Hz hum at -10 dB', make: withHum },
    neighbour: { label: 'second string at -10 dB', make: withNeighbour },
};
