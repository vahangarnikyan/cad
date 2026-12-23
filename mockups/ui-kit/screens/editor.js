/* Makes the editor mockup respond: select things, switch steps and tabs, show and hide layers, zoom and move. Nothing is saved. */
const $ = (q, from = document) => from.querySelector(q), $$ = (q, from = document) => [...from.querySelectorAll(q)];
const svg = $('#plan'), side = $('.side'), state = params.get('state') ?? 'plan', readOnly = state === 'readonly';
let step = state === 'plan' ? 'plan' : 'wiring', chosen = '', view = null;
const tab = { plan: 'floor', wiring: 'summary' }, hidden = new Set();
const metres = (cm) => (cm / 100).toFixed(2) + ' m';

const draw = () => { svg.innerHTML = `<defs><pattern id="grid" width="100" height="100" patternUnits="userSpaceOnUse"><path class="grid" d="M100 0H0V100"/></pattern></defs><rect x="-4000" y="-4000" width="9000" height="9000" fill="url(#grid)"/>` + drawHouse({ what: step, chosen, hidden }); };
let whole = 1;
function setView(next) {
  const { clientWidth: w, clientHeight: h } = svg;
  if (!w) return;
  if (!next) { const upp = Math.max(1360 / (w - 40), 1070 / (h - 120)); whole = upp; next = { x: 575 - (w * upp) / 2, y: 425 - ((h - 20) * upp) / 2, upp }; }
  view = next;
  svg.setAttribute('viewBox', `${view.x} ${view.y} ${w * view.upp} ${h * view.upp}`);
  svg.style.setProperty('--upp', view.upp);
  $('.drawing .value').textContent = Math.round((whole / view.upp) * 100) + '%';
  $('.scale-bar i').style.width = 200 / view.upp + 'px';
}
function zoom(by, px = svg.clientWidth / 2, py = svg.clientHeight / 2) {
  const upp = Math.min(whole * 4, Math.max(whole / 12, view.upp * by));
  setView({ x: view.x + px * (view.upp - upp), y: view.y + py * (view.upp - upp), upp });
}
$$('[data-zoom]').forEach((b) => (b.onclick = () => (b.dataset.zoom === 'fit' ? setView() : zoom(b.dataset.zoom === '1' ? whole / view.upp : +b.dataset.zoom))));
svg.addEventListener('wheel', (e) => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
new ResizeObserver(() => setView(view && Math.abs(view.upp - whole) > 1e-6 ? view : null)).observe(svg);

function fill() { // what is selected, in the panel
  const [kind, i] = chosen.split(':');
  let show = 'none', v = {};
  if (kind === 'wall') { const [name, x, y, x2, y2, t] = WALLS[i]; show = 'wall'; v = { name, thick: (t / 100).toFixed(2), length: metres(x2 - x + y2 - y) }; }
  if (kind === 'opening') {
    const [type, x, y, turned, w, , , , name] = OPENINGS[i], along = turned ? y : x, wall = WALLS.find(([, a, b, c, d]) => (turned ? a === c && a === x : b === d && b === y));
    const end = turned ? wall[4] : wall[3], start = turned ? wall[2] : wall[1];
    show = type; v = { name, width: (w / 100).toFixed(2), leaf: w > 140 ? `2 × ${metres(w / 2 - 5)}` : metres(w - 10), ends: `${metres(along - w / 2 - start)} and ${metres(end - along - w / 2)}` };
  }
  if (kind === 'wire') { const w = WIRES[i]; show = 'wire'; v = { name: 'Cable · ' + KINDS.find(([k]) => k === w.kind)[1], run: w.name, length: w.length.toFixed(1) + ' m' }; }
  if (kind === 'element') { const e = ELEMENTS[i]; show = /box$/.test(e.kind) && e.kind !== 'mainbox' ? 'box' : e.kind; v = { name: e.name, room: e.room, from: e.from ?? 'Not connected', light: { Kitchen: 'Light 1', Hall: 'Light 2', Bathroom: 'Light 3', Utility: 'Light 4', 'Living room': 'Light 6', Bedroom: 'Light 7' }[e.room], boxtype: e.kind === 'lightbox' ? 1 : 0 }; }
  $$('[data-for]').forEach((p) => (p.hidden = p.dataset.for !== show));
  const panel = $(`[data-for="${show}"]`);
  $$('[data-v]', panel).forEach((x) => {
    const value = v[x.dataset.v];
    if (value === undefined) return;
    if (x.dataset.v === 'boxtype') $$('input', x)[value].checked = true;
    else if (x.tagName === 'INPUT') x.value = value;
    else x.textContent = value;
    x.classList.toggle('danger', value === 'Not connected');
  });
}
function select(item, open = true) { chosen = item; if (open && item) openTab('item'); draw(); fill(); }
function openTab(name) {
  tab[step] = name;
  $$('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== name));
  const t = $(`.side > .tabs[data-${step}] [data-tab="${name}"]`);
  $$('.tab', t.parentNode).forEach((x) => { x.setAttribute('aria-selected', x === t); x.tabIndex = x === t ? 0 : -1; });
  $('#properties').scrollTop = 0;
}
$$('.side > .tabs:not(.cards)').forEach((t) => t.addEventListener('open', (e) => openTab(e.detail.dataset.tab)));

function setStep(next) {
  step = next;
  chosen = '';
  $(`#step [value=${step}]`).checked = true;
  $$('[data-plan]').forEach((x) => (x.hidden = step !== 'plan'));
  $$('[data-wiring]').forEach((x) => (x.hidden = step !== 'wiring'));
  if (step === 'plan') showBox(false);
  openTab(tab[step]);
  draw();
  fill();
}
$('#step').onchange = (e) => setStep(e.target.value);

// main box
const cards = $('#panels');
function showBox(yes, open = yes) {
  cards.hidden = !open;
  side.classList.toggle('wide', yes);
  $('#box').hidden = !yes;
  $('#properties').hidden = yes;
  $$('.side > .tabs:not(.cards)').forEach((t) => (t.hidden = yes || !(`${step}` in t.dataset)));
  $$('.tab', cards).forEach((t) => t.setAttribute('aria-selected', (t.dataset.tab === 'box') === yes));
}
cards.addEventListener('open', (e) => showBox(e.detail.dataset.tab === 'box', true));
cards.addEventListener('click', (e) => { if (e.target.closest('.close')) { e.stopPropagation(); showBox(false); } }, true);
$('[data-open-box]').onclick = () => showBox(true);
let device = 'kitchen';
drawBoard(device);
$('#show-wiring').onchange = (e) => drawBoard(device, e.target.checked);
const NAMES = { kitchen: ['Kitchen sockets', 'Socket box, kitchen', 'Kitchen: 4 sockets', '2.5 mm²'], living: ['Living room sockets', 'Socket box, living room', 'Living room: 5 sockets', '2.5 mm²'], bedroom: ['Bedroom sockets', 'Socket box, bedroom', 'Bedroom: 4 sockets', '2.5 mm²'], wet: ['Bath and utility sockets', 'Socket 14', 'Bathroom: 1, Utility: 1', '2.5 mm²'], lights: ['Lights', 'Lighting box, hall', 'All rooms: 7 lights, 1 fan', '1.5 mm²'], main: ['Main breaker', 'Both RCDs', 'Whole house', '10 mm²'], rcd1: ['RCD Sockets', '4 breakers', 'Kitchen, Living room, Bedroom, Bathroom, Utility', '2.5 mm²'], rcd2: ['RCD Lights', '1 breaker', 'All rooms', '1.5 mm²'] };
$('#board').onclick = (e) => {
  const b = e.target.closest('[data-device]');
  if (!b) return;
  device = b.dataset.device;
  $$('.device').forEach((d) => d.dataset.device && d.setAttribute('aria-pressed', d.dataset.device === device));
  const [name, ...rest] = NAMES[device];
  $('#breaker h3').textContent = name;
  $$('#breaker dd').forEach((d, i) => (d.textContent = rest[i]));
  $('#breaker .two').hidden = !['kitchen', 'living', 'bedroom', 'wet', 'lights'].includes(device);
};
$('[name="box-view"]').closest('.segmented').onchange = (e) => {
  const parts = e.target.value === '1';
  $$('[data-box-only]').forEach((x) => (x.hidden = parts));
  $$('[data-parts-only]').forEach((x) => (x.hidden = !parts));
};

// tools
const HINTS = { Wall: 'Click to start a wall. Click a point again to finish.', Separator: 'Click where the separator starts.', Door: 'Click a wall to place a door.', Window: 'Click a wall to place a window.', 'Roller door': 'Click a wall to place a roller door.', Label: 'Click in a room to name it.', Scale: 'Click two points you know the distance between.', Ruler: 'Click two points to measure between them.', Dimension: 'Click the first point to measure from.', 'Line up': 'Click a point that is the same on every floor.', Entry: 'Click the wall where the power comes in.', 'Main box': 'Click a wall to place the main box.', 'Local box': 'Click a wall to place a local box.', Socket: 'Click a wall to place a socket.', Light: 'Click where the light goes.', Fan: 'Click a wall to place a fan.', Switch: 'Click a wall to place a switch.', Riser: 'Click where cables go to the other floor.', Connect: 'Click what to connect, then what feeds it.' };
const bar = $('.drawing .hint-bar');
function setTool(name) {
  $$('.tool').forEach((t) => t.setAttribute('aria-pressed', t.dataset.tool === name));
  bar.hidden = !HINTS[name];
  bar.textContent = HINTS[name] ?? '';
  if (name !== 'Select' && chosen) select('');
}
document.addEventListener('click', (e) => { const t = e.target.closest('.tool'); if (t) setTool(t.dataset.tool); });
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, textarea, .dropdown, dialog')) return;
  if (e.key === 'Escape') { setTool('Select'); select(''); }
  if (e.key.toLowerCase() === 'f') setView();
  $(`.workspace > [data-${step}] .tool[aria-keyshortcuts="${e.key.toUpperCase()}"]`)?.click();
});

