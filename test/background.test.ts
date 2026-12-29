import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { MessageSender } from '../extension/browser-api.ts';
import { mockBrowser, token } from './helpers.ts';

class SocketMock {
  static readonly OPEN = 1;
  static readonly CONNECTING = 0;
  static readonly CLOSED = 3;
  static instances: SocketMock[] = [];
  readyState = SocketMock.CONNECTING;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  url: string;
  closeCode: number | undefined;
  constructor(url: string) { this.url = url; SocketMock.instances.push(this); }
  open(): void { this.readyState = SocketMock.OPEN; this.onopen?.(); }
  send(value: string): void { this.sent.push(JSON.parse(value) as unknown); }
  receive(value: unknown): void { this.onmessage?.({ data: value } as MessageEvent<unknown>); }
  close(code = 1000, reason = ''): void {
    this.closeCode = code;
    this.readyState = SocketMock.CLOSED;
    this.onclose?.({ reason } as CloseEvent);
  }
}

const flush = async (): Promise<void> => new Promise(resolve => setImmediate(resolve));
let sequence = 0;

async function setup(t: TestContext, invalidSettings = false) {
  const previousSocket: unknown = Reflect.get(globalThis, 'WebSocket');
  const previousChrome: unknown = Reflect.get(globalThis, 'chrome');
  SocketMock.instances = [];
  Reflect.set(globalThis, 'WebSocket', SocketMock);
  const mock = mockBrowser();
  if (invalidSettings) await mock.api.storage.local.set({ port: '18765' });
  let listener: ((value: unknown, sender: MessageSender, respond: (value: unknown) => void) => unknown) | undefined;
  mock.api.runtime.onMessage = { addListener: callback => { listener = callback; } };
  t.after(() => {
    for (const socket of SocketMock.instances) socket.close();
    Reflect.set(globalThis, 'WebSocket', previousSocket);
    Reflect.set(globalThis, 'chrome', previousChrome);
  });
  await import(`../extension/background.ts?test=${sequence++}`);
  await flush();
  return { ...mock, listener };
}

test('authenticates before processing a validated command', async t => {
  const { api, calls } = await setup(t);
  const socket = SocketMock.instances[0];
  assert.ok(socket);
  assert.equal(socket.url, 'ws://127.0.0.1:18765');
  socket.open();
  assert.deepEqual(socket.sent[0], { type: 'auth', token, browser: 'chrome' });
  socket.receive('{"type":"ready"}');
  socket.receive('{"id":"request-1","method":"click","params":{"tabId":1,"selector":"button"}}');
  await flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(socket.sent[1], { id: 'request-1', result: { clicked: true } });
  assert.equal((await api.storage.session.get('connectionStatus'))['connectionStatus'], 'connected');
});

test('rejects commands arriving before authentication', async t => {
  const { calls } = await setup(t);
  const socket = SocketMock.instances[0];
  assert.ok(socket);
  socket.open();
  socket.receive('{"id":"request-1","method":"click","params":{"tabId":1,"selector":"button"}}');
  await flush();
  assert.equal(socket.closeCode, 1008);
  assert.equal(calls.length, 0);
});

test('rejects duplicate IDs without repeating a click', async t => {
  const { calls } = await setup(t);
  const socket = SocketMock.instances[0];
  assert.ok(socket);
  socket.open();
  socket.receive('{"type":"ready"}');
  const message = '{"id":"request-1","method":"click","params":{"tabId":1,"selector":"button"}}';
  socket.receive(message);
  await flush();
  socket.receive(message);
  await flush();
  assert.equal(socket.closeCode, 1008);
  assert.equal(calls.length, 1);
});

test('closes on malformed messages before invoking browser APIs', async t => {
  const { calls } = await setup(t);
  const socket = SocketMock.instances[0];
  assert.ok(socket);
  socket.open();
  socket.receive('{"type":"ready"}');
  socket.receive('{"id":"invalid","method":"read","params":{"tabId":"1"}}');
  await flush();
  assert.equal(socket.closeCode, 1008);
  assert.equal(calls.length, 0);
});

test('corrupt configuration prevents creating a WebSocket', async t => {
  const { api } = await setup(t, true);
  assert.equal(SocketMock.instances.length, 0);
  const status = await api.storage.session.get(['connectionStatus', 'connectionDetail']);
  assert.equal(status['connectionStatus'], 'error');
  assert.match(String(status['connectionDetail']), /Port/);
});

test('only the extension options page can request reconnection', async t => {
  const { api, listener } = await setup(t);
  assert.ok(listener);
  const socket = SocketMock.instances[0];
  assert.ok(socket);
  assert.equal(listener({ type: 'reconnect' }, { id: 'other', url: 'https://example.com' }, () => {}), false);
  assert.equal(SocketMock.instances.length, 1);
  await api.storage.local.set({ enabled: false });
  let response: unknown;
  assert.equal(listener({ type: 'reconnect' }, { id: api.runtime.id, url: api.runtime.getURL('options.html') }, value => { response = value; }), true);
  await flush();
  assert.equal(socket.readyState, SocketMock.CLOSED);
  assert.deepEqual(response, { ok: true });
  assert.equal(SocketMock.instances.length, 1);
});
