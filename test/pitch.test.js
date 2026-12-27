import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalSource, uniformSource } from '../bench/random.js';
import { parabolaVertex } from '../src/pitch/common.js';
import { cents, createHighPass, fftPeak, mpm, mpmWithPartials, yin } from '../src/pitch/index.js';
import { keyMaxima, normalizedSquareDifference } from '../src/pitch/mpm.js';
import { fitStiffString, peakSigmaBins } from '../src/pitch/partials.js';
import { cumulativeMeanNormalized, differenceFunction } from '../src/pitch/yin.js';

const METHODS = { fftPeak, yin, mpm, mpmWithPartials };
const PERIODIC_METHODS = { yin, mpm, mpmWithPartials };
const STRINGS = { E2: 82.4069, A2: 110, D3: 146.8324, G3: 195.9977, B3: 246.9417, E4: 329.6276 };

/** Sum of cosines. Each row is [Hz, amplitude, phase]. */
function tone(rows, sampleRate, length) {
    return Float64Array.from({ length }, (_, n) =>
        rows.reduce((sum, [hz, a, p]) => sum + a * Math.cos((2 * Math.PI * hz * n) / sampleRate + p), 0),
    );
}

/** Harmonics 1 to count with amplitude 1/h and fixed, unrelated phases. */
const harmonics = (hz, count, amplitude = (h) => 1 / h) =>
    Array.from({ length: count }, (_, i) => [hz * (i + 1), amplitude(i + 1), 1.7 * i * i]);

/** The frame that the tuner uses, 85 ms, at each sample rate. */
const frameLength = (sampleRate) => Math.round((4096 / 48000) * sampleRate);

function assertCents(estimate, hz, tolerance, message) {
    assert.ok(estimate, `${message}: no result`);
    const error = cents(estimate.hz, hz);
    assert.ok(Math.abs(error) < tolerance, `${message}: ${error.toFixed(3)} cents`);
}

test('cents: an octave is 1200, a semitone is 100, and a flat note is negative', () => {
    assert.equal(cents(880, 440), 1200);
    assert.ok(Math.abs(cents(440 * 2 ** (1 / 12), 440) - 100) < 1e-9);
    assert.ok(cents(439, 440) < 0);
});

test('the parabola is exact for a parabola', () => {
    const f = (x) => 3 - 2 * (x - 0.3) ** 2;
    const { offset, value } = parabolaVertex(f(-1), f(0), f(1));
    assert.ok(Math.abs(offset - 0.3) < 1e-12);
    assert.ok(Math.abs(value - 3) < 1e-12);
});

test('MPM: the NSDF agrees with its definition', () => {
    const normal = normalSource(uniformSource(7));
    const x = Float64Array.from({ length: 300 }, normal);
    normalizedSquareDifference(x, 250).forEach((value, tau) => {
        let r = 0;
        let m = 0;
        for (let j = 0; j + tau < x.length; j++) {
            r += x[j] * x[j + tau];
            m += x[j] ** 2 + x[j + tau] ** 2;
        }
        assert.ok(Math.abs(value - (2 * r) / m) < 1e-10, `lag ${tau}`);
    });
});

test('MPM: one key maximum for each lobe above zero, and none for the lobe at lag 0', () => {
    //                 0   1    2    3   4    5    6    7   8    9   10
    const nsdf = [1, 0.5, -0.2, 0.3, 0.6, 0.4, 0.5, -0.1, 0.2, 0.9, 0.1];
    assert.deepEqual(keyMaxima(Float64Array.from(nsdf)), [4, 9]);
});

test('YIN: the difference function and its normalization agree with their definitions', () => {
    const x = [1, 3, 2, 5, 4, 1, 0, 2];
    // Start 1, width 3:
    // tau = 1: (3-2)^2 + (2-5)^2 + (5-4)^2 = 11
    // tau = 2: (3-5)^2 + (2-4)^2 + (5-1)^2 = 24
    // tau = 3: (3-4)^2 + (2-1)^2 + (5-0)^2 = 27
    assert.deepEqual([...differenceFunction(x, 1, 3, 3)], [0, 11, 24, 27]);
    assert.deepEqual([...cumulativeMeanNormalized(Float64Array.of(0, 11, 24, 27))], [1, 1, 48 / 35, 81 / 62]);
});

