import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAiff } from '../tools/aiff.js';
import { readWav, writeWav } from '../tools/wav.js';

test('a WAV file keeps the samples to one step of 16 bits', () => {
    const x = Array.from({ length: 999 }, (_, n) => 0.9 * Math.sin(n));
    const { sampleRate, channels } = readWav(writeWav(x, 44100));
    assert.equal(sampleRate, 44100);
    assert.equal(channels.length, 1);
    channels[0].forEach((v, n) => assert.ok(Math.abs(v - x[n]) < 2 ** -14));
});

test('the WAV header has the bytes that the format specifies', () => {
    const file = writeWav([0, 1, -1], 48000);
    const expected =
        '52494646' + '2a000000' + '57415645' + '666d7420' + '10000000' + '0100' + '0100' +
        '80bb0000' + '00770100' + '0200' + '1000' + '64617461' + '06000000' + '0000' + 'ff7f' + '0180';
    assert.equal(file.toString('hex'), expected);
});

test('an AIFF file with 24 bits and two channels', () => {
    const file = Buffer.from(
        '464f524d' + '0000003a' + '41494646' +
        // COMM: 2 channels, 2 frames, 24 bits, 44100 Hz as an 80-bit float.
        '434f4d4d' + '00000012' + '0002' + '00000002' + '0018' + '400eac44000000000000' +
        // SSND: offset 0, block size 0, then L, R, L, R.
        '53534e44' + '00000014' + '00000000' + '00000000' + '400000' + 'c00000' + '000001' + '800000',
        'hex',
    );
    const { sampleRate, channels } = readAiff(file);
    assert.equal(sampleRate, 44100);
    assert.deepEqual([...channels[0]], [0.5, 2 ** -23]);
    assert.deepEqual([...channels[1]], [-0.5, -1]);
});

test('a file of a different type is an error', () => {
    assert.throws(() => readWav(Buffer.alloc(64)));
    assert.throws(() => readAiff(Buffer.alloc(64)));
});
