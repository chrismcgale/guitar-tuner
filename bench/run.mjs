/**
 * Benchmark of the pitch methods: node bench/run.mjs [--quick]
 *
 * The full run writes bench/results/*.csv. The quick run uses fewer trials and writes nothing, so
 * it cannot replace the published numbers by accident.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { cents, fftPeak, mpm, mpmWithPartials, yin } from '../src/pitch/index.js';
import { boundCents } from './bound.js';
import { MISMATCHES, SAMPLE_RATE, toneFrame, TONES } from './cases.js';
import { normalSource, uniformSource } from './random.js';
import { rms, summarize } from './statistics.js';
import { addNoise, meanPower, OPEN_STRINGS } from './strings.js';

const METHODS = { fftPeak, yin, mpm, fit: mpmWithPartials };
const WINDOWS = [2048, 4096, 8192];
const SNRS_DB = [0, 5, 10, 15, 20, 30, 40, 50];
const MISMATCH = { length: 4096, snrDb: 30 };
const BOUND_TRIALS = 5;

/** Each trial has its own seed, so each method and each SNR gets the same string and noise. */
function randomFor(length, string, trial) {
    const uniform = uniformSource(1e8 * WINDOWS.indexOf(length) + 1e6 * string + 20000 + trial);
    return { uniform, normal: normalSource(uniform) };
}

/** The errors of one string in one condition. The tuning error is random, up to 50 cents. */
function runJob({ kind, name, length, snrDb, string, trials }) {
    const errors = Object.fromEntries(Object.keys(METHODS).map((method) => [method, []]));
    const bounds = [];
    for (let trial = 0; trial < trials; trial++) {
        const random = randomFor(length, string, trial);
        const hz = OPEN_STRINGS[string].hz * 2 ** ((random.uniform() - 0.5) / 12);
        const frame =
            kind === 'accuracy'
                ? toneFrame(name, hz, length, random)
                : MISMATCHES[name].make(hz, length, random);
        const noisy = addNoise(frame.clean, snrDb, random.normal);
        for (const [method, find] of Object.entries(METHODS)) {
            const estimate = find(noisy, SAMPLE_RATE);
            errors[method].push(estimate && cents(estimate.hz, frame.hz));
        }
        if (kind === 'accuracy' && trial < BOUND_TRIALS) {
            const noisePower = meanPower(frame.clean) / 10 ** (snrDb / 10);
            bounds.push(boundCents(frame.modes, frame.b, length, SAMPLE_RATE, noisePower));
        }
    }
    return { errors, bounds };
}

function listJobs(quick) {
    const trials = quick ? 10 : 100;
    const windows = quick ? [4096] : WINDOWS;
    const snrs = quick ? [0, 20, 40] : SNRS_DB;
    const strings = OPEN_STRINGS.map((_, i) => i);
    const conditions = [
        ...Object.keys(TONES).flatMap((name) =>
            windows.flatMap((length) =>
                snrs.map((snrDb) => ({ kind: 'accuracy', name, length, snrDb })),
            ),
        ),
        ...Object.keys(MISMATCHES).map((name) => ({ kind: 'mismatch', name, ...MISMATCH })),
    ];
    return conditions.flatMap((c) => strings.map((string) => ({ ...c, string, trials })));
}

/** Run the jobs in at most four threads. The results keep the order of the jobs. */
async function runAll(jobs) {
    const results = new Array(jobs.length);
    let next = 0;
    const runThread = () =>
        new Promise((resolve, reject) => {
            const worker = new Worker(fileURLToPath(import.meta.url));
            const give = () => {
                if (next === jobs.length) return resolve(worker.terminate());
                worker.postMessage({ index: next, job: jobs[next] });
                next += 1;
            };
            worker.on('error', reject);
            worker.on('message', ({ index, result }) => {
                results[index] = result;
                give();
            });
            give();
        });
    const threads = Math.min(4, os.availableParallelism(), jobs.length);
    await Promise.all(Array.from({ length: threads }, runThread));
    return results;
}

const COLUMNS = [
    'signal', 'window_samples', 'snr_db', 'string', 'method',
    'trials', 'gross_rate', 'rms_cents', 'rms_low', 'rms_high', 'bias_cents',
];

/** One row for each string, and one for all six, for each condition and method. */
function tabulate(jobs, results, kind) {
    const members = jobs.map((job, i) => ({ job, ...results[i] })).filter((m) => m.job.kind === kind);
    const groups = Map.groupBy(members, ({ job }) => [job.name, job.length, job.snrDb].join());
    const number = (v) => (Number.isFinite(v) ? v.toFixed(4) : '');
    const rows = [];
    for (const [condition, group] of groups) {
        const parts = [...group.map((m) => [OPEN_STRINGS[m.job.string].name, [m]]), ['all', group]];
        for (const [string, part] of parts) {
            for (const method of Object.keys(METHODS)) {
                const s = summarize(part.flatMap((m) => m.errors[method]));
                const values = [s.grossRate, s.rms, s.rmsLow, s.rmsHigh, s.bias].map(number);
                rows.push([condition, string, method, s.trials, ...values].join());
            }
            if (kind === 'accuracy') {
                const bounds = part.flatMap((m) => m.bounds);
                rows.push([condition, string, 'bound', bounds.length, '', number(rms(bounds)), '', '', ''].join());
            }
        }
    }
    return rows;
}

function printSummary(kind, rows) {
    console.log(`\n${kind}: RMS error in cents without the gross errors, and rate of gross errors`);
    for (const row of rows) {
        const [signal, window, snr, string, method, , gross, error] = row.split(',');
        if (string !== 'all') continue;
        const rate = gross === '' ? '' : `${(100 * Number(gross)).toFixed(1)}%`;
        const cells = [signal.padEnd(14), window, `${snr} dB`.padStart(6), method.padEnd(8)];
        console.log(...cells, error.padStart(8), rate.padStart(7));
    }
}

if (isMainThread) {
    const quick = process.argv.includes('--quick');
    const start = performance.now();
    const jobs = listJobs(quick);
    const results = await runAll(jobs);
    for (const kind of ['accuracy', 'mismatch']) {
        const rows = tabulate(jobs, results, kind);
        printSummary(kind, rows);
        if (quick) continue;
        const folder = new URL('results/', import.meta.url);
        mkdirSync(folder, { recursive: true });
        writeFileSync(new URL(`${kind}.csv`, folder), `${[COLUMNS.join(), ...rows].join('\n')}\n`);
    }
    const seconds = ((performance.now() - start) / 1000).toFixed(0);
    console.log(`\n${seconds} s${quick ? '. This was a quick run, so it wrote no file.' : ''}`);
} else {
    parentPort.on('message', ({ index, job }) => {
        parentPort.postMessage({ index, result: runJob(job) });
    });
}
