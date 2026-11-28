import { putRecord, getAllRecords, deleteRecord, deleteRecordsByIds, STORES } from '../storage/idb-store.js';

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.txt', '.md', '.json', '.csv', '.png', '.jpg', '.jpeg', '.webp', '.pdf', '.zip'];
const TEXT_EXTENSIONS = ['.txt', '.md', '.json', '.csv'];
const MAX_TEXT_CHARS_PER_FILE = 12000;

function sanitizeFilename(name) {
  const cleaned = String(name || 'workflow')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'workflow';
}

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

  async deleteFile(fileId) {
    return deleteRecord(STORES.FILES, fileId);
  }

  async clearFiles(workflowId) {
    const files = await this.listFiles(workflowId);
    if (files.length === 0) return;
    await deleteRecordsByIds(STORES.FILES, files.map((f) => f.id));
  }

  isTextFile(fileRecord) {
    const ext = `.${String(fileRecord?.name || '').split('.').pop()?.toLowerCase() || ''}`;
    return TEXT_EXTENSIONS.includes(ext);
  }

  extractTextAttachments(files) {
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const extracted = [];
    for (const f of files || []) {
      if (!this.isTextFile(f) || !f.data) continue;
      try {
        const raw = decoder.decode(f.data);
        const truncated = raw.length > MAX_TEXT_CHARS_PER_FILE
          ? `${raw.slice(0, MAX_TEXT_CHARS_PER_FILE)}\n... [truncated]`
          : raw;
        extracted.push({ name: f.name, text: truncated });
      } catch {
        // ignore decode error
      }
    }
    return extracted;
  }

  async saveResult(workflowId, stepResult) {
    const record = {
      id: stepResult.id || `res-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      workflowId,
      ...stepResult,
      createdAt: stepResult.createdAt || new Date().toISOString()
    };
    await putRecord(STORES.RESULTS, record);
    return record;
  }

  async updateResult(record) {
    if (!record?.id) return null;
    await putRecord(STORES.RESULTS, record);
    return record;
  }

  async listResults(workflowId) {
    return (await getAllRecords(STORES.RESULTS)).filter((r) => r.workflowId === workflowId);
  }

  async listAllResults() {
    return getAllRecords(STORES.RESULTS);
  }

  async deleteResult(resultId) {
    return deleteRecord(STORES.RESULTS, resultId);
  }

  async deleteResultsByIds(ids) {
    if (!ids || ids.length === 0) return;
    return deleteRecordsByIds(STORES.RESULTS, ids);
  }

  async clearResults(workflowId) {
    const results = await this.listResults(workflowId);
    if (results.length === 0) return;
    await deleteRecordsByIds(STORES.RESULTS, results.map((r) => r.id));
  }

  async exportMarkdown(filenameBase, markdownContent) {
    const blob = new Blob([markdownContent], { type: 'text/markdown;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    try {
      await chrome.downloads.download({
        url: blobUrl,
        filename: `${sanitizeFilename(filenameBase)}.md`,
        saveAs: true
      });
    } finally {
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    }
  }

  async exportWorkflowBundle(workflow, results, extraMeta = {}) {
    const bundle = {
      exportedAt: new Date().toISOString(),
      edition: `AI Team Studio V${chrome?.runtime?.getManifest?.()?.version || '1.4.0'}`,
      ...extraMeta,
      workflow,
      results
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const blobUrl = URL.createObjectURL(blob);
    try {
      await chrome.downloads.download({
        url: blobUrl,
        filename: `${sanitizeFilename(workflow?.name)}_bundle.json`,
        saveAs: true
      });
    } finally {
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    }
  }
}
