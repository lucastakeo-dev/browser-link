import { browserAPI } from './browser-api.ts';
import { isShareableTab } from './browser-actions.ts';
import { parseConnectionState, parseSettings, parseSharedTabIds, readSettings, readSharedTabIds } from './settings.ts';
import { errorMessage, keys, record, text, webURL } from './validation.ts';

function element<T extends HTMLElement>(id: string, constructor: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof constructor)) throw new Error(`Missing or invalid page element: ${id}`);
  return found;
}

const api = browserAPI();
const tokenInput = element('token', HTMLInputElement);
const portInput = element('port', HTMLInputElement);
const enabledInput = element('enabled', HTMLInputElement);
const statusElement = element('status', HTMLParagraphElement);
const errorElement = element('error', HTMLParagraphElement);
const tabsElement = element('tabs', HTMLUListElement);

function showError(error: unknown): void {
  errorElement.textContent = errorMessage(error);
}

function run(task: Promise<unknown>): void {
  void task.catch(showError);
}

async function requestReconnect(): Promise<void> {
  const response = record(await api.runtime.sendMessage({ type: 'reconnect' }), 'Reconnect response');
  if (typeof response['error'] === 'string') throw new Error(text(response['error'], 'Reconnect error', 1000));
  keys(response, ['ok']);
  if (response['ok'] !== true) throw new Error('Invalid reconnect response');
}

async function renderStatus(): Promise<void> {
  const raw = await api.storage.session.get(['connectionStatus', 'connectionDetail']);
  const state = parseConnectionState(raw['connectionStatus']);
  const detail = text(raw['connectionDetail'] ?? '', 'Connection detail', 1000);
  statusElement.textContent = `Conexão: ${state}. ${detail}`;
}

async function renderTabs(): Promise<void> {
  const tabs = (await api.tabs.query({})).filter(isShareableTab);
  const sharedTabIds = await readSharedTabIds();
  tabsElement.replaceChildren();
  for (const tab of tabs) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    const origin = webURL(tab.url).origin;
    name.textContent = `${tab.title || 'Sem título'} — ${origin} `;
    const button = document.createElement('button');
    const shared = sharedTabIds.includes(tab.id);
    button.textContent = shared ? 'Revogar' : 'Compartilhar';
    button.addEventListener('click', () => {
      button.disabled = true;
      const permission = shared ? Promise.resolve(true) : api.permissions.request({ origins: [origin + '/*'] });
      run((async () => {
        try {
          if (!await permission) throw new Error('Permissão do site não concedida');
          if (!shared) {
            const current = await api.tabs.get(tab.id);
            if (!isShareableTab(current) || current.id !== tab.id || webURL(current.url).origin !== origin) {
              throw new Error('A aba mudou. Atualize a lista antes de compartilhar.');
            }
          }
          const currentIds = await readSharedTabIds();
          const next = shared ? currentIds.filter(id => id !== tab.id) : [...new Set([...currentIds, tab.id])];
          await api.storage.session.set({ sharedTabIds: parseSharedTabIds(next) });
          await renderTabs();
        } finally {
          button.disabled = false;
        }
      })());
    });
    item.append(name, button);
    tabsElement.append(item);
  }
}

api.storage.onChanged.addListener((_changes, area) => {
  if (area === 'session') run(renderStatus());
});
element('connection', HTMLFormElement).addEventListener('submit', event => {
  event.preventDefault();
  run((async () => {
    const settings = parseSettings({ token: tokenInput.value, port: portInput.valueAsNumber, enabled: enabledInput.checked });
    await api.storage.local.set({ ...settings });
    await requestReconnect();
    errorElement.textContent = '';
  })());
});
element('disconnect', HTMLButtonElement).addEventListener('click', () => run((async () => {
  await api.storage.local.set({ enabled: false });
  await api.storage.session.set({ sharedTabIds: [] });
  enabledInput.checked = false;
  await requestReconnect();
  await renderTabs();
})()));
element('refresh', HTMLButtonElement).addEventListener('click', () => run(renderTabs()));

async function initialize(): Promise<void> {
  try {
    const settings = await readSettings();
    tokenInput.value = settings.token;
    portInput.value = String(settings.port);
    enabledInput.checked = settings.enabled;
  } catch (error: unknown) {
    tokenInput.value = '';
    portInput.value = '18765';
    enabledInput.checked = false;
    showError(error);
  }
  await renderStatus();
  await renderTabs();
}

run(initialize());
