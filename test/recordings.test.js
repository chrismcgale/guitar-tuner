import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalSource, uniformSource } from '../bench/random.js';
import { cents } from '../src/pitch/index.js';
import { findPlucks, identifyNote, measureLine } from '../recordings/notes.js';

const SAMPLE_RATE = 24000;

/** Plucks at the given times. Partial 2 is stronger than partial 1, as in a real low string. */
function recording(plucks, seconds) {
    const normal = normalSource(uniformSource(4));
    return Float64Array.from({ length: seconds * SAMPLE_RATE }, (_, n) => {
        const t = n / SAMPLE_RATE;
        const last = plucks.findLast(({ at }) => at <= t);
        const noise = 1e-5 * normal();
        if (!last) return noise;
        const angle = 2 * Math.PI * last.hz * (t - last.at);
        return noise + 0.1 * Math.exp(-3 * (t - last.at)) * (0.4 * Math.sin(angle) + Math.sin(2 * angle));
    });
}

test('the reference measurement finds a line to 0.01 cent, away from its first guess', () => {
    const x = Float64Array.from({ length: SAMPLE_RATE / 2 }, (_, n) => Math.sin((2 * Math.PI * 111 * n) / SAMPLE_RATE));
    assert.ok(Math.abs(cents(measureLine(x, 110, SAMPLE_RATE).hz, 111)) < 0.01);
});

test('the note finder gives the time and the note of each pluck', () => {
    const x = recording([{ at: 1, hz: 82.4 }, { at: 4, hz: 87.3 }], 6);
    const plucks = findPlucks(x, SAMPLE_RATE);
    assert.equal(plucks.length, 2);
    [[1, 40], [4, 41]].forEach(([at, midi], i) => {
        assert.ok(Math.abs(plucks[i] - at) < 0.05, `${plucks[i]} s`);
        const start = Math.round((at + 0.1) * SAMPLE_RATE);
        const frame = x.slice(start, start + SAMPLE_RATE / 2);
        assert.equal(identifyNote(frame, SAMPLE_RATE, { firstMidi: 40, lastMidi: 47 }).midi, midi);
    });
});
