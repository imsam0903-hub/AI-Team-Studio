import { i18n, SYSTEM_LOCALE_MODE } from '../i18n/i18n.js';
import {
  initProviders,
  getConnections,
  getEnabledConnections,
  addConnection,
  toggleConnection,
  deleteConnection,
  restoreDefaultConnections,
  getProvider,
  fetchOllamaModels,
  API_VENDOR_DEFAULTS
} from '../ai/providers.js';
import { WorkflowManager } from '../projects/workflow-manager.js';
import { FileManager } from '../files/file-manager.js';

const STORAGE_KEY_CUSTOM_SETTINGS = 'ats_custom_settings';
const STORAGE_KEY_USER_REQUESTS = 'ats_user_requests';
const STORAGE_KEY_UI_THEME = 'ats_ui_theme';
let currentThemeMode = 'system';
const COMPARE_WORKFLOW_ID = '__compare__';

const fileManager = new FileManager();
let wfManager;
let abortController = null;
let compareAbortController = null;
let draftWorkflow = null;
let isWorkflowDirty = false;
let currentView = 'run';
let currentSettingsSubtab = 'connections';
let userRequestsMap = {};

// Run session state
let currentRunId = null;
let stepRunStatus = {};      // idle | running | waiting | done | error
let stepRunOutputs = {};     // actual AI response or output text
let stepPreparedPrompts = {}; // prepared prompt for manual_assist
let stepResultRecords = {};  // saved IndexedDB record per stepId
let expandedRunStepId = null;

// Compare state
let compareSelectedIds = new Set();
let compareResults = []; // { providerId, displayName, mode, url, status, prompt, response }

// History state
let expandedSessionIds = new Set();

let customSettings = {
  applyInstruction: true,
  instruction: '',
  ollamaModel: 'llama3.2',
  items: []
};

const el = {
  versionBadge: document.getElementById('versionBadge'),
  headerConnBadge: document.getElementById('headerConnBadge'),
  btnThemeToggle: document.getElementById('btnThemeToggle'),
  uiLocaleSelect: document.getElementById('uiLocaleSelect'),
  uiThemeSelect: document.getElementById('uiThemeSelect'),
  workflowSelect: document.getElementById('workflowSelect'),
  userRequestInput: document.getElementById('userRequestInput'),
  chkIncludeTextFiles: document.getElementById('chkIncludeTextFiles'),
  runAttachedFiles: document.getElementById('runAttachedFiles'),
  btnRunAttachFile: document.getElementById('btnRunAttachFile'),
  btnGoEditTab: document.getElementById('btnGoEditTab'),
  runStepsList: document.getElementById('runStepsList'),
  workflowCardsList: document.getElementById('workflowCardsList'),
  editStepsList: document.getElementById('editStepsList'),
  btnSaveWorkflow: document.getElementById('btnSaveWorkflow'),
  stepsSaveStatus: document.getElementById('stepsSaveStatus'),
  backupStatus: document.getElementById('backupStatus'),
  compareCountBadge: document.getElementById('compareCountBadge'),
  compareProviderPicker: document.getElementById('compareProviderPicker'),
  comparePromptInput: document.getElementById('comparePromptInput'),
  btnClearCompare: document.getElementById('btnClearCompare'),
  btnStopCompare: document.getElementById('btnStopCompare'),
  btnRunCompare: document.getElementById('btnRunCompare'),
  compareStatus: document.getElementById('compareStatus'),
  compareResultsCard: document.getElementById('compareResultsCard'),
  compareResultsList: document.getElementById('compareResultsList'),
  btnCopyCompareSummary: document.getElementById('btnCopyCompareSummary'),
  btnSaveCompareHistory: document.getElementById('btnSaveCompareHistory'),
  historySearchInput: document.getElementById('historySearchInput'),
  historyScopeSelect: document.getElementById('historyScopeSelect'),
  historySessionsList: document.getElementById('historySessionsList'),
  filesActiveWfLabel: document.getElementById('filesActiveWfLabel'),
  filesList: document.getElementById('filesList'),
  btnClearResults: document.getElementById('btnClearResults'),
  btnClearFiles: document.getElementById('btnClearFiles'),
  connectionsList: document.getElementById('connectionsList'),
  connNameInput: document.getElementById('connNameInput'),
  connModeSelect: document.getElementById('connModeSelect'),
  connApiKeyFields: document.getElementById('connApiKeyFields'),
  connApiVendorSelect: document.getElementById('connApiVendorSelect'),
  connModelInput: document.getElementById('connModelInput'),
  connApiKeyInput: document.getElementById('connApiKeyInput'),
  connUrlInput: document.getElementById('connUrlInput'),
  connectionsStatus: document.getElementById('connectionsStatus'),
  ollamaModelsDatalist: document.getElementById('ollamaModelsDatalist'),
  btnLoadOllamaModels: document.getElementById('btnLoadOllamaModels'),
  ollamaModelsStatus: document.getElementById('ollamaModelsStatus'),
  appModal: document.getElementById('appModal'),
  modalTitle: document.getElementById('modalTitle'),
  modalInput: document.getElementById('modalInput'),
  modalCancelBtn: document.getElementById('modalCancelBtn'),
  modalConfirmBtn: document.getElementById('modalConfirmBtn'),
  statusBanner: document.getElementById('statusBanner'),
  chkAutoMode: document.getElementById('chkAutoMode'),
  btnRunWorkflow: document.getElementById('btnRunWorkflow'),
  btnStopWorkflow: document.getElementById('btnStopWorkflow'),
  importFileInput: document.getElementById('importFileInput'),
  importPersonalInput: document.getElementById('importPersonalInput'),
  attachFileInput: document.getElementById('attachFileInput'),
  chkApplyCustomInstruction: document.getElementById('chkApplyCustomInstruction'),
  customInstruction: document.getElementById('customInstruction'),
  ollamaModelInput: document.getElementById('ollamaModelInput'),
  customKeyInput: document.getElementById('customKeyInput'),
  customValueInput: document.getElementById('customValueInput'),
  customItemsList: document.getElementById('customItemsList'),
  settingsStatus: document.getElementById('settingsStatus')
};

async function bootstrap() {
  await i18n.init();
  await initTheme();
  await initProviders();
  await loadCustomSettings();
  await loadUserRequests();
  wfManager = new WorkflowManager((k, p) => i18n.t(k, p));
  await wfManager.init();
  await loadPersonalConfigFile();
  initDefaultCompareSelection();
  populateLanguageSelector();
  renderCustomSettings();
  updateVersionBadge();
  updateHeaderConnectionBadge();
  applyTranslations();
  await renderAll();
  bindNavigation();
  bindEvents();
  switchSettingsSubtab('connections');
  switchView('run', true);
  i18n.subscribe(() => {
    populateLanguageSelector();
    applyTranslations();
    renderAll();
    if (currentView === 'settings' && currentSettingsSubtab === 'connections') {
      renderConnections();
    }
  });
}

function getAppVersion() {
  try {
    return chrome.runtime.getManifest()?.version || '1.4.0';
  } catch {
    return '1.4.0';
  }
}

function updateVersionBadge() {
  if (!el.versionBadge) return;
  el.versionBadge.textContent = `V${getAppVersion()}`;
}

function updateHeaderConnectionBadge() {
  if (!el.headerConnBadge) return;
  const enabled = getEnabledConnections();
  if (enabled.length === 0) {
    el.headerConnBadge.hidden = true;
    el.headerConnBadge.removeAttribute('title');
    return;
  }
  el.headerConnBadge.title = enabled.map((c) => c.displayName).join(', ');
  if (enabled.length === 1) {
    el.headerConnBadge.textContent = i18n.t(
      'connConnectedSingle',
      { name: enabled[0].displayName },
      `${enabled[0].displayName} 연결됨`
    );
  } else {
    el.headerConnBadge.textContent = i18n.t(
      'connConnectedMulti',
      { name: enabled[0].displayName, count: enabled.length - 1 },
      `${enabled[0].displayName} +${enabled.length - 1} 연결`
    );
  }
  el.headerConnBadge.hidden = false;
}

function initDefaultCompareSelection() {
  const enabled = getEnabledConnections();
  compareSelectedIds = new Set(enabled.slice(0, 2).map((c) => c.id));
}

async function loadUserRequests() {
  try {
    const data = await chrome.storage.local.get([STORAGE_KEY_USER_REQUESTS]);
    if (data[STORAGE_KEY_USER_REQUESTS] && typeof data[STORAGE_KEY_USER_REQUESTS] === 'object') {
      userRequestsMap = data[STORAGE_KEY_USER_REQUESTS];
    }
  } catch {
    userRequestsMap = {};
  }
}

async function saveCurrentUserRequest() {
  const wf = wfManager?.getActiveWorkflow();
  if (!wf || !el.userRequestInput) return;
  userRequestsMap[wf.id] = el.userRequestInput.value;
  try {
    await chrome.storage.local.set({ [STORAGE_KEY_USER_REQUESTS]: userRequestsMap });
  } catch {
    // ignore storage errors
  }
}

function syncUserRequestInput() {
  const wf = wfManager?.getActiveWorkflow();
  if (!wf || !el.userRequestInput) return;
  el.userRequestInput.value = userRequestsMap[wf.id] || '';
}

