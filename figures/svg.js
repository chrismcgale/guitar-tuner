/**
 * A small SVG writer for the figures: white background, serif text, thin black axes with the
 * ticks inside, no grid, and one fixed colour for each pitch method (Okabe-Ito).
 */

export const COLOURS = { fit: '#0072B2', mpm: '#D55E00', yin: '#009E73', fftPeak: '#E69F00', bound: '#000000' };
export const NAMES = {
    fit: 'MPM + partial fit',
    mpm: 'MPM',
    yin: 'YIN',
    fftPeak: 'FFT peak',
    bound: 'Cramér–Rao bound',
};
const FONT = "'STIX Two Text', STIXGeneral, 'Times New Roman', Times, serif";

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const round = (v) => Number(v.toFixed(2));

/** @param {string} name @param {Record<string, any>} attributes @param {string} [content] */
export function tag(name, attributes, content = '') {
    const list = Object.entries(attributes)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => ` ${k}="${typeof v === 'number' ? round(v) : v}"`)
        .join('');
    return content ? `<${name}${list}>${content}</${name}>` : `<${name}${list}/>`;
}

/** Text. A part between underscores is italic, for the symbols. */
export function text(x, y, value, attributes = {}) {
    const content = escape(value).replace(/_([^_]+)_/g, '<tspan font-style="italic">$1</tspan>');
    return tag('text', { x, y, ...attributes }, content);
}

export const line = (x1, y1, x2, y2, attributes = {}) =>
    tag('line', { x1, y1, x2, y2, stroke: 'black', 'stroke-width': 0.9, ...attributes });

export function polyline(points, colour, attributes = {}) {
    return tag('polyline', {
        points: points.map((p) => p.map(round).join()).join(' '),
        fill: 'none',
        stroke: colour,
        'stroke-width': 1.5,
        'stroke-linejoin': 'round',
        ...attributes,
    });
}

export const circle = (cx, cy, r, colour, attributes = {}) =>
    tag('circle', { cx, cy, r, fill: colour, ...attributes });

/** @param {number} width @param {number} height @param {string} title @param {string[]} parts */
export function document(width, height, title, parts) {
    const background = tag('rect', { width, height, fill: 'white' });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="${FONT}" font-size="14" role="img"><title>${escape(title)}</title>${[background, ...parts].join('\n')}</svg>\n`;
}

/** Position of a value. The scale is linear, or logarithmic if the option is set. */
export function scale([from, to], [start, end], isLog = false) {
    const f = isLog ? Math.log10 : (v) => v;
    return (v) => start + ((f(v) - f(from)) / (f(to) - f(from))) * (end - start);
}

/**
 * Axes with ticks. The label of the panel is above it, at the left.
 * @param {object} p
 */
export function axes({ x, y, width, height, sx, sy, xTicks, yTicks, xLabel, yLabel, label, format = String, yFormat = format, minorY = [] }) {
    const bottom = y + height;
    return [
        polyline([[x, y], [x, bottom], [x + width, bottom]], 'black', { 'stroke-width': 0.9, 'stroke-linejoin': 'miter' }),
        ...xTicks.flatMap((v) => [
            line(sx(v), bottom, sx(v), bottom - 5),
            text(sx(v), bottom + 17, format(v), { 'text-anchor': 'middle', 'font-size': 13 }),
        ]),
        ...yTicks.flatMap((v) => [
            line(x, sy(v), x + 5, sy(v)),
            ...(yLabel === undefined ? [] : [text(x - 7, sy(v) + 4.5, yFormat(v), { 'text-anchor': 'end', 'font-size': 13 })]),
        ]),
        ...minorY.map((v) => line(x, sy(v), x + 3, sy(v), { 'stroke-width': 0.6 })),
        ...(xLabel ? [text(x + width / 2, bottom + 37, xLabel, { 'text-anchor': 'middle' })] : []),
        ...(yLabel
            ? [text(0, 0, yLabel, { 'text-anchor': 'middle', transform: `translate(${x - 44} ${y + height / 2}) rotate(-90)` })]
            : []),
        text(x, y - 10, label ?? ''),
    ];
}

/** One row of line samples and names above the panels. */
export function legend(width, y, keys, names = NAMES, colours = COLOURS) {
    const widths = keys.map((k) => 62 + 6.4 * names[k].length);
    let x = (width - widths.reduce((a, b) => a + b, 0)) / 2;
    return keys.flatMap((k, i) => {
        const dash = k === 'bound' ? '6 4' : undefined;
        const parts = [
            line(x, y, x + 26, y, { stroke: colours[k], 'stroke-width': 1.8, 'stroke-dasharray': dash }),
            text(x + 32, y + 4.5, names[k]),
        ];
        x += widths[i];
        return parts;
    });
}
