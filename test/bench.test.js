import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundCents } from '../bench/bound.js';
import { normalSource, uniformSource } from '../bench/random.js';
import { addNoise, highPassGain, meanPower, pluckedString, render } from '../bench/strings.js';

test('the bound of one sinusoid agrees with the closed form', () => {
    // S. Kay, "Fundamentals of Statistical Signal Processing: Estimation Theory", example 3.14:
    // var(f) >= 12 / ((2 pi)^2 eta N (N^2 - 1)) in cycles per sample, with eta = A^2 / (2 s^2).
    // The bound also needs information on B. Partial 9 supplies it. With B free, partial 9 gives
    // no information on f1, so the result is that of partial 1 alone.
    const [n, fs, amplitude, noisePower] = [4096, 48000, 0.7, 0.01];
    const eta = amplitude ** 2 / (2 * noisePower);
    const variance = 12 / ((2 * Math.PI) ** 2 * eta * n * (n * n - 1));
    const f1 = 1000;
    const modes = [1, 9].map((h) => ({ h, hz: h * f1, amplitude, phase: 0.3 * h, decay: 0 }));
    const expected = (1200 / Math.LN2) * ((Math.sqrt(variance) * fs) / f1);
    const ratio = boundCents(modes, 0, n, fs, noisePower) / expected;
    // The closed form omits terms in the ratio of one period to the frame, here 1/85.
    assert.ok(Math.abs(ratio - 1) < 0.01, `ratio ${ratio}`);
});

test('the bound agrees with a Fisher matrix from finite differences', () => {
    const [n, fs, b, hz, noisePower] = [1024, 48000, 2e-4, 196, 1e-3];
    const modes = pluckedString({ hz, b, tilt: 1, count: 4, decay: 3 }, uniformSource(3));
    const signal = (theta) => {
        const f0 = (hz * (1 + theta[0])) / Math.sqrt(1 + b + theta[1]);
        const changed = modes.map((mode, i) => ({
            ...mode,
            hz: mode.h * f0 * Math.sqrt(1 + (b + theta[1]) * mode.h ** 2),
            amplitude: mode.amplitude + theta[2 + 2 * i],
            phase: mode.phase + theta[3 + 2 * i],
        }));
        return render(changed, n, fs);
    };
    const size = 2 + 2 * modes.length;
    const columns = Array.from({ length: size }, (_, i) => {
        const step = i === 1 ? 1e-7 : 1e-6;
        const at = (sign) => signal(Array.from({ length: size }, (_, j) => (i === j ? sign * step : 0)));
        const [plus, minus] = [at(1), at(-1)];
        return plus.map((v, k) => (v - minus[k]) / (2 * step));
    });
    const fisher = columns.map((u) =>
        columns.map((v) => u.reduce((sum, value, k) => sum + value * v[k], 0) / noisePower),
    );
    // Gauss-Jordan elimination for the first column of the inverse.
    const rows = fisher.map((row, i) => [...row, i === 0 ? 1 : 0]);
    for (let i = 0; i < size; i++) {
        const pivot = rows[i][i];
        rows[i] = rows[i].map((v) => v / pivot);
        for (let j = 0; j < size; j++) {
            if (j === i) continue;
            const factor = rows[j][i];
            rows[j] = rows[j].map((v, k) => v - factor * rows[i][k]);
        }
    }
    const expected = (1200 / Math.LN2) * Math.sqrt(rows[0][size]);
    const ratio = boundCents(modes, b, n, fs, noisePower) / expected;
    assert.ok(Math.abs(ratio - 1) < 1e-4, `ratio ${ratio}`);
});

test('the SNR of a noisy frame is the requested SNR', () => {
    const x = render(pluckedString({ hz: 110 }, uniformSource(1)), 48000, 48000);
    const noisy = addNoise(x, 20, normalSource(uniformSource(2)));
    const noise = noisy.map((v, n) => v - x[n]);
    const snr = 10 * Math.log10(meanPower(x) / meanPower(noise));
    // One deviation of the noise power from 48000 samples is 0.028 dB.
    assert.ok(Math.abs(snr - 20) < 0.12, `${snr} dB`);
});

test('the random values have the correct moments, and a seed repeats them', () => {
    const normal = normalSource(uniformSource(9));
    const values = Array.from({ length: 1e5 }, normal);
    const moment = (k) => values.reduce((sum, v) => sum + v ** k, 0) / values.length;
    // The limits are five standard errors.
    assert.ok(Math.abs(moment(1)) < 0.016);
    assert.ok(Math.abs(moment(2) - 1) < 0.023);
    assert.ok(Math.abs(moment(4) - 3) < 0.16);
    const again = normalSource(uniformSource(9));
    assert.deepEqual(values.slice(0, 100), Array.from({ length: 100 }, again));
});

test('the high-pass filter is 3 dB down at its cutoff, and falls 12 dB in each octave', () => {
    assert.ok(Math.abs(20 * Math.log10(highPassGain(250, 250)) + 3.01) < 0.01);
    const octave = highPassGain(2, 1000) / highPassGain(1, 1000);
    assert.ok(Math.abs(20 * Math.log10(octave) - 12.04) < 0.01);
});
