/**
 * Worker: audio blocks in, one pitch result for each frame out. The pitch methods take longer than
 * one audio block, so they must not run on the audio thread.
 */
import { createHighPass, mpmWithPartials } from '../pitch/index.js';
import { inspectFrame } from './analysis.js';
import { createFramer, frameLength } from './frames.js';
import { SYNTH, syntheticPluck } from './synth.js';

let addBlock = null;
/** The example stops as soon as a real source starts, so that it cannot delay the tuner. */
let isExampleWanted = true;

self.onmessage = ({ data }) => {
    if (data.example) {
        sendExample(data.example);
    } else if (data.sampleRate) {
        isExampleWanted = false;
        const highPass = createHighPass(data.sampleRate);
        const addToFrame = createFramer(frameLength(data.sampleRate), (frame) => {
            post(analyse(frame, data.sampleRate));
        });
        addBlock = (block) => addToFrame(highPass(block));
    } else {
        addBlock?.(data.block);
    }
};

/**
 * The graphs before the player starts: the same analysis of a synthetic pluck, computed and not
 * played. It ends half a second after the third pluck, so the last frame shows a clear note. It
 * waits after each few frames, so that the messages of a real source can arrive.
 * @param {number} hz
 */
async function sendExample(hz) {
    const rate = SYNTH.sampleRate;
    const pluck = syntheticPluck(hz, rate);
    const highPass = createHighPass(rate);
    const addToFrame = createFramer(frameLength(rate), (frame) => post({ ...analyse(frame, rate), example: true }));
    const length = 2 * pluck.length + rate / 2;
    const block = 8 * 1024;
    for (let at = 0; at < length && isExampleWanted; ) {
        const from = at % pluck.length;
        const part = pluck.subarray(from, Math.min(from + block, pluck.length, from + length - at));
        addToFrame(highPass(part));
        at += part.length;
        await new Promise((resolve) => setTimeout(resolve));
    }
}

function post(result) {
    const { wave, nsdf, spectrum } = result.inside;
    self.postMessage(result, [wave.buffer, nsdf.buffer, spectrum.buffer]);
}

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
        // For the graphs. It costs about one more analysis of the frame.
        inside: inspectFrame(frame, sampleRate),
    };
}
