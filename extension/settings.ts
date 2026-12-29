import { browserAPI } from './browser-api.ts';
import { keys, positiveInteger, record, text } from './validation.ts';

export interface Settings {
  enabled: boolean;
  token: string;
  port: number;
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export function parseSettings(value: unknown): Settings {
  const raw = record(value, 'Connection settings');
  keys(raw, ['enabled', 'token', 'port']);
  const enabled = raw['enabled'] === undefined ? false : raw['enabled'];
  if (typeof enabled !== 'boolean') throw new Error('Enabled setting must be a boolean');
  const token = text(raw['token'] === undefined ? '' : raw['token'], 'Token', 64);
  if ((enabled || token !== '') && !/^[a-f0-9]{64}$/i.test(token)) {
    throw new Error('Token must contain 64 hexadecimal characters');
  }
  return { enabled, token, port: positiveInteger(raw['port'] === undefined ? 18765 : raw['port'], 'Port', 65535) };
}

export function parseSharedTabIds(value: unknown): number[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 1000) throw new Error('Invalid shared tab IDs');
  return [...new Set(value.map((id: unknown) => positiveInteger(id, 'Shared tab ID')))];
}

export function parseConnectionState(value: unknown): ConnectionState {
  if (value === undefined) return 'disconnected';
  if (value === 'disconnected' || value === 'connecting' || value === 'connected' || value === 'error') return value;
  throw new Error('Invalid connection status');
}

export async function readSettings(): Promise<Settings> {
  return parseSettings(await browserAPI().storage.local.get(['enabled', 'token', 'port']));
}

export async function readSharedTabIds(): Promise<number[]> {
  const raw = await browserAPI().storage.session.get('sharedTabIds');
  return parseSharedTabIds(raw['sharedTabIds']);
}

export async function saveState(state: ConnectionState, detail = ''): Promise<void> {
  await browserAPI().storage.session.set({ connectionStatus: state, connectionDetail: text(detail, 'Status detail', 1000) });
}
