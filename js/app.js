/**
 * Soniox Translator PWA
 * Mobile-first Speech-to-Text & Live Translation Application
 */
import { SonioxService } from './soniox-service.js';
import { UIManager } from './ui-manager.js';
import { PWAInstaller } from './pwa-install.js';

// Languages supported by Soniox real-time STT + translation (any pair)
// https://docs.soniox.com/stt/concepts/supported-languages
const LANGUAGE_NAMES = {
  any: 'Auto-detect',
  af: 'Afrikaans',
  sq: 'Albanian',
  ar: 'Arabic',
  az: 'Azerbaijani',
  eu: 'Basque',
  be: 'Belarusian',
  bn: 'Bengali',
  bs: 'Bosnian',
  bg: 'Bulgarian',
  ca: 'Catalan',
  zh: 'Chinese',
  hr: 'Croatian',
  cs: 'Czech',
  da: 'Danish',
  nl: 'Dutch',
  en: 'English',
  et: 'Estonian',
  fi: 'Finnish',
  fr: 'French',
  gl: 'Galician',
  de: 'German',
  el: 'Greek',
  gu: 'Gujarati',
  he: 'Hebrew',
  hi: 'Hindi',
  hu: 'Hungarian',
  id: 'Indonesian',
  it: 'Italian',
  ja: 'Japanese',
  kn: 'Kannada',
  kk: 'Kazakh',
  ko: 'Korean',
  lv: 'Latvian',
  lt: 'Lithuanian',
  mk: 'Macedonian',
  ms: 'Malay',
  ml: 'Malayalam',
  mr: 'Marathi',
  no: 'Norwegian',
  fa: 'Persian',
  pl: 'Polish',
  pt: 'Portuguese',
  pa: 'Punjabi',
  ro: 'Romanian',
  ru: 'Russian',
  sr: 'Serbian',
  sk: 'Slovak',
  sl: 'Slovenian',
  es: 'Spanish',
  sw: 'Swahili',
  sv: 'Swedish',
  tl: 'Tagalog',
  ta: 'Tamil',
  te: 'Telugu',
  th: 'Thai',
  tr: 'Turkish',
  uk: 'Ukrainian',
  ur: 'Urdu',
  vi: 'Vietnamese',
  cy: 'Welsh',
};

// Initialize services
const soniox = new SonioxService();
const ui = new UIManager();
const pwa = new PWAInstaller();

// State
let recordingState = 'idle'; // 'idle' | 'recording' | 'paused'
let appSettings = {
  mode: 'translate', // 'translate' | 'transcribe' (speech-to-text only)
  region: 'us',
  model: 'stt-rt-v6',
  sourceLanguage: 'any',
  targetLanguage: 'en',
  enableSpeakerDiarization: true,
  enableLanguageIdentification: true,
  enableEndpointDetection: true,
  deviceId: '',
  audioSource: 'mic',
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  languageHints: [],
  customTerms: ''
};