async function applyPersonalConfigData(data, overwrite = false) {
  if (!data || typeof data !== 'object') return;

  if (data.customSettings && typeof data.customSettings === 'object') {
    const incoming = data.customSettings;
    if (overwrite) {
      customSettings = {
        applyInstruction: true,
        instruction: '',
        ollamaModel: 'llama3.2',
        items: [],
        ...incoming
      };
    } else {
      if (!customSettings.instruction && incoming.instruction) {
        customSettings.instruction = incoming.instruction;
      }
      if (customSettings.ollamaModel === 'llama3.2' && incoming.ollamaModel) {
        customSettings.ollamaModel = incoming.ollamaModel;
      }
      if ((!customSettings.items || customSettings.items.length === 0) && Array.isArray(incoming.items) && incoming.items.length > 0) {
        customSettings.items = incoming.items;
      }
    }
    await chrome.storage.local.set({ [STORAGE_KEY_CUSTOM_SETTINGS]: customSettings });
  }

  if (Array.isArray(data.connections)) {
    const existing = getConnections();
    for (const conn of data.connections) {
      if (!conn?.displayName || !conn?.url) continue;
      const dup = existing.some((c) => c.id === conn.id || (c.url === conn.url && c.displayName === conn.displayName));
      if (!dup) {
        try {
          await addConnection({
            displayName: conn.displayName,
            mode: conn.mode || 'web_account',
            url: conn.url,
            apiVendor: conn.apiVendor,
            apiKey: conn.apiKey,
            model: conn.model
          });
        } catch {
          // ignore invalid or duplicate connection
        }
      }
    }
  }

  if (Array.isArray(data.workflows) && data.workflows.length > 0) {
    if (overwrite) {
      await wfManager.importJSON(JSON.stringify({ workflows: data.workflows }));
    } else {
      const existingIds = new Set(wfManager.getAll().map((w) => w.id));
      const hasNew = data.workflows.some((w) => w?.id && !existingIds.has(w.id));
      if (hasNew) {
        const merged = [...wfManager.getAll(), ...data.workflows.filter((w) => w?.id && !existingIds.has(w.id))];
        await wfManager.importJSON(JSON.stringify({ workflows: merged }));
      }
    }
  }
}

async function loadPersonalConfigFile() {
  try {
    const url = chrome.runtime.getURL('config/personal.json');
    const res = await fetch(url);
    if (!res.ok) return;
    const data = await res.json();
    await applyPersonalConfigData(data, false);
  } catch {
    // optional
  }
}

function loadDraftFromActive() {
  const active = wfManager.getActiveWorkflow();
  draftWorkflow = active ? structuredClone(active) : null;
  setWorkflowDirty(false);
}

function setWorkflowDirty(dirty, statusMessage = '') {
  isWorkflowDirty = dirty;
  if (el.btnSaveWorkflow) {
    el.btnSaveWorkflow.disabled = !dirty;
  }
  if (el.stepsSaveStatus) {
    if (statusMessage) {
      el.stepsSaveStatus.textContent = statusMessage;
    } else if (dirty) {
      el.stepsSaveStatus.textContent = i18n.t(
        'unsavedChangesNotice',
        {},
        '수정된 내용이 있습니다. 저장 버튼을 눌러 반영해 주세요.'
      );
    } else {
      el.stepsSaveStatus.textContent = '';
    }
  }
}

function confirmDiscardIfDirty() {
  if (!isWorkflowDirty) return true;
  return window.confirm(
    i18n.t(
      'confirmDiscardChanges',
      {},
      '저장하지 않은 워크플로우 수정 사항이 있습니다. 저장하지 않고 이동할까요?'
    )
  );
}

function resetRunSessionState() {
  currentRunId = null;
  stepRunStatus = {};
  stepRunOutputs = {};
  stepPreparedPrompts = {};
  stepResultRecords = {};
  expandedRunStepId = null;
}

async function loadCustomSettings() {
  const data = await chrome.storage.local.get([STORAGE_KEY_CUSTOM_SETTINGS]);
  if (data[STORAGE_KEY_CUSTOM_SETTINGS]) {
    customSettings = {
      applyInstruction: true,
      instruction: '',
      ollamaModel: 'llama3.2',
      items: [],
      ...data[STORAGE_KEY_CUSTOM_SETTINGS]
    };
  }
}

async function saveCustomSettings(message = null) {
  const resolvedMessage = message || i18n.t('settingsSavedMsg', {}, '저장되었습니다.');
  customSettings.applyInstruction = el.chkApplyCustomInstruction.checked;
  customSettings.instruction = el.customInstruction.value.trim();
  customSettings.ollamaModel = el.ollamaModelInput.value.trim() || 'llama3.2';
  await chrome.storage.local.set({ [STORAGE_KEY_CUSTOM_SETTINGS]: customSettings });
  el.settingsStatus.textContent = resolvedMessage;
  setTimeout(() => {
    if (el.settingsStatus.textContent === resolvedMessage) el.settingsStatus.textContent = '';
  }, 2000);
}

function showTemporaryStatus(node, message, ms = 2500) {
  if (!node) return;
  node.textContent = message;
  setTimeout(() => {
    if (node.textContent === message) node.textContent = '';
  }, ms);
}

function renderCustomSettings() {
  el.chkApplyCustomInstruction.checked = Boolean(customSettings.applyInstruction);
  el.customInstruction.value = customSettings.instruction || '';
  el.ollamaModelInput.value = customSettings.ollamaModel || 'llama3.2';
  el.customItemsList.innerHTML = '';

  for (const item of customSettings.items || []) {
    const row = document.createElement('div');
    row.className = 'custom-item-row';

    const text = document.createElement('span');
    text.className = 'custom-item-text';
    text.textContent = `${item.key}: ${item.value}`;

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'danger';
    btnDel.textContent = '✕';
    btnDel.title = i18n.t('btnDelete', {}, '삭제');
    btnDel.addEventListener('click', async () => {
      customSettings.items = customSettings.items.filter((x) => x.id !== item.id);
      renderCustomSettings();
      await saveCustomSettings(i18n.t('customItemDeletedMsg', {}, '항목이 삭제되었습니다.'));
    });

    row.append(text, btnDel);
    el.customItemsList.appendChild(row);
  }
}

function getSystemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getEffectiveTheme(mode = currentThemeMode) {
  if (mode === 'light' || mode === 'dark') return mode;
  return getSystemTheme();
}

function updateThemeUI() {
  if (el.uiThemeSelect) {
    el.uiThemeSelect.value = currentThemeMode;
  }
  if (el.btnThemeToggle) {
    const label = i18n.t('themeToggleTooltip', {}, '테마 전환 (라이트 / 다크)');
    el.btnThemeToggle.title = label;
    el.btnThemeToggle.setAttribute('aria-label', label);
  }
}

async function applyTheme(mode, persist = true) {
  const normalized = mode === 'light' || mode === 'dark' ? mode : 'system';
  currentThemeMode = normalized;
  if (normalized === 'system') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', normalized);
  }
  updateThemeUI();
  if (persist) {
    try {
      await chrome.storage.local.set({ [STORAGE_KEY_UI_THEME]: normalized });
    } catch {
      // ignore storage errors
    }
  }
}

async function initTheme() {
  let saved = 'system';
  try {
    const stored = await chrome.storage.local.get([STORAGE_KEY_UI_THEME]);
    if (stored[STORAGE_KEY_UI_THEME]) {
      saved = stored[STORAGE_KEY_UI_THEME];
    }
  } catch {
    // ignore storage errors
  }
  await applyTheme(saved, false);
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (currentThemeMode === 'system') {
      updateThemeUI();
    }
  });
}

function populateLanguageSelector() {
  const locales = i18n.getAvailableLocales();
  const detectedMeta = i18n.getDetectedLocaleMeta();
  const detectedName = detectedMeta ? detectedMeta.nativeName : i18n.getDetectedLocale();
  el.uiLocaleSelect.innerHTML = '';
  el.uiLocaleSelect.add(
    new Option(
      i18n.t('systemLanguageOption', { lang: detectedName }, `시스템 언어 (${detectedName})`),
      SYSTEM_LOCALE_MODE
    )
  );
  for (const loc of locales) {
    el.uiLocaleSelect.add(new Option(loc.nativeName, loc.code));
  }
  el.uiLocaleSelect.value = i18n.getSelectedMode();
}

function applyTranslations() {
  updateThemeUI();
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    if (!node.dataset.i18nDefault) {
      node.dataset.i18nDefault = node.textContent || '';
    }
    node.textContent = i18n.t(node.dataset.i18n, {}, node.dataset.i18nDefault);
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
    if (!node.dataset.i18nPlaceholderDefault) {
      node.dataset.i18nPlaceholderDefault = node.getAttribute('placeholder') || '';
    }
    node.setAttribute(
      'placeholder',
      i18n.t(node.dataset.i18nPlaceholder, {}, node.dataset.i18nPlaceholderDefault)
    );
  });
}

function switchSettingsSubtab(subtab) {
  currentSettingsSubtab = subtab;
  document.querySelectorAll('.settings-subtab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.subtab === subtab);
  });
  document.querySelectorAll('.settings-pane').forEach((pane) => {
    pane.hidden = pane.dataset.settingsPane !== subtab;
  });
  if (subtab === 'connections') {
    renderConnections();
  }
}

function switchView(key, force = false) {
  if (!force && key !== currentView && !confirmDiscardIfDirty()) {
    return;
  }
  currentView = key;
  document.querySelectorAll('.primary-nav-5 .tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === key);
  });
  document.querySelectorAll('.view-panel').forEach((panel) => {
    const targets = (panel.dataset.panel || '').split(' ').filter(Boolean);
    panel.hidden = !targets.includes(key);
  });

  if (key === 'run') {
    renderWorkflowSelect();
    syncUserRequestInput();
    renderRunSteps();
  } else if (key === 'workflows') {
    loadDraftFromActive();
    renderWorkflowCards();
    renderEditSteps();
  } else if (key === 'compare') {
    renderComparePicker();
    renderCompareResults();
  } else if (key === 'history') {
    renderHistorySessions();
    renderAttachedFiles();
  } else if (key === 'settings') {
    switchSettingsSubtab(currentSettingsSubtab);
  }
}

function bindNavigation() {
  document.querySelectorAll('.primary-nav-5 .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.tab));
  });

  document.querySelectorAll('.settings-subtab').forEach((btn) => {
    btn.addEventListener('click', () => switchSettingsSubtab(btn.dataset.subtab));
  });

  if (el.headerConnBadge) {
    el.headerConnBadge.addEventListener('click', () => {
      currentSettingsSubtab = 'connections';
      switchView('settings');
    });
  }
}

