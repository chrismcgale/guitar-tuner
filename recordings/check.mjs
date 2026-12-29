/**
 * Check of the pitch methods on recorded notes: node recordings/check.mjs <folder>
 *
 * A recorded string has no exact known pitch. The reference is the frequency of partial 1 in the
 * right microphone, from a window of 0.5 s and with no string model. The methods get 85 ms from the
 * left microphone, at the centre of that window. The result is a difference between measurements of
 * one vibration, and not an absolute accuracy.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { normalSource, uniformSource } from '../bench/random.js';
import { GROSS_CENTS, rms, summarize } from '../bench/statistics.js';
import { addNoise, meanPower } from '../bench/strings.js';
import { frameLength } from '../src/app/frames.js';
import { median } from '../src/app/tracker.js';
import { cents, createHighPass, fftPeak, mpm, mpmWithPartials, yin } from '../src/pitch/index.js';
import { findPartials, fitStiffString } from '../src/pitch/partials.js';
import { readAiff } from '../tools/aiff.js';
import { RECORDINGS } from './files.js';
import { findPlucks, identifyNote, measureLine } from './notes.js';

const METHODS = { fftPeak, yin, mpm, fit: mpmWithPartials };
const CENTRE_S = 0.35;
const REFERENCE_S = 0.5;
/** The two microphones must agree on partial 1, or the note has no usable reference. */
const MAX_DISAGREEMENT_CENTS = 1;
const ADDED_NOISE_DB = 20;

const folder = process.argv[2];
if (!folder) {
    console.error('Usage: node recordings/check.mjs <folder>');
    process.exit(2);
}

/** Samples around a centre time. */
function cut(x, centreS, length, sampleRate) {
    const start = Math.round(centreS * sampleRate - length / 2);
    return x.slice(start, start + length);
}

/**
 * The partials of the long window, the fitted string, and the RMS distance between them in cents.
 */
function fitLongWindow(frame, sampleRate, hz) {
    const partials = findPartials(frame, sampleRate, hz);
    if (partials.length < 4) return { partials, scatter: null };
    const { f0, b } = fitStiffString(partials);
    const scatter = rms(partials.map((p) => cents(p.hz, p.h * f0 * Math.sqrt(1 + b * p.h * p.h))));
    return { partials, f0, b, scatter };
}

function checkRecording(recording) {
    const { sampleRate, channels } = readAiff(readFileSync(path.join(folder, recording.file)));
    // The tuner has the same filter. The chamber has strong rumble below 20 Hz.
    const [left, right] = channels.map((x) => createHighPass(sampleRate)(x));
    const unfiltered = channels[0];
    const long = Math.round(REFERENCE_S * sampleRate);
    const notes = findPlucks(left, sampleRate).map((pluck) => {
        const centre = pluck + CENTRE_S;
        const rightLong = cut(right, centre, long, sampleRate);
        const leftLong = cut(left, centre, long, sampleRate);
        const { midi, nominal } = identifyNote(rightLong, sampleRate, recording);
        const reference = measureLine(rightLong, nominal, sampleRate).hz;
        const other = measureLine(leftLong, nominal, sampleRate).hz;
        const frame = cut(left, centre, frameLength(sampleRate), sampleRate);
        const normal = normalSource(uniformSource(Math.round(1000 * pluck) + 7919 * midi));
        const noisy = addNoise(frame, ADDED_NOISE_DB, normal);
        const run = (x) =>
            Object.entries(METHODS).map(([name, find]) => [name, find(x, sampleRate)]);
        const difference = (e) => e && cents(e.hz, reference);
        const longFit = fitLongWindow(leftLong, sampleRate, other);
        return {
            longFit,
            scatter: longFit.scatter,
            dynamic: recording.dynamic,
            string: recording.string,
            midi,
            level: meanPower(leftLong),
            pluck,
            reference,
            disagreement: cents(other, reference),
            // The pitch falls after a pluck. This is the change between the halves of the window.
            glide: cents(
                measureLine(rightLong.slice(long >> 1), nominal, sampleRate).hz,
                measureLine(rightLong.slice(0, long >> 1), nominal, sampleRate).hz,
            ),
            b: mpmWithPartials(frame, sampleRate)?.b ?? null,
            clean: Object.fromEntries(run(frame).map(([name, e]) => [name, difference(e)])),
            unfiltered: difference(mpm(cut(unfiltered, centre, frame.length, sampleRate), sampleRate)),
            noisy: Object.fromEntries(run(noisy).map(([name, e]) => [name, difference(e)])),
        };
    });
    // The finger that stops a string also makes a sound. The loudest event is the pluck.
    const byNote = Map.groupBy(notes, (n) => n.midi);
    return [...byNote.values()].map((same) => same.reduce((a, b) => (b.level > a.level ? b : a)));
}

