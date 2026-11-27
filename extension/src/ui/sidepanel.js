import { i18n } from '../i18n/i18n.js';
import {
  initProviders,
  getConnections,
  getEnabledConnections,
  addConnection,
  toggleConnection,
  deleteConnection,
  restoreDefaultConnections,
  getProvider
} from '../ai/providers.js';
import { WorkflowManager } from '../projects/workflow-manager.js';
import { FileManager } from '../files/file-manager.js';

const STORAGE_KEY_CUSTOM_SETTINGS = 'ats_custom_settings';
const STORAGE_KEY_USER_REQUESTS = 'ats_user_requests';

const fileManager = new FileManager();
let wfManager;
let abortController = null;
let draftWorkflow = null;
let isWorkflowDirty = false;
let currentView = 'run';
let userRequestsMap = {};
let stepRunStatus = {};
let stepRunOutputs = {};
let expandedRunStepId = null;

let customSettings = {
  applyInstruction: true,
  instruction: '',
  ollamaModel: 'llama3.2',
  items: []
};

const el = {
  versionBadge: document.getElementById('versionBadge'),
  headerConnBadge: document.getElementById('headerConnBadge'),
  uiLocaleSelect: document.getElementById('uiLocaleSelect'),
  workflowSelect: document.getElementById('workflowSelect'),
  userRequestInput: document.getElementById('userRequestInput'),
  runAttachedFiles: document.getElementById('runAttachedFiles'),
  btnRunAttachFile: document.getElementById('btnRunAttachFile'),
  btnGoEditTab: document.getElementById('btnGoEditTab'),
  stepsList: document.getElementById('stepsList'),
  btnSaveWorkflow: document.getElementById('btnSaveWorkflow'),
  stepsSaveStatus: document.getElementById('stepsSaveStatus'),
  resultsList: document.getElementById('resultsList'),
  filesList: document.getElementById('filesList'),
  connectionsList: document.getElementById('connectionsList'),
  connNameInput: document.getElementById('connNameInput'),
  connModeSelect: document.getElementById('connModeSelect'),
  connUrlInput: document.getElementById('connUrlInput'),
  connectionsStatus: document.getElementById('connectionsStatus'),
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
  await initProviders();
  await loadCustomSettings();
  await loadUserRequests();
  wfManager = new WorkflowManager((k, p) => i18n.t(k, p));
  await wfManager.init();
  await loadPersonalConfigFile();
  populateLanguageSelector();
  renderCustomSettings();
  updateVersionBadge();
  updateHeaderConnectionBadge();
  applyTranslations();
  await renderAll();
  bindNavigation();
  bindEvents();
  switchView('run');
  i18n.subscribe(() => {
    applyTranslations();
    renderAll();
  });
}

function getAppVersion() {
  try {
    return chrome.runtime.getManifest()?.version || '1.2.0';
  } catch {
    return '1.2.0';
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
    return;
  }
  const names = enabled.slice(0, 2).map((c) => c.displayName).join(' · ');
  const extra = enabled.length > 2 ? ` +${enabled.length - 2}` : '';
  el.headerConnBadge.textContent = `${names}${extra} 연결됨`;
  el.headerConnBadge.hidden = false;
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
            url: conn.url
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
    // config/personal.json is optional; ignore when absent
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
      el.stepsSaveStatus.textContent = '수정된 내용이 있습니다. 저장 버튼을 눌러 반영해 주세요.';
    } else {
      el.stepsSaveStatus.textContent = '';
    }
  }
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

async function saveCustomSettings(message = '저장되었습니다.') {
  customSettings.applyInstruction = el.chkApplyCustomInstruction.checked;
  customSettings.instruction = el.customInstruction.value.trim();
  customSettings.ollamaModel = el.ollamaModelInput.value.trim() || 'llama3.2';
  await chrome.storage.local.set({ [STORAGE_KEY_CUSTOM_SETTINGS]: customSettings });
  el.settingsStatus.textContent = message;
  setTimeout(() => {
    if (el.settingsStatus.textContent === message) el.settingsStatus.textContent = '';
  }, 2000);
}

