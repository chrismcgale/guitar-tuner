/**
 * The page: settings, microphone button, and the display of the pitch.
 */
import { cents } from '../pitch/common.js';
import { loadWorklet, startMicrophone } from './microphone.js';
import { nearestNote, nearestString, noteHz, noteName, TUNINGS } from './notes.js';
import { createTracker } from './tracker.js';

const SCALE_CENTS = 50;
const NEEDLE_DEGREES = 60;
/** A trained ear hears approximately 5 cents. The display is stricter. */
const IN_TUNE_CENTS = 2;
const A4_RANGE = { min: 400, max: 480, standard: 440 };

const $ = (id) => document.getElementById(id);

const settings = {
    tuning: 'standard',
    a4: A4_RANGE.standard,
    theme: 'system',
    ...readSettings(),
};

/** @type {number | null} the string that the user selected, or null for automatic detection */
let selectedString = null;
/** @type {(() => void) | null} */
let stopMicrophone = null;
let track = createTracker();
let lastPitch = null;
let lastSpoken = 0;

const worker = new Worker(new URL('pitch-worker.js', import.meta.url), { type: 'module' });
const worklet = loadWorklet();
worklet.catch(() => showMessage('The page did not load completely. Load it again.'));

worker.onmessage = ({ data }) => {
    // Results of the last frames can arrive after a stop.
    if (stopMicrophone) showPitch(track(data));
};

function readSettings() {
    try {
        const saved = JSON.parse(localStorage.getItem('tuner') ?? '{}');
        return {
            ...(Object.hasOwn(TUNINGS, saved.tuning) && { tuning: saved.tuning }),
            ...(isValidA4(saved.a4) && { a4: saved.a4 }),
            ...(['light', 'dark'].includes(saved.theme) && { theme: saved.theme }),
        };
    } catch {
        return {};
    }
}

function saveSettings() {
    try {
        localStorage.setItem('tuner', JSON.stringify(settings));
    } catch {
        // A private window can refuse storage. The settings then last until the page closes.
    }
}

function isValidA4(hz) {
    return Number.isFinite(hz) && hz >= A4_RANGE.min && hz <= A4_RANGE.max;
}

function showMessage(text) {
    $('message').textContent = text;
}

/** @param {{ hz: number, b: number | null } | null} pitch */
function showPitch(pitch) {
    lastPitch = pitch;
    const { midi } = TUNINGS[settings.tuning];
    const string =
        selectedString ?? (pitch ? nearestString(pitch.hz, midi, settings.a4) : null);
    for (const [i, button] of [...$('strings').children].entries()) {
        button.classList.toggle('active', i === string);
    }
    $('note').textContent = string === null ? '–' : noteName(midi[string]);
    $('target').textContent =
        string === null ? '' : `target ${noteHz(midi[string], settings.a4).toFixed(2)} Hz`;
    document.body.dataset.state = pitch ? 'signal' : 'none';
    if (!pitch) {
        $('cents').textContent = '';
        $('advice').textContent = stopMicrophone ? 'No signal' : 'Microphone off';
        $('heard').textContent = '–';
        $('stiffness').textContent = '–';
        setNeedle(0);
        return;
    }
    const error = cents(pitch.hz, noteHz(midi[string], settings.a4));
    const isInTune = Math.abs(error) <= IN_TUNE_CENTS;
    if (isInTune) document.body.dataset.state = 'tuned';
    $('cents').textContent = `${error < 0 ? '−' : '+'}${Math.abs(error).toFixed(1)} cents`;
    $('advice').textContent = isInTune ? '✓ In tune' : error < 0 ? '↑ Tune up' : '↓ Tune down';
    $('heard').textContent =
        `${pitch.hz.toFixed(2)} Hz, near ${noteName(nearestNote(pitch.hz, settings.a4))}`;
    $('stiffness').textContent = pitch.b === null ? '–' : `${(1e4 * pitch.b).toFixed(1)} × 10⁻⁴`;
    setNeedle(error);
    speak(`${$('note').textContent}, ${$('cents').textContent}. ${$('advice').textContent.slice(2)}`);
}

/** The needle stops at the ends of the scale. */
function setNeedle(error) {
    const limited = Math.max(-SCALE_CENTS, Math.min(SCALE_CENTS, error));
    const degrees = (limited / SCALE_CENTS) * NEEDLE_DEGREES;
    $('needle').style.transform = `rotate(${degrees}deg)`;
}

