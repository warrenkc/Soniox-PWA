/**
 * Audio capture: opens the microphone and/or system audio and feeds it to the
 * Soniox SDK. Errors carry a `status` and a message meant to be shown as is.
 */
const RECORDER_TIMESLICE_MS = 60;

export function appError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function isSystemAudioSupported() {
  return !!navigator.mediaDevices?.getDisplayMedia;
}

/**
 * Opens the requested audio source ('mic' | 'system' | 'both').
 * Returns { stream, close() }.
 * onEnded: the source went away by itself (unplugged mic, "Stop sharing").
 * onFallback: the chosen microphone is missing and the default one is used.
 */
export async function openAudio(config, { onEnded, onFallback } = {}) {
  const owned = [];
  let audioContext = null;
  let closed = false;

  const close = () => {
    closed = true;
    owned.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    audioContext?.close().catch(() => {});
    audioContext = null;
  };

  const own = (stream) => {
    owned.push(stream);
    // 'ended' only fires when the source stops by itself, not for track.stop().
    stream.getTracks().forEach((track) => track.addEventListener('ended', () => {
      if (!closed) onEnded?.();
    }));
    return stream;
  };

  try {
    const source = config.audioSource || 'mic';
    if (source === 'mic') {
      return { stream: own(await openMicrophone(config, onFallback)), close };
    }

    const display = own(await openSystemAudio());
    // Audio only: the shared video stays alive but is never recorded.
    const systemStream = new MediaStream(display.getAudioTracks());
    if (source === 'system') return { stream: systemStream, close };

    const mic = own(await openMicrophone(config, onFallback));
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const mix = audioContext.createMediaStreamDestination();
    audioContext.createMediaStreamSource(systemStream).connect(mix);
    audioContext.createMediaStreamSource(mic).connect(mix);
    if (audioContext.state === 'suspended') await audioContext.resume().catch(() => {});
    return { stream: mix.stream, close };
  } catch (err) {
    close();
    throw err;
  }
}

async function openMicrophone(config, onFallback) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw appError('microphone_unavailable', window.isSecureContext
      ? 'This browser cannot record audio. Try a current version of Chrome, Edge, Safari or Firefox.'
      : 'The microphone only works on a secure (https) page.');
  }

  const audio = {
    echoCancellation: config.echoCancellation ?? true,
    noiseSuppression: config.noiseSuppression ?? true,
    autoGainControl: config.autoGainControl ?? true,
    channelCount: 1,
    sampleRate: 44100,
  };

  try {
    if (config.deviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: { ...audio, deviceId: { exact: config.deviceId } },
        });
      } catch (err) {
        if (err.name !== 'OverconstrainedError' && err.name !== 'NotFoundError') throw err;
        const stream = await navigator.mediaDevices.getUserMedia({ audio });
        onFallback?.();
        return stream;
      }
    }
    return await navigator.mediaDevices.getUserMedia({ audio });
  } catch (err) {
    throw describeMicrophoneError(err);
  }
}

function describeMicrophoneError(err) {
  switch (err.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return appError('microphone_denied', 'Microphone access is blocked. Allow it for this site in your browser settings, then try again.');
    case 'NotFoundError':
    case 'OverconstrainedError':
      return appError('microphone_missing', 'No microphone found. Connect one and try again.');
    case 'NotReadableError':
    case 'AbortError':
      return appError('microphone_busy', 'The microphone is not responding. Another app may be using it.');
    default:
      return appError('microphone_error', `Could not open the microphone (${err.message || err.name}).`);
  }
}

async function openSystemAudio() {
  if (!isSystemAudioSupported()) {
    throw appError('system_audio_unsupported', 'This browser cannot capture system audio. Use Chrome or Edge on a computer.');
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true, // Required by most browsers; it is discarded, not sent to Soniox.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: 'include',
      selfBrowserSurface: 'exclude',
      preferCurrentTab: false,
    });
  } catch (err) {
    throw appError('system_audio_denied', 'Screen sharing was cancelled or blocked, so there is no system audio to listen to.');
  }

  if (stream.getAudioTracks().length === 0) {
    stream.getTracks().forEach((track) => track.stop());
    throw appError('system_audio_missing', 'No audio was shared. Pick a tab or entire screen and turn on "Share audio".');
  }
  return stream;
}

/** AudioSource for @soniox/client that records an already open MediaStream. */
export class MediaStreamAudioSource {
  constructor(stream) {
    this.stream = stream;
    this.track = stream.getAudioTracks()[0];
    this.recorder = null;
    this.handlers = null;
    this.onMute = () => this.handlers?.onMuted?.();
    this.onUnmute = () => this.handlers?.onUnmuted?.();
  }

  async start(handlers) {
    if (typeof MediaRecorder === 'undefined') {
      throw appError('recorder_unsupported', 'This browser cannot record audio. Please update it.');
    }
    this.handlers = handlers;
    this.track?.addEventListener('mute', this.onMute);
    this.track?.addEventListener('unmute', this.onUnmute);
    this.startRecorder();
  }

  startRecorder() {
    const { onData, onError } = this.handlers;
    const recorder = new MediaRecorder(this.stream);
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size === 0) return;
      event.data.arrayBuffer().then((chunk) => {
        // A replaced recorder's leftovers would corrupt the new session's audio.
        if (!recorder.replaced) onData(chunk);
      }, onError);
    });
    recorder.addEventListener('error', (event) => {
      onError(new Error(event.error?.message || 'MediaRecorder error'));
    });
    recorder.start(RECORDER_TIMESLICE_MS);
    this.recorder = recorder;
  }

  stopRecorder() {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try { this.recorder.stop(); } catch (e) {}
    }
    this.recorder = null;
  }

  stop() {
    this.stopRecorder();
    this.track?.removeEventListener('mute', this.onMute);
    this.track?.removeEventListener('unmute', this.onUnmute);
  }

  pause() {
    if (this.recorder?.state === 'recording') this.recorder.pause();
  }

  resume() {
    if (this.recorder?.state === 'paused') this.recorder.resume();
  }

  // Called by the SDK when it opens a new session after a lost connection: a
  // fresh recorder gives the server a stream with proper container headers.
  restart() {
    if (!this.recorder) return;
    this.recorder.replaced = true;
    this.stopRecorder();
    this.startRecorder();
  }
}