function showConnectionsStatus(message) {
  el.connectionsStatus.textContent = message;
  setTimeout(() => {
    if (el.connectionsStatus.textContent === message) el.connectionsStatus.textContent = '';
  }, 2500);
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
    btnDel.addEventListener('click', async () => {
      customSettings.items = customSettings.items.filter((x) => x.id !== item.id);
      renderCustomSettings();
      await saveCustomSettings('항목이 삭제되었습니다.');
    });

    row.append(text, btnDel);
    el.customItemsList.appendChild(row);
  }
}

function populateLanguageSelector() {
  const locales = i18n.getAvailableLocales();
  el.uiLocaleSelect.innerHTML = '';
  for (const loc of locales) {
    el.uiLocaleSelect.add(new Option(loc.nativeName, loc.code));
  }
  el.uiLocaleSelect.value = i18n.getCurrentLocale();
}

function applyTranslations() {
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    if (!node.dataset.i18nDefault) {
      node.dataset.i18nDefault = node.textContent || '';
    }
    node.textContent = i18n.t(node.dataset.i18n, {}, node.dataset.i18nDefault);
  });
}

function switchView(key) {
  currentView = key;
  document.querySelectorAll('.tab-btn, .sub-btn').forEach((btn) => {
    const target = btn.dataset.tab || btn.dataset.view;
    btn.classList.toggle('active', target === key);
  });
  document.querySelectorAll('.view-panel').forEach((panel) => {
    const targets = (panel.dataset.panel || '').split(' ').filter(Boolean);
    panel.hidden = !targets.includes(key);
  });
  if (key === 'run' || key === 'edit' || key === 'compare') {
    loadDraftFromActive();
    renderWorkflowSelect();
    syncUserRequestInput();
    renderSteps();
  }
  if (key === 'connections') {
    renderConnections();
  }
}

function bindNavigation() {
  const navBtns = document.querySelectorAll('.tab-btn, .sub-btn');

  navBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView(btn.dataset.tab || btn.dataset.view);
    });
  });
}

async function renderAll() {
  loadDraftFromActive();
  renderWorkflowSelect();
  syncUserRequestInput();
  renderSteps();
  updateHeaderConnectionBadge();
  await renderResultsAndFiles();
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

function getProviderLabel(providerId) {
  const provider = getProvider(providerId);
  return provider ? provider.displayName : (providerId || 'AI');
}

function getStatusLabel(status) {
  if (status === 'running') return '진행 중...';
  if (status === 'done') return '완료';
  if (status === 'error') return '오류';
  return '대기';
}

function renderRunSummarySteps(wf) {
  wf.steps.forEach((step, index) => {
    const status = stepRunStatus[step.id] || 'idle';
    const isExpanded = expandedRunStepId === step.id || status === 'running';

    const card = document.createElement('div');
    card.className = `step-summary-card${status === 'running' ? ' is-running' : ''}${status === 'done' ? ' is-done' : ''}`;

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
    statusPill.className = `step-status-pill${status !== 'idle' ? ` is-${status}` : ''}`;
    statusPill.textContent = getStatusLabel(status);

    right.append(providerPill, statusPill);
    trigger.append(left, right);

    trigger.addEventListener('click', () => {
      expandedRunStepId = expandedRunStepId === step.id ? null : step.id;
      renderSteps();
    });

    card.appendChild(trigger);

    if (isExpanded) {
      const body = document.createElement('div');
      body.className = 'step-summary-body';
      if (status === 'running') {
        body.textContent = `${getProviderLabel(step.provider)}에서 작업을 실행하고 있습니다...`;
      } else if (stepRunOutputs[step.id]) {
        body.textContent = stepRunOutputs[step.id];
      } else {
        body.textContent = step.prompt
          ? `[역할 지침]\n${step.prompt}`
          : '상단 입력판에 요청을 작성하고 워크플로우 실행을 누르면 이 단계가 진행됩니다.';
      }
      card.appendChild(body);
    }

    el.stepsList.appendChild(card);
  });
}

function renderSteps() {
  const wf = draftWorkflow;
  el.stepsList.innerHTML = '';
  if (!wf) return;

  if (currentView === 'run') {
    renderRunSummarySteps(wf);
    return;
  }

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
      renderSteps();
    });

    const btnDown = document.createElement('button');
    btnDown.type = 'button';
    btnDown.textContent = '↓';
    btnDown.disabled = index === wf.steps.length - 1;
    btnDown.addEventListener('click', () => {
      if (index >= wf.steps.length - 1) return;
      [wf.steps[index], wf.steps[index + 1]] = [wf.steps[index + 1], wf.steps[index]];
      setWorkflowDirty(true);
      renderSteps();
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
      renderSteps();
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

    item.append(header, row2, descInput, promptArea);
    el.stepsList.appendChild(item);
  });
}

