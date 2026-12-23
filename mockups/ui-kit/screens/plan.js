/* A sample house for the mockups, drawn with the plan colours of the kit. One unit is a centimetre. */
const W = 1200, H = 900, OUT = 30, IN = 12;
const WALLS = [
  ['Outer wall, top', 0, 0, W, 0, OUT], ['Outer wall, right', W, 0, W, H, OUT], ['Outer wall, bottom', 0, H, W, H, OUT], ['Outer wall, left', 0, 0, 0, H, OUT],
  ['Inner wall', 0, 420, W, 420, IN], ['Inner wall', 400, 0, 400, 420, IN], ['Inner wall', 680, 0, 680, H, IN], ['Inner wall', 960, 0, 960, 420, IN],
];
// inside edges of each room: x, y, x, y
const ROOMS = [['Kitchen', 15, 15, 394, 414], ['Hall', 406, 15, 674, 414], ['Bathroom', 686, 15, 954, 414], ['Utility', 966, 15, 1185, 414], ['Living room', 15, 426, 674, 885], ['Bedroom', 686, 426, 1185, 885]]
  .map(([name, x, y, x2, y2]) => ({ name, x, y, x2, y2, size: ((x2 - x) * (y2 - y)) / 1e4 }));
// type, x, y, turned, width, wall, side, hinge
const OPENINGS = [
  ['door', 540, 0, 0, 100, OUT, 1, 1, 'Front door'], ['door', 400, 330, 90, 85, IN, 1, 1, 'Door'], ['door', 680, 340, 90, 80, IN, -1, 1, 'Door'], ['door', 960, 260, 90, 80, IN, -1, -1, 'Door'],
  ['door', 540, 420, 0, 150, IN, 1, 1, 'Double door'], ['door', 680, 530, 90, 85, IN, -1, -1, 'Door'],
  ['window', 0, 210, 90, 160, OUT], ['window', 0, 660, 90, 200, OUT], ['window', 330, H, 0, 240, OUT], ['window', 940, H, 0, 180, OUT], ['window', W, 660, 90, 140, OUT], ['window', 820, 0, 0, 80, OUT], ['window', W, 200, 90, 80, OUT],
];
// kind, x, y, turned, name, room, fed from
const ELEMENTS = [
  ['entry', 520, 15, 90, 'Supply', 'Hall'], ['mainbox', 406, 110, 0, 'Main box', 'Hall', 'Supply'],
  ['socketbox', 394, 60, 180, 'Socket box, kitchen', 'Kitchen', 'Main box'], ['socketbox', 440, 426, 90, 'Socket box, living room', 'Living room', 'Main box'], ['socketbox', 800, 426, 90, 'Socket box, bedroom', 'Bedroom', 'Main box'],
  ['lightbox', 674, 80, 180, 'Lighting box, hall', 'Hall', 'Main box'],
  ...[[300, 15, 90], [180, 15, 90], [15, 90, 0], [15, 340, 0]].map((p, i) => ['socket', ...p, `Socket ${i + 1}`, 'Kitchen', 'Socket box, kitchen']),
  ...[[15, 500, 0], [15, 820, 0], [180, 885, 270], [480, 885, 270], [674, 760, 180]].map((p, i) => ['socket', ...p, `Socket ${i + 5}`, 'Living room', 'Socket box, living room']),
  ...[[686, 640, 0], [686, 840, 0], [1185, 520, 180], [1185, 800, 180]].map((p, i) => ['socket', ...p, `Socket ${i + 10}`, 'Bedroom', 'Socket box, bedroom']),
  ['socket', 954, 120, 180, 'Socket 14', 'Bathroom', 'Main box'], ['socket', 1185, 330, 180, 'Socket 15', 'Utility', 'Main box'], ['socket', 406, 225, 0, 'Socket 16', 'Hall', null],
  ...[[200, 215, 'Kitchen'], [540, 235, 'Hall'], [820, 215, 'Bathroom'], [1080, 215, 'Utility'], [200, 660, 'Living room'], [480, 660, 'Living room'], [940, 660, 'Bedroom']].map(([x, y, room], i) => ['light', x, y, 0, `Light ${i + 1}`, room, 'Lighting box, hall']),
  ['fan', 740, 15, 90, 'Fan', 'Bathroom', 'Lighting box, hall'],
  ...[[394, 265, 180, 'Kitchen'], [640, 426, 90, 'Living room'], [686, 465, 0, 'Bedroom'], [686, 275, 0, 'Bathroom'], [966, 330, 0, 'Utility'], [620, 15, 90, 'Hall']].map(([x, y, r, room], i) => ['switch', x, y, r, `Switch ${i + 1}`, room]),
].map(([kind, x, y, turned, name, room, from]) => ({ kind, x, y, turned, name, room, from }));
const WIRES = [
  ['supply', '500,35 432,35 432,62', 'Supply → Main box', '3 × 10'],
  ['feeder', '412,62 412,50 394,50', 'Main box → Socket box, kitchen'], ['feeder', '440,158 440,426', 'Main box → Socket box, living room'], ['feeder', '442,132 470,132 470,402 800,402 800,426', 'Main box → Socket box, bedroom'], ['feeder', '442,80 631,80', 'Main box → Lighting box, hall'],
  ['sockets', '351,48 300,48 300,37', 'Kitchen → Socket 1'], ['sockets', '351,56 180,56 180,37', 'Kitchen → Socket 2'], ['sockets', '351,64 46,64 46,90 37,90', 'Kitchen → Socket 3'], ['sockets', '351,72 54,72 54,340 37,340', 'Kitchen → Socket 4'],
  ['sockets', '418,440 46,440 46,500 37,500', 'Living room → Socket 5'], ['sockets', '418,448 54,448 54,820 37,820', 'Living room → Socket 6'], ['sockets', '418,456 62,456 62,848 180,848 180,863', 'Living room → Socket 7'], ['sockets', '444,469 444,848 480,848 480,863', 'Living room → Socket 8'], ['sockets', '462,452 630,452 630,760 652,760', 'Living room → Socket 9'],
  ['sockets', '778,450 722,450 722,640 708,640', 'Bedroom → Socket 10'], ['sockets', '778,458 730,458 730,840 708,840', 'Bedroom → Socket 11'], ['sockets', '822,450 1150,450 1150,520 1163,520', 'Bedroom → Socket 12'], ['sockets', '822,458 1142,458 1142,800 1163,800', 'Bedroom → Socket 13'],
  ['sockets', '442,112 480,112 480,392 926,392 926,120 932,120', 'Main box → Socket 14'], ['sockets', '926,392 1150,392 1150,330 1163,330', 'Socket 14 → Socket 15'],
  ['lights', '631,96 590,96 590,188 200,188 200,202', 'Hall → Light 1'], ['lights', '645,102 645,235 553,235', 'Hall → Light 2'], ['lights', '674,72 820,72 820,202', 'Hall → Light 3'], ['lights', '674,64 1080,64 1080,202', 'Hall → Light 4'], ['lights', '653,102 653,600 480,600 480,647', 'Hall → Light 6'], ['lights', '467,660 213,660', 'Light 6 → Light 5'], ['lights', '661,102 661,382 940,382 940,647', 'Hall → Light 7'],
  ['fans', '674,80 740,80 740,41', 'Hall → Fan'],
  ['switches', '631,88 598,88 598,265 394,265', 'Hall → Switch 1'], ['switches', '637,102 637,426', 'Hall → Switch 2'], ['switches', '668,102 668,465 686,465', 'Hall → Switch 3'], ['switches', '674,96 706,96 706,275 692,275', 'Hall → Switch 4'], ['switches', '674,88 990,88 990,330 975,330', 'Hall → Switch 5'], ['switches', '655,58 655,46 620,46 620,30', 'Hall → Switch 6'],
].map(([kind, line, name, size = kind === 'sockets' || kind === 'feeder' ? '3 × 2.5' : '3 × 1.5']) => {
  const p = line.split(' ').map((q) => q.split(',').map(Number));
  const flat = p.reduce((sum, q, i) => (i ? sum + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0) / 100;
  const down = { sockets: 2.3, switches: 1.5, supply: 1.4, feeder: 1.3 }[kind] ?? 0; // from the ceiling to the element
  return { kind, line, name, size, length: Math.round((flat + down) * 11) / 10 }; // with 10% slack
});
const KINDS = [['supply', 'Supply'], ['feeder', 'Main box to local boxes'], ['sockets', 'Sockets'], ['lights', 'Lights'], ['fans', 'Fans'], ['switches', 'Switch runs']];
const lengthOf = (test) => WIRES.filter(test).reduce((sum, w) => sum + w.length, 0);
const countOf = (...kinds) => ELEMENTS.filter((e) => kinds.includes(e.kind)).length;

const COLOUR = { entry: 'supply', mainbox: 'feeder', socketbox: 'sockets', lightbox: 'lights', socket: 'sockets', light: 'lights', fan: 'fans', switch: 'switches' };
const SCALE = { entry: 40, mainbox: 60, socketbox: 60, lightbox: 60 };
const BOUNDS = { entry: [0, -0.5, 1, 1], mainbox: [0, -0.8, 0.6, 1.6], socketbox: [0, -0.36, 0.72, 0.72], lightbox: [0, -0.36, 0.72, 0.72], socket: [-0.02, -0.16, 0.23, 0.32], light: [-0.12, -0.12, 0.24, 0.24], fan: [0, -0.12, 0.24, 0.24], switch: [0, -0.2, 0.29, 0.26] };
const DARK = 'var(--well)';
function symbol(kind, turned = 0) {
  const letter = (t, x, size) => `<g transform="translate(${x} 0) rotate(${-turned})"><text fill="currentColor" font-size="${size}">${t}</text></g>`;
  return {
    socket: '<path d="M0-.125A.125.125 0 0 1 0 .125Z" fill="currentColor" fill-opacity=".3"/><path d="M0-.155V.155M.125 0H.2"/>',
    switch: `<circle cx=".06" cy="0" r=".055" fill="${DARK}"/><path d="M.095-.0425L.225-.1875L.28-.1375"/>`,
    light: `<circle r=".12" fill="${DARK}"/><path d="M-.085-.085L.085.085M-.085.085L.085-.085"/>`,
    fan: `<circle cx=".12" r=".12" fill="${DARK}"/>${[0, 120, 240].map((a) => `<path d="M0 0C-.045-.03-.045-.085 0-.095C.04-.085.03-.035 0 0Z" transform="translate(.12 0) rotate(${a})" fill="currentColor" stroke="none"/>`).join('')}`,
    socketbox: `<rect x="0" y="-.36" width=".72" height=".72" fill="${DARK}"/><rect x="0" y="-.36" width=".72" height=".72" fill="currentColor" fill-opacity=".2"/>${letter('S', 0.36, 0.48)}`,
    lightbox: `<rect x="0" y="-.36" width=".72" height=".72" fill="${DARK}"/><rect x="0" y="-.36" width=".72" height=".72" fill="currentColor" fill-opacity=".2"/>${letter('L', 0.36, 0.48)}`,
    mainbox: `<rect x="0" y="-.8" width=".6" height="1.6" fill="${DARK}"/><path d="M0-.8H.6L0 .8Z" fill="currentColor" stroke="none"/><rect x="0" y="-.8" width=".6" height="1.6"/>`,
    entry: `<circle cx=".5" r=".5" fill="${DARK}"/><g transform="translate(.5 0) rotate(${-turned})"><path d="M.1-.36L-.17.05H.03L-.1.36L.2-.07H0Z" fill="currentColor" stroke="none"/></g>`,
  }[kind];
}
function drawElement(e, i, chosen) {
  const [x, y, w, h] = BOUNDS[e.kind], s = SCALE[e.kind] ?? 110, gap = 7 / s, box = `x="${x - gap}" y="${y - gap}" width="${w + 2 * gap}" height="${h + 2 * gap}" rx="${3 / s}"`;
  const missing = e.from === null;
  return `<g class="symbol" data-item="element:${i}" transform="translate(${e.x} ${e.y}) rotate(${e.turned}) scale(${s})" style="color: var(--${COLOUR[e.kind]})" stroke="currentColor"><title>${e.name}</title><rect class="hit" ${box} stroke="none"/>${chosen ? `<rect class="ring" ${box}/>` : missing ? `<rect class="ring missing" ${box}/>` : ''}${symbol(e.kind, e.turned)}</g>`;
}
function drawOpening(o, i, chosen) {
  const [type, x, y, turned, w, t, side, hinge] = o, face = (side * t) / 2;
  const leaf = (at, size) => { const edge = at * (w / 2 - 5); return `<path d="M${edge} ${face}V${face + side * size}A${size} ${size} 0 0 ${at === side ? 1 : 0} ${edge - at * size} ${face}"/>`; };
  const inside = type === 'window' ? [-0.5, -0.12, 0.12, 0.5].map((k) => `<path d="M${-w / 2} ${k * t}H${w / 2}"/>`).join('')
    : `<path d="M${-w / 2} ${-t / 2}h5v${t}h-5zM${w / 2} ${-t / 2}h-5v${t}h5z"/>` + (w > 140 ? leaf(-1, w / 2 - 5) + leaf(1, w / 2 - 5) : leaf(hinge, w - 10));
  return `<g class="opening ${type}${chosen ? ' chosen' : ''}" data-item="opening:${i}" transform="translate(${x} ${y}) rotate(${turned})"><rect class="hit" x="${-w / 2}" y="-22" width="${w}" height="44" stroke="none"/><rect class="cut" x="${-w / 2}" y="${-t / 2}" width="${w}" height="${t}"/><path d="M${-w / 2} ${-t / 2}v${t}M${w / 2} ${-t / 2}v${t}"/>${inside}</g>`;
}
const wallShape = ([name, x, y, x2, y2, t], i, chosen) => {
  const e = t === OUT ? t / 2 : 0;
  return `<rect class="wall${chosen ? ' chosen' : ''}" data-item="wall:${i}" x="${x === x2 ? x - t / 2 : x - e}" y="${y === y2 ? y - t / 2 : y - e}" width="${x === x2 ? t : x2 - x + 2 * e}" height="${y === y2 ? t : y2 - y + 2 * e}"/>`;
};
const handle = (x, y, corner) => (corner ? `<rect class="handle" style="x: calc(${x}px - 5px * var(--upp)); y: calc(${y}px - 5px * var(--upp)); width: calc(10px * var(--upp)); height: calc(10px * var(--upp))"/>` : `<circle class="handle" cx="${x}" cy="${y}" style="r: calc(5px * var(--upp))"/>`);
function dimension(a, b, at, across, text) {
  const line = across ? `M${a} ${at}H${b}M${a - 7} ${at + 7}l14-14M${b - 7} ${at + 7}l14-14M${a} ${at - 12}V-22M${b} ${at - 12}V-22` : `M${at} ${a}V${b}M${at - 7} ${a + 7}l14-14M${at - 7} ${b + 7}l14-14M${at - 12} ${a}H-22M${at - 12} ${b}H-22`;
  const mid = (a + b) / 2;
  return `<path d="${line}"/><text transform="${across ? `translate(${mid} ${at})` : `translate(${at} ${mid}) rotate(-90)`}" style="translate: 0 0" dy="${across ? -7 : -7}">${text}</text>`;
}
/** what: 'plan' or 'wiring'. chosen: 'kind:number'. hidden: a set of layers. small: a picture for a card, without text. */
function drawHouse({ what = 'plan', chosen = '', hidden = new Set(), small = false } = {}) {
  const is = (kind, i) => chosen === `${kind}:${i}`, on = (layer) => !hidden.has(layer);
  const [kind, n] = chosen.split(':');
  let out = '';
  if (on('areas')) out += ROOMS.map((r) => `<rect class="area" x="${r.x}" y="${r.y}" width="${r.x2 - r.x}" height="${r.y2 - r.y}"/>`).join('');
  if (on('walls')) out += WALLS.map((w, i) => wallShape(w, i, false)).join('') + (kind === 'wall' ? wallShape(WALLS[n], n, true) : '');
  if (on('openings')) out += OPENINGS.map((o, i) => drawOpening(o, i, is('opening', i))).join('');
  if (!small && on('names')) out += ROOMS.map((r) => { const y = r.y + (r.y2 - r.y) * (what === 'plan' ? 0.5 : 0.74), x = (r.x + r.x2) / 2 + (r.name === 'Living room' && what === 'wiring' ? -5 : 0); return `<text class="room" x="${x}" y="${y}">${r.name}</text><text class="size" x="${x}" y="${y}" dy="1.35em">${r.size.toFixed(1)} m²</text>`; }).join('');
  if (what === 'plan' && !small && on('dimensions')) out += `<g class="dimension">${dimension(-15, 400, -62, true, '4.15 m')}${dimension(400, 680, -62, true, '2.80 m')}${dimension(680, 960, -62, true, '2.80 m')}${dimension(960, 1215, -62, true, '2.55 m')}${dimension(-15, 420, -62, false, '4.35 m')}${dimension(420, 915, -62, false, '4.95 m')}</g>`;
  if (what === 'wiring') {
    if (on('wires')) out += WIRES.map((w, i) => [w, i]).sort((a, b) => is('wire', a[1]) - is('wire', b[1])).map(([w, i]) => (is('wire', i) ? `<polyline class="halo" points="${w.line}"/>` : '') + `<polyline class="wire${is('wire', i) ? ' chosen' : ''}" points="${w.line}" stroke="var(--${w.kind})"${w.kind === 'switches' ? ' stroke-dasharray="6 4"' : ''}${/10$/.test(w.size) ? ' style="stroke-width: 4"' : ''}/>` + (small ? '' : `<polyline class="hit" data-item="wire:${i}" points="${w.line}"><title>${w.name}</title></polyline>`)).join('');
    const layer = { socket: 'sockets', light: 'lights', fan: 'fans', switch: 'switches' };
    out += ELEMENTS.map((e, i) => (on(layer[e.kind] ?? 'boxes') ? drawElement(e, i, is('element', i)) : '')).join('');
  } else if (kind === 'wall') { const [, x, y, x2, y2] = WALLS[n]; out += handle(x, y, true) + handle(x2, y2, true); }
  else if (kind === 'opening') { const [, x, y, turned, w] = OPENINGS[n]; out += turned ? handle(x, y - w / 2) + handle(x, y + w / 2) : handle(x - w / 2, y) + handle(x + w / 2, y); }
  return out;
}
// pictures for cards and examples: <svg class="plan" data-house="plan">
document.querySelectorAll('svg[data-house]').forEach((svg) => {
  svg.setAttribute('viewBox', svg.dataset.view ?? '-60 -60 1320 1020');
  svg.innerHTML = drawHouse({ what: svg.dataset.house, small: !('names' in svg.dataset), chosen: svg.dataset.chosen });
  svg.style.setProperty('--upp', svg.viewBox.baseVal.width / (svg.clientWidth || 300));
});
document.querySelectorAll('svg[data-symbol]').forEach((svg) => {
  const kind = svg.dataset.symbol, [x, y, w, h] = BOUNDS[kind], s = Math.max(w, h) * 1.25;
  svg.setAttribute('viewBox', `${x + w / 2 - s / 2} ${y + h / 2 - s / 2} ${s} ${s}`);
  svg.classList.add('plan');
  svg.innerHTML = `<g class="symbol" style="color: var(--${COLOUR[kind]})" stroke="currentColor">${symbol(kind)}</g>`;
});
