/**
 * From one estimate for each frame to a stable display: reject frames with no clear pitch, take
 * the median of the last few, and say "no signal" soon after the sound stops.
 */

export const TRACKER = Object.freeze({
    /** White noise gives less than 0.5. A clean string gives more than 0.95. */
    minClarity: 0.8,
    /** RMS level of the frame, relative to full scale. */
    minLevelDb: -70,
    medianOf: 5,
    /** One frame is not sufficient, because the attack of a note can give a wrong pitch. */
    framesToShow: 2,
    framesToHide: 4,
    /** A pitch that is farther from the median than this is a new note, if the next frame agrees. */
    newNoteRatio: 2 ** (1 / 12),
});

/**
 * @typedef {object} FrameResult
 * @property {number | null} hz
 * @property {number} clarity
 * @property {number} levelDb
 * @property {number | null} b
 */

/** @returns {(frame: FrameResult) => { hz: number, b: number | null } | null} */
export function createTracker() {
    /** @type {FrameResult[]} */
    let recent = [];
    let misses = 0;
    let strays = 0;

    return (frame) => {
        const isClear =
            frame.hz !== null &&
            frame.clarity >= TRACKER.minClarity &&
            frame.levelDb >= TRACKER.minLevelDb;
        misses = isClear ? 0 : misses + 1;
        if (misses >= TRACKER.framesToHide) recent = [];
        if (isClear && isNewNote(recent, frame.hz)) {
            strays += 1;
            if (strays >= 2) {
                recent = [frame];
                strays = 0;
            }
        } else if (isClear) {
            strays = 0;
            recent = [...recent, frame].slice(-TRACKER.medianOf);
        }
        if (recent.length < TRACKER.framesToShow) return null;
        const stiffness = recent.map((f) => f.b).filter((b) => b !== null);
        return {
            hz: median(recent.map((f) => f.hz)),
            b: stiffness.length > 0 ? median(stiffness) : null,
        };
    };
}

/** @param {FrameResult[]} recent @param {number} hz */
function isNewNote(recent, hz) {
    if (recent.length === 0) return false;
    const ratio = hz / median(recent.map((f) => f.hz));
    return Math.max(ratio, 1 / ratio) > TRACKER.newNoteRatio;
}

/** @param {number[]} values */
export function median(values) {
    const sorted = values.toSorted((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
