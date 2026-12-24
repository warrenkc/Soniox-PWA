/**
 * Soniox Translator PWA
 * Connects the page to the transcription service: session controls, settings,
 * history and exports.
 */
import { SonioxService } from './soniox-service.js';
import { UIManager } from './ui-manager.js';
import { PWAInstaller } from './pwa-install.js';
import { isSystemAudioSupported } from './audio-capture.js';
import { LANGUAGE_NAMES, languageName, parseLanguageHints } from './languages.js';
import { draftStore, historyStore, settingsStore } from './storage.js';
import { groupTokens, joinText, splitTokens, toJson, toSrt, toTxt } from './transcript.js';

const DRAFT_INTERVAL_MS = 2000;

const DEFAULT_SETTINGS = {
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
  customTerms: '',
};

const $ = (id) => document.getElementById(id);

// Settings form controls that map directly to a setting.
const CHECKBOX_SETTINGS = {
  settingDiarization: 'enableSpeakerDiarization',
  settingLangId: 'enableLanguageIdentification',
  settingEndpoint: 'enableEndpointDetection',
  settingEcho: 'echoCancellation',
  settingNoise: 'noiseSuppression',
  settingGain: 'autoGainControl',
};

const soniox = new SonioxService();
const ui = new UIManager();
const pwa = new PWAInstaller(ui);

let settings = loadSettings();
let modals = {};

// The conversation on screen.
let state = 'idle'; // 'idle' | 'connecting' | 'recording' | 'paused' | 'finishing'
let sessionId = null; // History id, so saving the same conversation twice updates it.
let startRun = 0; // Bumped to abandon a start that is still in progress.
let dismissUndo = null;

// Module scripts run once the document is parsed, so the page is ready here.
init();

function init() {
  if (window.bootstrap) {
    modals = {
      settings: new window.bootstrap.Modal($('settingsModal')),
      export: new window.bootstrap.Modal($('exportModal')),
      textSize: new window.bootstrap.Modal($('textSizeModal')),
    };
  }

  applyLaunchMode();
  populateLanguageSelects();
  ui.init();
  pwa.init();
  updateLanguageUI();
  switchView(settings.mode === 'transcribe' ? 'transcribe' : 'translator');
  setupEventListeners();
  setupSonioxCallbacks();
  setState('idle');
  enumerateMicrophones();
  recoverDraft();
  soniox.loadSdk().catch(() => {}); // Preload; a failure is reported on Start.

  if (!soniox.getApiKey()) {
    ui.showToast('Add your Soniox API key to get started', 'info', {
      action: { label: 'Open Settings', onClick: () => modals.settings?.show() },
    });
  }
}

/** Home screen shortcuts open the app with ?mode=transcribe or ?mode=translate-to. */
function applyLaunchMode() {
  const mode = new URLSearchParams(location.search).get('mode');
  if (!mode) return;
  settings.mode = mode === 'transcribe' ? 'transcribe' : 'translate';
  settingsStore.save(settings);
  history.replaceState(null, '', location.pathname);
}

// --- Settings ---
function loadSettings() {
  const loaded = { ...DEFAULT_SETTINGS, ...settingsStore.load() };
  if (loaded.model === 'stt-rt-preview') loaded.model = DEFAULT_SETTINGS.model;
  if (loaded.mode !== 'transcribe') loaded.mode = 'translate';
  if (!LANGUAGE_NAMES[loaded.sourceLanguage]) loaded.sourceLanguage = 'any';
  if (!LANGUAGE_NAMES[loaded.targetLanguage] || loaded.targetLanguage === 'any') loaded.targetLanguage = 'en';
  if (!isSystemAudioSupported()) loaded.audioSource = 'mic';
  return loaded;
}

/** Runs whenever Settings opens, so cancelled edits never linger. */
function fillSettingsForm() {
  $('apiKeyInput').value = soniox.getApiKey();
  $('regionSelect').value = settings.region;
  $('modelSelect').value = settings.model;
  $('audioSourceSelect').value = settings.audioSource;
  $('audioSourceSelect').querySelectorAll('option:not([value="mic"])').forEach((option) => {
    option.disabled = !isSystemAudioSupported();
  });
  for (const [id, key] of Object.entries(CHECKBOX_SETTINGS)) $(id).checked = settings[key];
  $('settingLangHints').value = settings.languageHints.map((code) => languageName(code, code)).join(', ');
  $('settingCustomTerms').value = settings.customTerms;
  updateAudioSourceUI();
  enumerateMicrophones();
}

