/**
 * SonioxService
 * Runs one transcription at a time through the @soniox/client Web SDK and
 * collects its tokens. The SDK sends the API key in the WebSocket handshake
 * (soniox-api-key subprotocol).
 *
 * Events: 'update' (tokens changed), 'connected', 'reconnecting', 'muted',
 * 'unmuted', 'sourceEnded', 'micFallback', 'finished', 'error' ({ status, message }).
 */
import { MediaStreamAudioSource, appError, openAudio } from './audio-capture.js';

const SDK_URL = 'https://unpkg.com/@soniox/client@2.6.0/dist/index.mjs';
const API_KEY_STORAGE = 'soniox_api_key';

// How long to wait for the last words after stopping before giving up.
const STOP_TIMEOUT_MS = 4000;

export class SonioxService {
  constructor() {
    this.apiKey = localStorage.getItem(API_KEY_STORAGE) || '';
    this.finalTokens = [];
    this.nonFinalTokens = [];
    this.listeners = {};

    this.recording = null;
    this.audio = null;
    this.stopping = null;
    this.attempt = 0; // Bumped to abandon a start that is still in progress.
    this.segment = 0;
    this.timeOffset = 0;
    this.segmentStartedAt = 0;

    this.wantsWakeLock = false;
    this.wakeLock = null;
    // The browser drops the wake lock whenever the page is hidden.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.updateWakeLock();
    });
  }

  // --- API key ---
  setApiKey(key) {
    this.apiKey = (key || '').trim();
    if (this.apiKey) localStorage.setItem(API_KEY_STORAGE, this.apiKey);
    else localStorage.removeItem(API_KEY_STORAGE);
  }

  getApiKey() {
    return this.apiKey;
  }

  // --- Events ---
  on(event, callback) {
    (this.listeners[event] ||= []).push(callback);
  }

  emit(event, data) {
    for (const callback of this.listeners[event] || []) {
      try {
        callback(data);
      } catch (err) {
        console.error(`[SonioxService] Listener error on ${event}:`, err);
      }
    }
  }

  // --- Tokens ---
  getTokens() {
    return [...this.finalTokens, ...this.nonFinalTokens];
  }

  setTokens(tokens) {
    this.finalTokens = tokens;
    this.nonFinalTokens = [];
    this.segment = tokens.at(-1)?.segment ?? 0;
  }

  clearTokens() {
    this.setTokens([]);
  }

  /** Later tokens continue on a new line, timed after everything so far. */
  beginSegment() {
    this.keepPendingWords();
    this.segment += 1;
    this.timeOffset = this.finalTokens.reduce((end, t) => Math.max(end, t.end_ms ?? 0), 0);
    this.segmentStartedAt = Date.now();
  }

  /** Words the server never confirmed are still worth keeping. */
  keepPendingWords() {
    if (this.nonFinalTokens.length === 0) return;
    this.finalTokens.push(...this.nonFinalTokens.map((t) => ({ ...t, is_final: true })));
    this.nonFinalTokens = [];
  }

  addResult(result) {
    const pending = [];
    for (const raw of result.tokens || []) {
      const token = { ...raw, segment: this.segment };
      if (token.start_ms != null) {
        token.spoken_at = this.segmentStartedAt + token.start_ms; // Time of day, as epoch ms.
        token.start_ms += this.timeOffset;
      }
      if (token.end_ms != null) token.end_ms += this.timeOffset;
      (token.is_final ? this.finalTokens : pending).push(token);
    }
    this.nonFinalTokens = pending;
    this.emit('update');
  }

  // --- Session lifecycle ---
  /** Fetches the SDK. Called ahead of time so Start is quick. */
  async loadSdk() {
    try {
      return await import(SDK_URL);
    } catch (err) {
      throw appError('sdk_unavailable', 'Could not load the speech service. Check your connection and reload the page.');
    }
  }

  /**
   * Opens the audio source and starts transcribing, adding to existing tokens.
   * Rejects with { status, message }; status 'cancelled' means cancel() was
   * called while it was still starting.
   */
  async start(config) {
    this.cancel();
    const attempt = this.attempt;
    const ensureCurrent = () => {
      if (attempt !== this.attempt) throw appError('cancelled', 'Cancelled');
    };

    let audio = null;
    try {
      audio = await openAudio(config, {
        onEnded: () => { if (this.audio === audio) this.emit('sourceEnded'); },
        onFallback: () => { if (attempt === this.attempt) this.emit('micFallback'); },
      });
      ensureCurrent();
      const { SonioxClient } = await this.loadSdk();
      ensureCurrent();

      this.audio = audio;
      this.beginSegment();
      // 'us' is the SDK's default region. https://docs.soniox.com/stt/data-residency
      const client = new SonioxClient({
        config: {
          api_key: this.apiKey,
          region: config.region && config.region !== 'us' ? config.region : undefined,
        },
      });
      this.recording = client.realtime.record(this.buildRecordOptions(config, audio.stream));
      this.wireRecording(this.recording);
      this.setWakeLock(true);
    } catch (err) {
      audio?.close();
      if (this.audio === audio) this.audio = null;
      ensureCurrent();
      throw err.status ? err : appError('start_failed', err.message || String(err));
    }
  }

  buildRecordOptions(config, stream) {
    const options = {
      model: config.model,
      enable_speaker_diarization: config.enableSpeakerDiarization,
      enable_language_identification: config.enableLanguageIdentification,
      enable_endpoint_detection: config.enableEndpointDetection,
      source: new MediaStreamAudioSource(stream),
      auto_reconnect: true, // Phones lose their connection all the time.
    };
    if (config.languageHints?.length) options.language_hints = config.languageHints;
    if (config.terms?.length) options.context = { terms: config.terms };
    if (config.translation) options.translation = config.translation;
    return options;
  }

  wireRecording(recording) {
    // Ignore events from a recording that has since been replaced.
    const on = (event, handler) => recording.on(event, (data) => {
      if (this.recording === recording) handler(data);
    });

    on('connected', () => this.emit('connected'));
    on('reconnecting', () => this.emit('reconnecting'));
    on('reconnected', () => this.emit('connected'));
    on('session_restart', () => this.beginSegment());
    on('source_muted', () => this.emit('muted'));
    on('source_unmuted', () => this.emit('unmuted'));
    // The SDK already strips the <end>/<fin> marker tokens from results.
    on('result', (result) => this.addResult(result));
    on('finished', () => {
      this.release();
      this.emit('finished');
    });
    on('error', (err) => {
      this.release();
      this.emit('error', describeSdkError(err));
    });
  }

  /**
   * Stops listening right away and resolves once the last words have arrived
   * (or after a timeout, keeping what we have). Never rejects.
   */
  stop() {
    if (this.stopping) return this.stopping;
    const { recording } = this;
    if (!recording) {
      this.cancel();
      return Promise.resolve();
    }

    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(resolve, STOP_TIMEOUT_MS); });
    const stopped = recording.stop().catch((err) => console.warn('[SonioxService] Stop error:', err));
    this.closeAudio();
    this.setWakeLock(false);

    const stopping = Promise.race([stopped, timeout]).then(() => {
      clearTimeout(timer);
      if (this.stopping === stopping) this.stopping = null;
      if (this.recording === recording) this.cancel();
    });
    this.stopping = stopping;
    return stopping;
  }

  /** Ends everything immediately, including a start still in progress. */
  cancel() {
    this.attempt += 1;
    this.stopping = null;
    const { recording } = this;
    this.release();
    try {
      recording?.cancel();
    } catch (err) {
      console.warn('[SonioxService] Cancel error:', err);
    }
  }

  release() {
    this.recording = null;
    this.keepPendingWords();
    this.closeAudio();
    this.setWakeLock(false);
  }

  closeAudio() {
    this.audio?.close();
    this.audio = null;
  }

  // --- Screen wake lock ---
  setWakeLock(wanted) {
    this.wantsWakeLock = wanted;
    this.updateWakeLock();
  }

  async updateWakeLock() {
    if (!this.wantsWakeLock) {
      this.wakeLock?.release().catch(() => {});
      this.wakeLock = null;
      return;
    }
    if (!navigator.wakeLock || (this.wakeLock && !this.wakeLock.released)) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (this.wantsWakeLock) this.wakeLock = lock;
      else lock.release().catch(() => {});
    } catch (err) {
      console.warn('[SonioxService] Screen wake lock not granted:', err);
    }
  }
}

/** Maps an SDK error to the { status, message } shape the app displays. */
function describeSdkError(err) {
  if (err?.status) return err;
  switch (err?.code) {
    case 'auth_error':
      return appError('api_key_invalid', 'Your Soniox API key was rejected. Check the key, and that it belongs to the selected region.');
    case 'quota_exceeded':
      return appError('quota_exceeded', `Soniox usage limit reached: ${err.message}`);
    case 'connection_error':
    case 'network_error':
      return appError('connection_lost', 'Lost the connection to Soniox. Check your internet connection and try again.');
    default:
      return appError(err?.code || 'error', err?.message || String(err));
  }
}
