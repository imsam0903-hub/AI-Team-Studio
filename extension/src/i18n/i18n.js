const STORAGE_KEY_UI_LOCALE = 'ats_ui_locale';
export const SYSTEM_LOCALE_MODE = 'system';

class I18nService {
  constructor() {
    this.config = null;
    this.messages = {};
    this.fallbackMessages = {};
    this.selectedMode = SYSTEM_LOCALE_MODE; // 'system' or explicit locale code
    this.detectedLocale = 'en';
    this.currentLocale = 'en';
    this.listeners = new Set();
  }

  async init() {
    const configUrl = chrome.runtime.getURL('src/i18n/locales.config.json');
    const res = await fetch(configUrl);
    this.config = await res.json();
    this.fallbackMessages = await this.#loadMessages(this.config.defaultLocale || 'en');
    this.detectedLocale = this.#detectSystemLocale();

    const stored = await chrome.storage.local.get([STORAGE_KEY_UI_LOCALE]);
    const savedPref = stored[STORAGE_KEY_UI_LOCALE];

    if (!savedPref || savedPref === SYSTEM_LOCALE_MODE) {
      await this.setLocale(SYSTEM_LOCALE_MODE, false);
    } else {
      await this.setLocale(savedPref, false);
    }
    return this.currentLocale;
  }

  getAvailableLocales() {
    return (this.config?.locales || []).filter((item) => item.enabled);
  }

  getSelectedMode() {
    return this.selectedMode;
  }

  getDetectedLocale() {
    return this.detectedLocale;
  }

  getDetectedLocaleMeta() {
    return this.getAvailableLocales().find((l) => l.code === this.detectedLocale) || null;
  }

  getCurrentLocale() {
    return this.currentLocale;
  }

  getAILanguageName() {
    const found = this.getAvailableLocales().find((l) => l.code === this.currentLocale);
    return found ? found.aiLanguageName : 'English';
  }

  async setLocale(localeOrSystem, persist = true) {
    this.detectedLocale = this.#detectSystemLocale();
    const isSystem = !localeOrSystem || localeOrSystem === SYSTEM_LOCALE_MODE;
    this.selectedMode = isSystem ? SYSTEM_LOCALE_MODE : this.#normalizeLocale(localeOrSystem);
    const resolved = isSystem ? this.detectedLocale : this.selectedMode;

    this.messages = await this.#loadMessages(resolved);
    this.currentLocale = resolved;
    document.documentElement.lang = resolved;

    if (persist) {
      await chrome.storage.local.set({ [STORAGE_KEY_UI_LOCALE]: this.selectedMode });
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

  #matchLocale(raw) {
    if (!raw) return null;
    const normalized = String(raw).replace('_', '-').toLowerCase();
    const locales = this.getAvailableLocales();
    const exact = locales.find((l) => l.code.toLowerCase() === normalized);
    if (exact) return exact.code;
    const prefix = normalized.split('-')[0];
    const partial = locales.find((l) => l.code.toLowerCase().split('-')[0] === prefix);
    return partial ? partial.code : null;
  }

  #detectSystemLocale() {
    const candidates = [];
    try {
      const chromeUiLang = chrome.i18n?.getUILanguage?.();
      if (chromeUiLang) candidates.push(chromeUiLang);
    } catch {
      // ignore
    }
    if (Array.isArray(navigator.languages)) {
      candidates.push(...navigator.languages);
    }
    if (navigator.language) {
      candidates.push(navigator.language);
    }

    for (const cand of candidates) {
      const matched = this.#matchLocale(cand);
      if (matched) return matched;
    }
    return this.config?.defaultLocale || 'en';
  }

  #normalizeLocale(raw) {
    return this.#matchLocale(raw) || this.config?.defaultLocale || 'en';
  }

  async #loadMessages(localeCode) {
    try {
      const meta = this.getAvailableLocales().find((l) => l.code === localeCode);
      const dir = meta?.chromeDir || 'en';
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