async function renderAll() {
  loadDraftFromActive();
  renderWorkflowSelect();
  renderWorkflowCards();
  syncUserRequestInput();
  renderRunSteps();
  renderEditSteps();
  renderComparePicker();
  updateHeaderConnectionBadge();
  await renderAttachedFiles();
  await renderHistorySessions();
}

function renderWorkflowSelect() {
  const all = wfManager.getAll();
  const active = wfManager.getActiveWorkflow();
  el.workflowSelect.innerHTML = '';
  for (const wf of all) {
    el.workflowSelect.add(new Option(wf.name, wf.id));
  }
  if (active) el.workflowSelect.value = active.id;
}

function renderWorkflowCards() {
  if (!el.workflowCardsList) return;
  const all = wfManager.getAll();
  const active = wfManager.getActiveWorkflow();
  el.workflowCardsList.innerHTML = '';

  for (const wf of all) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `workflow-card-item${active?.id === wf.id ? ' is-active' : ''}`;

    const name = document.createElement('span');
    name.className = 'workflow-card-name';
    name.textContent = wf.name;

    const meta = document.createElement('span');
    meta.className = 'workflow-card-meta';
    meta.textContent = i18n.t('stepCountLabel', { count: wf.steps.length }, `${wf.steps.length}단계`);

    btn.append(name, meta);
    btn.addEventListener('click', async () => {
      if (active?.id === wf.id) return;
      if (!confirmDiscardIfDirty()) return;
      await wfManager.setActive(wf.id);
      resetRunSessionState();
      await renderAll();
    });
    el.workflowCardsList.appendChild(btn);
  }
}

function getProviderLabel(providerId) {
  const provider = getProvider(providerId);
  return provider ? provider.displayName : (providerId || 'AI');
}

function getStatusLabel(status) {
  if (status === 'running') return i18n.t('statusRunning', {}, '진행 중...');
  if (status === 'waiting') return i18n.t('statusWaiting', {}, '응답 대기');
  if (status === 'done') return i18n.t('statusDone', {}, '완료');
  if (status === 'error') return i18n.t('statusError', {}, '오류');
  return i18n.t('statusIdle', {}, '대기');
}

function getOutputModeInstruction(mode) {
  if (mode === 'summary') {
    return '[Output Format: Provide a concise executive summary with key bullet points.]';
  }
  if (mode === 'zip_bundle') {
    return '[Output Format: Provide structured files with clear filenames and complete code blocks suitable for bundling.]';
  }
  return '[Output Format: Respond in clean, well-structured Markdown.]';
}

async function openProviderTab(url) {
  if (!url) return;
  try {
    await chrome.runtime.sendMessage({ type: 'OPEN_AI_TAB', payload: { url } });
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

async function copyText(text, btn) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = i18n.t('copiedMsg', {}, '복사됨');
      setTimeout(() => {
        btn.textContent = prev;
      }, 1500);
    }
  } catch {
    // ignore clipboard errors
  }
}

function openInputModal(title, initialValue = '') {
  return new Promise((resolve) => {
    if (!el.appModal || !el.modalInput) {
      resolve(window.prompt(title, initialValue));
      return;
    }
    el.modalTitle.textContent = title;
    el.modalInput.value = initialValue;
    el.appModal.hidden = false;
    el.modalInput.focus();
    el.modalInput.select();

    const cleanup = (result) => {
      el.appModal.hidden = true;
      el.modalConfirmBtn.removeEventListener('click', onConfirm);
      el.modalCancelBtn.removeEventListener('click', onCancel);
      el.appModal.removeEventListener('click', onBackdrop);
      el.modalInput.removeEventListener('keydown', onKeydown);
      resolve(result);
    };

    const onConfirm = () => {
      const val = el.modalInput.value.trim();
      cleanup(val || null);
    };
    const onCancel = () => cleanup(null);
    const onBackdrop = (e) => {
      if (e.target === el.appModal) cleanup(null);
    };
    const onKeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };

    el.modalConfirmBtn.addEventListener('click', onConfirm);
    el.modalCancelBtn.addEventListener('click', onCancel);
    el.appModal.addEventListener('click', onBackdrop);
    el.modalInput.addEventListener('keydown', onKeydown);
  });
}

function insertAtCursor(textarea, token) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  textarea.value = textarea.value.slice(0, start) + token + textarea.value.slice(end);
  const pos = start + token.length;
  textarea.focus();
  textarea.setSelectionRange(pos, pos);
  textarea.dispatchEvent(new Event('input'));
}

async function loadOllamaModels() {
  if (!el.ollamaModelsStatus) return;
  el.ollamaModelsStatus.textContent = i18n.t('loadingOllamaModels', {}, 'Ollama 모델 목록을 불러오는 중...');
  const ollamaConn = getConnections().find((c) => c.mode === 'local_api');
  const baseUrl = ollamaConn?.url || 'http://localhost:11434';
  try {
    const models = await fetchOllamaModels(baseUrl);
    if (el.ollamaModelsDatalist) {
      el.ollamaModelsDatalist.innerHTML = '';
      for (const m of models) {
        const opt = document.createElement('option');
        opt.value = m;
        el.ollamaModelsDatalist.appendChild(opt);
      }
    }
    if (models.length === 0) {
      showTemporaryStatus(el.ollamaModelsStatus, i18n.t('ollamaModelsEmpty', {}, '설치된 Ollama 모델이 없습니다.'), 3000);
    } else {
      if (el.ollamaModelInput && !el.ollamaModelInput.value.trim()) {
        el.ollamaModelInput.value = models[0];
      }
      showTemporaryStatus(
        el.ollamaModelsStatus,
        i18n.t('ollamaModelsLoaded', { count: models.length }, `${models.length}개 모델을 불러왔습니다. 입력창에서 선택하세요.`),
        3500
      );
    }
  } catch {
    showTemporaryStatus(
      el.ollamaModelsStatus,
      i18n.t('ollamaModelsError', {}, 'Ollama 서버에 연결할 수 없습니다. 로컬에서 Ollama가 실행 중인지 확인하세요.'),
      3500
    );
  }
}

function syncConnectionFormMode() {
  if (!el.connModeSelect) return;
  const isApiKey = el.connModeSelect.value === 'api_key';
  if (el.connApiKeyFields) el.connApiKeyFields.hidden = !isApiKey;
  if (el.connUrlInput) {
    el.connUrlInput.placeholder = isApiKey
      ? i18n.t('connUrlOptionalPlaceholder', {}, '커스텀 엔드포인트 URL (비워두면 공식 기본값 사용)')
      : i18n.t('connUrlPlaceholder', {}, '연결 URL (예: https://www.perplexity.ai/)');
  }
  if (isApiKey && el.connApiVendorSelect && el.connModelInput) {
    const vendor = el.connApiVendorSelect.value || 'openai';
    const defModel = API_VENDOR_DEFAULTS[vendor]?.defaultModel || 'gpt-4o-mini';
    el.connModelInput.placeholder = `${i18n.t('connModelLabel', {}, '모델명')} (예: ${defModel})`;
  }
}

