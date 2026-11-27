export const SUPPORTED_PROVIDERS = ['chatgpt', 'gemini', 'claude', 'ollama'];

export class AIProvider {
  constructor(config) {
    this.id = config.id;
    this.displayName = config.displayName;
    this.mode = config.mode;
    this.url = config.url;
    this.enabled = config.enabled !== false;
    this.builtIn = Boolean(config.builtIn);
  }

  async sendPrompt(_request) {
    throw new Error('sendPrompt() must be implemented by provider subclass');
  }

  async healthCheck() {
    if (!this.enabled) return false;
    try {
      const parsed = new URL(this.url);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }
}
