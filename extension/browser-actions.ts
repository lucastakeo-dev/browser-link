import { browserAPI } from './browser-api.ts';
import type { BrowserTab } from './browser-api.ts';
import { pageAction } from './page-action.ts';
import { parseCommand, parsePageResult } from './protocol.ts';
import { readSettings, readSharedTabIds } from './settings.ts';
import { webURL } from './validation.ts';

export type ShareableTab = BrowserTab & { id: number; url: string };

export function isShareableTab(tab: BrowserTab): tab is ShareableTab {
  if (typeof tab.id !== 'number' || !Number.isSafeInteger(tab.id) || tab.id <= 0 || tab.incognito) return false;
  try {
    webURL(tab.url);
    return true;
  } catch {
    return false;
  }
}

export async function execute(method: unknown, params: unknown): Promise<unknown> {
  const command = parseCommand(method, params);
  const api = browserAPI();
  const settings = await readSettings();
  if (!settings.enabled) throw new Error('Browser sharing is disabled');
  const sharedTabIds = await readSharedTabIds();
  if (command.method === 'tabs') {
    return (await api.tabs.query({})).filter(isShareableTab)
      .filter(tab => sharedTabIds.includes(tab.id))
      .map(({ id, title, url, active }) => ({ id, title: title ?? '', url, active: active ?? false }));
  }
  const { tabId } = command.params;
  if (!sharedTabIds.includes(tabId)) throw new Error('Tab is not shared. Select it in Browser Link settings.');
  const tab = await api.tabs.get(tabId);
  if (!isShareableTab(tab) || tab.id !== tabId) throw new Error('Only regular HTTP(S) tabs can be controlled');
  if (!await api.permissions.contains({ origins: [webURL(tab.url).origin + '/*'] })) {
    throw new Error('Site permission missing. Share the tab again in settings.');
  }
  if (command.method === 'navigate') {
    const url = webURL(command.params.url);
    if (!await api.permissions.contains({ origins: [url.origin + '/*'] })) {
      throw new Error('Destination site is not authorized. Open and share a tab on that site first.');
    }
    await api.tabs.update(tabId, { url: url.href });
    return { navigated: true, url: url.href, note: 'Navigation started. Read the tab after it loads.' };
  }
  const results = await api.scripting.executeScript({ target: { tabId }, func: pageAction, args: [command] });
  if (results.length !== 1) throw new Error('Expected one main-frame page result');
  return parsePageResult(command, results[0]?.result);
}