// DOM Elements
const elements = {
  // Translation Panes
  origTranslateContainer: document.getElementById('origTranslateContainer'),
  targetTranslateContainer: document.getElementById('targetTranslateContainer'),
  transPaneTitle: document.getElementById('transPaneTitle'),
  transPlaceholderText: document.getElementById('transPlaceholderText'),
  // Options Popover Menu
  paneOptionsBtn: document.getElementById('paneOptionsBtn'),
  paneOptionsMenu: document.getElementById('paneOptionsMenu'),
  menuRotateBtn: document.getElementById('menuRotateBtn'),
  menuCopyOrigBtn: document.getElementById('menuCopyOrigBtn'),
  menuCopyTransBtn: document.getElementById('menuCopyTransBtn'),
  menuCopyTransLabel: document.getElementById('menuCopyTransLabel'),
  menuTextSizeBtn: document.getElementById('menuTextSizeBtn'),
  // Language Selector Bar
  languageSelectorBar: document.getElementById('languageSelectorBar'),
  sourceLangSelect: document.getElementById('sourceLangSelect'),
  targetLangSelect: document.getElementById('targetLangSelect'),
  // Controls
  controlsIdle: document.getElementById('controlsIdle'),
  controlsRecording: document.getElementById('controlsRecording'),
  controlsPaused: document.getElementById('controlsPaused'),
  btnOpenSettings: document.getElementById('btnOpenSettings'),
  btnStartListening: document.getElementById('btnStartListening'),
  btnSaveToHistory: document.getElementById('btnSaveToHistory'),
  btnPauseRecording: document.getElementById('btnPauseRecording'),
  btnDiscardRecording: document.getElementById('btnDiscardRecording'),
  btnResumeRecording: document.getElementById('btnResumeRecording'),
  btnDoneRecording: document.getElementById('btnDoneRecording'),
  // Timers
  timerIdle: document.getElementById('timerIdle'),
  timerRunning: document.getElementById('timerRunning'),
  timerPaused: document.getElementById('timerPaused'),
  // Bottom Tab Bar
  bottomTabBar: document.getElementById('bottomTabBar'),
  tabHistory: document.getElementById('tabHistory'),
  tabTranscribe: document.getElementById('tabTranscribe'),
  tabTranslator: document.getElementById('tabTranslator'),
  // Modals
  settingsModalEl: document.getElementById('settingsModal'),
  exportModalEl: document.getElementById('exportModal'),
  textSizeModalEl: document.getElementById('textSizeModal'),
  textSizeValueDisplay: document.getElementById('textSizeValueDisplay'),
  textSizeSlider: document.getElementById('textSizeSlider'),
  btnPresetSmall: document.getElementById('btnPresetSmall'),
  btnPresetDefault: document.getElementById('btnPresetDefault'),
  btnPresetLarge: document.getElementById('btnPresetLarge'),
  // Settings Inputs
  apiKeyInput: document.getElementById('apiKeyInput'),
  saveApiKeyBtn: document.getElementById('saveApiKeyBtn'),
  toggleApiKeyVisibility: document.getElementById('toggleApiKeyVisibility'),
  micSelect: document.getElementById('micSelect'),
  audioSourceSelect: document.getElementById('audioSourceSelect'),
  micSelectGroup: document.getElementById('micSelectGroup'),
  regionSelect: document.getElementById('regionSelect'),
  modelSelect: document.getElementById('modelSelect'),
  settingDiarization: document.getElementById('settingDiarization'),
  settingLangId: document.getElementById('settingLangId'),
  settingEndpoint: document.getElementById('settingEndpoint'),
  settingEcho: document.getElementById('settingEcho'),
  settingNoise: document.getElementById('settingNoise'),
  settingGain: document.getElementById('settingGain'),
  settingLangHints: document.getElementById('settingLangHints'),
  settingCustomTerms: document.getElementById('settingCustomTerms'),
  // Language Modal Selects
  // Export Buttons
  exportTxtBtn: document.getElementById('exportTxtBtn'),
  exportSrtBtn: document.getElementById('exportSrtBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  // History Elements
  historyListContainer: document.getElementById('historyListContainer'),
  historyCount: document.getElementById('historyCount'),
  clearHistoryBtn: document.getElementById('clearHistoryBtn'),
};

// Bootstrap Modal Instances
let modals = {};

// Initialize App
document.addEventListener('DOMContentLoaded', async () => {
  if (window.bootstrap) {
    if (elements.settingsModalEl) modals.settings = new window.bootstrap.Modal(elements.settingsModalEl);
    if (elements.exportModalEl) modals.export = new window.bootstrap.Modal(elements.exportModalEl);
    if (elements.textSizeModalEl) modals.textSize = new window.bootstrap.Modal(elements.textSizeModalEl);
  }

  populateLanguageSelects();
  loadStoredSettings();
  ui.init();
  pwa.init();
  updateLanguageUI();
  if (appSettings.mode !== 'transcribe') appSettings.mode = 'translate';
  applyModeClass();
  switchView(isTranscribeMode() ? 'transcribe' : 'translator');
  setupEventListeners();
  setupSonioxCallbacks();
  await enumerateAudioDevices();

  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', enumerateAudioDevices);
  }

  // Check if API key is configured
  if (!soniox.getApiKey()) {
    setTimeout(() => {
      ui.showToast('Please enter your Soniox API Key in Settings', 'info');
    }, 800);
  }
});

