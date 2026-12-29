/**
 * The page: settings, microphone button, and the display of the pitch.
 */
import { cents } from '../pitch/common.js';
import { createInside } from './inside.js';
import { loadWorklet, startMicrophone } from './microphone.js';
import { IN_TUNE_CENTS, nearestNote, nearestString, noteHz, noteName, TUNINGS } from './notes.js';
import { startSynth, SYNTH } from './synth.js';
import { createTracker } from './tracker.js';

const SCALE_CENTS = 50;
/** A live microphone gives a frame each 43 ms. After this time without one, the pitch is old. */
const STALE_MS = 500;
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
let isLive = true;
let staleTimer;
/** @type {WakeLockSentinel | null} */
let wakeLock = null;
/** While true, the display holds its graphs, so that the player can read them. */
let isHeld = false;
let hasStarted = false;
const inside = createInside();

const worker = new Worker(new URL('pitch-worker.js', import.meta.url), { type: 'module' });
const worklet = loadWorklet();
worklet.catch(() => showMessage('The page did not load completely. Load it again.'));

worker.onmessage = ({ data }) => {
    // The example fills the graphs until the player starts a source.
    if (data.example) {
        if (!hasStarted) inside.push(data, true);
        return;
    }
    // Results of the last frames can arrive after a stop or an interruption.
    if (!stopMicrophone || !isLive) return;
    showPitch(track(data));
    if (data.inside && !isHeld) inside.push(data);
    clearTimeout(staleTimer);
    staleTimer = setTimeout(forgetPitch, STALE_MS);
};

/** The audio stopped, so the last pitch must not stay on the screen. */
function forgetPitch() {
    clearTimeout(staleTimer);
    track = createTracker();
    showPitch(null);
}

/** @param {boolean} live  false during a phone call, a screen lock or a muted device */
function setLive(live) {
    if (live === isLive) return;
    isLive = live;
    showMessage(live ? '' : 'The audio paused. Tap the page to continue.');
    forgetPitch();
}

/** Keep the screen on while the player tunes. Not each browser has this. */
async function holdScreen() {
    try {
        const lock = (await navigator.wakeLock?.request('screen')) ?? null;
        if (stopMicrophone) wakeLock = lock;
        else lock?.release();
    } catch {
        // The browser can refuse, for example with a low battery. The tuner works without it.
    }
}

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

/** The note name, with the octave number in small type. */
function setNote(name) {
    const octave = document.createElement('small');
    octave.textContent = name.slice(-1);
    $('note').replaceChildren(...(name === '–' ? [name] : [name.slice(0, -1), octave]));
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
    setNote(string === null ? '–' : noteName(midi[string]));
    $('target').textContent =
        string === null ? '–' : `${noteHz(midi[string], settings.a4).toFixed(2)} Hz`;
    $('heard').textContent = pitch
        ? `${pitch.hz.toFixed(2)} Hz, near ${noteName(nearestNote(pitch.hz, settings.a4))}`
        : '–';
    $('stiffness').textContent =
        pitch?.b == null ? '–' : `${(1e4 * pitch.b).toFixed(1)} × 10⁻⁴`;
    document.body.dataset.state = pitch && string !== null ? 'signal' : 'none';
    if (!pitch || string === null) {
        $('cents').textContent = '';
        $('advice').textContent = !stopMicrophone
            ? 'Not listening'
            : !isLive
              ? 'Audio paused'
              : pitch
                ? 'Not near a string'
                : 'No signal';
        setNeedle(0);
        return;
    }
    const error = cents(pitch.hz, noteHz(midi[string], settings.a4));
    // Whole cents: the recorded notes do not support a finer number (see the README).
    const shown = Math.round(error);
    const isInTune = Math.abs(shown) <= IN_TUNE_CENTS;
    if (isInTune) document.body.dataset.state = 'tuned';
    $('cents').textContent = `${shown < 0 ? '−' : shown > 0 ? '+' : ''}${Math.abs(shown)} cent${Math.abs(shown) === 1 ? '' : 's'}`;
    $('advice').textContent = isInTune ? '✓ In tune' : error < 0 ? '↑ Tune up' : '↓ Tune down';
    setNeedle(error);
    speak(`${noteName(midi[string])}, ${$('cents').textContent}. ${$('advice').textContent.slice(2)}`);
}

/** The pointer stops at the ends of the scale. One unit of the drawing is one cent. */
function setNeedle(error) {
    const limited = Math.max(-SCALE_CENTS, Math.min(SCALE_CENTS, error));
    $('needle').style.transform = `translateX(${limited}px)`;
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
        button.append(name);
        // The width of the drawn string follows the gauge of a light set: low strings are thick.
        button.style.setProperty('--gauge', `${[5.2, 4.2, 3.2, 2.4, 1.6, 1.2][i]}px`);
        button.addEventListener('click', () => selectString(i));
        return button;
    });
    $('strings').replaceChildren(...buttons);
    selectString(null);
}