/* ===================== RUN STEPS TIMELINE + HANDOFF ===================== */
function renderRunSteps() {
  if (!el.runStepsList) return;
  const wf = wfManager.getActiveWorkflow();
  el.runStepsList.innerHTML = '';
  if (!wf) return;

  wf.steps.forEach((step, index) => {
    const status = stepRunStatus[step.id] || 'idle';
    const isExpanded = expandedRunStepId === step.id || status === 'running' || status === 'waiting';
    const provider = getProvider(step.provider);

    const card = document.createElement('div');
    card.className = `step-summary-card${status === 'running' || status === 'waiting' ? ' is-running' : ''}${status === 'done' ? ' is-done' : ''}`;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'step-summary-trigger';

    const left = document.createElement('div');
    left.className = 'step-summary-left';

    const numBadge = document.createElement('span');
    numBadge.className = 'step-num-badge';
    numBadge.textContent = status === 'done' ? '✓' : String(index + 1);

    const textWrap = document.createElement('div');
    textWrap.className = 'step-summary-text';

    const title = document.createElement('div');
    title.className = 'step-summary-title';
    title.textContent = step.role || `Step ${index + 1}`;

    const desc = document.createElement('div');
    desc.className = 'step-summary-desc';
    desc.textContent = step.description || step.prompt || '';

    textWrap.append(title, desc);
    left.append(numBadge, textWrap);

    const right = document.createElement('div');
    right.className = 'step-summary-right';

    const providerPill = document.createElement('span');
    providerPill.className = 'step-provider-pill';
    providerPill.textContent = getProviderLabel(step.provider);

    const statusPill = document.createElement('span');
    statusPill.className = `step-status-pill${status !== 'idle' ? ` is-${status === 'waiting' ? 'running' : status}` : ''}`;
    statusPill.textContent = getStatusLabel(status);

    right.append(providerPill, statusPill);
    trigger.append(left, right);

    trigger.addEventListener('click', () => {
      expandedRunStepId = expandedRunStepId === step.id ? null : step.id;
      renderRunSteps();
    });

    card.appendChild(trigger);

    if (isExpanded) {
      const body = document.createElement('div');
      body.className = 'step-summary-body';

      if (status === 'running') {
        body.textContent = i18n.t(
          'stepRunningDetail',
          { provider: getProviderLabel(step.provider) },
          `${getProviderLabel(step.provider)}에서 작업을 실행하고 있습니다...`
        );
      } else if (status === 'waiting' && stepPreparedPrompts[step.id]) {
        const toolbar = document.createElement('div');
        toolbar.className = 'step-handoff-toolbar';

        const btnCopyPrompt = document.createElement('button');
        btnCopyPrompt.type = 'button';
        btnCopyPrompt.className = 'btn-mini primary';
        btnCopyPrompt.textContent = i18n.t('btnCopyPrompt', {}, '프롬프트 복사');
        btnCopyPrompt.addEventListener('click', () => copyText(stepPreparedPrompts[step.id], btnCopyPrompt));

        const btnOpenAi = document.createElement('button');
        btnOpenAi.type = 'button';
        btnOpenAi.className = 'btn-mini';
        btnOpenAi.textContent = i18n.t('btnOpenAiTab', {}, 'AI 탭 열기');
        btnOpenAi.addEventListener('click', () => openProviderTab(provider?.url));

        toolbar.append(btnCopyPrompt, btnOpenAi);

        const promptPreview = document.createElement('div');
        promptPreview.className = 'step-prompt-preview';
        promptPreview.textContent = stepPreparedPrompts[step.id];

        const pasteBox = document.createElement('div');
        pasteBox.className = 'step-paste-box';

        const pasteLabel = document.createElement('label');
        pasteLabel.textContent = i18n.t(
          'pasteReplyLabel',
          {},
          'AI 응답을 여기에 붙여넣으면 다음 단계로 이어서 실행됩니다:'
        );

        const pasteArea = document.createElement('textarea');
        pasteArea.className = 'step-paste-textarea';
        pasteArea.value = stepRunOutputs[step.id] || '';
        pasteArea.placeholder = i18n.t('pasteReplyPlaceholder', {}, '웹 AI에서 받은 답변을 붙여넣으세요...');

        const pasteActions = document.createElement('div');
        pasteActions.className = 'step-paste-actions';

        const hasNextStep = index < wf.steps.length - 1;
        const btnSaveContinue = document.createElement('button');
        btnSaveContinue.type = 'button';
        btnSaveContinue.className = 'btn-mini primary';
        btnSaveContinue.textContent = hasNextStep
          ? i18n.t('btnSaveAndContinue', {}, '응답 저장 & 다음 단계 실행')
          : i18n.t('btnSaveReplyDone', {}, '응답 저장 및 완료');

        btnSaveContinue.addEventListener('click', async () => {
          const reply = pasteArea.value.trim();
          if (!reply) {
            el.statusBanner.textContent = i18n.t('emptyPasteWarning', {}, '먼저 AI 응답을 붙여넣어 주세요.');
            pasteArea.focus();
            return;
          }
          stepRunOutputs[step.id] = reply;
          stepRunStatus[step.id] = 'done';
          if (stepResultRecords[step.id]) {
            stepResultRecords[step.id].content = reply;
            stepResultRecords[step.id].mode = 'assisted_completed';
            await fileManager.updateResult(stepResultRecords[step.id]);
          }
          renderRunSteps();
          await renderHistorySessions();
          if (hasNextStep) {
            await runActiveWorkflow(index + 1, reply);
          } else {
            el.statusBanner.textContent = i18n.t('statusDone', {}, '완료');
          }
        });

        pasteActions.append(btnSaveContinue);
        pasteBox.append(pasteLabel, pasteArea, pasteActions);
        body.append(toolbar, promptPreview, pasteBox);
      } else if (stepRunOutputs[step.id]) {
        const toolbar = document.createElement('div');
        toolbar.className = 'step-handoff-toolbar';
        const btnCopyOut = document.createElement('button');
        btnCopyOut.type = 'button';
        btnCopyOut.className = 'btn-mini';
        btnCopyOut.textContent = i18n.t('btnCopy', {}, '복사');
        btnCopyOut.addEventListener('click', () => copyText(stepRunOutputs[step.id], btnCopyOut));
        toolbar.append(btnCopyOut);

        const outDiv = document.createElement('div');
        outDiv.textContent = stepRunOutputs[step.id];
        body.append(toolbar, outDiv);
      } else {
        body.textContent = step.prompt
          ? `[${i18n.t('roleInstructionLabel', {}, '역할 지침')}]\n${step.prompt}`
          : i18n.t(
              'stepIdleGuide',
              {},
              '상단 입력판에 요청을 작성하고 워크플로우 실행을 누르면 이 단계가 진행됩니다.'
            );
      }

      card.appendChild(body);
    }

    el.runStepsList.appendChild(card);
  });
}

/* ===================== WORKFLOWS STEP EDITOR ===================== */
function renderEditSteps() {
  if (!el.editStepsList) return;
  const wf = draftWorkflow;
  el.editStepsList.innerHTML = '';
  if (!wf) return;

  const enabledConnections = getEnabledConnections();

  wf.steps.forEach((step, index) => {
    const item = document.createElement('div');
    item.className = 'step-item';

    const header = document.createElement('div');
    header.className = 'step-header';

    const roleInput = document.createElement('input');
    roleInput.type = 'text';
    roleInput.value = step.role || '';
    roleInput.placeholder = `Step ${index + 1}`;
    roleInput.addEventListener('input', () => {
      step.role = roleInput.value;
      setWorkflowDirty(true);
    });

    const actions = document.createElement('div');
    actions.className = 'step-actions';

    const btnUp = document.createElement('button');
    btnUp.type = 'button';
    btnUp.textContent = '↑';
    btnUp.disabled = index === 0;
    btnUp.addEventListener('click', () => {
      if (index <= 0) return;
      [wf.steps[index], wf.steps[index - 1]] = [wf.steps[index - 1], wf.steps[index]];
      setWorkflowDirty(true);
      renderEditSteps();
    });

    const btnDown = document.createElement('button');
    btnDown.type = 'button';
    btnDown.textContent = '↓';
    btnDown.disabled = index === wf.steps.length - 1;
    btnDown.addEventListener('click', () => {
      if (index >= wf.steps.length - 1) return;
      [wf.steps[index], wf.steps[index + 1]] = [wf.steps[index + 1], wf.steps[index]];
      setWorkflowDirty(true);
      renderEditSteps();
    });

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'danger';
    btnDel.textContent = '✕';
    btnDel.disabled = wf.steps.length <= 1;
    btnDel.addEventListener('click', () => {
      if (wf.steps.length <= 1) return;
      wf.steps = wf.steps.filter((s) => s.id !== step.id);
      setWorkflowDirty(true);
      renderEditSteps();
    });

    actions.append(btnUp, btnDown, btnDel);
    header.append(roleInput, actions);

    const row2 = document.createElement('div');
    row2.className = 'step-row-2col';

    const providerSelect = document.createElement('select');
    for (const conn of enabledConnections) {
      providerSelect.add(new Option(conn.displayName, conn.id));
    }
    const currentId = step.provider || enabledConnections[0]?.id || 'claude';
    if (!enabledConnections.some((c) => c.id === currentId)) {
      const existing = getProvider(currentId);
      const label = existing
        ? `${existing.displayName} (${i18n.t('connStatusOff', {}, '꺼짐')})`
        : `${currentId} (${i18n.t('connDeleted', {}, '삭제됨')})`;
      providerSelect.add(new Option(label, currentId));
    }
    providerSelect.value = currentId;
    providerSelect.addEventListener('change', () => {
      step.provider = providerSelect.value;
      setWorkflowDirty(true);
    });

    const outputSelect = document.createElement('select');
    outputSelect.add(new Option(i18n.t('outMarkdown'), 'markdown'));
    outputSelect.add(new Option(i18n.t('outJsonZip'), 'zip_bundle'));
    outputSelect.add(new Option(i18n.t('outSummary'), 'summary'));
    outputSelect.value = step.outputMode || 'markdown';
    outputSelect.addEventListener('change', () => {
      step.outputMode = outputSelect.value;
      setWorkflowDirty(true);
    });

    row2.append(providerSelect, outputSelect);

    const modelInput = document.createElement('input');
    modelInput.type = 'text';
    modelInput.setAttribute('list', 'ollamaModelsDatalist');
    modelInput.value = step.model || '';
    modelInput.placeholder = i18n.t('stepModelPlaceholder', {}, '단계별 모델 지정 (선택 · 비워두면 기본 모델 사용)');
    modelInput.addEventListener('input', () => {
      step.model = modelInput.value;
      setWorkflowDirty(true);
    });

    const descInput = document.createElement('input');
    descInput.type = 'text';
    descInput.value = step.description || '';
    descInput.placeholder = i18n.t('stepDescPlaceholder');
    descInput.addEventListener('input', () => {
      step.description = descInput.value;
      setWorkflowDirty(true);
    });

    const promptArea = document.createElement('textarea');
    promptArea.value = step.prompt || '';
    promptArea.placeholder = i18n.t('promptPlaceholder');
    promptArea.addEventListener('input', () => {
      step.prompt = promptArea.value;
      setWorkflowDirty(true);
    });

    const varBar = document.createElement('div');
    varBar.className = 'step-var-bar';
    for (const token of ['{{request}}', '{{prev}}', '{{files}}']) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'step-var-chip';
      chip.textContent = `+ ${token}`;
      chip.addEventListener('click', () => insertAtCursor(promptArea, token));
      varBar.appendChild(chip);
    }

    item.append(header, row2, modelInput, descInput, varBar, promptArea);
    el.editStepsList.appendChild(item);
  });
}

/* ===================== AI COMPARE TAB ===================== */
function renderComparePicker() {
  if (!el.compareProviderPicker) return;
  const enabled = getEnabledConnections();
  const validIds = new Set(enabled.map((c) => c.id));
  for (const id of [...compareSelectedIds]) {
    if (!validIds.has(id)) compareSelectedIds.delete(id);
  }
  if (compareSelectedIds.size === 0 && enabled.length > 0) {
    enabled.slice(0, 2).forEach((c) => compareSelectedIds.add(c.id));
  }

  el.compareProviderPicker.innerHTML = '';
  if (enabled.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = i18n.t('connEmpty', {}, '등록된 AI 연결이 없습니다. 설정에서 추가해 주세요.');
    el.compareProviderPicker.appendChild(empty);
  } else {
    for (const conn of enabled) {
      const checked = compareSelectedIds.has(conn.id);
      const label = document.createElement('label');
      label.className = `compare-chip${checked ? ' is-selected' : ''}`;

      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = checked;
      chk.addEventListener('change', () => {
        if (chk.checked) compareSelectedIds.add(conn.id);
        else compareSelectedIds.delete(conn.id);
        renderComparePicker();
      });

      const span = document.createElement('span');
      span.textContent = conn.displayName;

      label.append(chk, span);
      el.compareProviderPicker.appendChild(label);
    }
  }

  if (el.compareCountBadge) {
    el.compareCountBadge.textContent = i18n.t('compareSelectedCount', { count: compareSelectedIds.size }, `${compareSelectedIds.size}개 선택`);
  }
}

