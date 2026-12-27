import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalSource, uniformSource } from '../bench/random.js';
import { autocorrelation, fft, ifft, nextPowerOfTwo, powerSpectrum } from '../src/pitch/fft.js';

const normal = normalSource(uniformSource(101));
const randomVector = (n) => Float64Array.from({ length: n }, normal);

function largestDifference(a, b) {
    assert.equal(a.length, b.length);
    return a.reduce((worst, v, i) => Math.max(worst, Math.abs(v - b[i])), 0);
}

/** The definition of the DFT, in O(n^2). */
function directDft(re, im) {
    const n = re.length;
    const outRe = new Float64Array(n);
    const outIm = new Float64Array(n);
    for (let k = 0; k < n; k++) {
        for (let i = 0; i < n; i++) {
            const angle = (-2 * Math.PI * ((i * k) % n)) / n;
            outRe[k] += re[i] * Math.cos(angle) - im[i] * Math.sin(angle);
            outIm[k] += re[i] * Math.sin(angle) + im[i] * Math.cos(angle);
        }
    }
    return [outRe, outIm];
}

test('the FFT agrees with the direct DFT for each size from 1 to 512', () => {
    for (let n = 1; n <= 512; n *= 2) {
        const re = randomVector(n);
        const im = randomVector(n);
        const [expectedRe, expectedIm] = directDft(re, im);
        fft(re, im);
        assert.ok(largestDifference(re, expectedRe) < 1e-10, `real part, size ${n}`);
        assert.ok(largestDifference(im, expectedIm) < 1e-10, `imaginary part, size ${n}`);
    }
});

test('the inverse transform returns the input', () => {
    const re = randomVector(4096);
    const im = randomVector(4096);
    const [a, b] = [re.slice(), im.slice()];
    fft(a, b);
    ifft(a, b);
    assert.ok(largestDifference(a, re) < 1e-12);
    assert.ok(largestDifference(b, im) < 1e-12);
});

test('the FFT keeps the energy (Parseval)', () => {
    const x = randomVector(8192);
    const im = new Float64Array(8192);
    const energy = x.reduce((sum, v) => sum + v * v, 0);
    fft(x, im);
    const spectral = x.reduce((sum, v, k) => sum + v * v + im[k] * im[k], 0) / 8192;
    assert.ok(Math.abs(spectral / energy - 1) < 1e-12);
});

test('the power spectrum of a cosine on a bin has one line of (N/2)^2', () => {
    const x = Float64Array.from({ length: 256 }, (_, n) => Math.cos((2 * Math.PI * 10 * n) / 256));
    const power = powerSpectrum(x, 256);
    assert.equal(power.length, 129);
    power.forEach((p, k) => assert.ok(Math.abs(p - (k === 10 ? 128 ** 2 : 0)) < 1e-9, `bin ${k}`));
});

test('the autocorrelation agrees with the direct sum', () => {
    for (const [n, maxLag] of [[1, 0], [7, 6], [100, 99], [1000, 400], [2048, 2047]]) {
        const x = randomVector(n);
        const direct = Float64Array.from({ length: maxLag + 1 }, (_, tau) => {
            let sum = 0;
            for (let j = 0; j + tau < n; j++) sum += x[j] * x[j + tau];
            return sum;
        });
        assert.ok(largestDifference(autocorrelation(x, maxLag), direct) < 1e-9 * direct[0], `n = ${n}`);
    }
});

test('a size that is not a power of two is an error', () => {
    assert.throws(() => fft(new Float64Array(12), new Float64Array(12)), RangeError);
    assert.equal(nextPowerOfTwo(4096), 4096);
    assert.equal(nextPowerOfTwo(4097), 8192);
});