// --- Settings Management ---
function loadStoredSettings() {
  const saved = localStorage.getItem('soniox_translator_settings');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (parsed.model === 'stt-rt-preview') {
        parsed.model = 'stt-rt-v6';
      }
      appSettings = { ...appSettings, ...parsed };
    } catch (e) {}
  }

  if (elements.apiKeyInput) elements.apiKeyInput.value = soniox.getApiKey();
  if (elements.regionSelect) elements.regionSelect.value = appSettings.region || 'us';
  if (elements.modelSelect) elements.modelSelect.value = appSettings.model;
  if (elements.audioSourceSelect) {
    if (!SonioxService.isSystemAudioSupported()) {
      elements.audioSourceSelect.querySelectorAll('option[value="system"], option[value="both"]').forEach(o => { o.disabled = true; });
      if (appSettings.audioSource !== 'mic') appSettings.audioSource = 'mic';
    }
    elements.audioSourceSelect.value = appSettings.audioSource || 'mic';
    updateAudioSourceUI();
  }
  if (elements.settingDiarization) elements.settingDiarization.checked = appSettings.enableSpeakerDiarization;
  if (elements.settingLangId) elements.settingLangId.checked = appSettings.enableLanguageIdentification;
  if (elements.settingEndpoint) elements.settingEndpoint.checked = appSettings.enableEndpointDetection;
  if (elements.settingEcho) elements.settingEcho.checked = appSettings.echoCancellation;
  if (elements.settingNoise) elements.settingNoise.checked = appSettings.noiseSuppression;
  if (elements.settingGain) elements.settingGain.checked = appSettings.autoGainControl;
  if (elements.settingLangHints) elements.settingLangHints.value = (appSettings.languageHints || []).join(', ');
  if (elements.settingCustomTerms) elements.settingCustomTerms.value = appSettings.customTerms || '';

  if (!LANGUAGE_NAMES[appSettings.sourceLanguage]) appSettings.sourceLanguage = 'any';
  if (!LANGUAGE_NAMES[appSettings.targetLanguage] || appSettings.targetLanguage === 'any') appSettings.targetLanguage = 'en';
}

function saveCurrentSettings() {
  appSettings.region = elements.regionSelect?.value || 'us';
  appSettings.model = elements.modelSelect?.value || 'stt-rt-v6';
  appSettings.enableSpeakerDiarization = !!elements.settingDiarization?.checked;
  appSettings.enableLanguageIdentification = !!elements.settingLangId?.checked;
  appSettings.enableEndpointDetection = !!elements.settingEndpoint?.checked;
  appSettings.echoCancellation = !!elements.settingEcho?.checked;
  appSettings.noiseSuppression = !!elements.settingNoise?.checked;
  appSettings.autoGainControl = !!elements.settingGain?.checked;
  appSettings.deviceId = elements.micSelect?.value || '';
  appSettings.audioSource = elements.audioSourceSelect?.value || 'mic';

  const hintsVal = elements.settingLangHints?.value || '';
  appSettings.languageHints = hintsVal.split(',').map(s => s.trim()).filter(Boolean);
  appSettings.customTerms = elements.settingCustomTerms?.value || '';

  localStorage.setItem('soniox_translator_settings', JSON.stringify(appSettings));
}

function populateLanguageSelects() {
  const sorted = Object.entries(LANGUAGE_NAMES)
    .filter(([code]) => code !== 'any')
    .sort((a, b) => a[1].localeCompare(b[1]));
  const optionsHtml = sorted.map(([code, name]) => `<option value="${code}">${name}</option>`).join('');
  if (elements.sourceLangSelect) {
    elements.sourceLangSelect.innerHTML = `<option value="any">Auto-detect</option>${optionsHtml}`;
  }
  if (elements.targetLangSelect) {
    elements.targetLangSelect.innerHTML = optionsHtml;
  }
}

function onLanguageChange() {
  appSettings.sourceLanguage = elements.sourceLangSelect?.value || 'any';
  appSettings.targetLanguage = elements.targetLangSelect?.value || 'en';
  saveCurrentSettings();
  updateLanguageUI();
  renderPanes();
}

