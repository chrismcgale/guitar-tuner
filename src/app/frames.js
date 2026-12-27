/**
 * Overlapping frames from a stream of audio blocks.
 */

/** 4096 samples at 48 kHz: 85 ms, or seven periods of E2. The frame moves by half of its length. */
export const frameLength = (sampleRate) => 2 * Math.round((2048 / 48000) * sampleRate);

/**
 * @param {number} length
 * @param {(frame: Float32Array) => void} onFrame  the frame is only valid during the call
 * @returns {(block: Float32Array | Float64Array) => void}
 */
export function createFramer(length, onFrame) {
    const frame = new Float32Array(length);
    const hop = length / 2;
    let filled = 0;
    return (block) => {
        for (let at = 0; at < block.length; ) {
            const count = Math.min(length - filled, block.length - at);
            frame.set(block.subarray(at, at + count), filled);
            filled += count;
            at += count;
            if (filled === length) {
                onFrame(frame);
                frame.copyWithin(0, hop);
                filled = hop;
            }
        }
    };
}