function renderCompareResults() {
  if (!el.compareResultsList || !el.compareResultsCard) return;
  if (compareResults.length === 0) {
    el.compareResultsCard.hidden = true;
    return;
  }
  el.compareResultsCard.hidden = currentView !== 'compare';
  el.compareResultsList.innerHTML = '';

  for (const item of compareResults) {
    const card = document.createElement('div');
    card.className = 'compare-result-card';

    const header = document.createElement('div');
    header.className = 'compare-card-header';

    const title = document.createElement('div');
    title.className = 'compare-card-title';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = item.displayName;
    const statusPill = document.createElement('span');
    statusPill.className = `step-status-pill${item.status !== 'idle' ? ` is-${item.status === 'waiting' ? 'running' : item.status}` : ''}`;
    statusPill.textContent = getStatusLabel(item.status);
    title.append(nameSpan, statusPill);

    const actions = document.createElement('div');
    actions.className = 'result-actions';

    if (item.mode === 'web_account') {
      const btnCopyP = document.createElement('button');
      btnCopyP.type = 'button';
      btnCopyP.className = 'btn-mini';
      btnCopyP.textContent = i18n.t('btnCopyPrompt', {}, '프롬프트 복사');
      btnCopyP.addEventListener('click', () => copyText(item.prompt, btnCopyP));

      const btnOpen = document.createElement('button');
      btnOpen.type = 'button';
      btnOpen.className = 'btn-mini';
      btnOpen.textContent = i18n.t('btnOpenAiTab', {}, 'AI 탭 열기');
      btnOpen.addEventListener('click', () => openProviderTab(item.url));
      actions.append(btnCopyP, btnOpen);
    } else if (item.response) {
      const btnCopyR = document.createElement('button');
      btnCopyR.type = 'button';
      btnCopyR.className = 'btn-mini';
      btnCopyR.textContent = i18n.t('btnCopy', {}, '복사');
      btnCopyR.addEventListener('click', () => copyText(item.response, btnCopyR));
      actions.append(btnCopyR);
    }

    header.append(title, actions);

    const area = document.createElement('textarea');
    area.className = 'compare-response-area';
    area.value = item.response || '';
    area.placeholder = item.mode === 'web_account'
      ? i18n.t('compareWebPlaceholder', {}, '프롬프트를 복사해 AI 탭에 붙여넣고, 받은 답변을 여기에 입력해 비교하세요.')
      : i18n.t('statusRunning', {}, '진행 중...');
    area.addEventListener('input', () => {
      item.response = area.value;
      if (area.value.trim() && item.status === 'waiting') {
        item.status = 'done';
        statusPill.className = 'step-status-pill is-done';
        statusPill.textContent = getStatusLabel('done');
      }
    });

    card.append(header, area);
    el.compareResultsList.appendChild(card);
  }
}

async function runCompare() {
  const promptText = el.comparePromptInput?.value.trim() || '';
  if (!promptText) {
    el.compareStatus.textContent = i18n.t('compareEmptyPrompt', {}, '비교할 질문이나 프롬프트를 먼저 입력하세요.');
    el.comparePromptInput?.focus();
    return;
  }
  const selectedIds = [...compareSelectedIds];
  if (selectedIds.length < 2) {
    el.compareStatus.textContent = i18n.t('compareMinTwo', {}, '비교할 AI를 2개 이상 선택해 주세요.');
    return;
  }

  compareAbortController = new AbortController();
  el.btnRunCompare.disabled = true;
  el.btnStopCompare.disabled = false;

  const aiLanguageName = i18n.getAILanguageName();
  const fullPrompt = `${buildCustomPrefix()}${promptText}`;
  const formattedWebPrompt = `[Respond in ${aiLanguageName}]\n${fullPrompt}`;

  compareResults = selectedIds.map((id) => {
    const provider = getProvider(id);
    return {
      providerId: id,
      displayName: provider?.displayName || id,
      mode: provider?.mode || 'web_account',
      url: provider?.url || '',
      status: (provider?.mode === 'local_api' || provider?.mode === 'api_key') ? 'running' : 'waiting',
      prompt: formattedWebPrompt,
      response: ''
    };
  });

  renderCompareResults();
  el.compareStatus.textContent = i18n.t('compareRunningStatus', {}, '선택한 AI로 비교를 실행 중입니다...');

  try {
    const autoItems = compareResults.filter((r) => r.mode === 'local_api' || r.mode === 'api_key');
    await Promise.allSettled(
      autoItems.map(async (item) => {
        const provider = getProvider(item.providerId);
        try {
          const res = await provider.sendPrompt({
            prompt: fullPrompt,
            aiLanguageName,
            autoMode: true,
            model: provider.mode === 'local_api' ? (customSettings.ollamaModel || 'llama3.2') : provider.model,
            signal: compareAbortController.signal
          });
          item.response = res.content || '';
          item.status = 'done';
        } catch (err) {
          item.response = err?.name === 'AbortError'
            ? i18n.t('statusStopped', {}, '중지됨')
            : `${i18n.t('statusError', {}, '오류')}: ${err.message}`;
          item.status = 'error';
        }
        renderCompareResults();
      })
    );

    const hasWeb = compareResults.some((r) => r.mode === 'web_account');
    el.compareStatus.textContent = hasWeb
      ? i18n.t('compareWebReadyStatus', {}, '웹 AI는 각 카드의 프롬프트 복사/AI 탭 열기로 답변을 받아 붙여넣어 비교하세요.')
      : i18n.t('statusDone', {}, '완료');
  } finally {
    el.btnRunCompare.disabled = false;
    el.btnStopCompare.disabled = true;
    compareAbortController = null;
    renderCompareResults();
  }
}

