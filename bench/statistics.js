/**
 * Error statistics.
 */
import { uniformSource } from './random.js';

/** An error above this limit, or no result, is a gross error. */
export const GROSS_CENTS = 50;

/**
 * Gross errors are counted, but they are not in the RMS error and the bias. A method that has more
 * gross errors can thus get a smaller RMS error. Read the two numbers together.
 * @param {(number | null)[]} errors  cents, or null for no result
 * @param {number} [seed]
 */
export function summarize(errors, seed = 1) {
    const kept = errors.filter((e) => e !== null && Math.abs(e) <= GROSS_CENTS);
    const [low, high] = bootstrap(kept, rms, seed);
    return {
        trials: errors.length,
        grossRate: 1 - kept.length / errors.length,
        rms: rms(kept),
        rmsLow: low,
        rmsHigh: high,
        bias: mean(kept),
    };
}

export const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
export const rms = (values) => Math.sqrt(mean(values.map((v) => v * v)));

/**
 * Percentile bootstrap interval of 95%.
 * @param {number[]} values
 * @param {(sample: number[]) => number} statistic
 * @param {number} seed
 */
function bootstrap(values, statistic, seed) {
    const uniform = uniformSource(seed);
    const results = Array.from({ length: 400 }, () =>
        statistic(values.map(() => values[Math.floor(uniform() * values.length)])),
    ).sort((a, b) => a - b);
    return [results[10], results[389]];
}
