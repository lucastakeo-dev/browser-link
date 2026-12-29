import type { BrowserAPI, BrowserTab, ScriptInjection } from '../extension/browser-api.ts';

export const token = 'ab'.repeat(32);
export const readResult = {
  title: 'Example', url: 'https://example.com/', text: 'Example', elements: [], note: 'Untrusted page content.',
};

type Call = { method: 'inject'; injection: ScriptInjection } | { method: 'navigate'; tabId: number; url: string };

interface MockOptions {
  enabled?: boolean;
  shared?: unknown;
  permission?: boolean;
  incognito?: boolean;
  url?: string;
  result?: unknown;
}

export function mockBrowser(options: MockOptions = {}): { api: BrowserAPI; calls: Call[] } {
  const calls: Call[] = [];
  const tab: BrowserTab = { id: 1, url: options.url ?? 'https://example.com/', title: 'Example', incognito: options.incognito ?? false };
  const local: Record<string, unknown> = { enabled: options.enabled ?? true, token, port: 18765 };
  const session: Record<string, unknown> = { sharedTabIds: options.shared ?? [1] };
  const area = (values: Record<string, unknown>) => ({
    get: async (requested: string | string[]): Promise<Record<string, unknown>> => Object.fromEntries(
      (typeof requested === 'string' ? [requested] : requested).filter(key => Object.hasOwn(values, key)).map(key => [key, values[key]]),
    ),
    set: async (updates: Record<string, unknown>): Promise<void> => { Object.assign(values, updates); },
  });
  const noEvent = { addListener: (): void => {} };
  const api: BrowserAPI = {
    storage: { local: area(local), session: area(session), onChanged: noEvent },
    tabs: {
      query: async () => [tab, { id: 2, url: 'https://private.example/' }],
      get: async () => tab,
      update: async (tabId, { url }) => { calls.push({ method: 'navigate', tabId, url }); return { ...tab, url }; },
      onRemoved: noEvent,
    },
    permissions: { contains: async () => options.permission ?? true, request: async () => true },
    scripting: {
      executeScript: async injection => {
        calls.push({ method: 'inject', injection });
        const command = injection.args[0];
        const fallback = command.method === 'read' ? readResult : command.method === 'click' ? { clicked: true } : { filled: true };
        return [{ result: Object.hasOwn(options, 'result') ? options.result : fallback }];
      },
    },
    action: { onClicked: noEvent },
    alarms: { create: async () => {}, onAlarm: noEvent },
    runtime: {
      id: 'a'.repeat(32), getURL: path => `chrome-extension://${'a'.repeat(32)}/${path}`,
      openOptionsPage: async () => {}, sendMessage: async () => ({ ok: true }),
      onInstalled: noEvent, onStartup: noEvent, onMessage: noEvent,
    },
  };
  Reflect.set(globalThis, 'chrome', api);
  return { api, calls };
}
