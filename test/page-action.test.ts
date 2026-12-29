import test from 'node:test';
import assert from 'node:assert/strict';
import { pageAction } from '../extension/page-action.ts';

class ElementMock {
  disabled = false;
  clicks = 0;
  getClientRects(): object[] { return [{}]; }
  click(): void { this.clicks++; }
}

class InputMock extends ElementMock {
  type: string;
  readOnly = false;
  stored = '';
  events: string[] = [];
  constructor(type = 'text') { super(); this.type = type; }
  dispatchEvent(event: Event): void { this.events.push(event.type); }
  set value(value: string) { this.stored = value; }
}

class TextareaMock extends ElementMock {
  readOnly = false;
  stored = '';
  events: string[] = [];
  dispatchEvent(event: Event): void { this.events.push(event.type); }
  set value(value: string) { this.stored = value; }
}

Reflect.set(globalThis, 'HTMLElement', ElementMock);
Reflect.set(globalThis, 'HTMLInputElement', InputMock);
Reflect.set(globalThis, 'HTMLTextAreaElement', TextareaMock);
Reflect.set(globalThis, 'getComputedStyle', () => ({ visibility: 'visible' }));
let matches: ElementMock[] = [];
Reflect.set(globalThis, 'document', { querySelectorAll: () => matches });

test('fills through the native setter and dispatches input/change without submitting', () => {
  const element = new InputMock();
  matches = [element];
  assert.deepEqual(pageAction({ method: 'fill', params: { tabId: 1, selector: '#name', value: 'Example' } }), { filled: true });
  assert.equal(element.stored, 'Example');
  assert.deepEqual(element.events, ['input', 'change']);
});

test('fills textareas and supports clearing a value', () => {
  const element = new TextareaMock();
  matches = [element];
  assert.deepEqual(pageAction({ method: 'fill', params: { tabId: 1, selector: 'textarea', value: '' } }), { filled: true });
  assert.equal(element.stored, '');
});

test('rejects password, file, readonly and hidden inputs', () => {
  for (const type of ['password', 'file', 'hidden', 'submit']) {
    matches = [new InputMock(type)];
    assert.throws(() => pageAction({ method: 'fill', params: { tabId: 1, selector: 'input', value: 'x' } }), /Unsupported/);
  }
  matches = [Object.assign(new InputMock(), { readOnly: true })];
  assert.throws(() => pageAction({ method: 'fill', params: { tabId: 1, selector: 'input', value: 'x' } }), /editable/);
  matches = [Object.assign(new InputMock(), { getClientRects: () => [] })];
  assert.throws(() => pageAction({ method: 'fill', params: { tabId: 1, selector: 'input', value: 'x' } }), /hidden/);
});

test('requires one visible enabled target', () => {
  for (const value of [[], [new ElementMock(), new ElementMock()]]) {
    matches = value;
    assert.throws(() => pageAction({ method: 'click', params: { tabId: 1, selector: 'button' } }), /exactly one/);
  }
  matches = [Object.assign(new ElementMock(), { disabled: true })];
  assert.throws(() => pageAction({ method: 'click', params: { tabId: 1, selector: 'button' } }), /disabled/);
});

test('clicks once without retrying', () => {
  const target = new ElementMock();
  matches = [target];
  assert.deepEqual(pageAction({ method: 'click', params: { tabId: 1, selector: '#save' } }), { clicked: true });
  assert.equal(target.clicks, 1);
});
