/**
 * Notes, tunings, and the string that a pitch belongs to.
 */
import { cents } from '../pitch/common.js';

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MIDI_A4 = 69;

/** The MIDI numbers of the open strings, from string 6 (lowest) to string 1. */
export const TUNINGS = Object.freeze({
    standard: { label: 'Standard', midi: [40, 45, 50, 55, 59, 64] },
    halfDown: { label: 'Half step down', midi: [39, 44, 49, 54, 58, 63] },
    dropD: { label: 'Drop D', midi: [38, 45, 50, 55, 59, 64] },
    dadgad: { label: 'DADGAD', midi: [38, 45, 50, 55, 57, 62] },
    openG: { label: 'Open G', midi: [38, 43, 50, 55, 59, 62] },
    openD: { label: 'Open D', midi: [38, 45, 50, 54, 57, 62] },
});

/** @param {number} midi @returns {string} for example E2, where C4 is middle C */
export function noteName(midi) {
    return `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

/** @param {number} midi @param {number} a4Hz */
export function noteHz(midi, a4Hz) {
    return a4Hz * 2 ** ((midi - MIDI_A4) / 12);
}

/** @param {number} hz @param {number} a4Hz @returns {number} the MIDI number of the nearest note */
export function nearestNote(hz, a4Hz) {
    return Math.round(MIDI_A4 + cents(hz, a4Hz) / 100);
}

/**
 * @param {number} hz
 * @param {number[]} midi  the open strings
 * @param {number} a4Hz
 * @returns {number} the index of the string with the smallest distance in cents
 */
export function nearestString(hz, midi, a4Hz) {
    const distances = midi.map((m) => Math.abs(cents(hz, noteHz(m, a4Hz))));
    return distances.indexOf(Math.min(...distances));
}