function saveSettingsForm() {
  const hints = parseLanguageHints($('settingLangHints').value);
  soniox.setApiKey($('apiKeyInput').value);
  settings.region = $('regionSelect').value || DEFAULT_SETTINGS.region;
  settings.model = $('modelSelect').value || DEFAULT_SETTINGS.model;
  settings.audioSource = $('audioSourceSelect').value || DEFAULT_SETTINGS.audioSource;
  settings.deviceId = $('micSelect').value;
  settings.languageHints = hints.codes;
  settings.customTerms = $('settingCustomTerms').value.trim();
  for (const [id, key] of Object.entries(CHECKBOX_SETTINGS)) settings[key] = $(id).checked;

  const saved = settingsStore.save(settings);
  modals.settings?.hide();
  render();
  if (!saved) ui.showToast('Settings could not be saved on this device', 'danger');
  else if (hints.unknown.length) ui.showToast(`Settings saved, but these language hints were not recognized: ${hints.unknown.join(', ')}`, 'warning');
  else ui.showToast('Settings saved', 'success');
}

function populateLanguageSelects() {
  const options = Object.entries(LANGUAGE_NAMES)
    .filter(([code]) => code !== 'any')
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([code, name]) => `<option value="${code}">${name}</option>`)
    .join('');
  $('sourceLangSelect').innerHTML = `<option value="any">${LANGUAGE_NAMES.any}</option>${options}`;
  $('targetLangSelect').innerHTML = options;
}

function onLanguageChange() {
  settings.sourceLanguage = $('sourceLangSelect').value;
  settings.targetLanguage = $('targetLangSelect').value;
  settingsStore.save(settings);
  updateLanguageUI();
  render();
}

function updateLanguageUI() {
  const target = languageName(settings.targetLanguage);
  $('sourceLangSelect').value = settings.sourceLanguage;
  $('targetLangSelect').value = settings.targetLanguage;
  $('transPaneTitle').textContent = `${target} translation`;
  $('menuCopyTransLabel').textContent = `Copy ${target}`;
}

function updateAudioSourceUI() {
  $('micSelectGroup').classList.toggle('d-none', $('audioSourceSelect').value === 'system');
}

async function enumerateMicrophones() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    // Until the microphone is allowed, browsers list devices without id or name.
    const mics = devices.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default');
    const options = [new Option('Default Microphone', '')];
    mics.forEach((mic, i) => options.push(new Option(mic.label || `Microphone ${i + 1}`, mic.deviceId)));
    if (settings.deviceId && !mics.some((mic) => mic.deviceId === settings.deviceId)) {
      options.push(new Option('Your chosen microphone (not connected)', settings.deviceId));
    }
    $('micSelect').replaceChildren(...options);
    $('micSelect').value = settings.deviceId;
  } catch (err) {
    console.warn('[Audio] Device enumeration failed:', err);
  }
}

// --- Session state ---
function setState(newState) {
  state = newState;
  const isLive = state === 'connecting' || state === 'recording';
  document.body.classList.toggle('is-recording', isLive);

  $('controlsIdle').classList.toggle('d-none', state !== 'idle');
  $('controlsRecording').classList.toggle('d-none', !isLive);
  $('controlsPaused').classList.toggle('d-none', state !== 'paused' && state !== 'finishing');
  // Hide everything but the text while listening.
  $('languageSelectorBar').classList.toggle('d-none', isLive);
  $('bottomTabBar').classList.toggle('d-none', isLive);

  $('btnFinishRecording').classList.toggle('d-none', state !== 'recording');
  setRecordingLabel(state === 'connecting' ? 'Connecting…' : 'Pause');
  $('resumeLabel').textContent = state === 'finishing' ? 'Saving…' : 'Resume';
  ['btnDiscardRecording', 'btnResumeRecording', 'btnDoneRecording'].forEach((id) => {
    $(id).disabled = state === 'finishing';
  });

  if (state === 'recording') ui.timer.start();
  else ui.timer.pause();
  render();
}

