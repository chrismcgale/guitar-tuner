/**
 * Worker: audio blocks in, one pitch result for each frame out. The pitch methods take longer than
 * one audio block, so they must not run on the audio thread.
 */
import { createHighPass, mpmWithPartials } from '../pitch/index.js';
import { inspectFrame } from './analysis.js';
import { createFramer, frameLength } from './frames.js';

let addBlock = null;
/** True while the "Look inside" view is open. Its results cost about one more analysis. */
let inspect = false;

self.onmessage = ({ data }) => {
    if (data.inspect !== undefined) {
        inspect = data.inspect;
    } else if (data.sampleRate) {
        const highPass = createHighPass(data.sampleRate);
        const addToFrame = createFramer(frameLength(data.sampleRate), (frame) => {
            const result = analyse(frame, data.sampleRate);
            const inside = result.inside;
            self.postMessage(result, inside ? [inside.wave.buffer, inside.nsdf.buffer, inside.spectrum.buffer] : []);
        });
        addBlock = (block) => addToFrame(highPass(block));
    } else {
        addBlock?.(data.block);
    }
};

/** @param {Float32Array} frame @param {number} sampleRate */
function analyse(frame, sampleRate) {
    let power = 0;
    for (const v of frame) power += (v * v) / frame.length;
    const estimate = mpmWithPartials(frame, sampleRate);
    return {
        levelDb: 10 * Math.log10(power),
        hz: estimate?.hz ?? null,
        clarity: estimate?.clarity ?? 0,
        b: estimate?.b ?? null,
        inside: inspect ? inspectFrame(frame, sampleRate) : undefined,
    };
}
