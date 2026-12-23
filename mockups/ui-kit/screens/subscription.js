// The amount follows what is chosen. The prices are only examples.
document.querySelectorAll('[data-sum]').forEach((root) => {
  const sum = () => {
    const n = +root.querySelector('.count input').value || 0, each = +(root.querySelector('[name=period]:checked')?.value ?? 90);
    root.querySelector('[data-total]').textContent = `€${n * each}`;
    root.querySelector('[data-how]').textContent = `${n} × €${each}`;
  };
  root.addEventListener('input', sum);
  root.addEventListener('click', () => setTimeout(sum));
  sum();
});