async function renderResultsAndFiles() {
  const wf = wfManager.getActiveWorkflow();
  el.resultsList.innerHTML = '';
  el.filesList.innerHTML = '';
  if (el.runAttachedFiles) el.runAttachedFiles.innerHTML = '';
  if (!wf) return;

  const [results, files] = await Promise.all([
    fileManager.listResults(wf.id),
    fileManager.listFiles(wf.id)
  ]);

  for (const r of results) {
    const div = document.createElement('div');
    div.className = 'result-item';
    const meta = document.createElement('div');
    meta.className = 'result-meta';
    meta.textContent = `${r.role || 'Step'} · ${r.provider || ''} (${r.mode || ''})`;
    const body = document.createElement('div');
    body.className = 'result-body';
    body.textContent = r.content || r.preparedPrompt || r.reason || '';
    div.append(meta, body);
    el.resultsList.appendChild(div);
  }

  for (const f of files) {
    const div = document.createElement('div');
    div.className = 'file-item';
    div.textContent = `${f.name} (${Math.round(f.size / 1024)} KB)`;
    el.filesList.appendChild(div);

    if (el.runAttachedFiles) {
      const chip = document.createElement('span');
      chip.className = 'attached-chip';
      chip.textContent = `${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB)`;
      el.runAttachedFiles.appendChild(chip);
    }
  }
}

async function renderConnections() {
  el.connectionsList.innerHTML = '';
  const list = getConnections();

  if (list.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'helper-text';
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
      : i18n.t('connBadgeWeb', {}, '웹');

    titleRow.append(nameSpan, badge);

    const meta = document.createElement('div');
    const statusText = !conn.enabled
      ? i18n.t('connStatusOff', {}, '꺼짐')
      : (ok ? i18n.t('connStatusOk', {}, '연결 가능') : i18n.t('connStatusCheck', {}, '확인 필요'));
    meta.className = `connection-meta${conn.enabled ? (ok ? ' is-ok' : ' is-warn') : ''}`;
    meta.textContent = `${statusText} · ${conn.url}`;

    info.append(titleRow, meta);

    const actions = document.createElement('div');
    actions.className = 'connection-actions';

    const switchLabel = document.createElement('label');
    switchLabel.className = 'switch';
    switchLabel.title = conn.enabled ? '끄기' : '켜기';

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = Boolean(conn.enabled);
    chk.setAttribute('aria-label', `${conn.displayName} 켜기/끄기`);
    chk.addEventListener('change', async () => {
      await toggleConnection(conn.id, chk.checked);
      await renderConnections();
      updateHeaderConnectionBadge();
      renderSteps();
      showConnectionsStatus(`${conn.displayName} ${chk.checked ? '켜짐' : '꺼짐'}`);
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
      await deleteConnection(conn.id);
      await renderConnections();
      updateHeaderConnectionBadge();
      renderSteps();
      showConnectionsStatus(`${conn.displayName} 연결이 삭제되었습니다.`);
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
      url: el.connUrlInput.value
    });
    el.connNameInput.value = '';
    el.connUrlInput.value = '';
    await renderConnections();
    updateHeaderConnectionBadge();
    renderSteps();
    showConnectionsStatus(`${created.displayName} 연결이 추가되었습니다.`);
  } catch (err) {
    showConnectionsStatus(err?.message || '연결 추가에 실패했습니다.');
  }
}

