/* Only for the mockups. ?state=... shows the parts with that name in data-state, and hides the other ones. */
const params = new URLSearchParams(location.search);
{
  const states = (document.body.dataset.states ?? '').split('|').filter(Boolean).map((s) => s.split(':'));
  const now = params.get('state') ?? states[0]?.[0];
  document.querySelectorAll('[data-state]').forEach((x) => { if (!x.dataset.state.split(' ').includes(now)) x.remove(); });
  document.body.insertAdjacentHTML('beforeend', `<nav class="states" aria-label="Mockup"><a href="../index.html#screens">All screens</a>${states.map(([key, name]) => `<a href="?state=${key}"${key === now ? ' aria-current="page"' : ''}>${name}</a>`).join('')}</nav>`);
}
document.querySelectorAll('a[href="#"]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
document.addEventListener('click', (e) => { const b = e.target.closest('[data-toast]'); if (b) toast(...b.dataset.toast.split('|')); });
