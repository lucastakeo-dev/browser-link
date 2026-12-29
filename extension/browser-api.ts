import type { PageCommand, PageResult } from './protocol.ts';

export interface BrowserTab {
  id?: number;
  url?: string;
  title?: string;
  active?: boolean;
  incognito?: boolean;
}

interface BrowserEvent<Args extends unknown[]> {
  addListener(listener: (...args: Args) => unknown): void;
}

interface StorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
}

export interface ScriptInjection {
  target: { tabId: number };
  func: (command: PageCommand) => PageResult;
  args: [PageCommand];
}

export interface MessageSender {
  id?: string;
  url?: string;
}

export interface BrowserAPI {
  storage: {
    local: StorageArea;
    session: StorageArea;
    onChanged: BrowserEvent<[changes: Record<string, unknown>, area: string]>;
  };
  tabs: {
    query(query: Record<string, never>): Promise<BrowserTab[]>;
    get(id: number): Promise<BrowserTab>;
    update(id: number, values: { url: string }): Promise<BrowserTab>;
    onRemoved: BrowserEvent<[id: number]>;
  };
  permissions: {
    contains(value: { origins: string[] }): Promise<boolean>;
    request(value: { origins: string[] }): Promise<boolean>;
  };
  scripting: {
    executeScript(injection: ScriptInjection): Promise<Array<{ result?: unknown }>>;
  };
  action: { onClicked: BrowserEvent<[]> };
  alarms: {
    create(name: string, values: { periodInMinutes: number }): Promise<void>;
    onAlarm: BrowserEvent<[alarm: { name: string }]>;
  };
  runtime: {
    id: string;
    getURL(path: string): string;
    openOptionsPage(): Promise<void>;
    sendMessage(value: unknown): Promise<unknown>;
    onInstalled: BrowserEvent<[]>;
    onStartup: BrowserEvent<[]>;
    onMessage: BrowserEvent<[message: unknown, sender: MessageSender, respond: (value: unknown) => void]>;
  };
}

export function browserAPI(): BrowserAPI {
  const value: unknown = Reflect.get(globalThis, 'chrome');
  if (value === null || typeof value !== 'object') throw new Error('Browser extension APIs unavailable');
  return value as BrowserAPI;
}