const notes = RECORDINGS.flatMap(checkRecording);
const used = notes.filter((n) => Math.abs(n.disagreement) <= MAX_DISAGREEMENT_CENTS);

const expected = RECORDINGS.reduce((sum, r) => sum + r.lastMidi - r.firstMidi + 1, 0);
const isGross = (v) => v === null || Math.abs(v) > GROSS_CENTS;
const lines = [];
const say = (text) => lines.push(text);
say(`Notes in the recordings: ${expected}. Notes found: ${notes.length}. Notes with a usable reference: ${used.length}.`);
say(`Difference between the two microphones, partial 1, 0.5 s: ${rms(used.map((n) => n.disagreement)).toFixed(3)} cents RMS`);
say(`Change of the pitch between the halves of the window: median ${median(used.map((n) => n.glide)).toFixed(2)} cents`);
const scatters = used.map((n) => n.scatter).filter((s) => s !== null);
say(`Distance of the partials from the fitted string, 0.5 s: median ${median(scatters).toFixed(2)} cents RMS`);
say(`MPM without the high-pass filter: ${used.filter((n) => isGross(n.unfiltered)).length} gross errors of ${used.length}`);
say('');
say(`Change of the result when white noise is added at ${ADDED_NOISE_DB} dB (no reference is necessary)`);
say('method    median |d|    RMS   notes');
for (const method of Object.keys(METHODS)) {
    const pairs = used.map((n) => [n.clean[method], n.noisy[method]]);
    const changes = pairs.filter((p) => !p.some(isGross)).map(([a, b]) => b - a);
    const cells = [median(changes.map(Math.abs)), rms(changes)].map((v) => v.toFixed(2).padStart(8));
    say(`${method.padEnd(8)} ${cells.join(' ')} ${String(changes.length).padStart(6)}`);
}
for (const [condition, label] of [
    ['clean', 'recording as it is'],
    ['noisy', `recording with added white noise, SNR ${ADDED_NOISE_DB} dB`],
]) {
    say('');
    say(`Difference from the reference, ${label}`);
    say('string  notes  method    median |d|    RMS     bias   gross');
    for (const string of ['all', ...new Set(RECORDINGS.map((r) => r.string))]) {
        const group = used.filter((n) => string === 'all' || n.string === string);
        for (const method of Object.keys(METHODS)) {
            const values = group.map((n) => n[condition][method]);
            const s = summarize(values);
            const kept = values.filter((v) => v !== null && Math.abs(v) <= GROSS_CENTS).map(Math.abs);
            const cells = [median(kept), s.rms, s.bias].map((v) => (Number.isFinite(v) ? v.toFixed(2) : '-').padStart(8));
            const gross = Math.round(s.grossRate * s.trials);
            say(`${string.padEnd(6)} ${String(group.length).padStart(6)}  ${method.padEnd(8)} ${cells.join(' ')} ${String(gross).padStart(6)}`);
        }
    }
}
console.log(lines.join('\n'));

const results = new URL('results/', import.meta.url);
mkdirSync(results, { recursive: true });
writeFileSync(new URL('summary.txt', results), `${lines.join('\n')}\n`);
const columns = ['dynamic', 'string', 'midi', 'pluck', 'reference', 'disagreement', 'glide', 'scatter', 'b'];
const names = ['dynamic', 'string', 'midi', 'pluck_s', 'reference_hz', 'microphones_cents', 'glide_cents', 'scatter_cents', 'b'];
const conditions = ['clean', 'noisy'].flatMap((c) => Object.keys(METHODS).map((m) => [c, m]));
const show = (v) => (typeof v === 'number' && !Number.isInteger(v) ? String(Number(v.toPrecision(6))) : v ?? '');
writeFileSync(
    new URL('notes.csv', results),
    [
        [...names, ...conditions.map(([c, m]) => `${m}_${c}_cents`)].join(),
        ...notes.map((n) => [...columns.map((c) => show(n[c])), ...conditions.map(([c, m]) => show(n[c][m]))].join()),
    ].join('\n') + '\n',
);

// One example for the README: the note whose scatter is the median, so the choice is not mine.
const ranked = used.filter((n) => n.scatter !== null).toSorted((a, b) => a.scatter - b.scatter);
const example = ranked[ranked.length >> 1];
const { partials, f0, b } = example.longFit;
writeFileSync(
    new URL('example.json', results),
    `${JSON.stringify({ dynamic: example.dynamic, string: example.string, midi: example.midi, f0, b, scatter: example.scatter, mpmHz: example.reference * 2 ** (example.clean.mpm / 1200), partials }, null, 4)}\n`,
);
