import { createDefaultWorkflows } from './templates.js';

const STORAGE_KEY_WORKFLOWS = 'ats_public_workflows';
const STORAGE_KEY_ACTIVE_ID = 'ats_active_workflow_id';

export class WorkflowManager {
  constructor(t) {
    this.t = t;
    this.workflows = [];
    this.activeId = null;
  }

  async init() {
    const data = await chrome.storage.local.get([STORAGE_KEY_WORKFLOWS, STORAGE_KEY_ACTIVE_ID]);
    const saved = Array.isArray(data[STORAGE_KEY_WORKFLOWS]) ? data[STORAGE_KEY_WORKFLOWS] : null;
    this.workflows = (saved && saved.length > 0 ? saved : createDefaultWorkflows(this.t)).filter((w) => w.visibility !== 'personal');
    this.activeId = data[STORAGE_KEY_ACTIVE_ID] || this.workflows[0]?.id || null;
    if (!this.getActiveWorkflow() && this.workflows.length > 0) {
      this.activeId = this.workflows[0].id;
    }
    await this.#persist();
  }

  getAll() {
    return this.workflows;
  }

  getActiveWorkflow() {
    return this.workflows.find((w) => w.id === this.activeId) || null;
  }

  async setActive(id) {
    if (this.workflows.some((w) => w.id === id)) {
      this.activeId = id;
      await chrome.storage.local.set({ [STORAGE_KEY_ACTIVE_ID]: id });
    }
  }

  async addWorkflow(name) {
    const wf = {
      id: `wf-${Date.now()}`,
      name: name.trim(),
      visibility: 'public',
      steps: [{ id: `s-${Date.now()}`, role: 'Step 1', provider: 'claude', prompt: '' }]
    };
    this.workflows.push(wf);
    this.activeId = wf.id;
    await this.#persist();
    return wf;
  }

  async cloneActiveWorkflow(suffix = 'Copy') {
    const src = this.getActiveWorkflow();
    if (!src) return null;
    const cloned = structuredClone(src);
    cloned.id = `wf-${Date.now()}`;
    cloned.name = `${src.name} (${suffix})`;
    cloned.visibility = 'public';
    this.workflows.push(cloned);
    this.activeId = cloned.id;
    await this.#persist();
    return cloned;
  }

  async renameActiveWorkflow(newName) {
    const wf = this.getActiveWorkflow();
    if (!wf || !newName.trim()) return;
    wf.name = newName.trim();
    await this.#persist();
  }

  async deleteActiveWorkflow() {
    if (this.workflows.length <= 1) return false;
    this.workflows = this.workflows.filter((w) => w.id !== this.activeId);
    this.activeId = this.workflows[0]?.id || null;
    await this.#persist();
    return true;
  }

  async saveWorkflow(updatedWorkflow) {
    if (!updatedWorkflow?.id) return null;
    const idx = this.workflows.findIndex((w) => w.id === updatedWorkflow.id);
    if (idx < 0) return null;
    this.workflows[idx] = structuredClone(updatedWorkflow);
    await this.#persist();
    return this.workflows[idx];
  }

  async addStep() {
    const wf = this.getActiveWorkflow();
    if (!wf) return;
    wf.steps.push({
      id: `s-${Date.now()}`,
      role: `Step ${wf.steps.length + 1}`,
      provider: 'claude',
      prompt: ''
    });
    await this.#persist();
  }

  async updateStep(stepId, patch) {
    const step = this.getActiveWorkflow()?.steps.find((s) => s.id === stepId);
    if (!step) return;
    Object.assign(step, patch);
    await this.#persist();
  }

  async moveStep(stepId, direction) {
    const wf = this.getActiveWorkflow();
    if (!wf) return;
    const idx = wf.steps.findIndex((s) => s.id === stepId);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= wf.steps.length) return;
    [wf.steps[idx], wf.steps[target]] = [wf.steps[target], wf.steps[idx]];
    await this.#persist();
  }

  async deleteStep(stepId) {
    const wf = this.getActiveWorkflow();
    if (!wf || wf.steps.length <= 1) return;
    wf.steps = wf.steps.filter((s) => s.id !== stepId);
    await this.#persist();
  }

  exportJSON() {
    const version = chrome?.runtime?.getManifest?.()?.version || '1.2.0';
    return JSON.stringify({ version, workflows: this.workflows }, null, 2);
  }

  async importJSON(rawText) {
    const parsed = JSON.parse(rawText);
    const list = Array.isArray(parsed) ? parsed : parsed?.workflows;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error('Invalid workflow JSON');
    }
    this.workflows = list.map((w, idx) => ({
      id: w.id || `wf-imp-${Date.now()}-${idx}`,
      name: String(w.name || `Imported ${idx + 1}`),
      visibility: 'public',
      steps: Array.isArray(w.steps) && w.steps.length > 0
        ? w.steps
        : [{ id: 's1', role: 'Step 1', provider: 'claude', prompt: '' }]
    }));
    this.activeId = this.workflows[0].id;
    await this.#persist();
  }

  async resetToDefaults() {
    this.workflows = createDefaultWorkflows(this.t);
    this.activeId = this.workflows[0]?.id || null;
    await this.#persist();
  }

  async #persist() {
    await chrome.storage.local.set({
      [STORAGE_KEY_WORKFLOWS]: this.workflows,
      [STORAGE_KEY_ACTIVE_ID]: this.activeId
    });
  }
}