function updateLanguageUI() {
  const srcName = LANGUAGE_NAMES[appSettings.sourceLanguage] || 'Any';
  const trgName = LANGUAGE_NAMES[appSettings.targetLanguage] || 'English';

  if (elements.sourceLangSelect) {
    elements.sourceLangSelect.value = appSettings.sourceLanguage || 'any';
    elements.sourceLangSelect.title = `Speech language: ${srcName}`;
  }
  if (elements.targetLangSelect) {
    elements.targetLangSelect.value = appSettings.targetLanguage || 'en';
    elements.targetLangSelect.title = `Translate to: ${trgName}`;
  }

  if (elements.transPaneTitle) elements.transPaneTitle.textContent = `${trgName.toUpperCase()} TRANSLATION`;
  if (elements.menuCopyTransLabel) elements.menuCopyTransLabel.textContent = `Copy ${trgName}`;
  if (elements.transPlaceholderText) elements.transPlaceholderText.textContent = `Conversation in ${trgName} will appear here...`;
}

// --- Audio Devices ---
function updateAudioSourceUI() {
  const source = elements.audioSourceSelect?.value || 'mic';
  elements.micSelectGroup?.classList.toggle('d-none', source === 'system');
}

async function enumerateAudioDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter(d => d.kind === 'audioinput');

    if (elements.micSelect) {
      elements.micSelect.innerHTML = '<option value="">Default Microphone</option>';
      audioInputs.forEach((device, idx) => {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.textContent = device.label || `Microphone ${idx + 1}`;
        if (device.deviceId === appSettings.deviceId) {
          option.selected = true;
        }
        elements.micSelect.appendChild(option);
      });
    }
  } catch (err) {
    console.warn('[Audio] Device enumeration failed:', err);
  }
}

// --- Recording State Machine ---
function setRecordingState(newState) {
  recordingState = newState;

  // Manage recording session classes for responsive edge-to-edge layout
  if (newState === 'recording' || newState === 'paused') {
    document.body.classList.add('recording-session');
    document.querySelector('.mobile-app-wrapper')?.classList.add('recording-session');
    if (newState === 'recording') {
      document.body.classList.add('is-recording');
    } else {
      document.body.classList.remove('is-recording');
    }
  } else {
    document.body.classList.remove('recording-session', 'is-recording');
    document.querySelector('.mobile-app-wrapper')?.classList.remove('recording-session', 'is-recording');
  }

  if (newState === 'idle') {
    elements.controlsIdle?.classList.remove('d-none');
    elements.controlsRecording?.classList.add('d-none');
    elements.controlsPaused?.classList.add('d-none');

    elements.languageSelectorBar?.classList.remove('d-none');
    elements.bottomTabBar?.classList.remove('d-none');

    ui.updateTimerDisplay(elements.timerIdle);
  } else if (newState === 'recording') {
    elements.controlsIdle?.classList.add('d-none');
    elements.controlsRecording?.classList.remove('d-none');
    elements.controlsPaused?.classList.add('d-none');

    // Hide language selector & bottom nav to maximize focus (Screenshot 3)
    elements.languageSelectorBar?.classList.add('d-none');
    elements.bottomTabBar?.classList.add('d-none');

    ui.startTimer(elements.timerRunning);
  } else if (newState === 'paused') {
    elements.controlsIdle?.classList.add('d-none');
    elements.controlsRecording?.classList.add('d-none');
    elements.controlsPaused?.classList.remove('d-none');

    // Show language selector & bottom nav when paused (Screenshot 1)
    elements.languageSelectorBar?.classList.remove('d-none');
    elements.bottomTabBar?.classList.remove('d-none');

    ui.pauseTimer();
    ui.updateTimerDisplay(elements.timerPaused);
  }
}

