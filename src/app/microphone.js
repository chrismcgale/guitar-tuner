/**
 * Microphone to Worker. The audio goes from the audio thread to the Worker, and no further.
 */

/**
 * The page loads the worklet with its other files, so a start of the microphone makes no request.
 * @returns {Promise<string>}
 */
export async function loadWorklet() {
    const response = await fetch(new URL('capture-worklet.js', import.meta.url));
    if (!response.ok) throw new Error('The audio code did not load');
    return URL.createObjectURL(await response.blob());
}

/**
 * @param {AudioContext} context  made by the click, and closed by the returned function
 * @param {string} workletUrl
 * @param {Worker} worker
 * @param {{ onEnd: () => void, onLive: (live: boolean) => void }} on
 *     onEnd: the device stopped, for example because it was unplugged.
 *     onLive: the audio paused or continued, for example for a phone call or a muted device.
 * @returns {Promise<() => void>} a function that stops the microphone
 */
export async function startMicrophone(context, workletUrl, worker, { onEnd, onLive }) {
    // These three functions improve speech. They change the level and the partials of a string.
    const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
        },
    });
    const [audioTrack] = stream.getAudioTracks();
    let isMuted = audioTrack.muted;
    let isStopped = false;
    const report = () => {
        if (!isStopped) onLive(!isMuted && context.state === 'running');
    };
    // A suspended context starts again after a touch or when the page is visible again.
    const resume = () => {
        if (context.state !== 'running' && !document.hidden) context.resume().catch(() => {});
    };
    const stop = () => {
        isStopped = true;
        document.removeEventListener('pointerdown', resume);
        document.removeEventListener('visibilitychange', resume);
        for (const track of stream.getTracks()) track.stop();
        if (context.state !== 'closed') context.close();
    };
    try {
        await context.audioWorklet.addModule(workletUrl);
        await context.resume();
        const source = context.createMediaStreamSource(stream);
        const capture = new AudioWorkletNode(context, 'capture', {
            channelCount: 1,
            channelCountMode: 'explicit',
        });
        // The device selects the rate, and it is not always 48 kHz.
        worker.postMessage({ sampleRate: context.sampleRate });
        capture.port.onmessage = ({ data }) => worker.postMessage({ block: data }, [data.buffer]);
        // The output is silent. The connection makes each browser run the node.
        source.connect(capture).connect(context.destination);
        audioTrack.addEventListener('ended', onEnd);
        audioTrack.addEventListener('mute', () => {
            isMuted = true;
            report();
        });
        audioTrack.addEventListener('unmute', () => {
            isMuted = false;
            report();
        });
        context.addEventListener('statechange', report);
        document.addEventListener('pointerdown', resume);
        document.addEventListener('visibilitychange', resume);
        report();
    } catch (error) {
        stop();
        throw error;
    }
    return stop;
}