/** A screen reader cannot follow each frame, so it gets one text every two seconds. */
function speak(text) {
    if (performance.now() - lastSpoken < 2000 || $('spoken').textContent === text) return;
    lastSpoken = performance.now();
    $('spoken').textContent = text;
}

/** @param {number | null} string */
function selectString(string) {
    selectedString = string;
    $('auto').setAttribute('aria-pressed', String(string === null));
    for (const [i, button] of [...$('strings').children].entries()) {
        button.setAttribute('aria-pressed', String(i === string));
    }
    showPitch(lastPitch);
}

function buildStrings() {
    const buttons = TUNINGS[settings.tuning].midi.map((midi, i) => {
        const number = 6 - i;
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-label', `String ${number}, ${noteName(midi)}`);
        const name = document.createElement('b');
        name.textContent = noteName(midi);
        const label = document.createElement('small');
        label.textContent = String(number);
        button.append(name, label);
        button.addEventListener('click', () => selectString(i));
        return button;
    });
    $('strings').replaceChildren(...buttons);
    selectString(null);
}

function buildScale() {
    const svg = 'http://www.w3.org/2000/svg';
    for (let value = -SCALE_CENTS; value <= SCALE_CENTS; value += 5) {
        const isMajor = value % 25 === 0;
        const line = document.createElementNS(svg, 'line');
        line.setAttribute('x1', '0');
        line.setAttribute('x2', '0');
        line.setAttribute('y1', '-150');
        line.setAttribute('y2', isMajor ? '-134' : '-142');
        const turn = `rotate(${(value / SCALE_CENTS) * NEEDLE_DEGREES})`;
        line.setAttribute('transform', turn);
        $('ticks').append(line);
        if (!isMajor) continue;
        const text = document.createElementNS(svg, 'text');
        text.setAttribute('y', '-158');
        text.setAttribute('transform', turn);
        text.textContent = value > 0 ? `+${value}` : String(value).replace('-', '−');
        $('ticks').append(text);
    }
}

const MICROPHONE_ERRORS = {
    NotAllowedError: 'The browser did not permit the microphone. Change this in the site settings.',
    NotFoundError: 'There is no microphone.',
    NotReadableError: 'A different program uses the microphone.',
};

function stop() {
    stopMicrophone?.();
    stopMicrophone = null;
    $('start').textContent = 'Start the microphone';
    showPitch(null);
}

async function start() {
    showMessage('');
    if (!navigator.mediaDevices) {
        showMessage('The microphone needs a page from https:// or from localhost.');
        return;
    }
    $('start').disabled = true;
    try {
        stopMicrophone = await startMicrophone(await worklet, worker, () => {
            stop();
            showMessage('The microphone stopped.');
        });
        track = createTracker();
        $('start').textContent = 'Stop the microphone';
        showPitch(null);
    } catch (error) {
        showMessage(MICROPHONE_ERRORS[error.name] ?? `The microphone did not start: ${error.message}`);
    } finally {
        $('start').disabled = false;
    }
}

function applyTheme() {
    if (settings.theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = settings.theme;
}

function connectControls() {
    for (const [key, { label }] of Object.entries(TUNINGS)) $('tuning').add(new Option(label, key));
    $('tuning').value = settings.tuning;
    $('tuning').addEventListener('change', () => {
        settings.tuning = $('tuning').value;
        saveSettings();
        buildStrings();
    });
    $('a4').value = String(settings.a4);
    $('a4').addEventListener('change', () => {
        const hz = $('a4').valueAsNumber;
        if (isValidA4(hz)) settings.a4 = hz;
        $('a4').value = String(settings.a4);
        saveSettings();
        showPitch(lastPitch);
    });
    $('theme').value = settings.theme;
    $('theme').addEventListener('change', () => {
        settings.theme = $('theme').value;
        saveSettings();
        applyTheme();
    });
    $('start').addEventListener('click', () => (stopMicrophone ? stop() : start()));
    $('auto').addEventListener('click', () => selectString(null));
    document.addEventListener('keydown', (event) => {
        const isTyping = event.target instanceof Element && event.target.matches('input, select');
        if (isTyping || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key >= '1' && event.key <= '6') selectString(6 - Number(event.key));
        if (event.key === '0') selectString(null);
    });
}

applyTheme();
buildScale();
connectControls();
buildStrings();