// --- Start, Pause, Resume, Discard, Done ---
async function startTranslation(isResume = false) {
  if (!soniox.getApiKey()) {
    ui.showToast('Please enter your Soniox API Key in Settings first.', 'warning');
    if (modals.settings) modals.settings.show();
    return;
  }

  const config = {
    region: appSettings.region || 'us',
    model: appSettings.model,
    enableSpeakerDiarization: appSettings.enableSpeakerDiarization,
    enableLanguageIdentification: appSettings.enableLanguageIdentification,
    enableEndpointDetection: appSettings.enableEndpointDetection,
    echoCancellation: appSettings.echoCancellation,
    noiseSuppression: appSettings.noiseSuppression,
    autoGainControl: appSettings.autoGainControl,
    deviceId: appSettings.deviceId || undefined,
    audioSource: appSettings.audioSource || 'mic',
    append: isResume,
  };

  // Transcribe mode is plain speech-to-text: no translation requested
  if (!isTranscribeMode()) {
    config.translation = {
      type: 'one_way',
      target_language: appSettings.targetLanguage || 'en'
    };
  }

  // Add source language hints if specified
  const hints = [...(appSettings.languageHints || [])];
  if (appSettings.sourceLanguage && appSettings.sourceLanguage !== 'any') {
    if (!hints.includes(appSettings.sourceLanguage)) {
      hints.unshift(appSettings.sourceLanguage);
    }
  }
  if (hints.length > 0) {
    config.languageHints = hints;
  }

  if (appSettings.customTerms && appSettings.customTerms.trim()) {
    const terms = appSettings.customTerms.split(',').map(s => s.trim()).filter(Boolean);
    if (terms.length > 0) {
      config.context = { terms };
    }
  }

  try {
    if (!isResume) {
      ui.resetTimer(elements.timerRunning);
    }
    setRecordingState('recording');
    await soniox.startTranscription(config);
  } catch (err) {
    console.error('Failed to start transcription:', err);
    setRecordingState('idle');
  }
}

function pauseTranslation() {
  if (soniox.isActive()) {
    soniox.stop();
  }
  setRecordingState('paused');
  ui.showToast('Recording paused', 'info');
}

function resumeTranslation() {
  startTranslation(true);
}

function discardTranslation() {
  if (soniox.isActive()) {
    soniox.cancel();
  }
  soniox.clearTokens();
  ui.resetTimer(elements.timerIdle);
  renderPanes();
  setRecordingState('idle');
  ui.showToast('Session discarded', 'info');
}

function doneTranslation() {
  if (soniox.isActive()) {
    soniox.finalize();
  }
  saveSessionToHistory();
  ui.resetTimer(elements.timerIdle);
  setRecordingState('idle');
  ui.showToast(`${isTranscribeMode() ? 'Transcript' : 'Translation'} completed & saved to History!`, 'success');
}

// --- History Persistence ---
function saveCurrentRecordingToHistory() {
  const all = [...soniox.finalTokens, ...soniox.nonFinalTokens];
  const origTokens = all.filter(t => t.translation_status !== 'translation');
  const transTokens = all.filter(t => t.translation_status === 'translation');

  const origText = origTokens.map(t => t.text).join('').trim();
  const transText = transTokens.map(t => t.text).join('').trim();

  if (!origText && !transText) {
    ui.showToast('No recording to save yet. Record some speech first.', 'warning');
    return;
  }

  const session = {
    id: Date.now(),
    date: new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    sourceLang: LANGUAGE_NAMES[appSettings.sourceLanguage] || 'Any',
    targetLang: LANGUAGE_NAMES[appSettings.targetLanguage] || 'English',
    mode: appSettings.mode,
    origText,
    transText
  };

  try {
    const history = JSON.parse(localStorage.getItem('soniox_history') || '[]');
    if (history.length > 0 && history[0].origText === origText && history[0].transText === transText) {
      ui.showToast('Already saved to History!', 'info');
      return;
    }
    history.unshift(session);
    localStorage.setItem('soniox_history', JSON.stringify(history.slice(0, 50)));

    // Button feedback
    if (elements.btnSaveToHistory) {
      const originalHtml = elements.btnSaveToHistory.innerHTML;
      elements.btnSaveToHistory.innerHTML = '<i class="bi bi-check-lg text-white"></i>';
      setTimeout(() => {
        elements.btnSaveToHistory.innerHTML = originalHtml;
      }, 1500);
    }

    ui.showToast('Recording saved to History!', 'success');
  } catch (e) {
    console.warn('Failed to save session to history:', e);
    ui.showToast('Failed to save to history', 'danger');
  }
}

function saveSessionToHistory() {
  const all = [...soniox.finalTokens, ...soniox.nonFinalTokens];
  if (all.length === 0) return;

  const origTokens = all.filter(t => t.translation_status !== 'translation');
  const transTokens = all.filter(t => t.translation_status === 'translation');

  const origText = origTokens.map(t => t.text).join('').trim();
  const transText = transTokens.map(t => t.text).join('').trim();

  if (!origText && !transText) return;

  const session = {
    id: Date.now(),
    date: new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    sourceLang: LANGUAGE_NAMES[appSettings.sourceLanguage] || 'Any',
    targetLang: LANGUAGE_NAMES[appSettings.targetLanguage] || 'English',
    mode: appSettings.mode,
    origText,
    transText
  };

  try {
    const history = JSON.parse(localStorage.getItem('soniox_history') || '[]');
    history.unshift(session);
    // Keep last 30 sessions
    localStorage.setItem('soniox_history', JSON.stringify(history.slice(0, 30)));
  } catch (e) {
    console.warn('Failed to save session to history:', e);
  }
}

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem('soniox_history') || '[]');
  } catch (e) {
    return [];
  }
}

