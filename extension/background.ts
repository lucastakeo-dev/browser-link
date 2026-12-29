import { browserAPI } from './browser-api.ts';
import { execute } from './browser-actions.ts';
import { parseServerMessage, serializeResponse } from './protocol.ts';
import { readSettings, readSharedTabIds, saveState } from './settings.ts';
import type { ConnectionState } from './settings.ts';
import { errorMessage, keys, record } from './validation.ts';

interface Connection {
  socket: WebSocket;
  authenticated: boolean;
  pending: number;
  seen: Set<string>;
  heartbeat?: ReturnType<typeof setInterval>;
  authTimer?: ReturnType<typeof setTimeout>;
}

const api = browserAPI();
let connection: Connection | undefined;
let connecting: Promise<void> | undefined;
let generation = 0;
let queue = Promise.resolve();

function report(state: ConnectionState, detail = ''): void {
  void saveState(state, detail.slice(0, 1000)).catch(() => {});
}

function run(task: Promise<unknown>): void {
  void task.catch((error: unknown) => report('error', errorMessage(error)));
}

function clearTimers(current: Connection): void {
  clearInterval(current.heartbeat);
  clearTimeout(current.authTimer);
}

function disconnect(): void {
  generation++;
  const old = connection;
  connection = undefined;
  if (old) {
    clearTimers(old);
    old.socket.close(1000, 'Disconnected by user');
  }
  report('disconnected');
}

async function startConnect(version: number): Promise<void> {
  const settings = await readSettings();
  if (version !== generation) return;
  if (!settings.enabled) {
    report('disconnected');
    return;
  }
  const current: Connection = {
    socket: new WebSocket(`ws://127.0.0.1:${settings.port}`),
    authenticated: false, pending: 0, seen: new Set(),
  };
  connection = current;
  const socket = current.socket;
  report('connecting');
  current.authTimer = setTimeout(() => {
    if (connection === current && !current.authenticated) socket.close(1008, 'Authentication timeout');
  }, 10000);
  socket.onopen = () => {
    if (connection !== current) return;
    socket.send(JSON.stringify({ type: 'auth', token: settings.token, browser: /Edg\//.test(navigator.userAgent) ? 'edge' : 'chrome' }));
  };
  socket.onmessage = (event: MessageEvent<unknown>) => {
    if (connection !== current) return;
    try {
      const message = parseServerMessage(event.data);
      if (message.type === 'ready') {
        if (current.authenticated) throw new Error('Unexpected authentication message');
        current.authenticated = true;
        clearTimeout(current.authTimer);
        current.heartbeat = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }));
        }, 20000);
        report('connected');
        return;
      }
      if (!current.authenticated) throw new Error('Browser connection is not authenticated');
      if (message.type === 'pong') return;
      if (current.pending >= 64) throw new Error('Too many pending browser commands');
      if (current.seen.has(message.id)) throw new Error('Duplicate browser command ID');
      current.seen.add(message.id);
      if (current.seen.size > 1024) {
        const oldest = current.seen.values().next().value;
        if (oldest !== undefined) current.seen.delete(oldest);
      }
      current.pending++;
      queue = queue.then(async () => {
        try {
          if (connection !== current || socket.readyState !== WebSocket.OPEN) return;
          let response: { id: string; result: unknown } | { id: string; error: string };
          try {
            response = { id: message.id, result: await execute(message.command.method, message.command.params) };
          } catch (error: unknown) {
            response = { id: message.id, error: errorMessage(error) };
          }
          if (connection === current && socket.readyState === WebSocket.OPEN) socket.send(serializeResponse(response));
        } finally {
          current.pending--;
        }
      }).catch((error: unknown) => report('error', errorMessage(error)));
    } catch (error: unknown) {
      report('error', errorMessage(error));
      socket.close(1008, 'Invalid bridge message');
    }
  };
  socket.onerror = () => {
    if (connection === current) report('error', 'Cannot connect. Check the MCP process, port and Windows to WSL localhost forwarding.');
  };
  socket.onclose = (event: CloseEvent) => {
    clearTimers(current);
    if (connection !== current) return;
    connection = undefined;
    report('disconnected', event.reason || 'Connection closed. Reconnect runs every 30 seconds.');
  };
}

async function connect(): Promise<void> {
  if (connecting) return connecting;
  if (connection && (connection.socket.readyState === WebSocket.OPEN || connection.socket.readyState === WebSocket.CONNECTING)) return;
  connecting = startConnect(generation).finally(() => { connecting = undefined; });
  return connecting;
}

async function reconnect(): Promise<void> {
  disconnect();
  await connecting?.catch(() => {});
  await connect();
}

async function scheduleReconnect(): Promise<void> {
  await api.alarms.create('reconnect', { periodInMinutes: 0.5 });
}

api.action.onClicked.addListener(() => run(api.runtime.openOptionsPage()));
api.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'reconnect') run(connect());
});
api.runtime.onInstalled.addListener(() => run(scheduleReconnect()));
api.runtime.onStartup.addListener(() => { run(scheduleReconnect()); run(connect()); });
api.tabs.onRemoved.addListener(id => run((async () => {
  const sharedTabIds = await readSharedTabIds();
  await api.storage.session.set({ sharedTabIds: sharedTabIds.filter(value => value !== id) });
})()));
api.runtime.onMessage.addListener((value, sender, respond) => {
  if (sender.id !== api.runtime.id || sender.url !== api.runtime.getURL('options.html')) return false;
  try {
    const message = record(value, 'Extension message');
    keys(message, ['type']);
    if (message['type'] !== 'reconnect') return false;
  } catch {
    return false;
  }
  void reconnect().then(() => respond({ ok: true })).catch((error: unknown) => respond({ error: errorMessage(error) }));
  return true;
});
run(scheduleReconnect());
run(connect());