test('each method finds a pure sine to 1 cent, at each sample rate', () => {
    for (const sampleRate of [22050, 44100, 48000, 96000]) {
        for (const [name, hz] of Object.entries(STRINGS)) {
            const x = tone([[hz, 0.3, 0.4]], sampleRate, frameLength(sampleRate));
            for (const [method, find] of Object.entries(METHODS)) {
                assertCents(find(x, sampleRate), hz, 1, `${method}, ${name}, ${sampleRate} Hz`);
            }
        }
    }
});

test('the period methods find a harmonic tone to 1 cent, at each sample rate', () => {
    for (const sampleRate of [22050, 44100, 48000, 96000]) {
        for (const [name, hz] of Object.entries(STRINGS)) {
            const x = tone(harmonics(hz, 12), sampleRate, frameLength(sampleRate));
            for (const [method, find] of Object.entries(PERIODIC_METHODS)) {
                assertCents(find(x, sampleRate), hz, 1, `${method}, ${name}, ${sampleRate} Hz`);
            }
        }
    }
});

test('the scale and a constant offset of the input do not change the pitch', () => {
    const x = tone(harmonics(110, 8), 48000, 4096);
    for (const [method, find] of Object.entries(METHODS)) {
        const reference = find(x, 48000).hz;
        assertCents(find(x.map((v) => 1e-3 * v), 48000), reference, 1e-3, `${method}, scale`);
        assertCents(find(x.map((v) => v + 0.5), 48000), reference, 1e-3, `${method}, offset`);
    }
});

test('no octave error when partial 2 dominates or partial 1 is absent', () => {
    const cases = {
        'partial 2 is 10 dB above partial 1': (h) => (h === 2 ? 1 : 0.316 / h),
        'partial 1 is absent': (h) => (h === 1 ? 0 : 1 / h),
        'odd partials are 12 dB weaker': (h) => (h % 2 ? 0.25 : 1) / h,
    };
    for (const [label, amplitude] of Object.entries(cases)) {
        for (const [name, hz] of Object.entries(STRINGS)) {
            const x = tone(harmonics(hz, 12, amplitude), 48000, 4096);
            for (const [method, find] of Object.entries(PERIODIC_METHODS)) {
                assertCents(find(x, 48000), hz, 5, `${method}, ${name}, ${label}`);
            }
        }
    }
});

test('known limit: an octave error when the odd partials hold less than 5% of the power', () => {
    // At half of the period, the odd partials change sign. If they hold the power fraction q, the
    // NSDF is 1 - 2q there. This is above k = 0.9 for q < 0.05. The threshold of YIN gives the same
    // limit. A frame with so little odd power is near to a true note one octave higher.
    const x = tone(harmonics(110, 12, (h) => (h === 2 ? 1 : 0.1 / h)), 48000, 4096);
    for (const [method, find] of Object.entries(PERIODIC_METHODS)) {
        assertCents(find(x, 48000), 220, 5, method);
    }
});

test('the FFT peak makes an octave error when partial 2 dominates', () => {
    const x = tone(harmonics(110, 12, (h) => (h === 2 ? 1 : 0.316 / h)), 48000, 4096);
    assertCents(fftPeak(x, 48000), 220, 1, 'fftPeak');
});

test('the fit is exact for exact partials, and resists one wrong partial', () => {
    const [f0, b] = [110, 2e-4];
    const partials = Array.from({ length: 15 }, (_, i) => {
        const h = i + 1;
        return { h, hz: h * f0 * Math.sqrt(1 + b * h * h), sigma: 0.01 };
    });
    const exact = fitStiffString(partials);
    // The prior pulls B toward 0 by a small quantity, so the result is not exact to rounding error.
    assert.ok(Math.abs(cents(exact.hz, f0 * Math.sqrt(1 + b))) < 0.01);
    assert.ok(Math.abs(exact.b / b - 1) < 0.01);

    partials[6].hz *= 2 ** (30 / 1200);
    const disturbed = fitStiffString(partials);
    assert.ok(Math.abs(cents(disturbed.hz, f0 * Math.sqrt(1 + b))) < 1);
});

test('the fit finds partial 1 and B of a stiff string, where the period is biased', () => {
    for (const b of [5e-5, 2e-4, 5e-4]) {
        for (const [name, hz] of Object.entries(STRINGS)) {
            const f0 = hz / Math.sqrt(1 + b);
            const rows = harmonics(hz, 12).map(([, a, p], i) => {
                const h = i + 1;
                return [h * f0 * Math.sqrt(1 + b * h * h), a, p];
            });
            const estimate = mpmWithPartials(tone(rows, 48000, 4096), 48000);
            assertCents(estimate, hz, 0.5, `${name}, B = ${b}`);
            assert.ok(Math.abs(estimate.b - b) < 5e-5, `${name}, B = ${b}: found ${estimate.b}`);
            if (b === 5e-4) assert.ok(cents(mpm(tone(rows, 48000, 4096), 48000).hz, hz) > 2, name);
        }
    }
});

