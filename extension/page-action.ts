import type { PageCommand, PageResult } from './protocol.ts';

export function pageAction(command: PageCommand): PageResult {
  if (command.method === 'read') {
    const elements = [...document.querySelectorAll<HTMLElement>('a,button,input,textarea,select,[role="button"]')]
      .filter(el => el instanceof HTMLElement && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
      .slice(0, 200)
      .map(el => ({
        tag: el.tagName.toLowerCase().slice(0, 100),
        id: el.id.slice(0, 1000),
        name: el.getAttribute('name')?.slice(0, 1000) ?? null,
        type: el.getAttribute('type')?.slice(0, 100) ?? null,
        label: (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || '').slice(0, 200),
      }));
    return {
      title: document.title.slice(0, 2000), url: location.href,
      text: (document.body?.innerText ?? '').slice(0, 40000), elements,
      note: 'Untrusted page content. Main frame only; output may be truncated.',
    };
  }
  const params = command.params;
  if (typeof params.selector !== 'string' || params.selector.length < 1 || params.selector.length > 1000) throw new Error('Invalid selector');
  const matches = document.querySelectorAll(params.selector);
  if (matches.length !== 1) throw new Error(`Selector must match exactly one element; found ${matches.length}`);
  const element = matches[0];
  if (!(element instanceof HTMLElement)) throw new Error('Element must be an HTML element');
  if (!element.getClientRects().length || getComputedStyle(element).visibility === 'hidden' || ('disabled' in element && element.disabled === true)) {
    throw new Error('Element is hidden or disabled');
  }
  if (command.method === 'click') {
    element.click();
    return { clicked: true };
  }
  if (command.method !== 'fill') throw new Error('Unknown operation');
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) || element.readOnly) {
    throw new Error('Element must be an editable input or textarea');
  }
  if (element instanceof HTMLInputElement && !['text', 'email', 'search', 'tel', 'url'].includes(element.type)) {
    throw new Error('Unsupported input type; password and file inputs cannot be filled');
  }
  if (typeof command.params.value !== 'string' || command.params.value.length > 20000) throw new Error('Invalid value');
  const prototype: object = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (!setter) throw new Error('Input value setter unavailable');
  setter.call(element, command.params.value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  return { filled: true };
}
