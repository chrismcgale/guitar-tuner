/**
 * A synthetic plucked string, so the page works without a microphone. It is a sum of the partials of
 * a stiff string, f_h = h f1 sqrt((1 + B h^2) / (1 + B)). The high partials start weaker and decay
 * faster. This model is separate from the fit in src/pitch, which does not know these amplitudes.
 */
export const SYNTH = Object.freeze({
    sampleRate: 48000,
    b: 1e-4,
    /** The pitch of the pluck, so that the tuner has something to say. */
    offsetCents: -12,
    seconds: 3,
    partials: 20,
    /** Position of the finger, as a fraction of the string length. */
    pluckAt: 0.13,
});

const BLOCK = 1024;

/** Amplitude falls by exp(-decay t). @param {number} h */
export const decayPerSecond = (h) => 0.5 + 0.2 * h;

/** @param {number} hz  frequency of partial 1 @returns {Float32Array} one pluck */
export function syntheticPluck(hz, sampleRate = SYNTH.sampleRate) {
    const x = new Float32Array(SYNTH.seconds * sampleRate);
    for (let h = 1; h <= SYNTH.partials; h++) {
        const f = h * hz * Math.sqrt((1 + SYNTH.b * h * h) / (1 + SYNTH.b));
        if (f >= sampleRate / 2) break;
        const amplitude = Math.sin(Math.PI * h * SYNTH.pluckAt) / h;
        for (let n = 0; n < x.length; n++) {
            const t = n / sampleRate;
            x[n] += amplitude * Math.exp(-decayPerSecond(h) * t) * Math.sin(2 * Math.PI * f * t);
        }
    }
    const peak = x.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    // A short rise and fall prevent clicks.
    const ramp = 0.005 * sampleRate;
    return x.map((v, n) => ((0.3 * v) / peak) * Math.min(1, n / ramp, (x.length - n) / ramp));
}

/**
 * Pluck again and again: send the samples to the Worker at the rate of real time, and play them.
 * @param {AudioContext} context  made by the click, and closed by the returned function
 * @param {Worker} worker
 * @param {number} hz
 * @returns {() => void} a function that stops the string
 */
export function startSynth(context, worker, hz) {
    const pluck = syntheticPluck(hz);
    const buffer = context.createBuffer(1, pluck.length, SYNTH.sampleRate);
    buffer.copyToChannel(pluck, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(context.destination);
    source.start();

    worker.postMessage({ sampleRate: SYNTH.sampleRate });
    const started = performance.now();
    let sent = 0;
    const timer = setInterval(() => {
        const due = ((performance.now() - started) / 1000) * SYNTH.sampleRate;
        // A hidden page runs timers rarely. Do not send the samples that it missed.
        sent = Math.max(sent, due - SYNTH.sampleRate / 4);
        while (sent + BLOCK <= due) {
            const block = Float32Array.from({ length: BLOCK }, (_, i) => pluck[(Math.floor(sent) + i) % pluck.length]);
            worker.postMessage({ block }, [block.buffer]);
            sent += BLOCK;
        }
    }, 20);
    return () => {
        clearInterval(timer);
        context.close();
    };
}