function renderHistoryList() {
  if (!elements.historyListContainer) return;

  const history = loadHistory();

  if (elements.historyCount) {
    elements.historyCount.textContent = `${history.length} saved conversation${history.length === 1 ? '' : 's'}`;
  }
  elements.clearHistoryBtn?.classList.toggle('d-none', history.length === 0);

  if (history.length === 0) {
    elements.historyListContainer.innerHTML = `
      <div class="history-empty">
        <i class="bi bi-clock-history"></i>
        <h2>No saved conversations yet</h2>
        <p>Tap the save button or finish a recording, and it will appear here.</p>
      </div>
    `;
    return;
  }

  elements.historyListContainer.innerHTML = history.map(item => {
    const isTranscript = item.mode === 'transcribe';
    const badge = isTranscript
      ? `<i class="bi bi-card-text"></i> Transcript · ${ui.escapeHtml(item.sourceLang)}`
      : `${ui.escapeHtml(item.sourceLang)} <i class="bi bi-arrow-right"></i> ${ui.escapeHtml(item.targetLang)}`;
    return `
    <article class="history-card" data-id="${ui.escapeHtml(String(item.id))}">
      <header class="history-card-head">
        <span class="history-lang-badge">${badge}</span>
        <span class="history-date">${ui.escapeHtml(item.date)}</span>
      </header>
      <div class="history-card-body">
        <div class="history-block">
          <span class="pane-title">${isTranscript ? 'Transcript' : 'Original'}</span>
          <p>${ui.escapeHtml(item.origText || '(No speech)')}</p>
        </div>
        ${isTranscript ? '' : `
        <div class="history-block history-block-trans">
          <span class="pane-title">Translation</span>
          <p>${ui.escapeHtml(item.transText || '(No translation)')}</p>
        </div>`}
      </div>
      <footer class="history-card-actions">
        <button type="button" class="history-action-btn" data-action="copy-orig"><i class="bi bi-copy"></i> ${isTranscript ? 'Copy' : 'Original'}</button>
        ${isTranscript ? '' : '<button type="button" class="history-action-btn" data-action="copy-trans"><i class="bi bi-copy"></i> Translation</button>'}
        <button type="button" class="history-action-btn history-action-danger" data-action="delete" aria-label="Delete conversation"><i class="bi bi-trash3"></i></button>
      </footer>
    </article>
  `;
  }).join('');
}

function handleHistoryAction(e) {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const card = btn.closest('.history-card');
  const id = card?.dataset.id;
  const history = loadHistory();
  const item = history.find(h => String(h.id) === id);
  if (!item) return;

  const action = btn.dataset.action;
  if (action === 'copy-orig') {
    ui.copyToClipboard(item.origText || '', 'Original copied!');
  } else if (action === 'copy-trans') {
    ui.copyToClipboard(item.transText || '', 'Translation copied!');
  } else if (action === 'delete') {
    const remaining = history.filter(h => String(h.id) !== id);
    localStorage.setItem('soniox_history', JSON.stringify(remaining));
    renderHistoryList();
    ui.showToast('Conversation deleted', 'info');
  }
}

// --- View Switching (History / Transcribe / Translator) ---
function isTranscribeMode() {
  return appSettings.mode === 'transcribe';
}

function applyModeClass() {
  document.body.classList.toggle('mode-transcribe', isTranscribeMode());
}