function setRecordingLabel(text) {
  $('pauseLabel').textContent = text;
}

/** Where to land when listening ends: never drop text that is not saved yet. */
function stopListeningUI() {
  setState(soniox.getTokens().length > 0 ? 'paused' : 'idle');
}

// --- Start, Pause, Finish, Discard ---
function buildSessionConfig() {
  const { sourceLanguage, languageHints } = settings;
  const hints = sourceLanguage === 'any' ? languageHints : [...new Set([sourceLanguage, ...languageHints])];
  return {
    ...settings,
    languageHints: parseLanguageHints(hints.join(',')).codes,
    terms: settings.customTerms.split(/[,\n]/).map((s) => s.trim()).filter(Boolean),
    // Transcribe mode is plain speech-to-text: no translation requested.
    translation: isTranscribeMode() ? null : { type: 'one_way', target_language: settings.targetLanguage },
  };
}

async function startSession({ resume = false } = {}) {
  if (state !== (resume ? 'paused' : 'idle')) return;
  if (!soniox.getApiKey()) {
    ui.showToast('Add your Soniox API key first', 'warning');
    modals.settings?.show();
    return;
  }
  if (!navigator.onLine) {
    ui.showToast('You are offline. Listening needs an internet connection.', 'warning');
    return;
  }

  dismissUndo?.();
  const run = ++startRun;
  if (!resume) {
    sessionId = Date.now();
    soniox.clearTokens();
    ui.timer.set(0);
  }
  setState('connecting');

  try {
    await soniox.stop(); // Resuming quickly: let the last words arrive first.
    if (run !== startRun) return;
    await soniox.start(buildSessionConfig());
    enumerateMicrophones(); // Names are available once the microphone is allowed.
  } catch (err) {
    if (run === startRun && err.status !== 'cancelled') handleError(err);
  }
}

async function pauseSession(message = 'Paused') {
  if (state === 'connecting') {
    startRun += 1;
    soniox.cancel();
    stopListeningUI();
    return;
  }
  if (state !== 'recording') return;
  setState('paused');
  ui.showToast(message);
  await soniox.stop();
  saveDraft();
}

async function finishSession() {
  if (state !== 'recording' && state !== 'paused') return;
  setState('finishing');
  await soniox.stop();

  const entry = buildHistoryEntry();
  if (entry && !historyStore.save(entry)) {
    setState('paused');
    ui.showToast('Could not save: storage on this device is full. Delete old conversations or export this one.', 'danger');
    return;
  }
  draftStore.clear();
  ui.timer.set(0);
  setState('idle');
  if (entry) {
    ui.showToast('Saved to History', 'success', { action: { label: 'View', onClick: () => switchView('history') } });
  } else {
    ui.showToast('Nothing was said, so nothing was saved');
  }
}

function discardSession() {
  if (state !== 'paused') return;
  soniox.cancel();
  const tokens = soniox.getTokens();
  const elapsedMs = ui.timer.totalMs;

  soniox.clearTokens();
  draftStore.clear();
  ui.timer.set(0);
  setState('idle');

  if (tokens.length === 0) return;
  dismissUndo = ui.showToast('Conversation discarded', 'info', {
    action: {
      label: 'Undo',
      onClick: () => {
        soniox.setTokens(tokens);
        ui.timer.set(elapsedMs);
        setState('paused');
        saveDraft();
      },
    },
  });
}

function handleError(err) {
  ui.showToast(err.message || err.status, 'danger');
  if (err.status === 'api_key_invalid') modals.settings?.show();
  if (state === 'connecting' || state === 'recording') stopListeningUI();
  saveDraft();
}

