/** For v-focus: puts the focus on the element, or on the first field or button in it. */
export const focusOn = (el: HTMLElement) =>
  void setTimeout(() => (el.matches('input, select, textarea, button, a') ? el : (el.querySelector<HTMLElement>('input, select, textarea, button') ?? el)).focus());