test('the high-pass filter has the gain of a Butterworth filter after the bilinear transform', () => {
    const [sampleRate, cutoff, length] = [8000, 40, 32000];
    for (const hz of [10, 20, 40, 82.4, 1000]) {
        const filter = createHighPass(sampleRate, cutoff);
        const y = filter(tone([[hz, 1, 0]], sampleRate, length)).slice(length / 2);
        const gain = Math.sqrt(2 * y.reduce((sum, v) => sum + (v * v) / y.length, 0));
        const ratio = Math.tan((Math.PI * cutoff) / sampleRate) / Math.tan((Math.PI * hz) / sampleRate);
        assert.ok(Math.abs(gain - 1 / Math.sqrt(1 + ratio ** 8)) < 2e-3, `${hz} Hz: ${gain}`);
    }
});

test('the high-pass filter gives the same result for one block and for many', () => {
    const x = tone(harmonics(110, 5), 48000, 1000);
    const filter = createHighPass(48000);
    const parts = [0, 128, 129, 700].map((start, i, all) => filter(x.slice(start, all[i + 1])));
    assert.deepEqual(parts.flatMap((p) => [...p]), [...createHighPass(48000)(x)]);
});

test('MPM fails with strong rumble at 8 Hz, and finds the pitch after the filter', () => {
    const x = tone([...harmonics(146.8, 8), [8, 5, 1]], 48000, 48000);
    const correct = (frame) => Math.abs(cents(mpm(frame, 48000)?.hz ?? 1, 146.8)) < 1;
    assert.equal(correct(x.slice(-4096)), false);
    assert.equal(correct(createHighPass(48000)(x).slice(-4096)), true);
});

test('silence and a constant have no pitch', () => {
    for (const level of [0, 0.25]) {
        const x = new Float64Array(4096).fill(level);
        assert.equal(mpm(x, 48000), null);
        assert.equal(yin(x, 48000), null);
        assert.equal(mpmWithPartials(x, 48000), null);
    }
    assert.equal(fftPeak(new Float64Array(4096), 48000), null);
});

test('white noise has a clarity below 0.5', () => {
    const normal = normalSource(uniformSource(5));
    for (let trial = 0; trial < 50; trial++) {
        const x = Float64Array.from({ length: 4096 }, normal);
        const estimate = mpmWithPartials(x, 48000);
        assert.ok(!estimate || estimate.clarity < 0.5, `trial ${trial}: ${estimate?.clarity}`);
    }
});

test('a frame that is too short for YIN gives no result', () => {
    assert.equal(yin(tone([[110, 1, 0]], 48000, 1024), 48000), null);
});

test('the predicted deviation of a spectral peak agrees with a simulation', () => {
    // One complex line on bin 0, and complex noise. Newton's method finds the peak of |X(f)|^2.
    const n = 256;
    const peakToFloor = 1000;
    const normal = normalSource(uniformSource(11));
    const time = Array.from({ length: n }, (_, i) => i - (n - 1) / 2);
    const window = time.map((t) => 0.5 + 0.5 * Math.cos((2 * Math.PI * t) / n));
    const sum = window.reduce((s, w) => s + w, 0);
    const energy = window.reduce((s, w) => s + w * w, 0);
    const noise = Math.sqrt((sum * sum) / energy / peakToFloor / 2);
    let square = 0;
    const trials = 4000;
    for (let trial = 0; trial < trials; trial++) {
        const re = window.map((w) => w * (1 + noise * normal()));
        const im = window.map((w) => w * noise * normal());
        const power = (bins) => {
            let a = 0;
            let b = 0;
            for (let i = 0; i < n; i++) {
                const angle = (2 * Math.PI * bins * time[i]) / n;
                a += re[i] * Math.cos(angle) + im[i] * Math.sin(angle);
                b += im[i] * Math.cos(angle) - re[i] * Math.sin(angle);
            }
            return a * a + b * b;
        };
        const step = 0.05;
        square += (step * parabolaVertex(power(-step), power(0), power(step)).offset) ** 2;
    }
    const measured = Math.sqrt(square / trials);
    // The standard error of a deviation from 4000 trials is 1.1%.
    assert.ok(Math.abs(measured / peakSigmaBins(peakToFloor) - 1) < 0.05, `measured ${measured}`);
});