function setupSonioxCallbacks() {
  let renderQueued = false;
  soniox.on('update', () => {
    scheduleDraft();
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      render();
    });
  });

  soniox.on('connected', () => {
    if (state === 'connecting') setState('recording');
    else if (state === 'recording') setRecordingLabel('Pause');
  });
  soniox.on('reconnecting', () => setRecordingLabel('Reconnecting…'));
  soniox.on('muted', () => setRecordingLabel('Mic muted'));
  soniox.on('unmuted', () => setRecordingLabel(state === 'connecting' ? 'Connecting…' : 'Pause'));
  soniox.on('micFallback', () => ui.showToast('Your chosen microphone is not connected. Using the default one.', 'warning'));
  soniox.on('sourceEnded', () => pauseSession('Paused: the audio source was disconnected'));
  soniox.on('finished', () => {
    // The server ended the session on its own (for example, its time limit).
    if (state !== 'recording') return;
    stopListeningUI();
    ui.showToast('The session ended. Tap Resume to continue.', 'warning');
  });
  soniox.on('error', handleError);
}

// --- Saving ---
function buildHistoryEntry() {
  const { original, translation } = splitTokens(soniox.getTokens());
  const origText = joinText(original);
  const transText = isTranscribeMode() ? '' : joinText(translation);
  if (!origText && !transText) return null;
  return {
    id: sessionId,
    date: new Date(sessionId).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    sourceLang: languageName(settings.sourceLanguage),
    targetLang: languageName(settings.targetLanguage),
    mode: settings.mode,
    origText,
    transText,
  };
}

// The conversation in progress is kept on the device, so a closed tab, dead
// battery or crash does not lose it.
let draftTimer = null;

function scheduleDraft() {
  draftTimer ??= setTimeout(saveDraft, DRAFT_INTERVAL_MS);
}

function saveDraft() {
  clearTimeout(draftTimer);
  draftTimer = null;
  if (state === 'idle') return; // Already saved or discarded.
  const entry = buildHistoryEntry();
  if (entry) draftStore.save(entry);
}

function recoverDraft() {
  const draft = draftStore.load();
  if (!draft?.id) return;
  if (!historyStore.save(draft)) return;
  draftStore.clear();
  ui.showToast('Your last conversation was interrupted. It is saved in History.', 'info', {
    action: { label: 'View', onClick: () => switchView('history') },
  });
}

// --- History ---
function renderHistoryList() {
  const items = historyStore.list();
  $('historyCount').textContent = `${items.length} saved conversation${items.length === 1 ? '' : 's'}`;
  $('clearHistoryBtn').classList.toggle('d-none', items.length === 0);

  $('historyListContainer').innerHTML = items.length ? items.map(historyCardHtml).join('') : `
    <div class="history-empty">
      <i class="bi bi-clock-history"></i>
      <h2>No saved conversations yet</h2>
      <p>Finish a recording and it will appear here.</p>
    </div>
  `;
}

function historyCardHtml(item) {
  const esc = (text) => ui.escapeHtml(text);
  const isTranscript = item.mode === 'transcribe';
  const badge = isTranscript
    ? `<i class="bi bi-card-text"></i> Transcript · ${esc(item.sourceLang)}`
    : `${esc(item.sourceLang)} <i class="bi bi-arrow-right"></i> ${esc(item.targetLang)}`;
  return `
    <article class="history-card" data-id="${esc(item.id)}">
      <header class="history-card-head">
        <span class="history-lang-badge">${badge}</span>
        <span class="history-date">${esc(item.date)}</span>
      </header>
      <div class="history-card-body">
        <div class="history-block">
          <span class="pane-title">${isTranscript ? 'Transcript' : 'Original'}</span>
          <p dir="auto">${esc(item.origText || '(No speech)')}</p>
        </div>
        ${isTranscript ? '' : `
        <div class="history-block history-block-trans">
          <span class="pane-title">Translation</span>
          <p dir="auto">${esc(item.transText || '(No translation)')}</p>
        </div>`}
      </div>
      <footer class="history-card-actions">
        <button type="button" class="history-action-btn" data-action="copy-orig"><i class="bi bi-copy"></i> ${isTranscript ? 'Copy' : 'Original'}</button>
        ${isTranscript ? '' : '<button type="button" class="history-action-btn" data-action="copy-trans"><i class="bi bi-copy"></i> Translation</button>'}
        <button type="button" class="history-action-btn history-action-danger" data-action="delete" aria-label="Delete conversation"><i class="bi bi-trash3"></i></button>
      </footer>
    </article>
  `;
}

