import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectFrame } from '../src/app/analysis.js';
import { decayPerSecond, SYNTH, syntheticPluck } from '../src/app/synth.js';

const RATE = 48000;
const cents = (a, b) => 1200 * Math.log2(a / b);

test('the spectrum gives a sine of amplitude 0.5 a level of -6.02 dB', () => {
    const frame = Float32Array.from({ length: 4096 }, (_, n) => 0.5 * Math.sin((2 * Math.PI * 440 * n) / RATE));
    const { spectrum, binHz } = inspectFrame(frame, RATE);
    const peak = spectrum.indexOf(Math.max(...spectrum));
    // The scalloping loss of a Hann window with four times zero padding is below 0.1 dB.
    assert.ok(Math.abs(spectrum[peak] - 20 * Math.log10(0.5)) < 0.1, `${spectrum[peak]}`);
    assert.ok(Math.abs(peak * binHz - 440) <= binHz);
});

test('the analysis of the synthetic pluck finds its pitch, its stiffness and the decay of partial 1', () => {
    const hz = 110;
    const x = syntheticPluck(hz);
    const at = (seconds) => inspectFrame(x.subarray(seconds * RATE, seconds * RATE + 4096), RATE);
    const [early, late] = [at(0.5), at(1.5)];
    assert.ok(Math.abs(cents(early.fit.hz, hz)) < 1, `${early.fit.hz}`);
    assert.ok(Math.abs(early.fit.b / SYNTH.b - 1) < 0.2, `${early.fit.b}`);
    // Amplitude exp(-d t) falls by 20 log10(e) d = 8.686 d decibels each second.
    const fall = early.partials[0].db - late.partials[0].db;
    assert.ok(Math.abs(fall - 8.686 * decayPerSecond(1)) < 0.3, `${fall}`);
});
