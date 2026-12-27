/**
 * The simple baseline: the highest peak of the spectrum is the pitch.
 */
import { nextPowerOfTwo, powerSpectrum } from './fft.js';
import { DEFAULT_RANGE, hannWindow, parabolaVertex, withoutMean } from './common.js';

/**
 * Hann window, zeros to twice the length, and a parabola through the log power at the peak.
 * @param {ArrayLike<number>} frame
 * @param {number} sampleRate
 * @param {{ range?: import('./common.js').PitchRange }} [options]
 * @returns {import('./common.js').PitchEstimate | null} clarity is the power fraction in the main lobe
 */
export function fftPeak(frame, sampleRate, { range = DEFAULT_RANGE } = {}) {
    const window = hannWindow(frame.length);
    const x = withoutMean(frame).map((v, i) => v * window[i]);
    const size = 2 * nextPowerOfTwo(frame.length);
    const power = powerSpectrum(x, size);
    const first = Math.max(1, Math.ceil((range.minHz * size) / sampleRate));
    const last = Math.min(size / 2 - 1, Math.floor((range.maxHz * size) / sampleRate));
    let peak = first;
    let total = 0;
    for (let k = first; k <= last; k++) {
        total += power[k];
        if (power[k] > power[peak]) peak = k;
    }
    if (!(power[peak] > 0) || !(power[peak - 1] > 0) || !(power[peak + 1] > 0)) return null;
    const { offset } = parabolaVertex(...[-1, 0, 1].map((i) => Math.log(power[peak + i])));
    const lobe = Math.ceil((2 * size) / frame.length);
    let inLobe = 0;
    for (let k = Math.max(first, peak - lobe); k <= Math.min(last, peak + lobe); k++) inLobe += power[k];
    return { hz: ((peak + offset) * sampleRate) / size, clarity: inLobe / total };
}