function handleHistoryAction(e) {
  const action = e.target.closest('[data-action]')?.dataset.action;
  const id = e.target.closest('.history-card')?.dataset.id;
  const item = action && historyStore.list().find((h) => String(h.id) === id);
  if (!item) return;

  if (action === 'copy-orig') ui.copyToClipboard(item.origText, 'Copied');
  if (action === 'copy-trans') ui.copyToClipboard(item.transText, 'Translation copied');
  if (action === 'delete') {
    const restore = historyStore.remove(id);
    renderHistoryList();
    ui.showToast('Conversation deleted', 'info', {
      action: {
        label: 'Undo',
        onClick: () => {
          restore();
          renderHistoryList();
        },
      },
    });
  }
}

function clearHistory() {
  if (!confirm('Delete all saved conversations? This cannot be undone.')) return;
  historyStore.clear();
  renderHistoryList();
  ui.showToast('History cleared');
}

// --- Views (History / Transcribe / Translator) ---
function isTranscribeMode() {
  return settings.mode === 'transcribe';
}

/** Transcribe and Translator share the live sheet; switching changes the session type. */
function switchView(view) {
  const isHistory = view === 'history';
  if (!isHistory) {
    const mode = view === 'transcribe' ? 'transcribe' : 'translate';
    if (mode !== settings.mode) {
      if (state !== 'idle') {
        ui.showToast('Finish or discard this conversation before switching modes.', 'warning');
        return;
      }
      settings.mode = mode;
      settingsStore.save(settings);
    }
    render();
  } else {
    renderHistoryList();
  }

  document.body.classList.toggle('mode-transcribe', isTranscribeMode());
  document.body.classList.toggle('view-history', isHistory);
  for (const [id, name] of [['tabHistory', 'history'], ['tabTranscribe', 'transcribe'], ['tabTranslator', 'translator']]) {
    $(id).classList.toggle('active', name === view);
    $(id).setAttribute('aria-current', name === view ? 'page' : 'false');
  }
  setMenuOpen(false);
}

function render() {
  const { original, translation } = splitTokens(soniox.getTokens());
  const options = { bySpeaker: settings.enableSpeakerDiarization };
  const target = languageName(settings.targetLanguage);
  const [originalHint, translationHint] = {
    connecting: ['Connecting…', ''],
    recording: ['Listening… go ahead and speak.', `The ${target} translation will appear here.`],
  }[state] || ['Tap Start and speak. Your words will appear here.', `The ${target} translation will appear here.`];

  ui.renderPane($('origTranslateContainer'), groupTokens(original, options), originalHint);
  ui.renderPane($('targetTranslateContainer'), groupTokens(translation, options), translationHint);
}

function setMenuOpen(open) {
  $('paneOptionsMenu').classList.toggle('d-none', !open);
  $('paneOptionsBtn').setAttribute('aria-expanded', String(open));
}

function isMenuOpen() {
  return !$('paneOptionsMenu').classList.contains('d-none');
}

// --- Copy & Export ---
function copyPane(which, message) {
  ui.copyToClipboard(joinText(splitTokens(soniox.getTokens())[which]), message);
}

function openExport() {
  if (soniox.getTokens().length === 0) {
    ui.showToast('Nothing to export yet. Record something first.', 'warning');
    return;
  }
  modals.export?.show();
}

function exportAs(format) {
  const tokens = soniox.getTokens();
  const stamp = new Date(sessionId);
  const pad = (n) => String(n).padStart(2, '0');
  const name = `soniox-${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}-${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}`;
  const [content, type] = {
    txt: () => [toTxt(tokens, isTranscribeMode() ? null : languageName(settings.targetLanguage)), 'text/plain'],
    srt: () => [toSrt(tokens), 'text/plain'],
    json: () => [toJson(tokens), 'application/json'],
  }[format]();
  modals.export?.hide();
  ui.downloadFile(content, `${name}.${format}`, type);
}

// --- Text size ---
function setTextSize(size) {
  ui.setFontSize(size);
  syncTextSizeUI();
}

