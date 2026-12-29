/**
 * Find the plucked notes in a recording, and measure a reference pitch for each one.
 */
import { cents, hannWindow, parabolaVertex } from '../src/pitch/common.js';

const STEP_S = 0.02;

/**
 * A pluck is a rise of 20 dB from the level 60 ms earlier. The string must then sound for one
 * second, and stay above -60 dB of full scale.
 * @param {Float64Array} x
 * @param {number} sampleRate
 * @returns {number[]} times in s
 */
export function findPlucks(x, sampleRate) {
    const step = Math.round(STEP_S * sampleRate);
    const levels = Array.from({ length: Math.floor(x.length / step) }, (_, i) => {
        let power = 1e-12;
        for (let n = i * step; n < (i + 1) * step; n++) power += (x[n] * x[n]) / step;
        return 10 * Math.log10(power);
    });
    const plucks = [];
    const hold = Math.round(1 / STEP_S);
    for (let i = 0; i + hold < levels.length; i++) {
        // Some files start at a pluck. Before the start there is silence.
        const isRise = levels[i] - (levels[i - 3] ?? -120) > 20;
        const after = levels.slice(i + 2, i + hold);
        if (isRise && Math.min(...after) > -60) {
            plucks.push(i * STEP_S);
            i += hold;
        }
    }
    return plucks;
}

/**
 * Power of the Hann-windowed frame at one frequency, from the direct sum. A rotation by a constant
 * angle gives each exp(-i w n) from the one before it.
 */
function powerAt(windowed, hz, sampleRate) {
    const turnRe = Math.cos((2 * Math.PI * hz) / sampleRate);
    const turnIm = -Math.sin((2 * Math.PI * hz) / sampleRate);
    let c = 1;
    let s = 0;
    let re = 0;
    let im = 0;
    for (let n = 0; n < windowed.length; n++) {
        re += windowed[n] * c;
        im += windowed[n] * s;
        [c, s] = [c * turnRe - s * turnIm, c * turnIm + s * turnRe];
    }
    return re * re + im * im;
}

/**
 * The frequency of the spectral line near a given frequency. It uses no other partial and no model
 * of the string. The search covers 80 cents on each side.
 * @param {Float64Array} frame
 * @param {number} nearHz
 * @param {number} sampleRate
 * @returns {{ hz: number, power: number }}
 */
export function measureLine(frame, nearHz, sampleRate) {
    const window = hannWindow(frame.length);
    const windowed = frame.map((v, n) => v * window[n]);
    let centre = nearHz;
    // Each pass makes the steps ten times smaller.
    let step = (nearHz * 80 * Math.LN2) / 1200 / 8;
    let power = 0;
    for (let pass = 0; pass < 3; pass++) {
        const grid = Array.from({ length: 17 }, (_, i) => centre + (i - 8) * step);
        const powers = grid.map((hz) => powerAt(windowed, hz, sampleRate));
        const best = Math.max(1, Math.min(15, powers.indexOf(Math.max(...powers))));
        const { offset, value } = parabolaVertex(powers[best - 1], powers[best], powers[best + 1]);
        centre = grid[best] + Math.max(-1, Math.min(1, offset)) * step;
        power = value;
        step /= 10;
    }
    return { hz: centre, power };
}

/**
 * Which note is this? Only the notes in the name of the file are possible. They are within one
 * octave, so this cannot make an octave error.
 * @param {Float64Array} frame
 * @param {number} sampleRate
 * @param {{ firstMidi: number, lastMidi: number }} recording
 */
export function identifyNote(frame, sampleRate, { firstMidi, lastMidi }) {
    let best = null;
    for (let midi = firstMidi; midi <= lastMidi; midi++) {
        const nominal = 440 * 2 ** ((midi - 69) / 12);
        const lines = [1, 2, 3, 4].map((h) => measureLine(frame, h * nominal, sampleRate));
        // A line at the end of the search interval belongs to a different note.
        const inside = lines.filter(({ hz }, i) => Math.abs(cents(hz, (i + 1) * nominal)) < 60);
        const power = inside.reduce((sum, line) => sum + line.power, 0);
        if (!best || power > best.power) best = { midi, nominal, power };
    }
    return best;
}
