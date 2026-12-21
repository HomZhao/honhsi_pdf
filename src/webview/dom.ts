/** Small DOM helpers. User-controlled text always goes through textContent/value. */

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing required element #${id}`);
  }
  return node as T;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function makeIconButton(
  className: string,
  svgMarkup: string,
  label: string,
): HTMLButtonElement {
  const button = el('button', className);
  button.type = 'button';
  button.innerHTML = svgMarkup;
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
}
