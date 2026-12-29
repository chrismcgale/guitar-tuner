/**
 * Audio thread: collect 1024 samples of the microphone, then send them. Nothing else runs here.
 */
class Capture extends AudioWorkletProcessor {
    #block = new Float32Array(1024);
    #filled = 0;

    process([input]) {
        const samples = input[0];
        if (!samples) return true;
        // 1024 is a multiple of the 128 samples that the browser gives in each call.
        this.#block.set(samples, this.#filled);
        this.#filled += samples.length;
        if (this.#filled === this.#block.length) {
            this.port.postMessage(this.#block, [this.#block.buffer]);
            this.#block = new Float32Array(1024);
            this.#filled = 0;
        }
        return true;
    }
}

registerProcessor('capture', Capture);
