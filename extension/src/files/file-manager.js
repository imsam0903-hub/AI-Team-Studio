import { putRecord, getAllRecords, STORES } from '../storage/idb-store.js';

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.txt', '.md', '.json', '.csv', '.png', '.jpg', '.jpeg', '.webp', '.pdf', '.zip'];

export class FileManager {
  async addFile(workflowId, file) {
    const ext = `.${file.name.split('.').pop()?.toLowerCase() || ''}`;
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      throw new Error(`Unsupported file type: ${ext}`);
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`File exceeds 25MB limit: ${file.name}`);
    }
    const buffer = await file.arrayBuffer();
    const record = {
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      workflowId,
      name: file.name,
      type: file.type || 'application/octet-stream',
      size: file.size,
      data: buffer,
      createdAt: new Date().toISOString()
    };
    return putRecord(STORES.FILES, record);
  }

  async listFiles(workflowId) {
    return (await getAllRecords(STORES.FILES)).filter((f) => f.workflowId === workflowId);
  }

  async saveResult(workflowId, stepResult) {
    return putRecord(STORES.RESULTS, {
      id: `res-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      workflowId,
      ...stepResult,
      createdAt: new Date().toISOString()
    });
  }

  async listResults(workflowId) {
    return (await getAllRecords(STORES.RESULTS)).filter((r) => r.workflowId === workflowId);
  }

  async exportWorkflowBundle(workflow, results, extraMeta = {}) {
    const bundle = {
      exportedAt: new Date().toISOString(),
      edition: `AI Team Studio V${chrome?.runtime?.getManifest?.()?.version || '1.2.0'}`,
      ...extraMeta,
      workflow,
      results
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    await chrome.downloads.download({
      url: URL.createObjectURL(blob),
      filename: `${workflow.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_bundle.json`,
      saveAs: true
    });
  }
}