// click to select, drag to move the plan
let drag = null;
svg.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, view, item: e.target.closest('[data-item]')?.dataset.item ?? '' }; svg.setPointerCapture(e.pointerId); };
svg.onpointermove = (e) => {
  if (!drag || (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4)) return;
  drag.moved = true;
  setView({ ...drag.view, x: drag.view.x - (e.clientX - drag.x) * drag.view.upp, y: drag.view.y - (e.clientY - drag.y) * drag.view.upp });
};
svg.onpointerup = () => { if (drag && !drag.moved) { setTool('Select'); if (drag.item) showBox(false, !cards.hidden); select(drag.item); } drag = null; };
$('[data-show-missing]').onclick = () => select(`element:${ELEMENTS.findIndex((x) => x.from === null)}`);

$$('[data-layer]').forEach((x) => (x.onchange = () => { hidden[x.checked ? 'delete' : 'add'](x.dataset.layer); draw(); }));
$('#floors').addEventListener('open', (e) => { const plot = e.detail.dataset.tab === 'plot'; $('.workspace').hidden = plot; $('.plot').hidden = !plot; $('#step').hidden = plot; });
const detect = $('#detect');
detect.onclick = () => {
  const before = detect.innerHTML;
  detect.setAttribute('aria-busy', 'true');
  detect.textContent = 'Detecting walls…';
  setTimeout(() => { detect.removeAttribute('aria-busy'); detect.innerHTML = before; toast('success', '8 walls, 6 doors and 7 windows found.', 'Undo'); }, 2500);
};

