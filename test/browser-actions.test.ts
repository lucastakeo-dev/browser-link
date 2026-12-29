import test from 'node:test';
import assert from 'node:assert/strict';
import { execute } from '../extension/browser-actions.ts';
import { mockBrowser, readResult } from './helpers.ts';

test('lists only explicitly shared regular web tabs', async () => {
  mockBrowser();
  assert.deepEqual(await execute('tabs', {}), [{ id: 1, url: 'https://example.com/', title: 'Example', active: false }]);
  mockBrowser({ incognito: true });
  assert.deepEqual(await execute('tabs', {}), []);
  mockBrowser({ shared: [] });
  assert.deepEqual(await execute('tabs', {}), []);
});

test('blocks operations when disabled and rejects unshared tabs', async () => {
  let mock = mockBrowser({ enabled: false });
  await assert.rejects(execute('tabs', {}), /disabled/);
  assert.equal(mock.calls.length, 0);
  mock = mockBrowser({ shared: [] });
  await assert.rejects(execute('click', { tabId: 1, selector: '#save' }), /not shared/);
  assert.equal(mock.calls.length, 0);
});

test('rejects private tabs, internal URLs and missing site permission', async () => {
  for (const options of [{ incognito: true }, { url: 'edge://settings/' }, { permission: false }]) {
    const { calls } = mockBrowser(options);
    await assert.rejects(execute('read', { tabId: 1 }));
    assert.equal(calls.length, 0);
  }
});

test('rejects unsafe navigation before changing the tab', async () => {
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'https://user:secret@example.com/']) {
    const { calls } = mockBrowser();
    await assert.rejects(execute('navigate', { tabId: 1, url }), /HTTP/);
    assert.equal(calls.length, 0);
  }
  const { api, calls } = mockBrowser();
  api.permissions.contains = async ({ origins }) => !origins.some(origin => origin.includes('other.example'));
  await assert.rejects(execute('navigate', { tabId: 1, url: 'https://other.example/' }), /Destination/);
  assert.equal(calls.length, 0);
});

test('injects the fixed page function in one selected tab and validates its output', async () => {
  const { calls } = mockBrowser();
  assert.deepEqual(await execute('read', { tabId: 1 }), readResult);
  const call = calls[0];
  assert.ok(call?.method === 'inject');
  assert.deepEqual(call.injection.target, { tabId: 1 });
  assert.equal(typeof call.injection.func, 'function');
  assert.deepEqual(call.injection.args, [{ method: 'read', params: { tabId: 1 } }]);
  await assert.rejects(execute('eval', { tabId: 1 }), /Unknown/);
  mockBrowser({ result: { text: 'incomplete' } });
  await assert.rejects(execute('read', { tabId: 1 }), /Invalid|must/);
});

test('rejects corrupt stored settings and IDs before touching a page', async () => {
  const { api, calls } = mockBrowser();
  await api.storage.local.set({ port: '18765' });
  await assert.rejects(execute('read', { tabId: 1 }), /Port/);
  assert.equal(calls.length, 0);
  mockBrowser({ shared: [1, '2'] });
  await assert.rejects(execute('read', { tabId: 1 }), /Shared tab ID/);
});

test('rejects malformed command arguments without side effects', async () => {
  const { calls } = mockBrowser();
  for (const params of [null, [], { tabId: '1' }, { tabId: -1 }, { tabId: 1, extra: true }]) {
    await assert.rejects(execute('read', params));
  }
  assert.equal(calls.length, 0);
});