function switchView(view) {
  const isHistory = view === 'history';

  // Transcribe and Translator share the live sheet; switching between them changes the session type
  if (!isHistory) {
    const mode = view === 'transcribe' ? 'transcribe' : 'translate';
    if (mode !== appSettings.mode) {
      if (recordingState !== 'idle') {
        ui.showToast('Finish or discard the current session before switching modes.', 'warning');
        return;
      }
      appSettings.mode = mode;
      localStorage.setItem('soniox_translator_settings', JSON.stringify(appSettings));
      applyModeClass();
      renderPanes();
    }
  }

  if (isHistory) renderHistoryList();
  document.body.classList.toggle('view-history', isHistory);
  const activeTab = isHistory ? 'history' : (isTranscribeMode() ? 'transcribe' : 'translator');
  [
    [elements.tabHistory, 'history'],
    [elements.tabTranscribe, 'transcribe'],
    [elements.tabTranslator, 'translator'],
  ].forEach(([tab, name]) => {
    tab?.classList.toggle('active', name === activeTab);
    tab?.setAttribute('aria-selected', String(name === activeTab));
  });
  elements.paneOptionsMenu?.classList.add('d-none');
}

// --- Text Size Modal UI Synchronization ---
function syncTextSizeModalUI() {
  const currentSize = ui.getFontSize();
  if (elements.textSizeValueDisplay) elements.textSizeValueDisplay.textContent = `${currentSize}px`;
  if (elements.textSizeSlider) elements.textSizeSlider.value = currentSize;

  elements.btnPresetSmall?.classList.toggle('active', currentSize === 14);
  elements.btnPresetDefault?.classList.toggle('active', currentSize === 18);
  elements.btnPresetLarge?.classList.toggle('active', currentSize === 24);
}

// --- Rendering Panes ---
// Soniox can deliver many results per second; coalesce them into at most one
// DOM update per animation frame (and none while the tab is hidden).
let renderScheduled = false;

function renderPanes() {
  if (renderScheduled) return;
  renderScheduled = true;
  requestAnimationFrame(() => {
    renderScheduled = false;
    renderPanesNow();
  });
}

function renderPanesNow() {
  const trgName = LANGUAGE_NAMES[appSettings.targetLanguage] || 'English';
  ui.renderTranslationPanes(
    elements.origTranslateContainer,
    elements.targetTranslateContainer,
    soniox.finalTokens,
    soniox.nonFinalTokens,
    {
      enableSpeakerDiarization: appSettings.enableSpeakerDiarization,
      targetLangName: trgName
    }
  );
}

// --- Soniox Callbacks ---
function setupSonioxCallbacks() {
  soniox.on('partialResult', () => {
    renderPanes();
  });

  soniox.on('finished', () => {
    if (recordingState === 'recording') {
      setRecordingState('paused');
    }
  });

  soniox.on('error', ({ status, message }) => {
    if (status === 'api_key_missing' || status === 'api_key_invalid') {
      if (modals.settings) modals.settings.show();
    }
    ui.showToast(`Error: ${message || status}`, 'danger');
    setRecordingState('idle');
  });
}