// numbers
const rows = (list, total) => `<table class="table"><tbody>${list.map(([a, b]) => `<tr><td>${a}</td><td class="num">${b}</td></tr>`).join('')}${total ? `<tr class="total"><td>Total</td><td class="num">${total}</td></tr>` : ''}</tbody></table>`;
$('[data-fill=areas]').innerHTML = rows(ROOMS.map((r) => [r.name, r.size.toFixed(1) + ' m²']), ROOMS.reduce((s, r) => s + r.size, 0).toFixed(1) + ' m²');
$('[data-fill=counts]').innerHTML = rows([['Sockets', countOf('socket')], ['Lights', countOf('light')], ['Fans', countOf('fan')], ['Switches', countOf('switch')], ['Socket boxes', countOf('socketbox')], ['Lighting boxes', countOf('lightbox')]]);
$('[data-fill=cables]').innerHTML = rows(KINDS.map(([k, name]) => [`<i class="swatch" style="--c: var(--${k})"></i>${name}`, lengthOf((w) => w.kind === k).toFixed(1) + ' m']), lengthOf(() => true).toFixed(1) + ' m');
$('[data-fill=sizes]').innerHTML = '<div class="part-name">By size</div>' + rows([...new Set(WIRES.map((w) => w.size))].sort((a, b) => a.slice(4) - b.slice(4)).map((s) => [s + ' mm²', lengthOf((w) => w.size === s).toFixed(1) + ' m']));
$$('[data-colour]').forEach((x) => { x.value = getComputedStyle(svg).getPropertyValue('--' + x.dataset.colour).trim(); x.oninput = () => svg.style.setProperty('--' + x.dataset.colour, x.value); });

if (readOnly) {
  $$('#properties :is(input, .btn):not([data-layer], [data-show-missing], [data-open-box], [data-panel=summary] .segmented input, [data-panel=view] input, [data-toast])').forEach((x) => (x.disabled = true));
  $$('#properties .dropdown button').forEach((x) => (x.disabled = true));
  $$('.tool').forEach((t) => (t.disabled = !['Select', 'Ruler'].includes(t.dataset.tool)));
  $$('[data-edit]').forEach((x) => x.remove());
}
setStep(step);
if (state === 'plan') select('opening:0');
if (state === 'box') showBox(true);