function syncTextSizeUI() {
  const size = ui.getFontSize();
  $('textSizeValueDisplay').textContent = `${size}px`;
  $('textSizeSlider').value = size;
  document.querySelectorAll('.text-size-preset-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.size) === size);
  });
}

// --- Event Listeners ---
function setupEventListeners() {
  const onClick = (id, handler) => $(id).addEventListener('click', handler);

  // Session controls
  onClick('btnStartListening', () => startSession());
  onClick('btnPauseRecording', () => pauseSession());
  onClick('btnFinishRecording', finishSession);
  onClick('btnResumeRecording', () => startSession({ resume: true }));
  onClick('btnDiscardRecording', discardSession);
  onClick('btnDoneRecording', finishSession);
  onClick('btnOpenSettings', () => modals.settings?.show());
  onClick('btnExport', openExport);
  $('sourceLangSelect').addEventListener('change', onLanguageChange);
  $('targetLangSelect').addEventListener('change', onLanguageChange);

  // Tabs & history
  onClick('tabHistory', () => switchView('history'));
  onClick('tabTranscribe', () => switchView('transcribe'));
  onClick('tabTranslator', () => switchView('translator'));
  onClick('historyListContainer', handleHistoryAction);
  onClick('clearHistoryBtn', clearHistory);

  // Options menu: any click, on an item or elsewhere, closes it
  document.addEventListener('click', (e) => {
    setMenuOpen($('paneOptionsBtn').contains(e.target) && !isMenuOpen());
  });
  onClick('menuRotateBtn', () => ui.toggleRotateTranscription($('origTranslateContainer')));
  onClick('menuCopyOrigBtn', () => copyPane('original', 'Text copied'));
  onClick('menuCopyTransBtn', () => copyPane('translation', `${languageName(settings.targetLanguage)} copied`));
  onClick('menuExportBtn', openExport);
  onClick('menuSettingsBtn', () => modals.settings?.show());
  onClick('menuTextSizeBtn', () => {
    syncTextSizeUI();
    modals.textSize?.show();
  });

  // Export & text size sheets
  onClick('exportTxtBtn', () => exportAs('txt'));
  onClick('exportSrtBtn', () => exportAs('srt'));
  onClick('exportJsonBtn', () => exportAs('json'));
  $('textSizeSlider').addEventListener('input', (e) => setTextSize(e.target.value));
  document.querySelectorAll('.text-size-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => setTextSize(btn.dataset.size));
  });

  // Settings
  $('settingsModal').addEventListener('show.bs.modal', fillSettingsForm);
  $('settingsModal').addEventListener('shown.bs.modal', () => {
    if (!soniox.getApiKey()) $('apiKeyInput').focus();
  });
  $('settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    saveSettingsForm();
  });
  $('audioSourceSelect').addEventListener('change', updateAudioSourceUI);
  onClick('toggleApiKeyVisibility', () => {
    const reveal = $('apiKeyInput').type === 'password';
    $('apiKeyInput').type = reveal ? 'text' : 'password';
    $('toggleApiKeyVisibility').innerHTML = `<i class="bi bi-eye${reveal ? '-slash' : ''}"></i>`;
  });
  navigator.mediaDevices?.addEventListener?.('devicechange', enumerateMicrophones);

  // Leaving the page
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveDraft();
  });
  window.addEventListener('pagehide', saveDraft);
  window.addEventListener('beforeunload', (e) => {
    if (state === 'recording' || state === 'finishing') e.preventDefault();
  });

  window.addEventListener('keydown', handleShortcut);
}

/** Space starts, pauses and resumes; Escape closes the menu or pauses. */
function handleShortcut(e) {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (document.querySelector('.modal.show')) return;
  const focused = document.activeElement;

  if (e.key === 'Escape') {
    if (isMenuOpen()) setMenuOpen(false);
    else pauseSession();
    return;
  }

  if (e.code !== 'Space' || document.body.classList.contains('view-history')) return;
  if (focused?.matches('input, textarea, select')) return;
  // Someone moving through the page by keyboard presses buttons with Space.
  if (focused?.matches('button, a') && focused.matches(':focus-visible')) return;
  e.preventDefault();
  if (state === 'idle') startSession();
  else if (state === 'paused') startSession({ resume: true });
  else pauseSession();
}
