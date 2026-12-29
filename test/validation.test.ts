import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, parsePageResult, parseServerMessage, serializeResponse } from '../extension/protocol.ts';
import { parseConnectionState, parseSettings, parseSharedTabIds } from '../extension/settings.ts';
import { errorMessage } from '../extension/validation.ts';
import { readResult, token } from './helpers.ts';

test('accepts Go request envelopes and preserves browser selection', () => {
  assert.deepEqual(parseServerMessage('{"type":"ready"}'), { type: 'ready' });
  assert.deepEqual(parseServerMessage('{"type":"pong"}'), { type: 'pong' });
  assert.deepEqual(parseServerMessage('{"id":"ABC_123-4","method":"read","params":{"browser":"edge","tabId":1}}'), {
    type: 'request', id: 'ABC_123-4', command: { method: 'read', params: { browser: 'edge', tabId: 1 } },
  });
  assert.deepEqual(parseCommand('tabs', { browser: 'chrome' }), { method: 'tabs', params: { browser: 'chrome' } });
  assert.deepEqual(parseCommand('fill', { tabId: 1, selector: '#name', value: '' }), { method: 'fill', params: { tabId: 1, selector: '#name', value: '' } });
});

for (const [name, value] of [
  ['invalid JSON', '{'], ['null', 'null'], ['array', '[]'], ['primitive', '1'],
  ['extra control fields', '{"type":"ready","id":"x"}'],
  ['unknown method', '{"id":"a","method":"eval","params":{}}'],
  ['missing params', '{"id":"a","method":"tabs"}'],
  ['invalid ID', '{"id":"a b","method":"tabs","params":{}}'],
  ['numeric ID', '{"id":1,"method":"tabs","params":{}}'],
] as const) {
  test(`rejects ${name} before processing a server message`, () => assert.throws(() => parseServerMessage(value)));
}

test('rejects oversized and non-text WebSocket messages', () => {
  assert.throws(() => parseServerMessage('x'.repeat(1024 * 1024 + 1)), /WebSocket/);
  assert.throws(() => parseServerMessage(new Uint8Array([1, 2])), /WebSocket/);
});

test('rejects wrong types, unknown keys, unsafe tab IDs and unsupported browsers', () => {
  for (const params of [null, [], new Date(), { tabId: 0 }, { tabId: 1.5 }, { tabId: '1' }, { tabId: Number.MAX_SAFE_INTEGER + 1 }, { tabId: 1, browser: 'firefox' }, { tabId: 1, browser: null }, { tabId: 1, extra: true }]) {
    assert.throws(() => parseCommand('read', params));
  }
});

test('enforces selector and input limits at the runtime boundary', () => {
  for (const selector of ['', 'x'.repeat(1001), null, 1]) assert.throws(() => parseCommand('click', { tabId: 1, selector }));
  for (const value of [undefined, null, 1, 'x'.repeat(20001)]) assert.throws(() => parseCommand('fill', { tabId: 1, selector: 'input', value }));
});

test('blocks non-web URLs and embedded credentials', () => {
  for (const url of ['javascript:alert(1)', 'file:///test', '/relative', 'https://user:secret@example.com/', null]) {
    assert.throws(() => parseCommand('navigate', { tabId: 1, url }));
  }
});

test('validates token, port and flags without exposing token contents in errors', () => {
  assert.deepEqual(parseSettings({}), { enabled: false, port: 18765, token: '' });
  assert.deepEqual(parseSettings({ enabled: true, port: 20000, token }), { enabled: true, port: 20000, token });
  for (const port of [0, -1, 65536, 1.5, '18765', NaN, null]) assert.throws(() => parseSettings({ port }), /Port/);
  for (const enabled of ['true', 1, null]) assert.throws(() => parseSettings({ enabled }), /boolean/);
  for (const value of ['private-value', '', 'z'.repeat(64), null]) {
    assert.throws(() => parseSettings({ token: value, enabled: true }), error => error instanceof Error && !error.message.includes('private-value'));
  }
});

test('validates stored shared tab IDs and connection status', () => {
  assert.deepEqual(parseSharedTabIds(undefined), []);
  assert.deepEqual(parseSharedTabIds([1, 2, 1]), [1, 2]);
  for (const ids of [null, '1', [0], ['1'], [1, null], Array.from({ length: 1001 }, (_, index) => index + 1)]) assert.throws(() => parseSharedTabIds(ids));
  assert.equal(parseConnectionState(undefined), 'disconnected');
  assert.equal(parseConnectionState('connected'), 'connected');
  assert.throws(() => parseConnectionState('unknown'));
});

test('validates page results and enforces output limits', () => {
  const command = { method: 'read', params: { tabId: 1 } } as const;
  assert.deepEqual(parsePageResult(command, readResult), readResult);
  for (const result of [null, {}, { ...readResult, text: 'x'.repeat(40001) }, { ...readResult, elements: Array(201).fill({}) }, { ...readResult, elements: [{ tag: 'button' }] }]) {
    assert.throws(() => parsePageResult(command, result));
  }
  assert.throws(() => parsePageResult({ method: 'click', params: { tabId: 1, selector: 'button' } }, { clicked: false }));
  assert.equal(errorMessage('private-value'), 'Unexpected operation failure');
});

test('caps outgoing responses in UTF-8 bytes, including multibyte page content', () => {
  assert.deepEqual(JSON.parse(serializeResponse({ id: 'a', result: { clicked: true } })) as unknown, { id: 'a', result: { clicked: true } });
  assert.deepEqual(JSON.parse(serializeResponse({ id: 'b', result: '😀'.repeat(300000) })) as unknown, {
    id: 'b', error: 'Page response exceeds the bridge size limit',
  });
});
