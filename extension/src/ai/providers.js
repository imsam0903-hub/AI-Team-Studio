import { AIProvider } from './provider-interface.js';

const STORAGE_KEY_CONNECTIONS = 'ats_ai_connections';

export const DEFAULT_CONNECTIONS = [
  {
    id: 'chatgpt',
    displayName: 'ChatGPT',
    mode: 'web_account',
    url: 'https://chatgpt.com/',
    enabled: true,
    builtIn: true
  },
  {
    id: 'gemini',
    displayName: 'Gemini',
    mode: 'web_account',
    url: 'https://gemini.google.com/',
    enabled: true,
    builtIn: true
  },
  {
    id: 'claude',
    displayName: 'Claude',
    mode: 'web_account',
    url: 'https://claude.ai/',
    enabled: true,
    builtIn: true
  },
  {
    id: 'ollama',
    displayName: 'Ollama (Local)',
    mode: 'local_api',
    url: 'http://localhost:11434/api/chat',
    enabled: true,
    builtIn: true
  }
];

class WebAccountProvider extends AIProvider {
  async sendPrompt({ prompt, aiLanguageName, autoMode }) {
    const formattedPrompt = `[Respond in ${aiLanguageName}]\n${prompt}`;
    if (!autoMode) {
      return {
        mode: 'manual_assist',
        provider: this.id,
        url: this.url,
        preparedPrompt: formattedPrompt,
        content: ''
      };
    }
    const response = await chrome.runtime.sendMessage({
      type: 'DISPATCH_WEB_AI',
      payload: { providerId: this.id, url: this.url, prompt: formattedPrompt }
    });
    if (!response?.ok) {
      return {
        mode: 'manual_assist',
        provider: this.id,
        url: this.url,
        preparedPrompt: formattedPrompt,
        error: response?.error || 'Auto dispatch unavailable; switched to manual assist.',
        content: ''
      };
    }
    return { mode: response.data.mode, provider: this.id, url: this.url, ...response.data };
  }
}

class OllamaProvider extends AIProvider {
  constructor(config = {}) {
    super({
      id: config.id || 'ollama',
      displayName: config.displayName || 'Ollama (Local)',
      mode: 'local_api',
      url: config.url || 'http://localhost:11434/api/chat',
      enabled: config.enabled !== false,
      builtIn: Boolean(config.builtIn)
    });
  }

  async sendPrompt({ prompt, aiLanguageName, model = 'llama3.2', signal }) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: 'system', content: `Always respond in ${aiLanguageName}.` },
          { role: 'user', content: prompt }
        ]
      })
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = await res.json();
    return { mode: 'local_api', provider: this.id, content: data?.message?.content || '' };
  }

  async healthCheck() {
    if (!this.enabled) return false;
    try {
      const origin = new URL(this.url).origin;
      const res = await fetch(`${origin}/api/tags`);
      return res.ok;
    } catch {
      return false;
    }
  }
}

let connections = structuredClone(DEFAULT_CONNECTIONS);
export const providerRegistry = new Map();

function createProviderInstance(config) {
  if (config.mode === 'local_api') {
    return new OllamaProvider(config);
  }
  return new WebAccountProvider(config);
}

function rebuildRegistry() {
  providerRegistry.clear();
  for (const conn of connections) {
    providerRegistry.set(conn.id, createProviderInstance(conn));
  }
}

async function persistConnections() {
  await chrome.storage.local.set({ [STORAGE_KEY_CONNECTIONS]: connections });
}

function normalizeUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) throw new Error('URL을 입력해 주세요.');
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('http:// 또는 https:// URL만 지원합니다.');
  }
  return parsed.toString();
}

export async function initProviders() {
  const data = await chrome.storage.local.get([STORAGE_KEY_CONNECTIONS]);
  const saved = data[STORAGE_KEY_CONNECTIONS];
  if (Array.isArray(saved)) {
    connections = saved.map((c) => ({
      id: String(c.id),
      displayName: String(c.displayName || c.id),
      mode: c.mode === 'local_api' ? 'local_api' : 'web_account',
      url: String(c.url || ''),
      enabled: c.enabled !== false,
      builtIn: Boolean(c.builtIn)
    }));
  } else {
    connections = structuredClone(DEFAULT_CONNECTIONS);
    await persistConnections();
  }
  rebuildRegistry();
  return connections;
}

export function getConnections() {
  return connections.map((c) => ({ ...c }));
}

export function getEnabledConnections() {
  return connections.filter((c) => c.enabled !== false).map((c) => ({ ...c }));
}

export async function addConnection({ displayName, mode = 'web_account', url }) {
  const name = String(displayName || '').trim();
  if (!name) {
    throw new Error('AI 이름을 입력해 주세요.');
  }
  const validUrl = normalizeUrl(url);
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'custom';
  const id = `${slug}-${Date.now().toString(36)}`;
  const newConn = {
    id,
    displayName: name,
    mode: mode === 'local_api' ? 'local_api' : 'web_account',
    url: validUrl,
    enabled: true,
    builtIn: false
  };
  connections.push(newConn);
  rebuildRegistry();
  await persistConnections();
  return { ...newConn };
}

export async function toggleConnection(id, enabled) {
  const target = connections.find((c) => c.id === id);
  if (!target) return null;
  target.enabled = Boolean(enabled);
  rebuildRegistry();
  await persistConnections();
  return { ...target };
}

export async function deleteConnection(id) {
  const before = connections.length;
  connections = connections.filter((c) => c.id !== id);
  if (connections.length === before) return false;
  rebuildRegistry();
  await persistConnections();
  return true;
}

export async function restoreDefaultConnections() {
  const existingIds = new Set(connections.map((c) => c.id));
  for (const def of DEFAULT_CONNECTIONS) {
    if (!existingIds.has(def.id)) {
      connections.push({ ...def });
    }
  }
  rebuildRegistry();
  await persistConnections();
  return getConnections();
}

export function getProvider(id) {
  return providerRegistry.get(id) || null;
}

rebuildRegistry();
