/**
 * The page: settings, microphone button, and the display of the pitch.
 */
import { cents } from '../pitch/common.js';
import { loadWorklet, startMicrophone } from './microphone.js';
import { IN_TUNE_CENTS, nearestNote, nearestString, noteHz, noteName, TUNINGS } from './notes.js';
import { createTracker } from './tracker.js';

const SCALE_CENTS = 50;
const NEEDLE_DEGREES = 72;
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

const worker = new Worker(new URL('pitch-worker.js', import.meta.url), { type: 'module' });
const worklet = loadWorklet();
worklet.catch(() => showMessage('The page did not load completely. Load it again.'));

worker.onmessage = ({ data }) => {
    // Results of the last frames can arrive after a stop or an interruption.
    if (!stopMicrophone || !isLive) return;
    showPitch(track(data));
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
            ? 'Microphone off'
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
        button.append(name);
        button.addEventListener('click', () => selectString(i));
        return button;
    });
    $('strings').replaceChildren(...buttons);
    selectString(null);
}

/** A point on the dial, for an error in cents. */
function dialPoint(value, radius) {
    const angle = ((value / SCALE_CENTS) * NEEDLE_DEGREES * Math.PI) / 180;
    return `${(radius * Math.sin(angle)).toFixed(2)} ${(-radius * Math.cos(angle)).toFixed(2)}`;
}

/** An arc of the dial between two errors in cents. */
function arc(from, to) {
    return `M ${dialPoint(from, 142)} A 142 142 0 0 1 ${dialPoint(to, 142)}`;
}

function buildScale() {
    const svg = 'http://www.w3.org/2000/svg';
    $('track').setAttribute('d', arc(-SCALE_CENTS, SCALE_CENTS));
    $('zone').setAttribute('d', arc(-IN_TUNE_CENTS, IN_TUNE_CENTS));
    for (let value = -SCALE_CENTS; value <= SCALE_CENTS; value += 5) {
        const isMajor = value % 25 === 0;
        const line = document.createElementNS(svg, 'line');
        line.setAttribute('x1', '0');
        line.setAttribute('x2', '0');
        line.setAttribute('y1', '-134');
        line.setAttribute('y2', isMajor ? '-122' : '-128');
        const turn = `rotate(${(value / SCALE_CENTS) * NEEDLE_DEGREES})`;
        line.setAttribute('transform', turn);
        $('ticks').append(line);
        if (!isMajor) continue;
        const text = document.createElementNS(svg, 'text');
        text.setAttribute('y', '-156');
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
    isLive = true;
    wakeLock?.release();
    wakeLock = null;
    $('start').textContent = 'Start the microphone';
    $('start').classList.remove('on');
    forgetPitch();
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
        stopMicrophone = await startMicrophone(context, await worklet, worker, {
            onEnd: () => {
                stop();
                showMessage('The microphone stopped.');
            },
            onLive: setLive,
        });
        track = createTracker();
        $('start').textContent = 'Stop the microphone';
        $('start').classList.add('on');
        showPitch(null);
        holdScreen();
    } catch (error) {
        context.close();
        showMessage(MICROPHONE_ERRORS[error.name] ?? `The microphone did not start: ${error.message}`);
    } finally {
        $('start').disabled = false;
    }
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
    });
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