function bindEvents() {
  el.uiLocaleSelect.addEventListener('change', async () => {
    await i18n.setLocale(el.uiLocaleSelect.value);
  });

  if (el.userRequestInput) {
    el.userRequestInput.addEventListener('input', () => {
      saveCurrentUserRequest();
    });
  }

  if (el.btnGoEditTab) {
    el.btnGoEditTab.addEventListener('click', () => switchView('edit'));
  }

  if (el.btnRunAttachFile) {
    el.btnRunAttachFile.addEventListener('click', () => el.attachFileInput.click());
  }

  document.getElementById('btnSaveCustomSettings').addEventListener('click', () => saveCustomSettings());

  document.getElementById('btnAddCustomItem').addEventListener('click', async () => {
    const key = el.customKeyInput.value.trim();
    const value = el.customValueInput.value.trim();
    if (!key || !value) return;
    customSettings.items.push({ id: `cs-${Date.now()}`, key, value });
    el.customKeyInput.value = '';
    el.customValueInput.value = '';
    renderCustomSettings();
    await saveCustomSettings('커스텀 항목이 추가되었습니다.');
  });

  el.workflowSelect.addEventListener('change', async () => {
    await wfManager.setActive(el.workflowSelect.value);
    stepRunStatus = {};
    stepRunOutputs = {};
    expandedRunStepId = null;
    await renderAll();
  });

  document.getElementById('btnAddWorkflow').addEventListener('click', async () => {
    const name = prompt(i18n.t('enterWorkflowName'));
    if (!name) return;
    await wfManager.addWorkflow(name);
    await renderAll();
  });

  document.getElementById('btnCloneWorkflow').addEventListener('click', async () => {
    await wfManager.cloneActiveWorkflow();
    await renderAll();
  });

  document.getElementById('btnRenameWorkflow').addEventListener('click', async () => {
    const cur = wfManager.getActiveWorkflow();
    if (!cur) return;
    const name = prompt(i18n.t('enterWorkflowName'), cur.name);
    if (!name) return;
    await wfManager.renameActiveWorkflow(name);
    await renderAll();
  });

  document.getElementById('btnDeleteWorkflow').addEventListener('click', async () => {
    await wfManager.deleteActiveWorkflow();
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
    renderSteps();
  });

  el.btnSaveWorkflow.addEventListener('click', async () => {
    if (!draftWorkflow) return;
    await wfManager.saveWorkflow(draftWorkflow);
    loadDraftFromActive();
    renderWorkflowSelect();
    renderSteps();
    const savedMsg = '워크플로우가 저장되었습니다.';
    setWorkflowDirty(false, savedMsg);
    setTimeout(() => {
      if (el.stepsSaveStatus.textContent === savedMsg && !isWorkflowDirty) {
        el.stepsSaveStatus.textContent = '';
      }
    }, 2500);
  });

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
      await renderAll();
    } catch (err) {
      el.statusBanner.textContent = err.message;
    }
    e.target.value = '';
  });

  document.getElementById('btnResetTemplates').addEventListener('click', async () => {
    await wfManager.resetToDefaults();
    await renderAll();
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
      await renderAll();
      el.statusBanner.textContent = '개인 설정(personal.json)을 불러왔습니다.';
    } catch (err) {
      el.statusBanner.textContent = err?.message || '개인 설정 파일을 읽을 수 없습니다.';
    }
    e.target.value = '';
  });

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
    await renderResultsAndFiles();
    e.target.value = '';
  });

  document.getElementById('btnExportBundle').addEventListener('click', async () => {
    const wf = wfManager.getActiveWorkflow();
    if (!wf) return;
    const results = await fileManager.listResults(wf.id);
    await fileManager.exportWorkflowBundle(wf, results);
  });

  document.getElementById('btnCheckConnections').addEventListener('click', renderConnections);
  document.getElementById('btnAddConnection').addEventListener('click', handleAddConnection);
  el.connUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAddConnection();
  });
  document.getElementById('btnRestoreConnections').addEventListener('click', async () => {
    await restoreDefaultConnections();
    await renderConnections();
    updateHeaderConnectionBadge();
    renderSteps();
    showConnectionsStatus('기본 AI 연결이 복원되었습니다.');
  });

  el.btnRunWorkflow.addEventListener('click', runActiveWorkflow);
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