// --- Event Listeners ---
function setupEventListeners() {
  // Action Buttons
  elements.btnStartListening?.addEventListener('click', () => startTranslation(false));
  elements.btnPauseRecording?.addEventListener('click', () => pauseTranslation());
  elements.btnResumeRecording?.addEventListener('click', () => resumeTranslation());
  elements.btnDiscardRecording?.addEventListener('click', () => discardTranslation());
  elements.btnDoneRecording?.addEventListener('click', () => doneTranslation());

  // Settings Modal Triggers
  elements.btnOpenSettings?.addEventListener('click', () => {
    if (modals.settings) modals.settings.show();
  });

  // Language Dropdowns
  elements.sourceLangSelect?.addEventListener('change', onLanguageChange);
  elements.targetLangSelect?.addEventListener('change', onLanguageChange);

  elements.audioSourceSelect?.addEventListener('change', updateAudioSourceUI);


  // Save to History Button Trigger
  elements.btnSaveToHistory?.addEventListener('click', () => {
    saveCurrentRecordingToHistory();
  });

  const getTokens = () => [...soniox.finalTokens, ...soniox.nonFinalTokens];

  elements.exportTxtBtn?.addEventListener('click', () => {
    ui.exportToTxt(getTokens(), `soniox-translation-${Date.now()}.txt`);
    if (modals.export) modals.export.hide();
  });
  elements.exportSrtBtn?.addEventListener('click', () => {
    ui.exportToSrt(getTokens(), `soniox-translation-${Date.now()}.srt`);
    if (modals.export) modals.export.hide();
  });
  elements.exportJsonBtn?.addEventListener('click', () => {
    ui.exportToJson(getTokens(), `soniox-translation-${Date.now()}.json`);
    if (modals.export) modals.export.hide();
  });

  // Bottom Tabs
  elements.tabHistory?.addEventListener('click', () => switchView('history'));
  elements.historyListContainer?.addEventListener('click', handleHistoryAction);
  elements.clearHistoryBtn?.addEventListener('click', () => {
    if (!confirm('Delete all saved conversations? This cannot be undone.')) return;
    localStorage.removeItem('soniox_history');
    renderHistoryList();
    ui.showToast('History cleared', 'info');
  });
  elements.tabTranscribe?.addEventListener('click', () => switchView('transcribe'));
  elements.tabTranslator?.addEventListener('click', () => switchView('translator'));

  // Options Menu Popover (Screenshot 1)
  elements.paneOptionsBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    elements.paneOptionsMenu?.classList.toggle('d-none');
  });

  // Close options menu when tapping outside
  document.addEventListener('click', (e) => {
    if (!elements.paneOptionsMenu?.classList.contains('d-none') && !elements.paneOptionsBtn?.contains(e.target)) {
      elements.paneOptionsMenu?.classList.add('d-none');
    }
  });

  elements.menuRotateBtn?.addEventListener('click', () => {
    ui.toggleRotateTranscription(elements.origTranslateContainer);
    elements.paneOptionsMenu?.classList.add('d-none');
  });

  elements.menuCopyOrigBtn?.addEventListener('click', () => {
    const all = [...soniox.finalTokens, ...soniox.nonFinalTokens];
    const origTokens = all.filter(t => t.translation_status !== 'translation');
    const text = origTokens.map(t => t.text).join('');
    ui.copyToClipboard(text, 'Original text copied!');
    elements.paneOptionsMenu?.classList.add('d-none');
  });

  elements.menuCopyTransBtn?.addEventListener('click', () => {
    const all = [...soniox.finalTokens, ...soniox.nonFinalTokens];
    const transTokens = all.filter(t => t.translation_status === 'translation');
    const text = transTokens.map(t => t.text).join('');
    const trgName = LANGUAGE_NAMES[appSettings.targetLanguage] || 'English';
    ui.copyToClipboard(text, `${trgName} translation copied!`);
    elements.paneOptionsMenu?.classList.add('d-none');
  });

  elements.menuTextSizeBtn?.addEventListener('click', () => {
    elements.paneOptionsMenu?.classList.add('d-none');
    syncTextSizeModalUI();
    if (modals.textSize) modals.textSize.show();
  });

  elements.textSizeSlider?.addEventListener('input', (e) => {
    const size = parseInt(e.target.value, 10);
    ui.setFontSize(size);
    syncTextSizeModalUI();
  });

  elements.btnPresetSmall?.addEventListener('click', () => {
    ui.setFontSize(14);
    syncTextSizeModalUI();
  });

  elements.btnPresetDefault?.addEventListener('click', () => {
    ui.setFontSize(18);
    syncTextSizeModalUI();
  });

  elements.btnPresetLarge?.addEventListener('click', () => {
    ui.setFontSize(24);
    syncTextSizeModalUI();
  });

  // Save Settings Modal
  elements.saveApiKeyBtn?.addEventListener('click', () => {
    const key = elements.apiKeyInput?.value || '';
    soniox.setApiKey(key);
    saveCurrentSettings();
    ui.showToast('Settings saved!', 'success');
    if (modals.settings) modals.settings.hide();
  });

  elements.toggleApiKeyVisibility?.addEventListener('click', () => {
    if (!elements.apiKeyInput) return;
    const isPw = elements.apiKeyInput.type === 'password';
    elements.apiKeyInput.type = isPw ? 'text' : 'password';
    elements.toggleApiKeyVisibility.innerHTML = isPw ? '<i class="bi bi-eye-slash"></i>' : '<i class="bi bi-eye"></i>';
  });

  // Keyboard Shortcuts (Space to toggle, Escape to cancel)
  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      if (recordingState === 'idle') startTranslation(false);
      else if (recordingState === 'recording') pauseTranslation();
      else if (recordingState === 'paused') resumeTranslation();
    } else if (e.key === 'Escape') {
      if (recordingState === 'recording' || recordingState === 'paused') {
        e.preventDefault();
        discardTranslation();
      }
    }
  });
}
