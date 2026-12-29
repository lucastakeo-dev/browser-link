import { keys, positiveInteger, record, text, webURL } from './validation.ts';

export type BrowserName = 'edge' | 'chrome';
type BrowserParams = { browser?: BrowserName };
type TabParams = BrowserParams & { tabId: number };

export type BrowserCommand =
  | { method: 'tabs'; params: BrowserParams }
  | { method: 'read'; params: TabParams }
  | { method: 'navigate'; params: TabParams & { url: string } }
  | { method: 'click'; params: TabParams & { selector: string } }
  | { method: 'fill'; params: TabParams & { selector: string; value: string } };

export type PageCommand = Extract<BrowserCommand, { method: 'read' | 'click' | 'fill' }>;
export type ServerMessage =
  | { type: 'ready' }
  | { type: 'pong' }
  | { type: 'request'; id: string; command: BrowserCommand };

export interface PageElement {
  tag: string;
  id: string;
  name: string | null;
  type: string | null;
  label: string;
}

export interface PageReadResult {
  title: string;
  url: string;
  text: string;
  elements: PageElement[];
  note: string;
}

export type PageResult = PageReadResult | { clicked: true } | { filled: true };

export function serializeResponse(response: { id: string; result: unknown } | { id: string; error: string }): string {
  const encoded = JSON.stringify(response);
  if (new TextEncoder().encode(encoded).byteLength > 1024 * 1024) {
    return JSON.stringify({ id: response.id, error: 'Page response exceeds the bridge size limit' });
  }
  return encoded;
}

export function parseCommand(method: unknown, value: unknown): BrowserCommand {
  const params = record(value, 'Command params');
  if (params['browser'] !== undefined && params['browser'] !== 'edge' && params['browser'] !== 'chrome') {
    throw new Error('Browser must be edge or chrome');
  }
  const browser: BrowserParams = params['browser'] === undefined ? {} : { browser: params['browser'] };
  if (method === 'tabs') {
    keys(params, ['browser']);
    return { method, params: browser };
  }
  if (!['read', 'navigate', 'click', 'fill'].includes(typeof method === 'string' ? method : '')) {
    throw new Error('Unknown operation');
  }
  const tabId = positiveInteger(params['tabId'], 'tabId');
  if (method === 'read') {
    keys(params, ['browser', 'tabId']);
    return { method, params: { ...browser, tabId } };
  }
  if (method === 'navigate') {
    keys(params, ['browser', 'tabId', 'url']);
    return { method, params: { ...browser, tabId, url: webURL(params['url']).href } };
  }
  const selector = text(params['selector'], 'Selector', 1000, 1);
  if (method === 'click') {
    keys(params, ['browser', 'tabId', 'selector']);
    return { method, params: { ...browser, tabId, selector } };
  }
  keys(params, ['browser', 'tabId', 'selector', 'value']);
  return { method: 'fill', params: { ...browser, tabId, selector, value: text(params['value'], 'Value', 20000) } };
}

export function parseServerMessage(value: unknown): ServerMessage {
  const raw = text(value, 'WebSocket message', 1024 * 1024, 1);
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch {
    throw new Error('Invalid JSON message');
  }
  const message = record(decoded, 'Server message');
  if (message['type'] === 'ready' || message['type'] === 'pong') {
    keys(message, ['type']);
    return { type: message['type'] };
  }
  keys(message, ['id', 'method', 'params']);
  const id = text(message['id'], 'Request ID', 128, 1);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Invalid request ID');
  return { type: 'request', id, command: parseCommand(message['method'], message['params']) };
}

export function parsePageResult(command: PageCommand, value: unknown): PageResult {
  const result = record(value, 'Page result');
  if (command.method === 'click') {
    keys(result, ['clicked']);
    if (result['clicked'] !== true) throw new Error('Invalid click result');
    return { clicked: true };
  }
  if (command.method === 'fill') {
    keys(result, ['filled']);
    if (result['filled'] !== true) throw new Error('Invalid fill result');
    return { filled: true };
  }
  keys(result, ['title', 'url', 'text', 'elements', 'note']);
  const elements = result['elements'];
  if (!Array.isArray(elements) || elements.length > 200) throw new Error('Invalid page elements');
  return {
    title: text(result['title'], 'Page title', 2000),
    url: webURL(result['url']).href,
    text: text(result['text'], 'Page text', 40000),
    note: text(result['note'], 'Page note', 1000),
    elements: elements.map((value: unknown) => {
      const element = record(value, 'Page element');
      keys(element, ['tag', 'id', 'name', 'type', 'label']);
      return {
        tag: text(element['tag'], 'Element tag', 100, 1),
        id: text(element['id'], 'Element ID', 1000),
        name: element['name'] === null ? null : text(element['name'], 'Element name', 1000),
        type: element['type'] === null ? null : text(element['type'], 'Element type', 100),
        label: text(element['label'], 'Element label', 200),
      };
    }),
  };
}
