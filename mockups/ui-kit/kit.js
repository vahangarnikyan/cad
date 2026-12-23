/* Behaviour of the UI kit. Load at the end of the page. Lists for dropdowns with data-list go in a global LISTS before it. */
const CHEVRON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5l4 4 4-4"/></svg>';
const TICK = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.5l3 3 6-7"/></svg>';

const GLASS = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>';
document.querySelectorAll('.dropdown').forEach((root, n) => {
  const { label, list, options: given, value } = root.dataset;
  const multiple = 'multiple' in root.dataset, searchable = 'search' in root.dataset;
  const swatch = (o) => (o.colour ? `<i class="swatch" style="--c: ${o.colour}"></i>` : '');
  const clean = (all) => all.map((o) => (typeof o === 'string' ? { label: o } : o));
  let options = clean(given ? given.split('|') : LISTS[list]), chosen = value ? value.split(',').map(Number) : [], at = -1, typed = '', timer;
  root.innerHTML = `<button type="button" class="dropdown-button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="menu${n}" aria-labelledby="${label} value${n}"></button>
    <div class="menu${searchable ? ' searchable' : ''}" hidden>${searchable ? `<div class="input">${GLASS}<input type="text" placeholder="Search" aria-label="Search" aria-controls="menu${n}" autocomplete="off"></div>` : ''}<ul id="menu${n}" role="listbox" aria-labelledby="${label}"${multiple ? ' aria-multiselectable="true"' : ''}></ul></div>`;
  const button = root.querySelector('button'), menu = root.querySelector('.menu'), ul = root.querySelector('ul'), search = root.querySelector('input');
  const readonly = 'readonly' in root.dataset;
  button.disabled = 'disabled' in root.dataset;
  if (readonly) button.setAttribute('aria-readonly', 'true');
  const rows = () => [...ul.querySelectorAll('[role=option]')];
  const row = (i) => ul.querySelector(`[data-i="${i}"]`);
  const draw = () => {
    const one = !multiple && options[chosen[0]];
    button.innerHTML = `${one ? swatch(one) : ''}<span id="value${n}">${chosen.map((i) => options[i].label).join(', ')}</span>${readonly ? '' : CHEVRON}`;
    button.classList.toggle('empty', !chosen.length);
    const wanted = search?.value.trim().toLowerCase() ?? '';
    let group;
    ul.innerHTML = options.map((o, i) => {
      if (!o.label.toLowerCase().includes(wanted)) return '';
      const heading = o.group && o.group !== group ? `<li class="heading" role="presentation">${(group = o.group)}</li>` : '';
      return `${heading}<li role="option" id="o${n}-${i}" data-i="${i}" aria-selected="${chosen.includes(i)}"${o.off ? ' aria-disabled="true"' : ''}>${multiple ? `<i class="box">${TICK}</i>` : ''}${swatch(o)}<span>${o.label}</span>${o.detail ? `<small>${o.detail}</small>` : ''}${multiple ? '' : TICK}</li>`;
    }).join('') || '<li class="none" role="presentation">Nothing found</li>';
  };
  const move = (i) => {
    at = i;
    rows().forEach((li) => li.classList.toggle('at', +li.dataset.i === at));
    (search ?? button).setAttribute('aria-activedescendant', `o${n}-${at}`);
    row(at)?.scrollIntoView({ block: 'nearest' });
  };
  const step = (by, from = at) => {
    const free = rows().map((li) => +li.dataset.i).filter((i) => !options[i].off);
    if (free.length) move(free[Math.max(0, Math.min(free.length - 1, free.indexOf(from) + by))]);
  };
  const open = (yes) => {
    if (yes === !menu.hidden || (yes && readonly)) return;
    if (search) search.value = '';
    draw();
    menu.hidden = !yes;
    button.setAttribute('aria-expanded', yes);
    if (!yes) return (search ?? button).removeAttribute('aria-activedescendant');
    const { top, bottom } = button.getBoundingClientRect();
    menu.classList.toggle('up', bottom + menu.offsetHeight + 12 > innerHeight && top > menu.offsetHeight + 12);
    search?.focus({ preventScroll: true });
    chosen.length ? move(chosen[0]) : step(1, -1);
  };
  const pick = (i) => {
    if (i < 0 || options[i].off || !row(i)) return;
    if (multiple) {
      chosen = chosen.includes(i) ? chosen.filter((x) => x !== i) : [...chosen, i].sort((a, b) => a - b);
      draw();
      return move(i);
    }
    chosen = [i];
    open(false);
    button.focus({ preventScroll: true });
  };
  root.setOptions = (all) => { options = clean(all); draw(); };
  draw();
  button.onclick = () => open(menu.hidden);
  root.addEventListener('focusout', (e) => { if (!root.contains(e.relatedTarget)) open(false); });
  menu.onmousedown = (e) => { if (e.target !== search) e.preventDefault(); }; // keeps the focus where it is
  menu.onmousemove = (e) => { const li = e.target.closest('[role=option]'); if (li && !options[li.dataset.i].off && at !== +li.dataset.i) move(+li.dataset.i); };
  menu.onclick = (e) => { const li = e.target.closest('[role=option]'); if (li) pick(+li.dataset.i); };
  if (search) search.oninput = () => { draw(); at = -1; step(1, -1); };
  root.onkeydown = (e) => {
    const shown = !menu.hidden;
    if (e.key === 'Escape' && shown) { open(false); button.focus(); }
    else if (e.key === 'Enter' && shown) pick(at);
    else if (e.key === ' ' && shown && !search) pick(at);
    else if (e.key === 'ArrowDown') shown ? step(1) : open(true);
    else if (e.key === 'ArrowUp') shown ? step(-1) : open(true);
    else if (e.key === 'Home' && shown && !search) step(-options.length);
    else if (e.key === 'End' && shown && !search) step(options.length);
    else if (!search && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      typed += e.key.toLowerCase();
      clearTimeout(timer);
      timer = setTimeout(() => (typed = ''), 600);
      const i = options.findIndex((o) => !o.off && o.label.toLowerCase().startsWith(typed));
      if (i >= 0) { open(true); if (!menu.hidden) move(i); }
      return;
    } else return;
    e.preventDefault();
  };
});
document.querySelectorAll('.split').forEach((root) => {
  const button = root.querySelector('button'), menu = root.querySelector('.menu'), items = [...menu.children];
  const open = (yes, focus = 0) => {
    menu.hidden = !yes;
    button.setAttribute('aria-expanded', yes);
    if (yes) items.at(focus).focus();
  };
  const close = () => { open(false); button.focus(); };
  button.onclick = () => open(menu.hidden);
  button.onkeydown = (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); open(true); } };
  root.onfocusout = (e) => { if (!root.contains(e.relatedTarget)) open(false); };
  menu.onclick = close;
  menu.onkeydown = (e) => {
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') items[(i + 1) % items.length].focus();
    else if (e.key === 'ArrowUp') items.at(i - 1).focus();
    else if (e.key === 'Home') items[0].focus();
    else if (e.key === 'End') items.at(-1).focus();
    else if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') close();
    else return;
    e.preventDefault();
  };
});
document.querySelectorAll('.clear').forEach((b) => (b.onclick = () => {
  const input = b.parentNode.querySelector('input');
  input.value = '';
  input.focus();
}));
document.querySelectorAll('.show').forEach((button) => (button.onclick = () => {
  const input = button.previousElementSibling, shown = input.type === 'text';
  input.type = shown ? 'password' : 'text';
  button.setAttribute('aria-pressed', !shown);
}));
if (!CSS.supports('field-sizing', 'content'))
  document.querySelectorAll('textarea').forEach((t) => {
    const fit = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
    t.addEventListener('input', fit);
    fit();
  });
