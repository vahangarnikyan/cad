/* The inside of the main box: cables on top, two rails of devices, busbars under them, and the bars for neutral and earth. */
const MODULE = 44, PAD = 10, RAILS = [92, 268], RAIL = 118, FOOT = 432;
const SOCKETS = 'var(--sockets)', LIGHTS = 'var(--lights)';
// id, rail, place, modules, rating, short name, colour, cable
const DEVICES = [
  ['main', 0, 0, 2, '40 A', 'Main breaker', 'var(--supply)', ['Supply', '3×10']],
  ['rcd1', 0, 2, 2, '40 A', 'RCD Sockets', 'var(--soft-line)'],
  ['kitchen', 0, 4, 1, '16 A', 'Kitchen', SOCKETS, ['Kitchen', '3×2.5']], ['living', 0, 5, 1, '16 A', 'Living', SOCKETS, ['Living', '3×2.5']],
  ['bedroom', 0, 6, 1, '16 A', 'Bed', SOCKETS, ['Bed', '3×2.5']], ['wet', 0, 7, 1, '16 A', 'Bath, utility', SOCKETS, ['Bath', '3×2.5']],
  ['rcd2', 1, 0, 2, '40 A', 'RCD Lights', 'var(--soft-line)'],
  ['lights', 1, 2, 1, '10 A', 'Lights', LIGHTS, ['Lights', '3×1.5']],
];
const board = document.getElementById('board');
const mid = ([, , at, wide]) => PAD + (at + wide / 2) * MODULE, by = (id) => DEVICES.find((d) => d[0] === id);
function drawWires() {
  const line = (d, conductor, more = '') => `<path d="${d}" fill="none" stroke="var(--${conductor})" stroke-width="2" stroke-linejoin="round"${more}/>`;
  const bar = (x, y, w, colour, name) => `<rect x="${x}" y="${y}" width="${w}" height="12" rx="2" fill="var(--${colour})" fill-opacity=".45" stroke="var(--${colour})"/>${Array.from({ length: Math.floor(w / 16) }, (_, i) => `<circle cx="${x + 10 + i * 16}" cy="${y + 6}" r="2.4" fill="#eef1f1"/>`).join('')}<text x="${x}" y="${y + 27}" fill="#b3bdc0" font-size="11">${name}</text>`;
  const [m, a, b] = ['main', 'rcd1', 'rcd2'].map((id) => mid(by(id))), under = RAILS[0] + RAIL + 12, end = RAILS[1] + RAIL + 12;
  let out = '';
  for (const d of DEVICES.filter((x) => x[7] && x[0] !== 'main')) {
    const x = mid(d), top = RAILS[d[1]], neutral = d[1] ? 116 + 20 : 116 - 6;
    const lane = d[0] === 'lights' ? 416 : 402;
    out += line(`M${x - 8} 48V${top + 10}`, 'phase');
    out += line(`M${x} 48V${lane}H${d[1] ? 176 : 26 + (d[2] - 4) * 16}V${FOOT}`, 'neutral', ' opacity=".55"');
    out += line(`M${x + 8} 48V${FOOT - 6}`, 'earth', ' opacity=".55"') + line(`M${x + 8} 48V${FOOT - 6}`, 'earth', ' opacity=".55"').replace('var(--earth)', '#f2d34b').replace('stroke-width="2"', 'stroke-width="2" stroke-dasharray="4 5"') + line(`M${x + 8} ${FOOT - 6}V${FOOT}`, 'earth');
  }
  out += line(`M${m - 8} 48V${RAILS[0] + 10}`, 'phase') + line(`M${m} 48V${RAILS[0] + 10}`, 'neutral');
  out += line(`M${m - 8} ${RAILS[0] + RAIL - 8}V${under + 18}H4V${RAILS[0] - 14}H${a - 8}V${RAILS[0] + 10}`, 'phase') + line(`M${m} ${RAILS[0] + RAIL - 8}V${under + 26}H-3V${RAILS[0] - 22}H${a}V${RAILS[0] + 10}`, 'neutral');
  out += line(`M${m - 8} ${under + 18}V${RAILS[1] + 10}`, 'phase') + line(`M${m} ${under + 26}V${RAILS[1] + 10}`, 'neutral');
  const bus = (from, to, y) => { const xs = [mid(from), ...to.map(mid)]; return `<g fill="var(--phase)"><rect x="${xs[0] - 10}" y="${y - 6}" width="${xs.at(-1) - xs[0] + 14}" height="5" rx="1"/>${xs.map((x) => `<rect x="${x - 10}" y="${y - 20}" width="4" height="16"/>`).join('')}</g>`; };
  out += bus(by('rcd1'), DEVICES.slice(2, 6), under) + bus(by('rcd2'), [by('lights')], end);
  out += bar(16, FOOT, 118, 'neutral', 'Neutral, sockets') + bar(166, FOOT, 70, 'neutral', 'Neutral, lights') + bar(262, FOOT, 118, 'earth', 'Earth');
  return out;
}
function drawBoard(chosen = 'kitchen', wires = true) {
  const width = 12 * MODULE + 2 * PAD;
  const height = wires ? FOOT + 36 : RAILS[1] + RAIL;
  board.style.cssText = `width: ${width}px; height: ${height}px`;
  board.innerHTML = `<svg width="${width}" height="${height}" style="overflow: visible" aria-hidden="true">${wires ? drawWires() : ''}</svg>`
    + DEVICES.filter((d) => d[7]).map((d) => `<button type="button" class="cable" data-device="${d[0]}" style="left: ${mid(d) - 21}px; top: 0; width: 42px"><span>${d[7][0]}</span><strong>${d[7][1]}</strong></button>`).join('')
    + RAILS.map((y, r) => {
      const here = DEVICES.filter((d) => d[1] === r), used = here.reduce((n, d) => Math.max(n, d[2] + d[3]), 0);
      return `<div class="rail" style="top: ${y}px; left: 0; grid-template-columns: repeat(12, ${MODULE}px)">${here.map((d) => `<button type="button" class="device" data-device="${d[0]}" aria-pressed="${d[0] === chosen}" style="--c: ${d[6]}; grid-column: ${d[2] + 1} / span ${d[3]}"><strong>${d[4]}</strong><i></i><span>${d[5]}</span></button>`).join('')}${Array.from({ length: 12 - used }, () => '<div class="device free"></div>').join('')}</div>`;
    }).join('');
}