function buildScale() {
    const svg = 'http://www.w3.org/2000/svg';
    $('zone').setAttribute('x', String(-IN_TUNE_CENTS));
    $('zone').setAttribute('width', String(2 * IN_TUNE_CENTS));
    for (let value = -SCALE_CENTS; value <= SCALE_CENTS; value += 1) {
        const line = document.createElementNS(svg, 'line');
        line.setAttribute('x1', String(value));
        line.setAttribute('x2', String(value));
        line.setAttribute('y2', '0');
        line.setAttribute('y1', value % 25 === 0 ? '-7' : value % 5 === 0 ? '-4.5' : '-2');
        $('ticks').append(line);
        if (value % 25 !== 0) continue;
        const text = document.createElementNS(svg, 'text');
        text.setAttribute('x', String(value));
        text.setAttribute('y', '6');
        text.textContent = value > 0 ? `+${value}` : String(value).replace('-', '−');
        $('ticks').append(text);
    }
}

const MICROPHONE_ERRORS = {
    NotAllowedError: 'The browser did not permit the microphone. Change this in the site settings.',
    NotFoundError: 'There is no microphone.',
    NotReadableError: 'A different program uses the microphone.',
};

function setRunning(running) {
    $('start').textContent = running ? 'Stop' : 'Use the microphone';
    $('start').classList.toggle('on', running);
    $('synth').hidden = running;
}

function stop() {
    stopMicrophone?.();
    stopMicrophone = null;
    isLive = true;
    wakeLock?.release();
    wakeLock = null;
    setRunning(false);
    forgetPitch();
}

/** A new source starts with empty graphs. */
function beginSource(stopSource) {
    stopMicrophone = stopSource;
    hasStarted = true;
    track = createTracker();
    inside.clear();
    setRunning(true);
    showPitch(null);
}

/** The selected string, or A2, a little flat. */
function playString() {
    showMessage('');
    const midi = TUNINGS[settings.tuning].midi[selectedString ?? 1];
    const hz = noteHz(midi, settings.a4) * 2 ** (SYNTH.offsetCents / 1200);
    isLive = true;
    beginSource(startSynth(new AudioContext(), worker, hz));
    showMessage(`Synthetic ${noteName(midi)} string, ${-SYNTH.offsetCents} cents flat.`);
}

async function start() {
    showMessage('');
    if (!navigator.mediaDevices) {
        showMessage('The microphone needs a page from https:// or from localhost.');
        return;
    }
    $('start').disabled = true;
    // Safari keeps a context suspended unless the click itself makes and resumes it.
    const context = new AudioContext();
    context.resume().catch(() => {});
    try {
        isLive = true;
        beginSource(
            await startMicrophone(context, await worklet, worker, {
                onEnd: () => {
                    stop();
                    showMessage('The microphone stopped.');
                },
                onLive: setLive,
            }),
        );
        holdScreen();
    } catch (error) {
        context.close();
        showMessage(MICROPHONE_ERRORS[error.name] ?? `The microphone did not start: ${error.message}`);
    } finally {
        $('start').disabled = false;
    }
}

/** One line of help for each graph. It opens on hover and keyboard focus (CSS), and on a tap. */
function connectHelp() {
    const buttons = [...document.querySelectorAll('.help')];
    const open = (chosen) => {
        for (const button of buttons) button.setAttribute('aria-expanded', String(button === chosen));
    };
    document.addEventListener('click', (event) => {
        const button = buttons.find((b) => b === event.target);
        open(button?.getAttribute('aria-expanded') === 'false' ? button : null);
    });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        open(null);
        if (buttons.includes(document.activeElement)) document.activeElement.blur();
    });
}

function applyTheme() {
    if (settings.theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = settings.theme;
}

/** The closed disclosure names the two settings that change the targets. */
function showSummary() {
    $('summary').textContent = `${TUNINGS[settings.tuning].label} · A4 ${settings.a4} Hz`;
}

function connectControls() {
    for (const [key, { label }] of Object.entries(TUNINGS)) $('tuning').add(new Option(label, key));
    $('tuning').value = settings.tuning;
    $('tuning').addEventListener('change', () => {
        settings.tuning = $('tuning').value;
        saveSettings();
        buildStrings();
        showSummary();
    });
    $('a4').value = String(settings.a4);
    $('a4').addEventListener('change', () => {
        const hz = $('a4').valueAsNumber;
        if (isValidA4(hz)) settings.a4 = hz;
        $('a4').value = String(settings.a4);
        saveSettings();
        showSummary();
        showPitch(lastPitch);
    });
    $('theme').value = settings.theme;
    $('theme').addEventListener('change', () => {
        settings.theme = $('theme').value;
        saveSettings();
        applyTheme();
        inside.redraw();
    });
    $('synth').addEventListener('click', playString);
    $('hold').addEventListener('click', () => {
        isHeld = !isHeld;
        $('hold').setAttribute('aria-pressed', String(isHeld));
    });
    window.addEventListener('resize', () => inside.redraw());
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => inside.redraw());
    $('start').addEventListener('click', () => (stopMicrophone ? stop() : start()));
    $('auto').addEventListener('click', () => selectString(null));
    showSummary();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && stopMicrophone) holdScreen();
    });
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
connectHelp();
// The string that "Play a test string" plays: it needs no microphone and makes no sound.
worker.postMessage({ example: noteHz(TUNINGS[settings.tuning].midi[1], settings.a4) * 2 ** (SYNTH.offsetCents / 1200) });
