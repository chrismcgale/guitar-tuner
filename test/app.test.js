import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFramer, frameLength } from '../src/app/frames.js';
import { nearestNote, nearestString, noteHz, noteName, TUNINGS } from '../src/app/notes.js';
import { createTracker, median, TRACKER } from '../src/app/tracker.js';

test('note names and frequencies agree with the published equal temperament', () => {
    const published = { 40: ['E2', 82.4069], 45: ['A2', 110], 50: ['D3', 146.8324], 55: ['G3', 195.9977], 59: ['B3', 246.9417], 60: ['C4', 261.6256], 64: ['E4', 329.6276] };
    for (const [midi, [name, hz]] of Object.entries(published)) {
        assert.equal(noteName(Number(midi)), name);
        assert.ok(Math.abs(noteHz(Number(midi), 440) - hz) < 1e-4, name);
        assert.equal(nearestNote(hz * 1.02, 440), Number(midi));
    }
    assert.equal(noteHz(57, 442), 221);
});

test('each tuning has six strings from low to high', () => {
    for (const { label, midi } of Object.values(TUNINGS)) {
        assert.equal(midi.length, 6, label);
        assert.deepEqual(midi.toSorted((a, b) => a - b), midi, label);
    }
    assert.deepEqual(TUNINGS.dadgad.midi.map(noteName), ['D2', 'A2', 'D3', 'G3', 'A3', 'D4']);
});

test('automatic detection selects the nearest string in cents', () => {
    const { midi } = TUNINGS.standard;
    midi.forEach((m, i) => {
        for (const offset of [-1.5, 0, 1.5]) assert.equal(nearestString(noteHz(m + offset, 440), midi, 440), i);
    });
    // The geometric mean of E2 and A2 is 95.21 Hz.
    assert.equal(nearestString(95.1, midi, 440), 0);
    assert.equal(nearestString(95.3, midi, 440), 1);
});

test('the framer makes frames with half overlap from blocks of any size', () => {
    for (const blockLength of [1, 3, 8, 20]) {
        const frames = [];
        const add = createFramer(8, (frame) => frames.push([...frame]));
        for (let at = 0; at < 24; at += blockLength) {
            const length = Math.min(blockLength, 24 - at);
            add(Float32Array.from({ length }, (_, i) => at + i));
        }
        const expected = [0, 4, 8, 12, 16].map((start) => Array.from({ length: 8 }, (_, i) => start + i));
        assert.deepEqual(frames, expected, `blocks of ${blockLength}`);
    }
    assert.equal(frameLength(48000), 4096);
    assert.ok(Math.abs(frameLength(44100) / 44100 - 4096 / 48000) < 1e-4);
});

const tone = (hz) => ({ hz, clarity: 0.98, levelDb: -20, b: 1e-4 });
const noise = { hz: 300, clarity: 0.3, levelDb: -40, b: null };
const silence = { hz: null, clarity: 0, levelDb: -Infinity, b: null };

test('the tracker shows no pitch for silence, noise or a level that is too low', () => {
    for (const frame of [silence, noise, { ...tone(110), levelDb: TRACKER.minLevelDb - 1 }]) {
        const track = createTracker();
        for (let i = 0; i < 10; i++) assert.equal(track(frame), null);
    }
});

test('the tracker shows a pitch after two frames, and removes it after four frames of silence', () => {
    const track = createTracker();
    assert.equal(track(tone(110)), null);
    assert.equal(track(tone(110)).hz, 110);
    for (let i = 0; i < 3; i++) assert.equal(track(silence).hz, 110);
    assert.equal(track(silence), null);
});

test('the tracker ignores one octave error, and follows a new note', () => {
    const track = createTracker();
    for (let i = 0; i < 5; i++) track(tone(110));
    assert.equal(track(tone(220)).hz, 110);
    assert.equal(track(tone(110)).hz, 110);
    track(tone(147));
    track(tone(147));
    assert.equal(track(tone(147)).hz, 147);
});

test('a new note needs two frames that agree with each other', () => {
    const track = createTracker();
    for (let i = 0; i < 3; i++) track(tone(82));
    assert.equal(track(tone(200)).hz, 82);
    assert.equal(track(tone(400)).hz, 82);
    assert.equal(track(tone(401)).hz, 400.5);
});

test('automatic detection gives no string for a sound far from all strings', () => {
    const { midi } = TUNINGS.standard;
    assert.equal(nearestString(1000, midi, 440), null);
    assert.equal(nearestString(40, midi, 440), null);
    assert.equal(nearestString(noteHz(64 + 2.9, 440), midi, 440), 5);
    assert.equal(nearestString(noteHz(64 + 3.1, 440), midi, 440), null);
});

test('the median', () => {
    assert.equal(median([5, 1, 9]), 5);
    assert.equal(median([4, 1, 9, 2]), 3);
});
