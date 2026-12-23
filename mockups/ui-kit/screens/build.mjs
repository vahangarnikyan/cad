// Writes the screens. Run after a change: node build.mjs
import { writeFileSync } from 'node:fs';
import { icon, btn, iconBtn, field, count, drop, seg, check, slider, values, hint, alert, table, tabs, dialog, toolbar } from './parts.mjs';

function page(file, title, body, { states = '', scripts = [] } = {}) {
  writeFileSync(new URL(file, import.meta.url), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Area53 mockup</title>
<link rel="stylesheet" href="../kit.css">
<link rel="stylesheet" href="screens.css">
</head>
<body data-states="${states}">
${body.trim()}
<script src="screens.js"></script>
<script src="../kit.js"></script>
${scripts.map((s) => `<script src="${s}"></script>\n`).join('')}</body>
</html>
`);
}
const buttons = (...all) => `<div class="buttons">${all.join('')}</div>`;
const remove = (text = 'Delete', more = '') => btn(text, 'small quiet danger', more);
const panel = (attr, title, ...parts) => `<section class="panel" ${attr}>${title && `<h3>${title}</h3>`}${parts.join('\n')}</section>`;
const swatch = (kind) => `<i class="swatch" style="--c: var(--${kind})"></i>`;
const cancel = btn('Cancel', '', 'data-close');

// ---- the editor
const item = [
  panel('data-for="none"', 'Nothing selected', '<p class="muted" data-plan>Click a wall, door, window or room on the plan to see and change it here.</p><p class="muted" data-wiring>Click a socket, light, switch, box or cable on the plan to see and change it here.</p>'),
  panel('data-for="wall"', '<span data-v="name">Wall</span>', field('Thickness', '0.30', { unit: 'm', more: 'data-v="thick"' }), values([['Length', '12.00 m', 'data-v="length"']]), hint('Click a point to split the wall there or remove it. Alt-drag moves a point on its own.'), buttons(remove('Delete wall'))),
  panel('data-for="door"', '<span data-v="name">Door</span>', seg('Type', ['Door', 'Window', 'Roller'], 0, { title: false }), `<div class="two">${field('Width', '1.00', { unit: 'm', more: 'data-v="width"' })}${field('Height', '2.10', { unit: 'm' })}</div>`, field('Frame on each side', '0.05', { unit: 'm' }), values([['Leaf', '0.90 m', 'data-v="leaf"'], ['To wall ends', '4.90 m and 6.10 m', 'data-v="ends"']]), buttons(btn('Flip side', 'small'), btn('Flip hinge', 'small')), hint('Drag it along the wall or onto another one. Drag an edge to resize it.'), buttons(remove())),
  panel('data-for="window"', 'Window', seg('Type', ['Door', 'Window', 'Roller'], 1, { title: false }), `<div class="two">${field('Width', '1.60', { unit: 'm', more: 'data-v="width"' })}${field('Height', '1.40', { unit: 'm' })}</div>`, field('Sill height', '0.90', { unit: 'm' }), values([['To wall ends', '', 'data-v="ends"']]), hint('Drag it along the wall or onto another one. Drag an edge to resize it.'), buttons(remove())),
  ...[['socket', ['Fed from']], ['fan', ['Fed from']], ['light', ['Fed from']], ['box', ['Fed from']], ['mainbox', []], ['entry', []]].map(([kind]) => panel(`data-for="${kind}"`, '<span data-v="name"></span>',
    field('Label', '', { placeholder: 'Shown on the plan' }),
    kind === 'light' ? '' : field('Height above floor', { socket: '0.30', fan: '2.30', box: '2.40', mainbox: '1.50', entry: '2.40' }[kind], { unit: 'm' }),
    kind === 'fan' ? check('Run-on timer', true, 'Needs a constant live wire.') : '',
    kind === 'box' ? seg('Box type', ['Sockets', 'Lighting'], 0, { more: 'data-v="boxtype"' }) : '',
    values([['Area', '', 'data-v="room"'], ...(kind === 'entry' ? [] : [['Fed from', '', 'data-v="from"']])]),
    kind === 'mainbox' ? btn('Show breakers', 'small block', 'data-open-box') : '',
    ['mainbox', 'entry'].includes(kind) ? '' : buttons(btn('Change source', 'small'), kind === 'box' ? '' : btn('Direct to main box', 'small')),
    buttons(remove()))),
  panel('data-for="switch"', '<span data-v="name"></span>', field('Label', '', { placeholder: 'Shown on the plan' }), field('Height above floor', '1.10', { unit: 'm' }), values([['Area', '', 'data-v="room"'], ['Type', 'One-way']]), `<div><div class="part-name">Controls</div><ul class="chips"><li><span data-v="light">Light 1</span><button type="button" aria-label="Unlink">${icon('close', 14)}</button></li></ul></div>`, buttons(btn('Link lights and fans', 'small'), btn('Add another switch for these', 'small')), buttons(remove())),
  panel('data-for="wire"', '<span data-v="name"></span>', drop('Size', ['Default, 3 × 2.5 mm²', '3 × 1.5 mm²', '3 × 2.5 mm²', '3 × 4 mm²', '3 × 6 mm²']), values([['Run', '', 'data-v="run"'], ['Length', '', 'data-v="length"']]), hint('Double-click the cable to add a bend. Drag bends to shape the route, and double-click one to remove it.'), buttons(btn('Reset route', 'small', 'disabled'), remove('Disconnect'))),
].join('\n');
const floorTab = [
  panel('', 'Floor', field('Name', 'Ground floor'), `<div class="two">${field('Ceiling height', '2.70', { unit: 'm' })}${field('Slab thickness', '0.30', { unit: 'm' })}</div>`, values([['Floor level', '+0.00 m']]), buttons(remove('Clear floor'), remove('Delete floor…', 'data-dialog="delete-floor"'))),
  panel('data-edit', 'Floor plan', `<label class="upload">${icon('upload')}<strong>Replace plan</strong><span class="hint">PNG, JPEG, WebP or PDF, first page</span><input type="file"></label>`, btn(`${icon('spark', 18)}Detect walls with AI`, 'block', 'id="detect"'), hint('Detection replaces the walls you have now. Undo brings them back.')),
  panel('', 'Scale', values([['Current', '1 : 82']]), btn('Calibrate: pick two points', 'small block')),
  panel('', 'Areas', '<div data-fill="areas"></div>', buttons(btn('Add room label', 'small'), btn('Draw a separator', 'small'))),
  panel('', 'Line up floors', values([['First floor', 'Lined up']]), hint('Risers must be in the same place on every floor. Mark the same point on both floors, such as an outer corner.'), btn('Move matching point', 'small block')),
].join('\n');
const summaryTab = panel('', 'Ground floor', seg('Show', ['This floor', 'Whole house'], 0, { title: false }), alert('warning', '1 socket has no supply. It has a red ring.', { action: btn('Show', '', 'data-show-missing') }), '<div data-fill="counts"></div>')
  + panel('', 'Cables', '<div data-fill="cables"></div>', '<div data-fill="sizes"></div>', hint('Route on the plan, plus the way down to each element, plus 10% slack.'), buttons(btn(`${icon('copy', 16)}Copy list`, 'small', 'data-toast="success|Cable list copied."'), remove('Clear wiring')));
const setupTab = panel('', 'Connections', seg('Sockets', ['Via local box', 'Socket to socket']), seg('Lights', ['Via local box', 'Light to light']), seg('Switches', ['To lighting box', 'Direct to light']), hint('For what you place from now on. What is there stays as it is.'))
  + panel('', 'Default heights', `<div class="two">${[['Socket', '0.30'], ['Switch', '1.10'], ['Main box', '1.50'], ['Box below ceiling', '0.30']].map(([l, v]) => field(l, v, { unit: 'm' })).join('')}</div>`);
const cablesTab = panel('', 'Route', seg('Cables run along', ['Ceiling', 'Floor']), seg('Route style', ['Right angles', 'Straight']), `<div class="two">${field('Distance to walls', '0.20', { unit: 'm' })}${field('Slack', '10', { unit: '%' })}${field('Extra to group', '15', { unit: '%' })}${field('Straighten below', '5', { unit: '°' })}</div>`)
  + panel('', 'Default sizes', ...[['Supply', '10', 4], ['Main box to socket box', '2.5', 1], ['Main box to lighting box', '2.5', 1], ['Sockets', '2.5', 1], ['Lights', '1.5', 0], ['Fans', '1.5', 0], ['Switch runs', '1.5', 0]].map(([l, , i]) => drop(l, ['3 × 1.5 mm²', '3 × 2.5 mm²', '3 × 4 mm²', '3 × 6 mm²', '3 × 10 mm²'], i)))
  + panel('', 'Colours', '<div class="part-name">On the plan</div>', `<div class="colours">${[['Supply', 'supply'], ['Main box', 'feeder'], ['Sockets', 'sockets'], ['Lights', 'lights'], ['Fans', 'fans'], ['Roller doors', 'motors'], ['Switch runs', 'switches']].map(([l, k]) => `<label class="colour"><input type="color" data-colour="${k}">${l}</label>`).join('')}</div>`, '<div class="part-name">Wires inside a cable</div>', `<div class="colours">${[['Phase', 'phase'], ['Neutral', 'neutral'], ['Earth', 'earth']].map(([l, k]) => `<label class="colour"><input type="color" data-colour="${k}">${l}</label>`).join('')}</div>`);
const layer = (name, text) => check(text, true, '', `data-layer="${name}"`);
const viewTab = panel('', 'Show on the plan', layer('walls', 'Walls'), layer('openings', 'Doors and windows'), layer('names', 'Room names'), layer('areas', 'Areas'), `<div data-plan>${layer('dimensions', 'Dimensions')}</div>`, `<div class="check-list" data-wiring>${layer('wires', 'Cables')}${layer('boxes', 'Boxes')}${layer('sockets', 'Sockets')}${layer('lights', 'Lights')}${layer('fans', 'Fans')}${layer('switches', 'Switches')}</div>`)
  + panel('', 'Plan image', check('Show the image', false), slider('Opacity', 40, 5, 100, 5, '%'))
  + panel('', 'Symbols', slider('Size', 100, 40, 300, 10, '%'));

const boxPanel = `<div id="box" class="scroll" role="tabpanel" hidden>
  <div class="box-head">
    <div class="line">${seg('View', ['Box', 'Parts list'], 0, { title: false, name: 'box-view' })}${drop('Range', ['Hager Volta', 'Schneider Resi9', 'ABB Mistral', 'Custom size'], 1)}${drop('Size', ['1 × 12', '2 × 12', '3 × 12', '4 × 12'], 1)}</div>
    <div class="line" data-box-only>${drop('Start from', ['RCDs per floor: sockets, lights', 'RCDs per local boxes', 'No RCDs'])}<div class="group">${btn('+ Isolator', 'small')}${btn('+ RCD', 'small')}${btn('+ Distribution blocks', 'small')}</div></div>
    <div class="line" data-box-only>${check('Busbars', true)}${check('Show wiring', true, '', 'id="show-wiring"')}<span class="hint">11 of 24 modules used</span></div>
  </div>
  <div data-box-only>
    <div class="board-wrap scroll"><div class="board" id="board"></div></div>
    <div class="box-side" id="breaker"><h3>Kitchen sockets</h3><div class="two">${drop('Rating', ['Auto, 16 A', '10 A', '13 A', '16 A', '20 A'])}${drop('RCD', ['RCD Sockets', 'RCD Lights', 'New RCD', 'Without RCD'])}${drop('Behind', ['Main breaker', 'New isolator'])}</div>${values([['Feeds', 'Socket box, kitchen'], ['Areas', 'Kitchen: 4 sockets'], ['Thinnest cable', '2.5 mm²']])}${hint('For planning only. Have an electrician check it against the local rules.')}</div>
  </div>
  <div data-parts-only class="box-side" hidden>
    ${table(['Part', 'Type', '#Qty', 'For'], [['Enclosure', '2 × 12 modules', 1, 'Main box'], ['Main breaker', '40 A, 1P+N', 1, 'Whole house'], ['RCD', '40 A, 30 mA', 2, 'Sockets, lights'], ['Breaker', '16 A, 1P', 4, 'Sockets'], ['Breaker', '10 A, 1P', 1, 'Lights and fan'], ['Busbar', '2-pole, cut to size', 2, 'RCD to breakers']])}
    ${hint('Many enclosures come with an earth and a neutral bar, so check before you buy more. Ask your electrician which breaker curve you need, B or C.')}
    <div>${btn(`${icon('copy', 16)}Copy list`, 'small', 'data-toast="success|Parts list copied."')}</div>
  </div>
</div>`;
const settings = dialog('settings', 'Settings', `<h3>Units</h3>${seg('Units', ['m', 'cm', 'mm'], 0, { title: false })}${hint('For lengths on the plan and in the panels. Areas stay in m², and cable lengths in m.')}<h3>Drawing walls</h3>${slider('Snap distance', 10, 0, 40, 1, 'px')}${hint('How close a point must be before it snaps to a wall or another point. 0 turns it off. Hold Shift to skip it.')}${check('Line up with other walls', true, 'A pink line shows what the point lines up with.')}${slider('Line-up distance', 6, 0, 40, 1, 'px')}<h3>Cables</h3>${slider('Gap between parallel cables', 4, 0, 20, 1, 'px')}${hint('These settings are saved in this browser.')}`, cancel + '<button class="btn primary">Save</button>', { cls: 'wide long' });
const deleteFloor = dialog('delete-floor', 'Delete “Ground floor”?', '<p>Its walls, wiring and plan image are deleted for good. Undo does not bring them back.</p>', cancel + '<button class="btn danger">Delete floor</button>');
const addFloor = dialog('add-floor', 'Add a floor', field('Name', '', { placeholder: 'Second floor', more: 'required maxlength="60"' }) + drop('Position', ['Above First floor', 'Between Ground floor and First floor', 'Below Ground floor']) + field('Ceiling height', '2.70', { unit: 'm' }) + drop('Start with', ['An empty floor', 'Walls, doors and windows of Ground floor', 'Walls, doors and windows of First floor']), cancel + '<button class="btn primary">Add floor</button>');

page('editor.html', 'My house', `<div class="editor">
  <header class="topbar"><a class="btn icon quiet" href="projects.html" aria-label="All projects">${icon('All projects')}<span class="tip below" aria-hidden="true">All projects</span></a><span class="name">My house</span>
    <div class="tabs" role="tablist" aria-label="Floors" id="floors">${[['plot', 'Plot'], ['ground', 'Ground floor'], ['first', 'First floor']].map(([k, t], i) => `<button type="button" class="tab" role="tab" data-tab="${k}" aria-selected="${i === 1}" tabindex="${i === 1 ? 0 : -1}">${t}</button>`).join('')}<button type="button" class="btn icon quiet" aria-label="Add a floor" title="Add a floor" data-dialog="add-floor" data-state="plan wiring box">${icon('Add a floor')}</button></div>
    <span class="space"></span>
    <div class="segmented" role="radiogroup" aria-label="Step" id="step"><label><input type="radio" name="step" value="plan"><span>1 · Plan</span></label><label><input type="radio" name="step" value="wiring"><span>2 · Wiring</span></label></div>
    <div class="group" role="group" aria-label="Undo and redo" data-state="plan wiring box">${iconBtn('Undo', 'Undo', '', { key: 'Ctrl Z' })}${iconBtn('Redo', 'Redo', '', { key: 'Ctrl Y', more: 'disabled' })}</div>
    <span class="saved" data-state="plan wiring box"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.5l3 3 6-7"/></svg>Saved</span>
    <span class="badge" data-state="readonly">Read-only</span><a class="btn" href="subscription.html" data-state="readonly">Make editable</a>
    ${iconBtn('Settings', 'Settings', 'quiet', { tip: 'below end', more: 'data-dialog="settings"' })}
  </header>
  <div class="workspace">
    <div data-plan>${toolbar('plan')}</div><div data-wiring>${toolbar('wiring')}</div>
    <main class="drawing"><svg class="plan" id="plan"></svg><div class="hint-bar floating" hidden></div>
      <div class="group floating" role="group" aria-label="Zoom">${iconBtn('Zoom out', 'Zoom out', '', { tip: 'up', more: 'data-zoom="1.25"' })}<button type="button" class="btn value" data-zoom="1" aria-label="Zoom to 100%">100%</button>${iconBtn('Zoom in', 'Zoom in', '', { tip: 'up', more: 'data-zoom="0.8"' })}${iconBtn('Fit to view', 'Fit to view', '', { tip: 'up', key: 'F', more: 'data-zoom="fit"' })}</div>
      <div class="scale-bar floating"><i></i><span>2 m</span></div>
    </main>
    <aside class="side" aria-label="Properties">
      <div class="tabs cards" role="tablist" aria-label="Panels" id="panels" hidden><span><button type="button" class="tab" role="tab" data-tab="properties" aria-selected="false" tabindex="-1"><span>Properties</span></button></span><span><button type="button" class="tab" role="tab" data-tab="box" aria-selected="true" tabindex="0"><span>Main box</span></button><button type="button" class="close" aria-label="Close Main box">${icon('close', 14)}</button></span></div>
      ${tabs('Plan panel', [['item', 'Item'], ['floor', 'Floor'], ['view', 'View']], 1, '', 'data-plan')}
      ${tabs('Wiring panel', [['item', 'Item'], ['summary', 'Summary <span class="badge warning">1</span>'], ['setup', 'Setup'], ['cables', 'Cables'], ['view', 'View']], 1, '', 'data-wiring')}
      <div class="scroll" id="properties" role="tabpanel"><div data-panel="item">${item}</div><div data-panel="floor">${floorTab}</div><div data-panel="summary">${summaryTab}</div><div data-panel="setup">${setupTab}</div><div data-panel="cables">${cablesTab}</div><div data-panel="view">${viewTab}</div></div>
      ${boxPanel}
    </aside>
  </div>
  <div class="plot" hidden><label class="upload">${icon('upload')}<strong>Upload the site plot</strong><span class="hint">Drop a file here or click to choose one.<br>PNG, JPEG, WebP or PDF</span><input type="file"></label></div>
</div>${settings}${deleteFloor}${addFloor}`, { states: 'plan:Plan|wiring:Wiring|box:Main box|readonly:Read-only', scripts: ['plan.js', 'board.js', 'editor.js'] });

// ---- pages outside the editor
const site = (now, title, side, body, admin = false) => `<div class="site"><nav class="site-nav" aria-label="Main"><a class="brand" href="${admin ? 'admin.html' : 'projects.html'}">Area53${admin ? ' admin' : ''}</a>${(admin ? [['Users', 'admin.html'], ['Orders', '#'], ['Admins', '#'], ['Log', '#'], ['Settings', '#']] : [['Projects', 'projects.html'], ['Subscription', 'subscription.html'], ['Account', 'account.html']]).map(([t, to]) => `<a href="${to}"${t === now ? ' aria-current="page"' : ''}>${t}</a>`).join('')}<span class="who">${admin ? 'admin' : 'anna'}@example.com</span>${btn('Log out', 'small')}</nav>
<header class="page-head"><h1>${title}</h1><div>${side}</div></header>${body}</div>`;
const sheet = (title, ...parts) => `<section class="widget"><h2>${title}</h2>${parts.join('')}</section>`;

const card = (name, about, edited, { tag = '', picture = '', foot = '', to = 'editor.html' } = {}) => `<li class="card"><div class="picture">${picture || 'No plan yet'}</div>${tag && `<div class="tags"><span class="badge">${tag}</span></div>`}<div class="about"><a class="cover" href="${to}">${name}</a><span class="muted">${about}</span></div><div class="foot"><span>Edited ${edited}</span>${foot}</div></li>`;
const picture = (what, mirrored = false) => `<svg class="plan" data-house="${what}"${mirrored ? ' style="transform: scaleX(-1)"' : ''} preserveAspectRatio="xMidYMid meet" aria-hidden="true"></svg>`;
const bin = (name) => iconBtn('bin', `Delete ${name}`, 'quiet small', { tip: '', size: 17, more: 'data-dialog="delete-project"' });
const sample = card('Sample house', 'House · 2 floors', '3 December', { tag: 'Sample', picture: picture('plan'), to: 'editor.html?state=readonly' });
page('projects.html', 'Projects', site('Projects', 'Projects', btn('Settings', '', 'data-dialog="settings"') + btn(`${icon('Add a floor', 16)}New project`, 'primary', 'data-dialog="new-project" data-state="list empty"') + '<a class="btn primary" href="subscription.html?state=none" data-state="readonly">Subscribe</a>', `
<div class="sheets">
${alert('warning', 'You have no active subscription, so your projects are read-only.', { action: '<a class="btn" href="subscription.html?state=none">Renew</a>', more: 'data-state="readonly"' })}
<ul class="card-grid" data-state="list">${card('My house', 'House · 2 floors', 'today', { picture: picture('wiring'), foot: bin('My house') })}${card('Lake house', 'House · 1 floor', 'yesterday', { picture: picture('plan', true), foot: bin('Lake house') })}${card('City flat', 'Apartment · 1 floor', '18 December', { foot: bin('City flat') })}${card('Old barn', 'Commercial · 1 floor', '30 September', { tag: 'Read-only', foot: `<span>${btn('Make editable', 'small')} ${bin('Old barn')}</span>`, to: 'editor.html?state=readonly' })}${sample}</ul>
<ul class="card-grid" data-state="readonly">${card('My house', 'House · 2 floors', '2 November', { tag: 'Read-only', picture: picture('wiring'), foot: bin('My house'), to: 'editor.html?state=readonly' })}${card('Lake house', 'House · 1 floor', '28 October', { tag: 'Read-only', picture: picture('plan', true), foot: bin('Lake house'), to: 'editor.html?state=readonly' })}${sample}</ul>
<div class="empty-state" data-state="empty">${icon('plan')}<h2>No projects yet</h2><p>Start with a floor plan image, or draw the walls yourself. Then add the wiring.</p>${btn('Create your first project', 'primary', 'data-dialog="new-project"')}</div>
<ul class="card-grid" data-state="loading" aria-label="Loading">${'<li class="card" style="pointer-events: none"><div class="picture"></div><div class="about" style="gap: 10px; padding-bottom: 20px"><i class="skeleton" style="width: 55%; height: 15px"></i><i class="skeleton" style="width: 38%; height: 12px"></i></div></li>'.repeat(3)}</ul>
</div>`) + settings
  + dialog('new-project', 'New project', `${field('Name', '', { placeholder: 'Lake house', more: 'required maxlength="120"' })}<div class="choices across" role="radiogroup" aria-label="Type">${[['House', 'Floor plans and a plot'], ['Apartment', 'Floor plans only'], ['Commercial', 'Floor plans and a plot']].map(([t, h], i) => `<label class="check"><input type="radio" name="type"${i ? '' : ' checked'}><span>${t}<small>${h}</small></span></label>`).join('')}</div><div class="two-fields">${count('Floors', 2, 1, 100)}${field('Ceiling height', '2.70', { unit: 'm' })}</div><div><div class="hint" style="margin-bottom: 14px">Per floor</div><div class="floors">${[['Ground floor'], ['First floor']].map(([f], i) => `<div class="group">${field(`Floor ${i + 1}`, f)}${field('Ceiling height', '2.70', { unit: 'm' })}</div>`).join('')}</div></div>`, cancel + '<button class="btn primary">Create project</button>', { cls: 'wide' })
  + dialog('delete-project', 'Delete this project?', '<p>Its floor plans and wiring are deleted for good. You can create another project in its place.</p>', cancel + '<button class="btn danger">Delete project</button>'),
{ states: 'list:Projects|empty:Empty|readonly:No subscription|loading:Loading', scripts: ['plan.js'] });

const pay = (name, title, text, inner, total) => `<section class="widget"${name}><h2>${title}</h2><p class="muted">${text}</p><form class="form" onsubmit="return false">${inner}<div class="price"><strong data-total>${total}</strong><span data-how></span></div><div><button class="btn primary" data-dialog="checkout">Pay</button></div></form></section>`;
const period = `<div class="choices across" role="radiogroup" aria-label="Period"><label class="check"><input type="radio" name="period" value="9"><span>1 month<small>€9 per project</small></span></label><label class="check"><input type="radio" name="period" value="90" checked><span>1 year<small>€90 per project</small></span></label></div>`;
page('subscription.html', 'Subscription', site('Subscription', 'Subscription', '', `<div class="sheets">
<section class="widget" data-state="active"><h2>Now</h2>${values([['Editable projects', '10'], ['In use', '3 of 10'], ['Active until', '23 December 2027']])}<ul class="chips"><li>My house</li><li>Lake house</li><li>City flat</li></ul></section>
<section class="widget" data-state="none"><h2>Now</h2><p>You have no active subscription. You can look at your projects, but not change them.</p></section>
<div data-state="closed" class="sheets">${alert('info', 'Subscriptions are not on sale yet.')}</div>
${pay(' data-state="active" data-sum="add"', 'Add projects', 'You only pay for the time that is left, until 23 December 2027.', count('More projects', 1, 1, 90), '€90')}
${pay(' data-state="active none" data-sum="new"', '<span data-state="active">Renew</span><span data-state="none">Subscribe</span>', '<span data-state="active">The new period starts when this one ends, on 23 December 2027. It does not renew by itself.</span><span data-state="none">You pay once for the period you choose. It does not renew by itself.</span>', `${period}${count('Editable projects', 2, 1, 100)}<div class="pick" data-state="none"><span class="hint">Choose up to 2 to keep editable</span>${check('My house', true)}${check('Lake house', true)}${check('City flat', false, '', 'disabled')}${hint('The others become read-only. Nothing is deleted. You cannot switch projects during the period.')}</div>`, '€180')}
${[['active', [['24 December 2026', 'Subscription, 1 year', 10, '€900'], ['3 June 2026', 'Subscription, 1 month', 1, '<span class="muted">Refunded</span> €9']]], ['none', [['2 October 2026', 'Subscription, 1 month', 3, '€27']]]].map(([s, list]) => `<section class="widget" data-state="${s}"><h2>Payments</h2>${table(['Date', 'For', 'Projects', '#Amount'], list, 'roomy')}</section>`).join('')}
</div>`) + dialog('checkout', 'Pay for your subscription', '<p>The checkout of the payment provider opens here.</p>', cancel + '<button class="btn primary">Continue</button>'), { states: 'active:Active|none:No subscription|closed:Not on sale', scripts: ['subscription.js'] });

page('account.html', 'Account', site('Account', 'Account', '', `<div class="sheets">
${sheet('Profile', `<form class="form" onsubmit="return false">${field('Name', 'Anna Berg', { more: 'autocomplete="name"' })}<div>${btn('Save', 'primary', 'data-toast="success|Name saved."')}</div></form>`)}
${sheet('Email address', `<p>anna@example.com</p><form class="form" onsubmit="return false">${field('New address', '', { type: 'email' })}${field('Your password', '', { type: 'password', more: 'autocomplete="off"' })}${alert('info', 'Open the link we sent to anna.berg@example.com to finish the change.')}<div>${btn('Change address')}</div></form>`)}
${sheet('Password', `<form class="form" onsubmit="return false">${field('Current password', '', { type: 'password', more: 'autocomplete="off"' })}${field('New password', '', { type: 'password', hint: 'At least 10 characters.', more: 'autocomplete="off"' })}<div>${btn('Change password', '', 'data-toast="success|Password changed. Your other devices were logged out."')}</div></form>`)}
${sheet('Devices', table(['Device', 'Last active', 'IP address', ''], [['Chrome on Windows', '<span class="badge success">This device</span>', '192.0.2.10', ''], ['Safari on iPhone', 'Yesterday, 21:14', '192.0.2.44', btn('Log out', 'small')], ['Firefox on Windows', '12 December, 09:30', '198.51.100.7', btn('Log out', 'small')]], 'roomy'), `<div>${btn('Log out all others')}</div>`)}
${sheet('Delete account', '<p class="muted">Deletes your projects, plans and subscription for good.</p>', `<div>${btn('Delete account', 'danger', 'data-dialog="delete-account"')}</div>`)}
</div>`) + dialog('delete-account', 'Delete your account?', `<p>All your projects, plans and wiring are deleted, and what is left of your subscription is lost. This cannot be undone. Records of payments are kept.</p>${field('Your password', '', { type: 'password', more: 'autocomplete="off"' })}`, cancel + '<button class="btn danger">Delete account</button>'));

const auth = (state, title, body, below) => `<main class="auth" data-state="${state}"><strong class="brand">Area53</strong><section class="widget"><h1>${title}</h1>${body}</section><p class="muted">${below}</p></main>`;
const login = (error) => `<form class="sheets" style="gap: 18px" onsubmit="return false">${field('Email', error ? 'anna@example.com' : '', { type: 'email' })}${field('Password', error ? 'wrongpassword' : '', { type: 'password' })}${error ? alert('danger', 'The email or password is not right.') : ''}<button class="btn primary block">Log in</button></form><a class="link" href="?state=forgot">Forgot your password?</a>`;
const back = '<a class="link" href="?state=login">Back to log in</a>';
page('login.html', 'Log in', auth('login', 'Log in', login(false), 'New here? <a class="link" href="?state=register">Create an account</a>') + auth('error', 'Log in', login(true), 'New here? <a class="link" href="?state=register">Create an account</a>')
  + auth('register', 'Create an account', `<form class="sheets" style="gap: 18px" onsubmit="return false">${field('Name')}${field('Email', '', { type: 'email' })}${field('Password', '', { type: 'password', hint: 'At least 10 characters.' })}<a class="btn primary block" href="?state=sent">Create account</a></form>`, 'Have an account? <a class="link" href="?state=login">Log in</a>')
  + auth('sent', 'Check your email', `<p>We sent a link to <strong>anna@example.com</strong>. Open it to confirm your address, then log in.</p><p class="hint">Nothing there after a few minutes? Look in the spam folder.</p><div class="actions">${btn('Send again', '', 'data-toast="success|We sent the link again."')}<a class="btn quiet" href="?state=register">Change address</a></div>`, back)
  + auth('forgot', 'Forgot your password?', `<p class="muted">We send you a link to choose a new one.</p><form class="sheets" style="gap: 18px" onsubmit="return false">${field('Email', '', { type: 'email' })}<button class="btn primary block">Send link</button></form>`, back)
  + auth('reset', 'Choose a new password', `<form class="sheets" style="gap: 18px" onsubmit="return false">${field('New password', '', { type: 'password', hint: 'At least 10 characters. Your other devices are logged out.' })}<button class="btn primary block">Save password</button></form>`, back),
{ states: 'login:Log in|error:Wrong password|register:Register|sent:Check email|forgot:Forgot|reset:New password' });

const user = (email, name, sub, projects, date, seen, tag = '') => `<tr class="opens"><td><a href="#">${email}</a>${tag}</td><td>${name}</td><td>${sub}</td><td class="num">${projects}</td><td>${date}</td><td>${seen}</td></tr>`;
page('admin.html', 'Users', site('Users', 'Users', '', `<div class="filters"><label class="input">${icon('search', 16)}<input type="text" placeholder="Search by email or name" aria-label="Search by email or name"></label>${drop('Status', ['All users', 'Active subscription', 'Subscription ended', 'Never subscribed', 'Email not confirmed', 'Blocked'])}</div>
<section class="widget">${table(['Email', 'Name', 'Subscription', '#Projects', 'Registered', 'Last active'], [
  user('anna@example.com', 'Anna Berg', '<span class="badge success">10 projects</span>', 3, '3 June 2026', 'Today'),
  user('tom@example.com', 'Tom Reed', '<span class="badge success">2 projects</span>', 2, '14 July 2026', 'Yesterday'),
  user('office@example.net', 'Example Homes', '<span class="muted">Ended 2 November</span>', 6, '20 August 2026', '5 November'),
  user('mia@example.org', 'Mia Lund', '<span class="muted">None</span>', 0, '19 December 2026', 'Never', ' <span class="badge">Not confirmed</span>'),
  user('spam@example.org', 'No name', '<span class="muted">None</span>', 0, '1 December 2026', '1 December', ' <span class="badge danger">Blocked</span>'),
], 'roomy')}<div class="pager">1 to 5 of 48<div class="group">${btn('Previous', 'small', 'disabled')}${btn('Next', 'small')}</div></div></section>`, true));
