/**
 * SonioxService
 * Wraps the @soniox/client Web SDK loaded via CDN.
 * The SDK sends the API key in the WebSocket handshake (soniox-api-key subprotocol).
 * Optimized for mobile speech-to-text and live translation.
 */
import { SonioxClient } from 'https://unpkg.com/@soniox/client@2.6.0/dist/index.mjs';

// Recording states in which a session is in progress.
const ACTIVE_STATES = new Set(['starting', 'connecting', 'recording', 'paused', 'reconnecting', 'stopping']);

const MEDIA_RECORDER_TIMESLICE_MS = 60;

/**
 * AudioSource for @soniox/client that records an existing MediaStream
 * (microphone, system audio, or a mix of both). The stream itself is owned
 * and released by SonioxService.
 */
class MediaStreamAudioSource {
  constructor(stream) {
    this.stream = stream;
    this.recorder = null;
    this.handlers = null;
  }

  async start(handlers) {
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('MediaRecorder is not supported in this browser.');
    }
    this.handlers = handlers;
    this._onMute = () => handlers.onMuted?.();
    this._onUnmute = () => handlers.onUnmuted?.();
    const track = this.stream.getAudioTracks()[0];
    track?.addEventListener('mute', this._onMute);
    track?.addEventListener('unmute', this._onUnmute);
    this._startRecorder();
  }

  _startRecorder() {
    const { onData, onError } = this.handlers;
    const recorder = new MediaRecorder(this.stream);
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) {
        event.data.arrayBuffer().then(onData, (err) => onError(err instanceof Error ? err : new Error(String(err))));
      }
    });
    recorder.addEventListener('error', (event) => {
      onError(new Error(event.error?.message || 'MediaRecorder error'));
    });
    recorder.start(MEDIA_RECORDER_TIMESLICE_MS);
    this.recorder = recorder;
  }

  stop() {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try { this.recorder.stop(); } catch (e) {}
    }
    this.recorder = null;
    const track = this.stream.getAudioTracks()[0];
    track?.removeEventListener('mute', this._onMute);
    track?.removeEventListener('unmute', this._onUnmute);
  }

  pause() {
    if (this.recorder?.state === 'recording') this.recorder.pause();
  }

  resume() {
    if (this.recorder?.state === 'paused') this.recorder.resume();
  }

  // Called by the SDK when it reconnects: a fresh recorder gives the new
  // server session a stream with proper container headers.
  restart() {
    if (!this.recorder) return;
    const old = this.recorder;
    if (old.state !== 'inactive') {
      try { old.stop(); } catch (e) {}
    }
    this._startRecorder();
  }
}

export class SonioxService {
  constructor() {
    this.client = null;
    this.recording = null;
    this.apiKey = localStorage.getItem('soniox_api_key') || '';
    this.state = 'idle';
    this.finalTokens = [];
    this.nonFinalTokens = [];
    this.activeStream = null;
    this.wakeLock = null;

    // Listeners map
    this.listeners = {
      stateChange: [],
      partialResult: [],
      started: [],
      finished: [],
      error: []
    };
  }

  setApiKey(key) {
    this.apiKey = (key || '').trim();
    if (this.apiKey) {
      localStorage.setItem('soniox_api_key', this.apiKey);
    } else {
      localStorage.removeItem('soniox_api_key');
    }
  }

  getApiKey() {
    return this.apiKey;
  }

  on(event, callback) {
    if (this.listeners[event]) {
      this.listeners[event].push(callback);
    }
    return () => this.off(event, callback);
  }

  off(event, callback) {
    if (this.listeners[event]) {
      this.listeners[event] = this.listeners[event].filter(cb => cb !== callback);
    }
  }

  emit(event, data) {
    if (this.listeners[event]) {
      for (const cb of this.listeners[event]) {
        try {
          cb(data);
        } catch (err) {
          console.error(`[SonioxService] Listener error on ${event}:`, err);
        }
      }
    }
  }

  getState() {
    return this.state;
  }

  isActive() {
    return ACTIVE_STATES.has(this.state);
  }

  clearTokens() {
    this.finalTokens = [];
    this.nonFinalTokens = [];
  }

