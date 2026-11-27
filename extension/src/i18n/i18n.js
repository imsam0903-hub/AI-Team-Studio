const STORAGE_KEY_UI_LOCALE = 'ats_ui_locale';

class I18nService {
  constructor() {
    this.config = null;
    this.messages = {};
    this.fallbackMessages = {};
    this.currentLocale = 'ko';
    this.listeners = new Set();
  }

  async init() {
    const configUrl = chrome.runtime.getURL('src/i18n/locales.config.json');
    const res = await fetch(configUrl);
    this.config = await res.json();
    this.fallbackMessages = await this.#loadMessages(this.config.defaultLocale);
    const stored = await chrome.storage.local.get([STORAGE_KEY_UI_LOCALE]);
    const detected = this.#detectLocale();
    const initialLocale = this.#normalizeLocale(stored[STORAGE_KEY_UI_LOCALE] || detected || this.config.defaultLocale);
    await this.setLocale(initialLocale, false);
    return this.currentLocale;
  }

  getAvailableLocales() {
    return (this.config?.locales || []).filter((item) => item.enabled);
  }

  getCurrentLocale() {
    return this.currentLocale;
  }

  getAILanguageName() {
    const found = this.getAvailableLocales().find((l) => l.code === this.currentLocale);
    return found ? found.aiLanguageName : 'Korean';
  }

  async setLocale(localeCode, persist = true) {
    const normalized = this.#normalizeLocale(localeCode);
    this.messages = await this.#loadMessages(normalized);
    this.currentLocale = normalized;
    document.documentElement.lang = normalized;
    if (persist) {
      await chrome.storage.local.set({ [STORAGE_KEY_UI_LOCALE]: normalized });
    }
    this.#notify();
  }

  t(key, params = {}, defaultText = '') {
    const entry = this.messages[key] || this.fallbackMessages[key];
    let text = entry?.message || defaultText || key;
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
    return text;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  #notify() {
    for (const fn of this.listeners) fn(this.currentLocale);
  }

  #detectLocale() {
    const raw = (chrome.i18n?.getUILanguage?.() || navigator.language || 'ko').replace('_', '-');
    return this.#normalizeLocale(raw);
  }

  #normalizeLocale(raw) {
    const locales = this.getAvailableLocales();
    const exact = locales.find((l) => l.code.toLowerCase() === String(raw).toLowerCase());
    if (exact) return exact.code;
    const prefix = String(raw).split('-')[0].toLowerCase();
    const partial = locales.find((l) => l.code.toLowerCase().startsWith(prefix));
    return partial ? partial.code : (this.config?.defaultLocale || 'ko');
  }

  async #loadMessages(localeCode) {
    try {
      const meta = this.getAvailableLocales().find((l) => l.code === localeCode);
      const dir = meta?.chromeDir || 'ko';
      const url = chrome.runtime.getURL(`_locales/${dir}/messages.json`);
      const res = await fetch(url);
      if (!res.ok) return {};
      return await res.json();
    } catch {
      return {};
    }
  }
}

export const i18n = new I18nService();
