/**
 * AIFF files with uncompressed PCM of 16 or 24 bits.
 */

/**
 * @param {Buffer} data
 * @returns {{ sampleRate: number, channels: Float64Array[] }} samples from -1 to 1
 */
export function readAiff(data) {
    const type = data.toString('latin1', 8, 12);
    if (data.toString('latin1', 0, 4) !== 'FORM' || type !== 'AIFF') {
        throw new Error('This is not an uncompressed AIFF file');
    }
    let format = null;
    let sound = null;
    for (let at = 12; at + 8 <= data.length; ) {
        const id = data.toString('latin1', at, at + 4);
        const size = data.readUInt32BE(at + 4);
        const body = data.subarray(at + 8, Math.min(at + 8 + size, data.length));
        if (id === 'COMM') {
            format = {
                channelCount: body.readInt16BE(0),
                bytes: Math.ceil(body.readInt16BE(6) / 8),
                sampleRate: readExtended(body.subarray(8, 18)),
            };
        }
        // The sound starts after an offset and a block size, which are 4 bytes each.
        if (id === 'SSND') sound = body.subarray(8 + body.readUInt32BE(0));
        at += 8 + size + (size % 2);
    }
    if (!format || !sound) throw new Error('The AIFF file is not complete');
    const { channelCount, bytes, sampleRate } = format;
    if (![2, 3].includes(bytes)) throw new Error(`${8 * bytes} bits are not supported`);
    const length = Math.floor(sound.length / (channelCount * bytes));
    const scale = 2 ** (1 - 8 * bytes);
    const channels = Array.from({ length: channelCount }, (_, channel) =>
        Float64Array.from(
            { length },
            (_, n) => sound.readIntBE((n * channelCount + channel) * bytes, bytes) * scale,
        ),
    );
    return { sampleRate, channels };
}

/**
 * An 80-bit extended float: sign and 15 exponent bits, then a 64-bit mantissa with its integer bit.
 * @param {Buffer} bytes
 */
function readExtended(bytes) {
    const exponent = (bytes.readUInt16BE(0) & 0x7fff) - 16383;
    return Number(bytes.readBigUInt64BE(2)) * 2 ** (exponent - 63);
}