  async startTranscription(config = {}) {
    if (!this.apiKey) {
      const err = new Error('Please enter your Soniox API Key in Settings to start transcription.');
      this.emit('error', { status: 'api_key_missing', message: err.message });
      throw err;
    }

    if (this.isActive()) {
      this.cancel();
    }

    // Only clear previous tokens if not explicitly resuming/appending
    if (!config.append) {
      this.clearTokens();
    } else {
      this.nonFinalTokens = [];
    }

    // Create client instance with API key and data-residency region
    // ('us' is the default region). https://docs.soniox.com/stt/data-residency
    this.client = new SonioxClient({
      config: {
        api_key: this.apiKey,
        region: config.region && config.region !== 'us' ? config.region : undefined,
      },
    });

    // Acquire wake lock to keep screen on while recording
    this._requestWakeLock();

    // Set up audio stream (microphone, system audio, or both mixed)
    try {
      this.activeStream = await this._acquireAudioStream(config);
    } catch (err) {
      this._cleanupMedia();
      this._releaseWakeLock();
      const errorObj = err.status
        ? { status: err.status, message: err.message }
        : {
            status: 'microphone_access_denied',
            message: `Microphone error: ${err.name} - ${err.message}. Please allow microphone access in browser settings.`
          };
      this.emit('error', errorObj);
      throw err;
    }

    const recordOptions = {
      model: config.model || 'stt-rt-v6',
      enable_speaker_diarization: config.enableSpeakerDiarization ?? true,
      enable_language_identification: config.enableLanguageIdentification ?? true,
      enable_endpoint_detection: config.enableEndpointDetection ?? true,
      source: new MediaStreamAudioSource(this.activeStream),
    };

    if (config.languageHints && Array.isArray(config.languageHints) && config.languageHints.length > 0) {
      recordOptions.language_hints = config.languageHints;
    }

    if (config.context && (config.context.terms?.length || config.context.general?.length)) {
      recordOptions.context = config.context;
    }

    if (config.translation) {
      recordOptions.translation = config.translation;
    }

    let recording;
    try {
      recording = this.client.realtime.record(recordOptions);
    } catch (err) {
      this._cleanupMedia();
      this._releaseWakeLock();
      this.emit('error', { status: 'client_start_failed', message: err.message });
      throw err;
    }
    this.recording = recording;

    // Ignore events from a recording that has since been replaced.
    const isCurrent = () => this.recording === recording;

    recording.on('state_change', ({ old_state, new_state }) => {
      if (!isCurrent()) return;
      this.state = new_state;
      this.emit('stateChange', { newState: new_state, oldState: old_state });
    });

    recording.on('connected', () => {
      if (isCurrent()) this.emit('started');
    });

    // The SDK already strips the <end>/<fin> marker tokens from results.
    recording.on('result', (result) => {
      if (!isCurrent()) return;
      const newFinals = [];
      const newNonFinals = [];

      for (const token of result.tokens || []) {
        if (token.is_final) {
          newFinals.push(token);
        } else {
          newNonFinals.push(token);
        }
      }

      if (newFinals.length > 0) {
        this.finalTokens.push(...newFinals);
      }
      this.nonFinalTokens = newNonFinals;

      this.emit('partialResult', {
        result,
        newFinals,
        newNonFinals,
        finalTokens: this.finalTokens,
        nonFinalTokens: this.nonFinalTokens,
        allTokens: [...this.finalTokens, ...this.nonFinalTokens]
      });
    });

    recording.on('finished', () => {
      if (!isCurrent()) return;
      this._cleanupMedia();
      this._releaseWakeLock();
      this.emit('finished');
    });

    recording.on('error', (err) => {
      if (!isCurrent()) return;
      this._cleanupMedia();
      this._releaseWakeLock();
      this.emit('error', SonioxService._describeError(err));
    });
  }

  /** Maps an SDK error to the { status, message } shape the app displays. */
  static _describeError(err) {
    const code = err?.code;
    if (code === 'auth_error') {
      return {
        status: 'api_key_invalid',
        message: 'Your Soniox API key was rejected. Check it, and that it belongs to the selected region, in Settings.',
        errorCode: err.statusCode
      };
    }
    return {
      status: code || 'error',
      message: err?.message || String(err),
      errorCode: err?.statusCode
    };
  }

  stop() {
    if (this.recording && this.isActive()) {
      // Graceful: the SDK sends the remaining audio and waits for final results.
      this.recording.stop().catch((err) => {
        console.warn('[SonioxService] Stop error:', err);
      });
    }
    this._cleanupMedia();
    this._releaseWakeLock();
  }