/* ===================== HISTORY SESSIONS & FILES ===================== */
function groupResultsIntoSessions(results) {
  const map = new Map();
  for (const r of results) {
    const fallbackKey = `${r.workflowId || 'wf'}-${(r.createdAt || '').slice(0, 16)}`;
    const sessionKey = r.runId || fallbackKey;
    if (!map.has(sessionKey)) {
      map.set(sessionKey, {
        id: sessionKey,
        workflowId: r.workflowId,
        workflowName: r.workflowName || (r.workflowId === COMPARE_WORKFLOW_ID
          ? i18n.t('subCompare', {}, 'AI 비교')
          : (wfManager.getAll().find((w) => w.id === r.workflowId)?.name || r.workflowId || 'Workflow')),
        userRequest: r.userRequest || '',
        createdAt: r.createdAt || '',
        items: []
      });
    }
    const session = map.get(sessionKey);
    session.items.push(r);
    if (!session.userRequest && r.userRequest) session.userRequest = r.userRequest;
    if ((r.createdAt || '') > session.createdAt) session.createdAt = r.createdAt || '';
  }
  return [...map.values()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

function buildSessionMarkdown(session) {
  const lines = [
    `# ${session.workflowName}`,
    session.createdAt ? `- Date: ${new Date(session.createdAt).toLocaleString()}` : '',
    session.userRequest ? `\n## Request\n${session.userRequest}` : ''
  ].filter(Boolean);

  for (const item of session.items) {
    lines.push(`\n## ${item.role || 'Step'} (${getProviderLabel(item.provider)})`);
    lines.push(item.content || item.preparedPrompt || item.reason || '');
  }
  return lines.join('\n');
}

async function renderHistorySessions() {
  if (!el.historySessionsList) return;
  const activeWf = wfManager.getActiveWorkflow();
  const scope = el.historyScopeSelect?.value || 'all';
  const query = (el.historySearchInput?.value || '').trim().toLowerCase();

  const allResults = scope === 'active' && activeWf
    ? await fileManager.listResults(activeWf.id)
    : await fileManager.listAllResults();

  if (el.btnClearResults) {
    el.btnClearResults.hidden = allResults.length === 0;
  }

  let sessions = groupResultsIntoSessions(allResults);
  if (query) {
    sessions = sessions.filter((s) => {
      const hay = [
        s.workflowName,
        s.userRequest,
        ...s.items.map((i) => `${i.role || ''} ${i.provider || ''} ${i.content || ''} ${i.preparedPrompt || ''}`)
      ].join(' ').toLowerCase();
      return hay.includes(query);
    });
  }

  el.historySessionsList.innerHTML = '';
  if (sessions.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = query
      ? i18n.t('emptyHistorySearch', {}, '검색 조건에 맞는 작업 기록이 없습니다.')
      : i18n.t('emptyResults', {}, '저장된 작업 기록이 없습니다. 워크플로우를 실행하면 여기에 세션별로 기록됩니다.');
    el.historySessionsList.appendChild(empty);
    return;
  }

  for (const session of sessions) {
    const isOpen = expandedSessionIds.has(session.id);
    const card = document.createElement('div');
    card.className = 'history-session-card';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'history-session-trigger';

    const info = document.createElement('div');
    info.className = 'history-session-info';

    const title = document.createElement('div');
    title.className = 'history-session-title';
    title.textContent = session.workflowName;

    const preview = document.createElement('div');
    preview.className = 'history-session-preview';
    preview.textContent = session.userRequest || session.items[0]?.role || '-';

    info.append(title, preview);

    const meta = document.createElement('div');
    meta.className = 'history-session-meta';
    const timeStr = session.createdAt
      ? new Date(session.createdAt).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : '';
    const timeEl = document.createElement('span');
    timeEl.textContent = timeStr;
    const countEl = document.createElement('span');
    countEl.textContent = `${i18n.t('stepCountLabel', { count: session.items.length }, `${session.items.length}단계`)} ${isOpen ? '▲' : '▼'}`;
    meta.append(timeEl, countEl);

    trigger.append(info, meta);
    trigger.addEventListener('click', () => {
      if (expandedSessionIds.has(session.id)) expandedSessionIds.delete(session.id);
      else expandedSessionIds.add(session.id);
      renderHistorySessions();
    });

    card.appendChild(trigger);

    if (isOpen) {
      const body = document.createElement('div');
      body.className = 'history-session-body';

      for (const r of session.items) {
        const div = document.createElement('div');
        div.className = 'result-item';

        const rHeader = document.createElement('div');
        rHeader.className = 'result-header';

        const rMeta = document.createElement('div');
        rMeta.className = 'result-meta';
        rMeta.textContent = `${r.role || 'Step'} · ${getProviderLabel(r.provider)}`;

        const bodyText = r.content || r.preparedPrompt || r.reason || '';

        const actions = document.createElement('div');
        actions.className = 'result-actions';

        const btnCopy = document.createElement('button');
        btnCopy.type = 'button';
        btnCopy.className = 'btn-mini';
        btnCopy.textContent = i18n.t('btnCopy', {}, '복사');
        btnCopy.addEventListener('click', () => copyText(bodyText, btnCopy));

        const btnDel = document.createElement('button');
        btnDel.type = 'button';
        btnDel.className = 'file-remove-btn';
        btnDel.textContent = '×';
        btnDel.title = i18n.t('btnDelete', {}, '삭제');
        btnDel.addEventListener('click', async () => {
          await fileManager.deleteResult(r.id);
          await renderHistorySessions();
        });

        actions.append(btnCopy, btnDel);
        rHeader.append(rMeta, actions);

        const rBody = document.createElement('div');
        rBody.className = 'result-body';
        rBody.textContent = bodyText;

        div.append(rHeader, rBody);
        body.appendChild(div);
      }

      const footer = document.createElement('div');
      footer.className = 'history-session-footer';

      const btnMd = document.createElement('button');
      btnMd.type = 'button';
      btnMd.className = 'btn-mini';
      btnMd.textContent = i18n.t('btnExportMd', {}, 'Markdown 저장');
      btnMd.addEventListener('click', () => {
        fileManager.exportMarkdown(session.workflowName, buildSessionMarkdown(session));
      });

      const btnDelSession = document.createElement('button');
      btnDelSession.type = 'button';
      btnDelSession.className = 'btn-mini danger';
      btnDelSession.textContent = i18n.t('btnDeleteSession', {}, '세션 삭제');
      btnDelSession.addEventListener('click', async () => {
        if (!window.confirm(i18n.t('confirmDeleteSession', {}, '이 실행 기록 세션을 삭제할까요?'))) return;
        await fileManager.deleteResultsByIds(session.items.map((i) => i.id));
        expandedSessionIds.delete(session.id);
        await renderHistorySessions();
      });

      footer.append(btnMd, btnDelSession);
      body.appendChild(footer);
      card.appendChild(body);
    }

    el.historySessionsList.appendChild(card);
  }
}

async function renderAttachedFiles() {
  const wf = wfManager.getActiveWorkflow();
  if (el.filesList) el.filesList.innerHTML = '';
  if (el.runAttachedFiles) el.runAttachedFiles.innerHTML = '';
  if (el.btnClearFiles) el.btnClearFiles.hidden = true;
  if (!wf) return;

  if (el.filesActiveWfLabel) {
    el.filesActiveWfLabel.textContent = i18n.t(
      'filesForWorkflowLabel',
      { name: wf.name },
      `현재 선택된 워크플로우: ${wf.name}`
    );
  }

  const files = await fileManager.listFiles(wf.id);
  if (el.btnClearFiles) el.btnClearFiles.hidden = files.length === 0;

  if (files.length === 0) {
    if (el.filesList) {
      const emptyFiles = document.createElement('p');
      emptyFiles.className = 'empty-state';
      emptyFiles.textContent = i18n.t('emptyFiles', {}, '첨부된 프로젝트 파일이 없습니다.');
      el.filesList.appendChild(emptyFiles);
    }
    return;
  }

  const removeTitle = i18n.t('removeAttachedFile', {}, '첨부 파일 삭제');
  for (const f of files) {
    const sizeKb = Math.max(1, Math.round(f.size / 1024));

    if (el.filesList) {
      const div = document.createElement('div');
      div.className = 'file-item';
      const fileLabel = document.createElement('span');
      fileLabel.className = 'file-item-name';
      fileLabel.textContent = `${f.name} (${sizeKb} KB)`;
      const fileDelBtn = document.createElement('button');
      fileDelBtn.type = 'button';
      fileDelBtn.className = 'file-remove-btn';
      fileDelBtn.textContent = '×';
      fileDelBtn.title = removeTitle;
      fileDelBtn.setAttribute('aria-label', `${f.name} ${removeTitle}`);
      fileDelBtn.addEventListener('click', async () => {
        await fileManager.deleteFile(f.id);
        if (el.attachFileInput) el.attachFileInput.value = '';
        await renderAttachedFiles();
      });
      div.append(fileLabel, fileDelBtn);
      el.filesList.appendChild(div);
    }

    if (el.runAttachedFiles) {
      const chip = document.createElement('span');
      chip.className = 'attached-chip';
      const chipLabel = document.createElement('span');
      chipLabel.textContent = `${f.name} (${sizeKb} KB)`;
      const chipDelBtn = document.createElement('button');
      chipDelBtn.type = 'button';
      chipDelBtn.className = 'attached-chip-remove';
      chipDelBtn.textContent = '×';
      chipDelBtn.title = removeTitle;
      chipDelBtn.setAttribute('aria-label', `${f.name} ${removeTitle}`);
      chipDelBtn.addEventListener('click', async () => {
        await fileManager.deleteFile(f.id);
        if (el.attachFileInput) el.attachFileInput.value = '';
        await renderAttachedFiles();
      });
      chip.append(chipLabel, chipDelBtn);
      el.runAttachedFiles.appendChild(chip);
    }
  }
}

/* ===================== CONNECTIONS ===================== */
async function renderConnections() {
  el.connectionsList.innerHTML = '';
  const list = getConnections();

  if (list.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = i18n.t('connEmpty', {}, '등록된 AI 연결이 없습니다. 위에서 추가하거나 기본 복원을 눌러주세요.');
    el.connectionsList.appendChild(empty);
    return;
  }

  for (const conn of list) {
    const provider = getProvider(conn.id);
    const ok = conn.enabled && provider ? await provider.healthCheck() : false;

    const row = document.createElement('div');
    row.className = `connection-item${conn.enabled ? '' : ' is-disabled'}`;

    const info = document.createElement('div');
    info.className = 'connection-info';

    const titleRow = document.createElement('div');
    titleRow.className = 'connection-title-row';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'connection-name';
    nameSpan.textContent = conn.displayName;

    const badge = document.createElement('span');
    badge.className = 'connection-badge';
    badge.textContent = conn.mode === 'local_api'
      ? i18n.t('connBadgeLocal', {}, '로컬 API')
      : (conn.mode === 'api_key'
        ? i18n.t('connBadgeApiKey', {}, 'API 키')
        : i18n.t('connBadgeWeb', {}, '웹'));

    titleRow.append(nameSpan, badge);

    const meta = document.createElement('div');
    const statusText = !conn.enabled
      ? i18n.t('connStatusOff', {}, '꺼짐')
      : (ok ? i18n.t('connStatusOk', {}, '연결 가능') : i18n.t('connStatusCheck', {}, '확인 필요'));
    meta.className = `connection-meta${conn.enabled ? (ok ? ' is-ok' : ' is-warn') : ''}`;
    meta.textContent = conn.mode === 'api_key'
      ? `${statusText} · ${(conn.apiVendor || 'api').toUpperCase()} (${conn.model || 'default'})`
      : `${statusText} · ${conn.url}`;

    info.append(titleRow, meta);

    const actions = document.createElement('div');
    actions.className = 'connection-actions';

    const switchLabel = document.createElement('label');
    switchLabel.className = 'switch';
    switchLabel.title = conn.enabled ? i18n.t('connToggleOff', {}, '끄기') : i18n.t('connToggleOn', {}, '켜기');

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = Boolean(conn.enabled);
    chk.setAttribute('aria-label', `${conn.displayName} toggle`);
    chk.addEventListener('change', async () => {
      await toggleConnection(conn.id, chk.checked);
      await renderConnections();
      updateHeaderConnectionBadge();
      renderEditSteps();
      renderComparePicker();
      showTemporaryStatus(
        el.connectionsStatus,
        i18n.t(
          chk.checked ? 'connEnabledMsg' : 'connDisabledMsg',
          { name: conn.displayName },
          `${conn.displayName} ${chk.checked ? '켜짐' : '꺼짐'}`
        )
      );
    });

    const slider = document.createElement('span');
    slider.className = 'slider';
    switchLabel.append(chk, slider);

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'danger';
    btnDel.textContent = '✕';
    btnDel.title = i18n.t('btnDelete', {}, '삭제');
    btnDel.addEventListener('click', async () => {
      const okDel = window.confirm(
        i18n.t('confirmDeleteConnection', { name: conn.displayName }, `'${conn.displayName}' 연결을 삭제할까요?`)
      );
      if (!okDel) return;
      await deleteConnection(conn.id);
      await renderConnections();
      updateHeaderConnectionBadge();
      renderEditSteps();
      renderComparePicker();
      showTemporaryStatus(
        el.connectionsStatus,
        i18n.t('connDeletedMsg', { name: conn.displayName }, `${conn.displayName} 연결이 삭제되었습니다.`)
      );
    });

    actions.append(switchLabel, btnDel);
    row.append(info, actions);
    el.connectionsList.appendChild(row);
  }
}

async function handleAddConnection() {
  try {
    const created = await addConnection({
      displayName: el.connNameInput.value,
      mode: el.connModeSelect.value,
      url: el.connUrlInput.value,
      apiVendor: el.connApiVendorSelect?.value,
      apiKey: el.connApiKeyInput?.value,
      model: el.connModelInput?.value
    });
    el.connNameInput.value = '';
    el.connUrlInput.value = '';
    if (el.connApiKeyInput) el.connApiKeyInput.value = '';
    if (el.connModelInput) el.connModelInput.value = '';
    await renderConnections();
    updateHeaderConnectionBadge();
    renderEditSteps();
    renderComparePicker();
    showTemporaryStatus(
      el.connectionsStatus,
      i18n.t('connAddedMsg', { name: created.displayName }, `${created.displayName} 연결이 추가되었습니다.`)
    );
  } catch (err) {
    showTemporaryStatus(el.connectionsStatus, err?.message || i18n.t('connAddFailedMsg', {}, '연결 추가에 실패했습니다.'));
  }
}

/* ===================== EVENTS ===================== */
function bindEvents() {
  el.uiLocaleSelect.addEventListener('change', async () => {
    await i18n.setLocale(el.uiLocaleSelect.value);
  });

  if (el.uiThemeSelect) {
    el.uiThemeSelect.addEventListener('change', async () => {
      await applyTheme(el.uiThemeSelect.value, true);
    });
  }

  if (el.btnThemeToggle) {
    el.btnThemeToggle.addEventListener('click', async () => {
      const next = getEffectiveTheme() === 'dark' ? 'light' : 'dark';
      await applyTheme(next, true);
    });
  }

  if (el.userRequestInput) {
    el.userRequestInput.addEventListener('input', () => {
      saveCurrentUserRequest();
    });
  }

  if (el.btnGoEditTab) {
    el.btnGoEditTab.addEventListener('click', () => switchView('workflows'));
  }

  if (el.btnRunAttachFile) {
    el.btnRunAttachFile.addEventListener('click', () => el.attachFileInput.click());
  }

  if (el.historySearchInput) {
    el.historySearchInput.addEventListener('input', () => renderHistorySessions());
  }
  if (el.historyScopeSelect) {
    el.historyScopeSelect.addEventListener('change', () => renderHistorySessions());
  }

  if (el.btnClearResults) {
    el.btnClearResults.addEventListener('click', async () => {
      const scope = el.historyScopeSelect?.value || 'all';
      const wf = wfManager.getActiveWorkflow();
      if (!window.confirm(i18n.t('confirmClearResults', {}, '저장된 작업 기록을 모두 삭제할까요?'))) {
        return;
      }
      if (scope === 'active' && wf) {
        await fileManager.clearResults(wf.id);
      } else {
        const all = await fileManager.listAllResults();
        await fileManager.deleteResultsByIds(all.map((r) => r.id));
      }
      expandedSessionIds.clear();
      await renderHistorySessions();
    });
  }

  if (el.btnClearFiles) {
    el.btnClearFiles.addEventListener('click', async () => {
      const wf = wfManager.getActiveWorkflow();
      if (!wf) return;
      if (!window.confirm(i18n.t('confirmClearFiles', {}, '현재 워크플로우의 첨부 파일을 모두 삭제할까요?'))) {
        return;
      }
      await fileManager.clearFiles(wf.id);
      if (el.attachFileInput) el.attachFileInput.value = '';
      await renderAttachedFiles();
    });
  }

  // Compare events
  if (el.btnRunCompare) {
    el.btnRunCompare.addEventListener('click', runCompare);
  }
  if (el.btnStopCompare) {
    el.btnStopCompare.addEventListener('click', () => {
      if (compareAbortController) compareAbortController.abort();
    });
  }
  if (el.btnClearCompare) {
    el.btnClearCompare.addEventListener('click', () => {
      el.comparePromptInput.value = '';
      compareResults = [];
      el.compareStatus.textContent = '';
      renderCompareResults();
    });
  }
  if (el.btnCopyCompareSummary) {
    el.btnCopyCompareSummary.addEventListener('click', () => {
      const prompt = el.comparePromptInput.value.trim();
      const md = [
        `# ${i18n.t('compareTitle', {}, 'AI 답변 비교')}`,
        prompt ? `\n## Prompt\n${prompt}` : '',
        ...compareResults.map((r) => `\n## ${r.displayName}\n${r.response || '(No response)'}`)
      ].filter(Boolean).join('\n');
      copyText(md, el.btnCopyCompareSummary);
    });
  }
  if (el.btnSaveCompareHistory) {
    el.btnSaveCompareHistory.addEventListener('click', async () => {
      if (compareResults.length === 0) return;
      const runId = `cmp-${Date.now()}`;
      const prompt = el.comparePromptInput.value.trim();
      for (const r of compareResults) {
        await fileManager.saveResult(COMPARE_WORKFLOW_ID, {
          runId,
          workflowName: i18n.t('compareTitle', {}, 'AI 답변 비교'),
          userRequest: prompt,
          role: r.displayName,
          provider: r.providerId,
          mode: r.mode,
          content: r.response || r.prompt
        });
      }
      await renderHistorySessions();
      showTemporaryStatus(el.compareStatus, i18n.t('compareSavedHistoryMsg', {}, '비교 결과가 작업 기록에 저장되었습니다.'));
    });
  }

  // Settings events
  document.getElementById('btnSaveCustomSettings').addEventListener('click', () => saveCustomSettings());
  document.getElementById('btnAddCustomItem').addEventListener('click', async () => {
    const key = el.customKeyInput.value.trim();
    const value = el.customValueInput.value.trim();
    if (!key || !value) return;
    customSettings.items.push({ id: `cs-${Date.now()}`, key, value });
    el.customKeyInput.value = '';
    el.customValueInput.value = '';
    renderCustomSettings();
    await saveCustomSettings(i18n.t('customItemAddedMsg', {}, '커스텀 항목이 추가되었습니다.'));
  });

  // Workflow selection & CRUD
  el.workflowSelect.addEventListener('change', async () => {
    const prevId = wfManager.getActiveWorkflow()?.id;
    if (!confirmDiscardIfDirty()) {
      if (prevId) el.workflowSelect.value = prevId;
      return;
    }
    await wfManager.setActive(el.workflowSelect.value);
    resetRunSessionState();
    await renderAll();
  });

  document.getElementById('btnAddWorkflow').addEventListener('click', async () => {
    if (!confirmDiscardIfDirty()) return;
    const name = await openInputModal(i18n.t('enterWorkflowName'));
    if (!name) return;
    await wfManager.addWorkflow(name);
    resetRunSessionState();
    await renderAll();
  });

  document.getElementById('btnCloneWorkflow').addEventListener('click', async () => {
    if (!confirmDiscardIfDirty()) return;
    await wfManager.cloneActiveWorkflow();
    resetRunSessionState();
    await renderAll();
  });

  document.getElementById('btnRenameWorkflow').addEventListener('click', async () => {
    const cur = wfManager.getActiveWorkflow();
    if (!cur) return;
    const name = await openInputModal(i18n.t('enterWorkflowName'), cur.name);
    if (!name) return;
    await wfManager.renameActiveWorkflow(name);
    await renderAll();
  });

  document.getElementById('btnDeleteWorkflow').addEventListener('click', async () => {
    const cur = wfManager.getActiveWorkflow();
    if (!cur) return;
    if (wfManager.getAll().length <= 1) {
      showTemporaryStatus(el.stepsSaveStatus, i18n.t('cannotDeleteLastWorkflow', {}, '최소 1개의 워크플로우는 유지해야 합니다.'));
      return;
    }
    const okDel = window.confirm(
      i18n.t('confirmDeleteWorkflow', { name: cur.name }, `'${cur.name}' 워크플로우를 삭제할까요?`)
    );
    if (!okDel) return;
    await wfManager.deleteActiveWorkflow();
    resetRunSessionState();
    await renderAll();
  });

  document.getElementById('btnAddStep').addEventListener('click', () => {
    if (!draftWorkflow) return;
    const enabled = getEnabledConnections();
    draftWorkflow.steps.push({
      id: `s-${Date.now()}`,
      role: `Step ${draftWorkflow.steps.length + 1}`,
      provider: enabled[0]?.id || 'claude',
      outputMode: 'markdown',
      description: '',
      prompt: ''
    });
    setWorkflowDirty(true);
    renderEditSteps();
  });

  el.btnSaveWorkflow.addEventListener('click', async () => {
    if (!draftWorkflow) return;
    await wfManager.saveWorkflow(draftWorkflow);
    loadDraftFromActive();
    renderWorkflowSelect();
    renderWorkflowCards();
    renderRunSteps();
    renderEditSteps();
    const savedMsg = i18n.t('workflowSavedMsg', {}, '워크플로우가 저장되었습니다.');
    setWorkflowDirty(false, savedMsg);
    setTimeout(() => {
      if (el.stepsSaveStatus.textContent === savedMsg && !isWorkflowDirty) {
        el.stepsSaveStatus.textContent = '';
      }
    }, 2500);
  });

  // Backup & Restore
  document.getElementById('btnExportJson').addEventListener('click', () => {
    const blob = new Blob([wfManager.exportJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ai-team-studio-workflows.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('btnImportJson').addEventListener('click', () => el.importFileInput.click());
  el.importFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await wfManager.importJSON(await file.text());
      resetRunSessionState();
      await renderAll();
      showTemporaryStatus(el.backupStatus, i18n.t('workflowImportedMsg', {}, '워크플로우를 불러왔습니다.'));
    } catch (err) {
      showTemporaryStatus(el.backupStatus, err.message);
    }
    e.target.value = '';
  });

  document.getElementById('btnResetTemplates').addEventListener('click', async () => {
    const okReset = window.confirm(
      i18n.t('confirmResetTemplates', {}, '모든 워크플로우를 기본 템플릿으로 초기화할까요?')
    );
    if (!okReset) return;
    await wfManager.resetToDefaults();
    resetRunSessionState();
    await renderAll();
    showTemporaryStatus(el.backupStatus, i18n.t('templatesResetMsg', {}, '기본 템플릿으로 초기화되었습니다.'));
  });

  document.getElementById('btnExportPersonalConfig').addEventListener('click', () => {
    const payload = {
      version: getAppVersion(),
      customSettings,
      connections: getConnections(),
      workflows: wfManager.getAll()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'personal.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('btnImportPersonalConfig').addEventListener('click', () => el.importPersonalInput.click());
  el.importPersonalInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      await applyPersonalConfigData(parsed, true);
      renderCustomSettings();
      resetRunSessionState();
      await renderAll();
      showTemporaryStatus(el.backupStatus, i18n.t('personalConfigLoadedMsg', {}, '개인 설정(personal.json)을 불러왔습니다.'));
    } catch (err) {
      showTemporaryStatus(el.backupStatus, err?.message || i18n.t('personalConfigErrorMsg', {}, '개인 설정 파일을 읽을 수 없습니다.'));
    }
    e.target.value = '';
  });

  // Files & Bundle
  document.getElementById('btnAttachFile').addEventListener('click', () => el.attachFileInput.click());
  el.attachFileInput.addEventListener('change', async (e) => {
    const wf = wfManager.getActiveWorkflow();
    if (!wf) return;
    for (const file of Array.from(e.target.files || [])) {
      try {
        await fileManager.addFile(wf.id, file);
      } catch (err) {
        el.statusBanner.textContent = err.message;
      }
    }
    await renderAttachedFiles();
    e.target.value = '';
  });

  document.getElementById('btnExportBundle').addEventListener('click', async () => {
    const wf = wfManager.getActiveWorkflow();
    if (!wf) return;
    const results = await fileManager.listResults(wf.id);
    await fileManager.exportWorkflowBundle(wf, results);
  });

  // Connections
  if (el.connModeSelect) {
    el.connModeSelect.addEventListener('change', syncConnectionFormMode);
    syncConnectionFormMode();
  }
  if (el.connApiVendorSelect) {
    el.connApiVendorSelect.addEventListener('change', syncConnectionFormMode);
  }
  if (el.btnLoadOllamaModels) {
    el.btnLoadOllamaModels.addEventListener('click', loadOllamaModels);
  }
  document.getElementById('btnCheckConnections').addEventListener('click', renderConnections);
  document.getElementById('btnAddConnection').addEventListener('click', handleAddConnection);
  el.connUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAddConnection();
  });
  document.getElementById('btnRestoreConnections').addEventListener('click', async () => {
    await restoreDefaultConnections();
    await renderConnections();
    updateHeaderConnectionBadge();
    renderEditSteps();
    renderComparePicker();
    showTemporaryStatus(el.connectionsStatus, i18n.t('connRestoredMsg', {}, '기본 AI 연결이 복원되었습니다.'));
  });

  // Run
  el.btnRunWorkflow.addEventListener('click', () => runActiveWorkflow(0, ''));
  el.btnStopWorkflow.addEventListener('click', () => {
    if (abortController) abortController.abort();
  });
}

function buildCustomPrefix() {
  if (!customSettings.applyInstruction) return '';
  const parts = [];
  if (customSettings.instruction) parts.push(customSettings.instruction);
  if (Array.isArray(customSettings.items) && customSettings.items.length > 0) {
    const kvLines = customSettings.items.map((item) => `- ${item.key}: ${item.value}`).join('\n');
    parts.push(`[Custom Settings]\n${kvLines}`);
  }
  return parts.length > 0 ? `${parts.join('\n\n')}\n\n` : '';
}

async function runActiveWorkflow(startIndex = 0, initialPreviousOutput = '') {
  const wf = wfManager.getActiveWorkflow();
  if (!wf) return;

  const userRequest = el.userRequestInput ? el.userRequestInput.value.trim() : '';
  const attachedFiles = await fileManager.listFiles(wf.id);
  if (startIndex === 0 && !userRequest && attachedFiles.length === 0) {
    el.statusBanner.textContent = i18n.t(
      'emptyRequestWarning',
      {},
      '먼저 상단 입력판에 진행할 작업 내용을 적어주세요.'
    );
    if (el.userRequestInput) el.userRequestInput.focus();
    return;
  }

  abortController = new AbortController();
  el.btnRunWorkflow.disabled = true;
  el.btnStopWorkflow.disabled = false;
  const aiLanguageName = i18n.getAILanguageName();
  const autoMode = el.chkAutoMode.checked;
  const includeTextFiles = el.chkIncludeTextFiles ? el.chkIncludeTextFiles.checked : true;
  const customPrefix = buildCustomPrefix();

  if (startIndex === 0) {
    resetRunSessionState();
    currentRunId = `run-${Date.now()}`;
    renderRunSteps();
  } else if (!currentRunId) {
    currentRunId = `run-${Date.now()}`;
  }

  let filesSection = '';
  if (attachedFiles.length > 0) {
    filesSection = `\n\n[Attached Files]\n${attachedFiles.map((f) => `- ${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB)`).join('\n')}`;
    if (includeTextFiles) {
      const textItems = fileManager.extractTextAttachments(attachedFiles);
      if (textItems.length > 0) {
        const bodies = textItems.map((t) => `--- ${t.name} ---\n${t.text}`).join('\n\n');
        filesSection += `\n\n[Attached File Contents]\n${bodies}`;
      }
    }
  }
  const requestSection = userRequest ? `\n\n[User Request]\n${userRequest}` : '';

  try {
    let previousOutput = initialPreviousOutput;
    let pausedForManualHandoff = false;

    for (let i = startIndex; i < wf.steps.length; i++) {
      const step = wf.steps[i];
      if (abortController.signal.aborted) break;

      const provider = getProvider(step.provider);
      if (!provider) {
        stepRunStatus[step.id] = 'error';
        renderRunSteps();
        throw new Error(
          i18n.t('errProviderDeleted', { provider: step.provider }, `선택된 AI 연결(${step.provider})이 삭제되어 실행할 수 없습니다.`)
        );
      }
      if (!provider.enabled) {
        stepRunStatus[step.id] = 'error';
        renderRunSteps();
        throw new Error(
          i18n.t('errProviderDisabled', { provider: provider.displayName }, `${provider.displayName} 연결이 꺼져 있습니다. 설정 > AI 연결에서 켜 주세요.`)
        );
      }

      stepRunStatus[step.id] = 'running';
      expandedRunStepId = step.id;
      renderRunSteps();

      el.statusBanner.textContent = i18n.t(
        'runningStepStatus',
        { role: step.role, provider: provider.displayName },
        `${step.role} (${provider.displayName}) 실행 중...`
      );

      const descLine = step.description ? `[${step.role || 'Step'}: ${step.description}]\n` : '';
      const formatLine = `${getOutputModeInstruction(step.outputMode)}\n`;
      let rawStepPrompt = step.prompt || '';
      const hasReqVar = rawStepPrompt.includes('{{request}}');
      const hasPrevVar = rawStepPrompt.includes('{{prev}}');
      const hasFilesVar = rawStepPrompt.includes('{{files}}');

      if (hasReqVar) rawStepPrompt = rawStepPrompt.replaceAll('{{request}}', userRequest);
      if (hasPrevVar) rawStepPrompt = rawStepPrompt.replaceAll('{{prev}}', previousOutput);
      if (hasFilesVar) rawStepPrompt = rawStepPrompt.replaceAll('{{files}}', filesSection.trim());

      const appendedRequest = !hasReqVar ? requestSection : '';
      const appendedFiles = !hasFilesVar ? filesSection : '';
      const appendedPrev = !hasPrevVar && previousOutput ? `\n\n[Previous Step Output]\n${previousOutput}` : '';
      const composedPrompt = `${customPrefix}${formatLine}${descLine}${rawStepPrompt}${appendedRequest}${appendedFiles}${appendedPrev}`;

      const resolvedModel = (step.model && step.model.trim())
        || (provider.mode === 'local_api' ? (customSettings.ollamaModel || 'llama3.2') : provider.model);

      const result = await provider.sendPrompt({
        prompt: composedPrompt,
        aiLanguageName,
        autoMode,
        model: resolvedModel,
        signal: abortController.signal
      });

      const savedRecord = await fileManager.saveResult(wf.id, {
        runId: currentRunId,
        workflowName: wf.name,
        userRequest,
        role: step.role,
        outputMode: step.outputMode || 'markdown',
        ...result
      });
      stepResultRecords[step.id] = savedRecord;

      if (result.mode === 'manual_assist' && !result.content) {
        stepPreparedPrompts[step.id] = result.preparedPrompt || composedPrompt;
        stepRunStatus[step.id] = 'waiting';
        expandedRunStepId = step.id;
        pausedForManualHandoff = true;
        renderRunSteps();
        await renderHistorySessions();
        el.statusBanner.textContent = i18n.t(
          'handoffWaitingStatus',
          { role: step.role, provider: provider.displayName },
          `${step.role} (${provider.displayName}): 프롬프트를 복사해 실행한 뒤 응답을 붙여넣어 이어가세요.`
        );
        break;
      }

      const outputText = result.content || result.preparedPrompt || result.reason || '';
      if (result.content) previousOutput = result.content;
      stepRunOutputs[step.id] = outputText;
      stepRunStatus[step.id] = 'done';
      renderRunSteps();
      await renderHistorySessions();
    }

    if (!pausedForManualHandoff) {
      el.statusBanner.textContent = abortController.signal.aborted
        ? i18n.t('statusStopped', {}, '중지됨')
        : i18n.t('statusDone', {}, '완료');
    }
  } catch (err) {
    el.statusBanner.textContent = err?.name === 'AbortError'
      ? i18n.t('statusStopped', {}, '중지됨')
      : `${i18n.t('statusError', {}, '오류')}: ${err.message}`;
  } finally {
    el.btnRunWorkflow.disabled = false;
    el.btnStopWorkflow.disabled = true;
    abortController = null;
  }
}

bootstrap();
