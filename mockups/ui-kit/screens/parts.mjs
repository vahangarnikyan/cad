// Pieces of markup from the kit, for build.mjs.
import { readFileSync } from 'node:fs';
const ICONS = JSON.parse(readFileSync(new URL('./icons.json', import.meta.url)));
Object.assign(ICONS, {
  close: '<path d="M5.5 5.500l9 9M14.5 5.500l-9 9"/>',
  upload: '<path d="M10 13V4M6.5 7.500L10 4l3.5 3.500M4 13v3h12v-3"/>',
  bin: '<path d="M4 5.500h12M8 5.500V3.500h4v2M5.5 5.500l.8 11h7.400l.8-11M8.5 8.500v5M11.5 8.500v5"/>',
  plan: '<path d="M3 3h14v14H3zM3 10h6M9 3v4M9 10v3M13 17v-4h4"/>',
  copy: '<path d="M7 7h9.500v9.500H7zM4 13H3.500V3.500H13V4"/>',
  spark: '<path d="M10 3l1.7 5.300L17 10l-5.3 1.700L10 17l-1.7-5.300L3 10l5.3-1.700z"/>',
  search: '<circle cx="9" cy="9" r="5"/><path d="M13 13l3.5 3.5"/>',
  eye: '<path d="M2.5 10S5.2 5 10 5s7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5z"/><circle cx="10" cy="10" r="2.3"/>',
});
export const icon = (name, size = 20) => {
  if (!ICONS[name]) throw new Error(`No icon: ${name}`);
  return `<svg width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
};
let n = 0;
export const id = () => `x${++n}`;
export const btn = (text, cls = '', more = '') => `<button type="button" class="btn${cls && ` ${cls}`}"${more && ` ${more}`}>${text}</button>`;
export const iconBtn = (name, label, cls = 'quiet', { key = '', tip = 'below', more = '', size = 20 } = {}) => `<button type="button" class="btn icon ${cls}" aria-label="${label}"${more && ` ${more}`}>${icon(name, size)}${tip ? `<span class="tip ${tip}" aria-hidden="true">${label}${key && ` <kbd>${key}</kbd>`}</span>` : ''}</button>`;
export const field = (label, value = '', { unit = '', type = 'text', hint = '', tone = '', placeholder = ' ', more = '' } = {}) =>
  `<label class="field${tone && ` ${tone}`}"><span class="label">${label}</span><span class="input"><input type="${type}" value="${value}" placeholder="${placeholder}"${more && ` ${more}`}>${unit && `<span class="unit">${unit}</span>`}${type === 'password' ? `<button type="button" class="in-button show" aria-label="Show password" aria-pressed="false">${icon('eye', 16)}</button>` : ''}</span>${hint && `<span class="hint">${hint}</span>`}</label>`;
export const count = (label, value, min, max, more = '') => `<label class="field"${more && ` ${more}`}><span class="label">${label}</span><span class="input count"><button type="button" class="in-button" data-step="-1" aria-label="Less">${icon('Zoom out', 14)}</button><input type="number" value="${value}" min="${min}" max="${max}" placeholder=" "><button type="button" class="in-button" data-step="1" aria-label="More">${icon('Zoom in', 14)}</button></span></label>`;
export const drop = (label, options, value = 0, more = '') => { const l = id(); return `<div class="field"><span class="label" id="${l}">${label}</span><div class="dropdown" data-label="${l}" data-options="${options.join('|')}" data-value="${value}"${more && ` ${more}`}></div></div>`; };
export const seg = (label, options, on = 0, { name = id(), title = true, more = '' } = {}) => `<div>${title ? `<div class="part-name">${label}</div>` : ''}<div class="segmented" role="radiogroup" aria-label="${label}"${more && ` ${more}`}>${options.map((o, i) => `<label><input type="radio" name="${name}" value="${i}"${i === on ? ' checked' : ''}><span>${o}</span></label>`).join('')}</div></div>`;
export const check = (label, on = false, small = '', more = '') => `<label class="check"><input type="checkbox"${on ? ' checked' : ''}${more && ` ${more}`}><span>${label}${small && `<small>${small}</small>`}</span></label>`;
export const slider = (label, value, min, max, step, unit) => `<label class="slider"><span>${label}</span><output>${value} ${unit}</output><input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-unit="${unit}"></label>`;
export const values = (rows) => `<dl class="values">${rows.map(([k, v, more = '']) => `<div><dt>${k}</dt><dd${more && ` ${more}`}>${v}</dd></div>`).join('')}</dl>`;
export const hint = (text) => `<p class="hint">${text}</p>`;
const MARKS = {
  success: '<circle cx="10" cy="10" r="10" fill="currentColor"/><path class="mark" d="M5.8 10.400l2.9 2.9 5.5-6.3"/>',
  info: '<circle cx="10" cy="10" r="10" fill="currentColor"/><path class="mark" d="M10 9.400v4.800M10 5.900v.01"/>',
  warning: '<path fill="currentColor" stroke="currentColor" stroke-width="3" stroke-linejoin="round" d="M10 3.2 17.6 16.400H2.400z"/><path class="mark" d="M10 7.600v3.800M10 14.600v.01"/>',
  danger: '<circle cx="10" cy="10" r="10" fill="currentColor"/><path class="mark" d="M6.8 6.800l6.4 6.400M13.2 6.800l-6.4 6.4"/>',
};
/** one line, or with a title and a text under it */
export const alert = (tone, text, { title = '', action = '', more = '' } = {}) => {
  const mark = `<svg viewBox="0 0 20 20" aria-hidden="true">${MARKS[tone]}</svg>`;
  return title ? `<div class="alert ${tone}"${more && ` ${more}`}>${mark}<strong>${title}</strong><p>${text}</p>${action}</div>` : `<div class="alert ${tone} line"${more && ` ${more}`}>${mark}<p>${text}</p>${action}</div>`;
};
export const table = (head, rows, cls = '') => `<div class="table-wrap scroll"><table class="table${cls && ` ${cls}`}">${head.length ? `<thead><tr>${head.map((h) => (h.startsWith('#') ? `<th class="num">${h.slice(1)}</th>` : `<th>${h || '<span hidden>Action</span>'}</th>`)).join('')}</tr></thead>` : ''}<tbody>${rows.map((r) => (typeof r === 'string' ? r : `<tr>${r.map((c, i) => `<td${head[i]?.startsWith('#') || (!head.length && i) ? ' class="num"' : head[i] === '' ? ' class="end"' : ''}>${c}</td>`).join('')}</tr>`)).join('')}</tbody></table></div>`;
export const tabs = (label, all, on = 0, cls = '', more = '') => `<div class="tabs${cls && ` ${cls}`}" role="tablist" aria-label="${label}"${more && ` ${more}`}>${all.map(([key, text], i) => `<button type="button" class="tab" role="tab" data-tab="${key}" aria-selected="${i === on}" tabindex="${i === on ? 0 : -1}">${text}</button>`).join('')}</div>`;
export const dialog = (name, title, body, foot, { cls = '', close = true } = {}) => `<dialog class="dialog${cls && ` ${cls}`}" id="${name}" aria-label="${title}" autofocus><form method="dialog"><header><h2>${title}</h2>${close ? `<button type="button" class="btn icon quiet" aria-label="Close" data-close>${icon('close', 18)}</button>` : ''}</header><div class="body">${body}</div><footer>${foot}</footer></form></dialog>`;
export const TOOLS = {
  plan: ['Select V', '-', 'Wall W', 'Separator S', '-', 'Door D', 'Window N', 'Roller door O', '-', 'Label T', '-', 'Scale C', 'Ruler R', 'Dimension L', 'Line up M'],
  wiring: ['Select V', '-', 'Entry E', 'Main box M', 'Local box B', '-', 'Socket S', 'Light L', 'Fan A', 'Switch K', '-', 'Riser U', 'Connect C', '-', 'Ruler R'],
};
export const toolbar = (kind, more = '') => `<div class="toolbar scroll" role="toolbar" aria-orientation="vertical" aria-label="${kind === 'plan' ? 'Plan' : 'Wiring'} tools"${more && ` ${more}`}>${TOOLS[kind].map((t, i) => { if (t === '-') return '<hr>'; const name = t.slice(0, -2), key = t.slice(-1); return `<button type="button" class="tool" data-tool="${name}" aria-pressed="${!i}" aria-keyshortcuts="${key}" title="${name} (${key})">${icon(name)}<span>${name}</span></button>`; }).join('')}</div>`;
