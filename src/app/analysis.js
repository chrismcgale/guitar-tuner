/**
 * The intermediate results of one frame, for the graphs beside the tuner. They come from the same
 * functions that give the pitch of the tuner, so the graphs show what the tuner computes.
 */
import { DEFAULT_RANGE, hannWindow, withoutMean } from '../pitch/common.js';
import { nextPowerOfTwo, powerSpectrum } from '../pitch/fft.js';
import { mpm, normalizedSquareDifference } from '../pitch/mpm.js';
import { findPartials, fitStiffString } from '../pitch/partials.js';

/** The graphs of the spectrum stop here. */
export const MAX_SHOWN_HZ = 4000;

/**
 * @param {Float32Array} frame
 * @param {number} sampleRate
 */
export function inspectFrame(frame, sampleRate) {
    const length = frame.length;
    const x = withoutMean(frame);
    const window = hannWindow(length);
    const size = 4 * nextPowerOfTwo(length);
    const power = powerSpectrum(x.map((v, i) => v * window[i]), size);
    const binHz = sampleRate / size;
    // 0 dB is a sine wave of full scale: its peak through a Hann window has magnitude N / 4.
    const db = (p) => 10 * Math.log10((16 * p) / (length * length) + 1e-20);
    const spectrum = Float32Array.from({ length: Math.floor(MAX_SHOWN_HZ / binHz) + 1 }, (_, k) => db(power[k]));

    const maxLag = Math.min(Math.ceil(sampleRate / DEFAULT_RANGE.minHz) + 1, length - 1);
    const nsdf = Float32Array.from(normalizedSquareDifference(x, maxLag));
    const period = mpm(frame, sampleRate);
    const found = period ? findPartials(frame, sampleRate, period.hz) : [];
    const partials = found.map(({ h, hz }) => {
        const k = Math.round(hz / binHz);
        return { h, hz, db: db(Math.max(power[k - 1] ?? 0, power[k], power[k + 1] ?? 0)) };
    });
    const fit = found.length > 0 ? fitStiffString(found) : null;
    return {
        sampleRate,
        wave: Float32Array.from(frame),
        nsdf,
        spectrum,
        binHz,
        mpmHz: period?.hz ?? null,
        partials,
        fit: fit && { f0: fit.f0, b: fit.b, hz: fit.hz },
    };
}