document.querySelectorAll('.count').forEach((root) => {
  const input = root.querySelector('input'), buttons = [...root.querySelectorAll('button')];
  if (input.disabled) return;
  const limit = () => {
    buttons[0].disabled = +input.value <= +input.min;
    buttons[1].disabled = +input.value >= +input.max;
  };
  buttons.forEach((b) => (b.onclick = () => { b.dataset.step > 0 ? input.stepUp() : input.stepDown(); limit(); }));
  input.onchange = () => { input.value = Math.min(+input.max, Math.max(+input.min, Math.round(+input.value))); limit(); };
  limit();
});
document.querySelectorAll('.tabs').forEach((root) => {
  const all = () => [...root.querySelectorAll('[role=tab]:not(:disabled)')];
  const open = (tab, focus) => {
    all().forEach((t) => { t.setAttribute('aria-selected', t === tab); t.tabIndex = t === tab ? 0 : -1; });
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focus) tab.focus();
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    if (panel && tab.dataset.text) panel.textContent = tab.dataset.text;
    root.dispatchEvent(new CustomEvent('open', { detail: tab }));
  };
  const close = (tab) => {
    const left = all(), i = left.indexOf(tab), wasOpen = tab.getAttribute('aria-selected') === 'true';
    tab.parentNode.remove();
    if (wasOpen) open(left[i - 1] ?? left[i + 1], true);
  };
  root.onclick = (e) => {
    const tab = e.target.closest('[role=tab]'), x = e.target.closest('.close');
    if (tab) open(tab);
    else if (x) close(x.previousElementSibling);
  };
  root.onkeydown = (e) => {
    const tabs = all(), i = tabs.indexOf(e.target);
    if (i < 0) return;
    const to = { ArrowRight: tabs[(i + 1) % tabs.length], ArrowLeft: tabs.at(i - 1), Home: tabs[0], End: tabs.at(-1) }[e.key];
    if (to) open(to, true);
    else if (e.key === 'Delete' && e.target.nextElementSibling?.matches('.close')) close(e.target);
    else return;
    e.preventDefault();
  };
  root.addEventListener('wheel', (e) => {
    if (root.scrollWidth <= root.clientWidth || e.deltaX) return;
    root.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
});
document.querySelectorAll('.toolbar').forEach((bar) => (bar.onclick = (e) => {
  const tool = e.target.closest('.tool');
  if (tool) bar.querySelectorAll('.tool').forEach((t) => t.setAttribute('aria-pressed', t === tool));
}));
document.querySelectorAll('.slider input').forEach((x) => {
  const show = () => {
    x.style.setProperty('--at', ((x.value - x.min) / (x.max - x.min)) * 100 + '%');
    x.parentNode.querySelector('output').textContent = x.value + ' ' + x.dataset.unit;
  };
  x.oninput = show;
  show();
});
document.querySelectorAll('[data-dialog]').forEach((b) => (b.onclick = () => document.getElementById(b.dataset.dialog).showModal()));
document.querySelectorAll('dialog').forEach((d) => {
  d.onclick = (e) => { if (e.target.closest('[data-close]')) d.close(); };
  d.onpointerdown = (e) => { if (e.target === d) d.close(); }; // beside it
});
// Pop-up messages. They leave after 4 seconds, longer with a button in them, and wait while the mouse or focus is on them.
// Errors stay until they are closed.
const ALERTS = {
  "success": "<svg viewBox=\"0 0 20 20\" aria-hidden=\"true\"><circle cx=\"10\" cy=\"10\" r=\"10\" fill=\"currentColor\"/><path class=\"mark\" d=\"M5.8 10.4l2.9 2.9 5.5-6.3\"/></svg>",
  "info": "<svg viewBox=\"0 0 20 20\" aria-hidden=\"true\"><circle cx=\"10\" cy=\"10\" r=\"10\" fill=\"currentColor\"/><path class=\"mark\" d=\"M10 9.4v4.8M10 5.9v.01\"/></svg>",
  "warning": "<svg viewBox=\"0 0 20 20\" aria-hidden=\"true\"><path fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linejoin=\"round\" d=\"M10 3.2 17.6 16.4H2.4z\"/><path class=\"mark\" d=\"M10 7.6v3.8M10 14.6v.01\"/></svg>",
  "danger": "<svg viewBox=\"0 0 20 20\" aria-hidden=\"true\"><circle cx=\"10\" cy=\"10\" r=\"10\" fill=\"currentColor\"/><path class=\"mark\" d=\"M6.8 6.8l6.4 6.4M13.2 6.8l-6.4 6.4\"/></svg>"
};
const CLOSE = "<button type=\"button\" class=\"close\" aria-label=\"Close\"><svg width=\"12\" height=\"12\" viewBox=\"0 0 12 12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M2 2l8 8M10 2l-8 8\"/></svg></button>";
const toasts = document.querySelector('.toasts') ?? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'toasts' }));
toasts.setAttribute('aria-live', 'polite');
function toast(tone, text, action) {
  const box = document.createElement('div');
  box.className = `alert ${tone} line`;
  if (tone === 'danger') box.setAttribute('role', 'alert');
  box.innerHTML = ALERTS[tone];
  box.append(Object.assign(document.createElement('p'), { textContent: text }));
  if (action) box.append(Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: action }));
  box.insertAdjacentHTML('beforeend', CLOSE);
  let timer;
  const leave = () => { clearTimeout(timer); box.classList.add('leaving'); setTimeout(() => box.remove(), 170); };
  const wait = () => { clearTimeout(timer); if (tone !== 'danger') timer = setTimeout(leave, action ? 7000 : 4000); };
  box.onmouseenter = box.onfocusin = () => clearTimeout(timer);
  box.onmouseleave = box.onfocusout = wait;
  box.onclick = (e) => { if (e.target.closest('button')) leave(); };
  toasts.append(box);
  if (toasts.children.length > 3) toasts.firstChild.remove();
  wait();
}
