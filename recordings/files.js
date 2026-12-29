/**
 * The recordings of the check: a classical guitar, one note at a time, in an anechoic chamber.
 * University of Iowa Musical Instrument Samples, recorded by the Electronic Music Studios.
 */

export const TERMS_PAGE = 'https://theremin.music.uiowa.edu/MIS.html';
const FOLDER = 'https://theremin.music.uiowa.edu/sound%20files/MIS/Piano_Other/guitar/';

const DYNAMICS = ['pp', 'mf', 'ff'];

/** For each string, the file that starts at the open string, and the MIDI numbers of its notes. */
const STRINGS = [
    { string: 'E2', part: 'sulE.E2B2', firstMidi: 40, lastMidi: 47 },
    { string: 'A2', part: 'sulA.A2B2', firstMidi: 45, lastMidi: 47 },
    { string: 'D3', part: 'sulD.D3B3', firstMidi: 50, lastMidi: 59 },
    { string: 'G3', part: 'sulG.G3B3', firstMidi: 55, lastMidi: 59 },
    { string: 'B3', part: 'sulB.B3', firstMidi: 59, lastMidi: 59 },
    { string: 'E4', part: 'sul_E.E4B4', firstMidi: 64, lastMidi: 71 },
];

export const RECORDINGS = DYNAMICS.flatMap((dynamic) =>
    STRINGS.map(({ part, ...notes }) => {
        const file = `Guitar.${dynamic}.${part}.stereo.aif`;
        return { file, url: FOLDER + file, dynamic, ...notes };
    }),
);
