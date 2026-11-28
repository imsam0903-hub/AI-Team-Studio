import { AIProvider } from './provider-interface.js';

const STORAGE_KEY_CONNECTIONS = 'ats_ai_connections';

export const API_VENDOR_DEFAULTS = {
  openai: {
    url: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o-mini'
  },
  gemini: {
    url: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash'
  },
  anthropic: {
    url: 'https://api.anthropic.com/v1/messages',
    defaultModel: 'claude-3-5-sonnet-latest'
  }
};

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
    this.model = config.model || '';
  }

  async sendPrompt({ prompt, aiLanguageName, model = 'llama3.2', signal }) {
    const resolvedModel = model || this.model || 'llama3.2';
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model: resolvedModel,
        stream: false,
        messages: [
          { role: 'system', content: `Always respond in ${aiLanguageName}.` },
          { role: 'user', content: prompt }
        ]
      })
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = await res.json();
    return { mode: 'local_api', provider: this.id, model: resolvedModel, content: data?.message?.content || '' };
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

class DirectAPIProvider extends AIProvider {
  constructor(config = {}) {
    const vendor = config.apiVendor || 'openai';
    const defaults = API_VENDOR_DEFAULTS[vendor] || API_VENDOR_DEFAULTS.openai;
    super({
      id: config.id,
      displayName: config.displayName,
      mode: 'api_key',
      url: config.url || defaults.url,
      enabled: config.enabled !== false,
      builtIn: Boolean(config.builtIn)
    });
    this.apiVendor = vendor;
    this.apiKey = config.apiKey || '';
    this.model = config.model || defaults.defaultModel;
  }

  async sendPrompt({ prompt, aiLanguageName, model, signal }) {
    if (!this.apiKey) {
      throw new Error(`${this.displayName}: API 키가 설정되지 않았습니다.`);
    }
    const targetModel = (model && model.trim()) || this.model || API_VENDOR_DEFAULTS[this.apiVendor]?.defaultModel;
    const systemText = `Always respond in ${aiLanguageName}.`;

    if (this.apiVendor === 'openai') {
      const res = await fetch(this.url || API_VENDOR_DEFAULTS.openai.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`
        },
        signal,
        body: JSON.stringify({
          model: targetModel,
          messages: [
            { role: 'system', content: systemText },
            { role: 'user', content: prompt }
          ]
        })
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`OpenAI HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`);
      }
      const data = await res.json();
      return {
        mode: 'api_key',
        provider: this.id,
        model: targetModel,
        content: data?.choices?.[0]?.message?.content || ''
      };
    }

    if (this.apiVendor === 'gemini') {
      const base = (this.url || API_VENDOR_DEFAULTS.gemini.url).replace(/\/$/, '');
      const endpoint = `${base}/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }]
        })
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Gemini HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`);
      }
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p.text || '').join('');
      return { mode: 'api_key', provider: this.id, model: targetModel, content: text };
    }

    if (this.apiVendor === 'anthropic') {
      const res = await fetch(this.url || API_VENDOR_DEFAULTS.anthropic.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        signal,
        body: JSON.stringify({
          model: targetModel,
          max_tokens: 4096,
          system: systemText,
          messages: [{ role: 'user', content: prompt }]
        })
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Anthropic HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`);
      }
      const data = await res.json();
      const text = (data?.content || []).map((c) => c.text || '').join('');
      return { mode: 'api_key', provider: this.id, model: targetModel, content: text };
    }

    throw new Error(`Unsupported API vendor: ${this.apiVendor}`);
  }

  async healthCheck() {
    return Boolean(this.enabled && this.apiKey && this.apiKey.trim().length >= 8);
  }
}

let connections = structuredClone(DEFAULT_CONNECTIONS);
export const providerRegistry = new Map();

function createProviderInstance(config) {
  if (config.mode === 'local_api') {
    return new OllamaProvider(config);
  }
  if (config.mode === 'api_key') {
    return new DirectAPIProvider(config);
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

export async function fetchOllamaModels(baseUrl = 'http://localhost:11434') {
  const origin = new URL(baseUrl).origin;
  const res = await fetch(`${origin}/api/tags`);
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
  const data = await res.json();
  return (data?.models || []).map((m) => m.name).filter(Boolean);
}

export async function initProviders() {
  const data = await chrome.storage.local.get([STORAGE_KEY_CONNECTIONS]);
  const saved = data[STORAGE_KEY_CONNECTIONS];
  if (Array.isArray(saved)) {
    connections = saved.map((c) => ({
      id: String(c.id),
      displayName: String(c.displayName || c.id),
      mode: c.mode === 'local_api' ? 'local_api' : (c.mode === 'api_key' ? 'api_key' : 'web_account'),
      url: String(c.url || ''),
      apiVendor: c.apiVendor || undefined,
      apiKey: c.apiKey || undefined,
      model: c.model || undefined,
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

export async function addConnection({ displayName, mode = 'web_account', url, apiVendor, apiKey, model }) {
  const name = String(displayName || '').trim();
  if (!name) {
    throw new Error('AI 이름을 입력해 주세요.');
  }
  const normalizedMode = mode === 'local_api' ? 'local_api' : (mode === 'api_key' ? 'api_key' : 'web_account');
  let validUrl = '';
  let resolvedVendor;
  let resolvedKey;
  let resolvedModel;

  if (normalizedMode === 'api_key') {
    resolvedVendor = API_VENDOR_DEFAULTS[apiVendor] ? apiVendor : 'openai';
    resolvedKey = String(apiKey || '').trim();
    if (!resolvedKey) {
      throw new Error('API 키를 입력해 주세요.');
    }
    resolvedModel = String(model || '').trim() || API_VENDOR_DEFAULTS[resolvedVendor].defaultModel;
    validUrl = url && String(url).trim() ? normalizeUrl(url) : API_VENDOR_DEFAULTS[resolvedVendor].url;
  } else {
    validUrl = normalizeUrl(url);
    resolvedModel = model ? String(model).trim() : undefined;
  }

  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'custom';
  const id = `${slug}-${Date.now().toString(36)}`;
  const newConn = {
    id,
    displayName: name,
    mode: normalizedMode,
    url: validUrl,
    apiVendor: resolvedVendor,
    apiKey: resolvedKey,
    model: resolvedModel,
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
