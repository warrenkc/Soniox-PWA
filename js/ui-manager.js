/**
 * UIManager
 * Handles UI updates, dual-pane translation rendering, speaker grouping,
 * text rotation, text sizing, exports, and mobile toasts.
 */

export class UIManager {
  constructor() {
    this.fontSizes = [14, 18, 24];
    this.fontSize = parseInt(localStorage.getItem('soniox_font_size') || '18', 10);
    this.startTime = null;
    this.timerInterval = null;
    this.accumulatedSeconds = 0;
    this.isRotated = false;

    this.speakerColors = [
      { bg: 'speaker-badge-green', text: '' },
      { bg: 'speaker-badge-blue', text: '' },
      { bg: 'speaker-badge-amber', text: '' },
      { bg: 'speaker-badge-purple', text: '' },
    ];
  }

  init() {
    this.applyFontSize();
    this.setupAutoScrollDetection();
  }

  // --- Timer Methods ---
  startTimer(timerElement) {
    this.stopTimer();
    this.startTime = Date.now();
    this.updateTimerDisplay(timerElement);
    this.timerInterval = setInterval(() => {
      this.updateTimerDisplay(timerElement);
    }, 1000);
  }

  pauseTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    if (this.startTime) {
      this.accumulatedSeconds += Math.floor((Date.now() - this.startTime) / 1000);
      this.startTime = null;
    }
  }

  stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  resetTimer(timerElement) {
    this.stopTimer();
    this.startTime = null;
    this.accumulatedSeconds = 0;
    if (timerElement) {
      timerElement.textContent = '0:00';
    }
  }

  getElapsedSeconds() {
    let current = this.accumulatedSeconds;
    if (this.startTime) {
      current += Math.floor((Date.now() - this.startTime) / 1000);
    }
    return current;
  }

  updateTimerDisplay(timerElement) {
    if (!timerElement) return;
    const total = this.getElapsedSeconds();
    const mins = Math.floor(total / 60);
    const secs = (total % 60).toString().padStart(2, '0');
    timerElement.textContent = `${mins}:${secs}`;
  }

  // --- Font Sizing & Rotation ---
  setFontSize(size) {
    this.fontSize = Math.min(32, Math.max(12, parseInt(size, 10) || 18));
    localStorage.setItem('soniox_font_size', this.fontSize);
    this.applyFontSize();
    return this.fontSize;
  }

  getFontSize() {
    return this.fontSize;
  }

  cycleFontSize() {
    const idx = this.fontSizes.indexOf(this.fontSize);
    const nextIdx = (idx + 1) % this.fontSizes.length;
    return this.setFontSize(this.fontSizes[nextIdx]);
  }

  applyFontSize() {
    const containers = document.querySelectorAll('.transcript-content');
    containers.forEach(el => {
      el.style.fontSize = `${this.fontSize}px`;
      el.style.lineHeight = '1.65';
    });
  }

  toggleRotateTranscription(paneElement) {
    if (!paneElement) return false;
    this.isRotated = !this.isRotated;
    paneElement.classList.toggle('pane-rotated', this.isRotated);
    this.showToast(this.isRotated ? 'Text rotated for opposite viewer' : 'Text restored to normal', 'info');
    return this.isRotated;
  }

  // --- Auto-Scroll Detection ---
  // Each pane "follows" the live text only while the user is at the bottom.
  // Scrolling up pauses following for that pane; scrolling back to the bottom
  // (or tapping the jump button) resumes it.
  setupAutoScrollDetection() {
    const containers = document.querySelectorAll('.transcript-scrollable');
    containers.forEach(container => {
      container._follow = true;
      container._lastScrollTop = container.scrollTop;

      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'jump-latest-btn';
      jumpBtn.setAttribute('aria-label', 'Jump to latest');
      jumpBtn.innerHTML = '<i class="bi bi-arrow-down"></i><span>Latest</span>';
      jumpBtn.hidden = true;
      jumpBtn.addEventListener('click', () => {
        container._follow = true;
        container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
        this.updateJumpButton(container);
      });
      container.parentElement?.appendChild(jumpBtn);
      container._jumpBtn = jumpBtn;

      container.addEventListener('scroll', () => {
        const top = container.scrollTop;
        if (this.isAtBottom(container)) {
          container._follow = true;
        } else if (top < container._lastScrollTop - 2) {
          // Moved upward and away from the bottom: the user is reading back.
          container._follow = false;
        }
        container._lastScrollTop = top;
        this.updateJumpButton(container);
      }, { passive: true });
    });
  }

  isAtBottom(container, threshold = 40) {
    return container.scrollHeight - container.scrollTop - container.clientHeight < threshold;
  }

  updateJumpButton(container) {
    const btn = container?._jumpBtn;
    if (!btn) return;
    const overflowing = container.scrollHeight > container.clientHeight + 1;
    btn.hidden = container._follow !== false || !overflowing;
  }

  resetFollow(container) {
    if (!container) return;
    container._follow = true;
    this.updateJumpButton(container);
  }

  scrollToBottom(container) {
    if (!container) return;
    if (container._follow !== false) {
      // Instant jump so the smooth-scroll animation doesn't lag behind new text.
      container.scrollTo({ top: container.scrollHeight, behavior: 'instant' });
      container._lastScrollTop = container.scrollTop;
    }
    this.updateJumpButton(container);
  }

  // --- Dual-Pane Translation Rendering (incremental) ---
  // Final tokens are append-only, so each one is written to the DOM exactly once.
  // Only the short interim (non-final) tail is replaced on each update. This keeps
  // per-result work tiny instead of rebuilding both panes' HTML for the whole session.
  renderTranslationPanes(origContainer, transContainer, finalTokens, nonFinalTokens, options = {}) {
    const diarizeSetting = !!options.enableSpeakerDiarization;
    const origPlaceholder = 'Transcribed text will appear here...';
    const transPlaceholder = `Conversation in ${options.targetLangName || 'English'} will appear here...`;

    let st = this._renderState;
    const needsReset = !st
      || st.finalsRef !== finalTokens
      || finalTokens.length < st.processed
      || st.diarizeSetting !== diarizeSetting
      || st.orig.container !== origContainer
      || st.trans.container !== transContainer;

    if (needsReset) {
      st = this._renderState = {
        finalsRef: finalTokens,
        processed: 0,
        diarizeSetting,
        diarized: false,
        activeSpeaker: '1',
        orig: this._createPane(origContainer, origPlaceholder),
        trans: this._createPane(transContainer, transPlaceholder),
      };
    }
    st.orig.placeholder = origPlaceholder;
    st.trans.placeholder = transPlaceholder;

    // Switch to speaker layout the first time a speaker shows up (rebuild once).
    if (diarizeSetting && !st.diarized && this._anySpeaker(st, finalTokens, nonFinalTokens)) {
      st.diarized = true;
      st.processed = 0;
      st.activeSpeaker = '1';
      st.orig = this._createPane(origContainer, origPlaceholder);
      st.trans = this._createPane(transContainer, transPlaceholder);
    }

    // 1) Append only the new final tokens.
    if (finalTokens.length > st.processed) {
      const newTokens = finalTokens.slice(st.processed);
      const resolved = this._resolveSpeakers(newTokens, st.activeSpeaker);
      st.activeSpeaker = resolved.activeSpeaker;
      this._appendFinals(st.orig, resolved.orig, st.diarized);
      this._appendFinals(st.trans, resolved.trans, st.diarized);
      st.processed = finalTokens.length;
    }

    // 2) Replace the interim tail.
    const interim = this._resolveSpeakers(nonFinalTokens || [], st.activeSpeaker);
    this._setInterim(st.orig, interim.orig, st.diarized);
    this._setInterim(st.trans, interim.trans, st.diarized);

    if (finalTokens.length === 0 && (!nonFinalTokens || nonFinalTokens.length === 0)) {
      // Fresh / cleared session: go back to following live text.
      this.resetFollow(origContainer);
      this.resetFollow(transContainer);
    }

    this.scrollToBottom(origContainer);
    this.scrollToBottom(transContainer);
  }

  _anySpeaker(st, finals, nonFinals) {
    // Matches the previous behaviour: translation tokens inherit a speaker, so any
    // translation token (or any token carrying a speaker) enables the speaker layout.
    const check = (t) => t.speaker != null || t.translation_status === 'translation';
    for (let i = st.processed; i < finals.length; i++) if (check(finals[i])) return true;
    if (nonFinals) for (const t of nonFinals) if (check(t)) return true;
    return false;
  }

  // Splits tokens into original/translation and fills in inherited speakers
  // for translation tokens, without mutating the SDK's token objects.
  _resolveSpeakers(tokens, activeSpeaker) {
    const orig = [];
    const trans = [];
    for (const t of tokens) {
      let speaker = t.speaker;
      if (speaker != null) {
        activeSpeaker = speaker;
      } else if (t.translation_status === 'translation') {
        speaker = activeSpeaker;
      }
      const item = { text: t.text || '', speaker: speaker ?? '1' };
      (t.translation_status === 'translation' ? trans : orig).push(item);
    }
    return { orig, trans, activeSpeaker };
  }

  // Groups consecutive items by speaker into [{ speaker, text }]
  _runs(items) {
    const runs = [];
    let cur = null;
    for (const it of items) {
      if (!cur || cur.speaker !== it.speaker) {
        cur = { speaker: it.speaker, text: '' };
        runs.push(cur);
      }
      cur.text += it.text;
    }
    return runs;
  }

  _createPane(container, placeholder) {
    const pane = {
      container, placeholder, shownPlaceholder: null,
      body: null, finalCount: 0, last: null, plainFinal: null, plainInterim: null, tempSegments: [],
    };
    if (container) this._showPlaceholder(pane);
    return pane;
  }

  _showPlaceholder(pane) {
    if (!pane.container) return;
    pane.container.innerHTML = `<div class="empty-state-text"><span>${this.escapeHtml(pane.placeholder)}</span></div>`;
    pane.shownPlaceholder = pane.placeholder;
    pane.body = null;
    pane.last = null;
    pane.plainFinal = null;
    pane.plainInterim = null;
    pane.tempSegments = [];
  }

  _ensureBody(pane, diarized) {
    if (pane.body) return;
    pane.container.textContent = '';
    pane.shownPlaceholder = null;
    const body = document.createElement('div');
    if (diarized) {
      body.className = 'diarized-flow';
    } else {
      body.className = 'pane-text-body';
      pane.plainFinal = document.createElement('span');
      pane.plainFinal.className = 'final-words';
      pane.plainFinal.appendChild(document.createTextNode(''));
      pane.plainInterim = document.createElement('span');
      pane.plainInterim.className = 'interim-words';
      pane.plainInterim.hidden = true;
      body.append(pane.plainFinal, ' ', pane.plainInterim);
    }
    pane.container.appendChild(body);
    pane.body = body;
  }

  _createSegment(speaker) {
    const speakerNum = parseInt(speaker, 10) || 1;
    const color = this.speakerColors[(speakerNum - 1) % this.speakerColors.length];
    const el = document.createElement('div');
    el.className = 'speaker-segment mb-2';
    el.innerHTML = `
      <div class="speaker-pill-wrapper mb-1">
        <span class="badge ${color.bg} rounded-pill py-1 px-2 speaker-badge">Speaker ${this.escapeHtml(speaker)}</span>
      </div>
      <div class="speaker-speech"><span class="final-words"></span> <span class="interim-words" hidden></span></div>`;
    const finalEl = el.querySelector('.final-words');
    finalEl.appendChild(document.createTextNode(''));
    return { speaker, el, finalEl, interimEl: el.querySelector('.interim-words') };
  }

  _appendFinals(pane, items, diarized) {
    if (!pane.container || items.length === 0) return;
    this._clearInterim(pane);
    this._ensureBody(pane, diarized);
    pane.finalCount += items.length;

    if (!diarized) {
      pane.plainFinal.firstChild.appendData(items.map(i => i.text).join(''));
      return;
    }
    for (const run of this._runs(items)) {
      if (!pane.last || pane.last.speaker !== run.speaker) {
        pane.last = this._createSegment(run.speaker);
        pane.body.appendChild(pane.last.el);
      }
      pane.last.finalEl.firstChild.appendData(run.text);
    }
  }

  _clearInterim(pane) {
    for (const seg of pane.tempSegments) seg.el.remove();
    pane.tempSegments = [];
    if (pane.last && !pane.last.interimEl.hidden) {
      pane.last.interimEl.textContent = '';
      pane.last.interimEl.hidden = true;
    }
    if (pane.plainInterim && !pane.plainInterim.hidden) {
      pane.plainInterim.textContent = '';
      pane.plainInterim.hidden = true;
    }
  }

  _setInterim(pane, items, diarized) {
    if (!pane.container) return;

    if (pane.finalCount === 0 && items.length === 0) {
      if (pane.body || pane.shownPlaceholder !== pane.placeholder) this._showPlaceholder(pane);
      return;
    }

    this._ensureBody(pane, diarized);

    if (!diarized) {
      const text = items.map(i => i.text).join('');
      if (pane.plainInterim.textContent !== text) pane.plainInterim.textContent = text;
      pane.plainInterim.hidden = !text;
      return;
    }

    this._clearInterim(pane);
    this._runs(items).forEach((run, idx) => {
      if (idx === 0 && pane.last && pane.last.speaker === run.speaker) {
        pane.last.interimEl.textContent = run.text;
        pane.last.interimEl.hidden = !run.text;
      } else {
        const seg = this._createSegment(run.speaker);
        seg.interimEl.textContent = run.text;
        seg.interimEl.hidden = !run.text;
        pane.body.appendChild(seg.el);
        pane.tempSegments.push(seg);
      }
    });
  }

  // --- Copy Utilities ---
  async copyToClipboard(text, customMessage = 'Copied to clipboard!') {
    if (!text || !text.trim()) {
      this.showToast('No text to copy', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(text.trim());
      this.showToast(customMessage, 'success');
    } catch (err) {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = text.trim();
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try {
        document.execCommand('copy');
        this.showToast(customMessage, 'success');
      } catch (e) {
        this.showToast('Could not copy to clipboard', 'danger');
      }
      document.body.removeChild(ta);
    }
  }

  // --- Export Utilities ---
  exportToTxt(tokens, filename = 'soniox-translation.txt') {
    let output = '';
    let currentSpeaker = null;

    for (const t of tokens) {
      if (t.speaker !== undefined && t.speaker !== currentSpeaker) {
        currentSpeaker = t.speaker;
        output += `\n\n[Speaker ${currentSpeaker}]: `;
      }
      output += t.text;
    }

    this._downloadFile(output.trim(), filename, 'text/plain;charset=utf-8');
  }

  exportToJson(tokens, filename = 'soniox-translation.json') {
    const data = JSON.stringify({
      exportedAt: new Date().toISOString(),
      tokensCount: tokens.length,
      tokens: tokens
    }, null, 2);
    this._downloadFile(data, filename, 'application/json;charset=utf-8');
  }

  exportToSrt(tokens, filename = 'soniox-translation.srt') {
    let srt = '';
    let subtitleIndex = 1;
    let currentChunk = [];
    let chunkStart = null;
    let chunkEnd = null;

    const finalizeChunk = () => {
      if (currentChunk.length === 0) return;
      const text = currentChunk.map(t => t.text).join('').trim();
      if (text && chunkStart != null && chunkEnd != null) {
        srt += `${subtitleIndex}\n`;
        srt += `${this.msToSrtTime(chunkStart)} --> ${this.msToSrtTime(chunkEnd)}\n`;
        srt += `${text}\n\n`;
        subtitleIndex++;
      }
      currentChunk = [];
      chunkStart = null;
      chunkEnd = null;
    };

    for (const token of tokens) {
      if (token.start_ms != null && chunkStart == null) {
        chunkStart = token.start_ms;
      }
      if (token.end_ms != null) {
        chunkEnd = token.end_ms;
      }
      currentChunk.push(token);

      if (currentChunk.length >= 10 || token.text.endsWith('.') || token.text.endsWith('?') || token.text.endsWith('!')) {
        finalizeChunk();
      }
    }
    finalizeChunk();

    this._downloadFile(srt, filename, 'text/plain;charset=utf-8');
  }

  msToSrtTime(ms) {
    const date = new Date(ms);
    const hours = Math.floor(ms / 3600000).toString().padStart(2, '0');
    const minutes = date.getUTCMinutes().toString().padStart(2, '0');
    const seconds = date.getUTCSeconds().toString().padStart(2, '0');
    const millis = date.getUTCMilliseconds().toString().padStart(3, '0');
    return `${hours}:${minutes}:${seconds},${millis}`;
  }

  _downloadFile(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    this.showToast(`Exported ${filename}`, 'info');
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toastEl = document.createElement('div');
    toastEl.className = `toast align-items-center text-bg-${type} border-0 show mb-2 shadow-sm rounded-pill px-3 py-1`;
    toastEl.setAttribute('role', 'alert');
    toastEl.innerHTML = `
      <div class="d-flex align-items-center justify-content-between">
        <div class="toast-body py-1 px-0 small fw-medium">
          ${this.escapeHtml(message)}
        </div>
        <button type="button" class="btn-close btn-close-white btn-sm ms-2" data-bs-dismiss="toast" aria-label="Close"></button>
      </div>
    `;
    container.appendChild(toastEl);

    setTimeout(() => {
      toastEl.classList.remove('show');
      setTimeout(() => toastEl.remove(), 300);
    }, 2800);
  }

  escapeHtml(text) {
    if (!text) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}