async function runActiveWorkflow() {
  const wf = wfManager.getActiveWorkflow();
  if (!wf) return;

  const userRequest = el.userRequestInput ? el.userRequestInput.value.trim() : '';
  const attachedFiles = await fileManager.listFiles(wf.id);
  if (!userRequest && attachedFiles.length === 0) {
    el.statusBanner.textContent = '먼저 상단 입력판에 진행할 작업 내용을 적어주세요.';
    if (el.userRequestInput) el.userRequestInput.focus();
    return;
  }

  abortController = new AbortController();
  el.btnRunWorkflow.disabled = true;
  el.btnStopWorkflow.disabled = false;
  const aiLanguageName = i18n.getAILanguageName();
  const autoMode = el.chkAutoMode.checked;
  const customPrefix = buildCustomPrefix();

  stepRunStatus = {};
  stepRunOutputs = {};
  expandedRunStepId = null;
  renderSteps();

  const filesSection = attachedFiles.length > 0
    ? `\n\n[Attached Files]\n${attachedFiles.map((f) => `- ${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB)`).join('\n')}`
    : '';
  const requestSection = userRequest ? `\n\n[User Request]\n${userRequest}` : '';

  try {
    let previousOutput = '';
    for (const step of wf.steps) {
      if (abortController.signal.aborted) break;
      const provider = getProvider(step.provider);
      if (!provider) {
        stepRunStatus[step.id] = 'error';
        renderSteps();
        throw new Error(`선택된 AI 연결(${step.provider})이 삭제되어 실행할 수 없습니다.`);
      }
      if (!provider.enabled) {
        stepRunStatus[step.id] = 'error';
        renderSteps();
        throw new Error(`${provider.displayName} 연결이 꺼져 있습니다. 'AI 연결'에서 켜 주세요.`);
      }

      stepRunStatus[step.id] = 'running';
      expandedRunStepId = step.id;
      renderSteps();

      el.statusBanner.textContent = `${step.role} (${provider.displayName}) 실행 중...`;
      const descLine = step.description ? `[${step.role || 'Step'}: ${step.description}]\n` : '';
      const basePrompt = `${customPrefix}${descLine}${step.prompt}${requestSection}${filesSection}`;
      const composedPrompt = previousOutput
        ? `${basePrompt}\n\n[Previous Step Output]\n${previousOutput}`
        : basePrompt;

      const result = await provider.sendPrompt({
        prompt: composedPrompt,
        aiLanguageName,
        autoMode,
        model: customSettings.ollamaModel || 'llama3.2',
        signal: abortController.signal
      });
      await fileManager.saveResult(wf.id, { role: step.role, ...result });
      const outputText = result.content || result.preparedPrompt || result.reason || '';
      if (result.content) previousOutput = result.content;
      stepRunOutputs[step.id] = outputText;
      stepRunStatus[step.id] = 'done';
      renderSteps();
      await renderResultsAndFiles();
    }
    el.statusBanner.textContent = abortController.signal.aborted ? '중지됨' : '완료';
  } catch (err) {
    el.statusBanner.textContent = err?.name === 'AbortError' ? '중지됨' : `오류: ${err.message}`;
  } finally {
    el.btnRunWorkflow.disabled = false;
    el.btnStopWorkflow.disabled = true;
    abortController = null;
  }
}

bootstrap();