  cancel() {
    if (this.recording) {
      try {
        this.recording.cancel();
      } catch (err) {
        console.warn('[SonioxService] Cancel error:', err);
      }
    }
    this._cleanupMedia();
    this._releaseWakeLock();
  }

  finalize() {
    if (this.recording && this.isActive()) {
      try {
        this.recording.finalize();
      } catch (err) {
        console.warn('[SonioxService] Finalize error:', err);
      }
    }
  }

  static isSystemAudioSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  }

  async _getMicStream(config) {
    const audioConstraints = {
      echoCancellation: config.echoCancellation ?? true,
      noiseSuppression: config.noiseSuppression ?? true,
      autoGainControl: config.autoGainControl ?? true,
      channelCount: 1,
      sampleRate: 44100
    };
    if (config.deviceId) {
      audioConstraints.deviceId = { exact: config.deviceId };
    }
    return navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
  }

  async _getSystemStream() {
    if (!SonioxService.isSystemAudioSupported()) {
      const e = new Error('System audio capture is not supported in this browser. Use a desktop Chromium browser (Chrome/Edge).');
      e.status = 'system_audio_unsupported';
      throw e;
    }
    let displayStream;
    try {
      // Video is required by most browsers; it is discarded (not sent to Soniox).
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        },
        systemAudio: 'include',
        selfBrowserSurface: 'exclude',
        preferCurrentTab: false
      });
    } catch (err) {
      const e = new Error(`System audio error: ${err.name} - ${err.message}. Sharing was cancelled or blocked.`);
      e.status = 'system_audio_denied';
      throw e;
    }

    if (displayStream.getAudioTracks().length === 0) {
      displayStream.getTracks().forEach((t) => t.stop());
      const e = new Error('No audio was shared. When choosing what to share, pick a tab or entire screen and enable "Share audio" / "Share system audio".');
      e.status = 'system_audio_missing';
      throw e;
    }
    return displayStream;
  }

  /**
   * Returns an audio-only MediaStream for the requested source.
   * config.audioSource: 'mic' (default) | 'system' | 'both'
   */
  async _acquireAudioStream(config) {
    const source = config.audioSource || 'mic';
    this._extraStreams = [];

    if (source === 'mic') {
      return this._getMicStream(config);
    }

    const displayStream = await this._getSystemStream();
    this._extraStreams.push(displayStream);

    // If the user clicks the browser's "Stop sharing" bar, stop transcription.
    displayStream.getTracks().forEach((t) => {
      t.addEventListener('ended', () => {
        if (this.isActive()) this.stop();
      });
    });

    if (source === 'system') {
      // Audio-only stream; the video track stays alive (sharing continues) but isn't recorded.
      return new MediaStream(displayStream.getAudioTracks());
    }

    // 'both': mix microphone + system audio into a single track
    const micStream = await this._getMicStream(config);
    this._extraStreams.push(micStream);

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this._audioContext = new AudioCtx();
    const destination = this._audioContext.createMediaStreamDestination();
    this._audioContext.createMediaStreamSource(new MediaStream(displayStream.getAudioTracks())).connect(destination);
    this._audioContext.createMediaStreamSource(micStream).connect(destination);
    if (this._audioContext.state === 'suspended') {
      try { await this._audioContext.resume(); } catch (e) {}
    }
    return destination.stream;
  }

  _cleanupMedia() {
    if (this.activeStream) {
      try {
        this.activeStream.getTracks().forEach((track) => track.stop());
      } catch (e) {}
      this.activeStream = null;
    }
    if (this._extraStreams) {
      for (const s of this._extraStreams) {
        try {
          s.getTracks().forEach((track) => track.stop());
        } catch (e) {}
      }
      this._extraStreams = [];
    }
    if (this._audioContext) {
      try { this._audioContext.close(); } catch (e) {}
      this._audioContext = null;
    }
  }

  async _requestWakeLock() {
    if ('wakeLock' in navigator && navigator.wakeLock.request) {
      try {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => {
          this.wakeLock = null;
        });
      } catch (err) {
        console.warn('[SonioxService] Screen wake lock not granted:', err);
      }
    }
  }

  _releaseWakeLock() {
    if (this.wakeLock) {
      try {
        this.wakeLock.release();
      } catch (e) {}
      this.wakeLock = null;
    }
  }
}
