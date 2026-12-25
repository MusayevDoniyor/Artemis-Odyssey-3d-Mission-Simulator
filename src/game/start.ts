/** On a title page SPACE presses the main button, unless another control has the focus. */
export function startWithSpace(e: KeyboardEvent): void {
  if (e.code !== 'Space' || e.repeat || (document.activeElement && document.activeElement !== document.body)) return;
  e.preventDefault();
  document.querySelector<HTMLButtonElement>('.af-title .af-primary, .af-title .af-go')?.click();
}
