/**
 * WAV files: PCM with 16, 24 or 32 bits, and 32-bit float.
 */

/**
 * @param {Buffer} data
 * @returns {{ sampleRate: number, channels: Float64Array[] }} samples from -1 to 1
 */
export function readWav(data) {
    if (data.toString('latin1', 0, 4) !== 'RIFF' || data.toString('latin1', 8, 12) !== 'WAVE') {
        throw new Error('This is not a WAV file');
    }
    let format = null;
    for (let at = 12; at + 8 <= data.length; ) {
        const id = data.toString('latin1', at, at + 4);
        const size = data.readUInt32LE(at + 4);
        const body = data.subarray(at + 8, Math.min(at + 8 + size, data.length));
        if (id === 'fmt ') {
            const tag = body.readUInt16LE(0);
            format = {
                // In the extensible format, the true tag is the start of the sub-format.
                tag: tag === 0xfffe ? body.readUInt16LE(24) : tag,
                channelCount: body.readUInt16LE(2),
                sampleRate: body.readUInt32LE(4),
                bytes: body.readUInt16LE(14) / 8,
            };
        }
        if (id === 'data') {
            if (!format) throw new Error('The WAV file has data before its format');
            return { sampleRate: format.sampleRate, channels: decode(body, format) };
        }
        // A chunk with an odd size has one byte of padding.
        at += 8 + size + (size % 2);
    }
    throw new Error('The WAV file has no data');
}

/**
 * @param {Buffer} body
 * @param {{ tag: number, channelCount: number, bytes: number }} format
 * @returns {Float64Array[]}
 */
function decode(body, { tag, channelCount, bytes }) {
    const isFloat = tag === 3 && bytes === 4;
    if (!isFloat && !(tag === 1 && [2, 3, 4].includes(bytes))) {
        throw new Error(`WAV format ${tag} with ${8 * bytes} bits is not supported`);
    }
    const length = Math.floor(body.length / (channelCount * bytes));
    const scale = 2 ** (1 - 8 * bytes);
    return Array.from({ length: channelCount }, (_, channel) =>
        Float64Array.from({ length }, (_, n) => {
            const at = (n * channelCount + channel) * bytes;
            return isFloat ? body.readFloatLE(at) : body.readIntLE(at, bytes) * scale;
        }),
    );
}

/**
 * One channel with 16 bits. Samples outside of -1 to 1 are clipped.
 * @param {ArrayLike<number>} samples
 * @param {number} sampleRate
 * @returns {Buffer}
 */
export function writeWav(samples, sampleRate) {
    const data = Buffer.alloc(44 + 2 * samples.length);
    data.write('RIFF', 0, 'latin1');
    data.writeUInt32LE(36 + 2 * samples.length, 4);
    data.write('WAVEfmt ', 8, 'latin1');
    data.writeUInt32LE(16, 16);
    data.writeUInt16LE(1, 20);
    data.writeUInt16LE(1, 22);
    data.writeUInt32LE(sampleRate, 24);
    data.writeUInt32LE(2 * sampleRate, 28);
    data.writeUInt16LE(2, 32);
    data.writeUInt16LE(16, 34);
    data.write('data', 36, 'latin1');
    data.writeUInt32LE(2 * samples.length, 40);
    for (let n = 0; n < samples.length; n++) {
        const clipped = Math.max(-1, Math.min(1, samples[n]));
        data.writeInt16LE(Math.round(32767 * clipped), 44 + 2 * n);
    }
    return data;
}
