/**
 * UIManager
 * Session timer, live transcript panes, text size and rotation, clipboard,
 * file downloads and toasts.
 */
const FONT_SIZE_KEY = 'soniox_font_size';
const DEFAULT_FONT_SIZE = 18;
const SPEAKER_COLORS = ['speaker-badge-green', 'speaker-badge-blue', 'speaker-badge-amber', 'speaker-badge-purple'];
const TOAST_MS = { danger: 9000, warning: 5000 };
const DEFAULT_TOAST_MS = 2800;
const ACTION_TOAST_MS = 8000;

/** Counts recorded time and shows it in every [data-timer] element. */
class SessionTimer {
  constructor() {
    this.elapsedMs = 0;
    this.startedAt = null;
    this.interval = null;
  }

  get totalMs() {
    return this.elapsedMs + (this.startedAt ? Date.now() - this.startedAt : 0);
  }

  start() {
    if (this.startedAt) return;
    this.startedAt = Date.now();
    this.interval = setInterval(() => this.render(), 500);
    this.render();
  }

  pause() {
    this.set(this.totalMs);
  }

  set(ms) {
    clearInterval(this.interval);
    this.startedAt = null;
    this.elapsedMs = ms;
    this.render();
  }

  render() {
    const total = Math.floor(this.totalMs / 1000);
    const pad = (n) => String(n).padStart(2, '0');
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    const text = `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(total % 60)}`;
    document.querySelectorAll('[data-timer]').forEach((el) => { el.textContent = text; });
  }
}

export class UIManager {
  constructor() {
    this.timer = new SessionTimer();
    this.fontSize = parseInt(localStorage.getItem(FONT_SIZE_KEY), 10) || DEFAULT_FONT_SIZE;
    this.isRotated = false;
  }

  init() {
    this.applyFontSize();
    this.setupAutoScrollDetection();
  }

  // --- Font Sizing & Rotation ---
  setFontSize(size) {
    this.fontSize = Math.min(40, Math.max(12, parseInt(size, 10) || DEFAULT_FONT_SIZE));
    localStorage.setItem(FONT_SIZE_KEY, this.fontSize);
    this.applyFontSize();
  }

  getFontSize() {
    return this.fontSize;
  }

  applyFontSize() {
    document.querySelectorAll('.transcript-content').forEach((el) => {
      el.style.fontSize = `${this.fontSize}px`;
    });
  }

  toggleRotateTranscription(paneElement) {
    this.isRotated = !this.isRotated;
    paneElement.classList.toggle('pane-rotated', this.isRotated);
    this.showToast(this.isRotated ? 'Text rotated for the person opposite you' : 'Text back to normal');
  }

  // --- Auto-Scroll ---
  // Each pane "follows" the live text only while the user is at the bottom.
  // Scrolling up pauses following for that pane; scrolling back to the bottom
  // (or tapping the jump button) resumes it.
  setupAutoScrollDetection() {
    document.querySelectorAll('.transcript-scrollable').forEach((container) => {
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
    const overflowing = container.scrollHeight > container.clientHeight + 1;
    container._jumpBtn.hidden = container._follow || !overflowing;
  }

  followLatest(container) {
    if (container._follow) {
      // Instant jump so the smooth-scroll animation doesn't lag behind new text.
      container.scrollTo({ top: container.scrollHeight, behavior: 'instant' });
      container._lastScrollTop = container.scrollTop;
    }
    this.updateJumpButton(container);
  }

  // --- Transcript Rendering ---
  /**
   * Shows groups from groupTokens(). Only the parts that changed are touched, so
   * long sessions stay fast and text someone is selecting to copy stays selected.
   */
  renderPane(container, groups, placeholder) {
    if (groups.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state-text';
      empty.textContent = placeholder;
      container.replaceChildren(empty);
      container._follow = true;
      this.updateJumpButton(container);
      return;
    }

    let flow = container.querySelector('.transcript-flow');
    if (!flow) {
      flow = document.createElement('div');
      flow.className = 'transcript-flow';
      container.replaceChildren(flow);
    }
    while (flow.children.length > groups.length) flow.lastChild.remove();

    groups.forEach((group, i) => {
      const block = flow.children[i] || flow.appendChild(this.createBlock());
      const { badge, time, final, interim, copyBtn } = block._parts;
      const speakerIndex = (parseInt(group.speaker, 10) || 1) - 1;
      badge.hidden = !group.speaker;
      badge.className = `badge rounded-pill speaker-badge ${SPEAKER_COLORS[speakerIndex % SPEAKER_COLORS.length]}`;
      setText(badge, group.speaker ? `Speaker ${group.speaker}` : '');
      const showTime = Boolean(group.speaker) && group.spokenAt != null;
      time.hidden = !showTime;
      setText(time, showTime ? formatTimeOfDay(group.spokenAt) : '');
      setText(final, group.final);
      setText(interim, group.interim);
      copyBtn.hidden = !(group.final + group.interim).trim();
    });
    this.followLatest(container);
  }

  createBlock() {
    const block = document.createElement('div');
    block.className = 'speaker-segment';
    const badge = document.createElement('span');
    const time = document.createElement('span');
    time.className = 'speaker-time';
    const speech = document.createElement('div');
    speech.className = 'speaker-speech';
    speech.dir = 'auto'; // Arabic, Hebrew, Persian and Urdu read right to left.
    const final = document.createElement('span');
    final.className = 'final-words';
    const interim = document.createElement('span');
    interim.className = 'interim-words';
    speech.append(final, interim);
    const body = document.createElement('div');
    body.className = 'speaker-body';
    body.append(badge, time, speech);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-block-btn';
    copyBtn.title = 'Copy';
    copyBtn.setAttribute('aria-label', 'Copy this text');
    copyBtn.innerHTML = '<i class="bi bi-copy" aria-hidden="true"></i>';
    // Reads the text on click, so a block that is still growing copies in full.
    copyBtn.addEventListener('click', () => this.copyToClipboard(speech.textContent, 'Text copied'));

    block.append(body, copyBtn);
    block._parts = { badge, time, final, interim, copyBtn };
    return block;
  }

  // --- Clipboard & Downloads ---
  async copyToClipboard(text, message = 'Copied!') {
    if (!text?.trim()) {
      this.showToast('Nothing to copy yet', 'warning');
      return;
    }
    const copied = await writeClipboard(text.trim());
    if (copied) this.showToast(message, 'success');
    else this.showToast('Could not copy to the clipboard', 'danger');
  }

  downloadFile(content, filename, type) {
    const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Safari cancels the download if the URL goes away immediately.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    this.showToast(`Exported ${filename}`);
  }

  // --- Toasts ---
  /**
   * Shows a message, optionally with one action button ({ label, onClick }).
   * Returns a function that dismisses it.
   */
  showToast(message, type = 'info', { action, sticky = false } = {}) {
    const container = document.getElementById('toastContainer');
    // Repeating a message replaces it instead of piling up.
    [...container.children].filter((el) => el._message === message).forEach((el) => el.remove());

    const toast = document.createElement('div');
    toast._message = message;
    toast.className = `toast text-bg-${type} border-0 show mb-2 shadow-sm px-3 py-1`;
    toast.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    const darkText = type === 'info' || type === 'warning';
    toast.innerHTML = `
      <div class="d-flex align-items-center justify-content-between">
        <div class="toast-body py-1 px-0 small fw-medium"></div>
        <button type="button" class="btn btn-sm btn-light ms-2 toast-action" hidden></button>
        <button type="button" class="btn-close ${darkText ? '' : 'btn-close-white'} btn-sm ms-2" aria-label="Close"></button>
      </div>
    `;
    toast.querySelector('.toast-body').textContent = message;

    const dismiss = () => toast.remove();
    toast.querySelector('.btn-close').addEventListener('click', dismiss);
    if (action) {
      const button = toast.querySelector('.toast-action');
      button.textContent = action.label;
      button.hidden = false;
      button.addEventListener('click', () => {
        dismiss();
        action.onClick();
      });
    }
    container.appendChild(toast);
    if (!sticky) setTimeout(dismiss, Math.max(action ? ACTION_TOAST_MS : 0, TOAST_MS[type] || DEFAULT_TOAST_MS));
    return dismiss;
  }

  escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}

/** Local 24-hour time, such as "14:32". */
function formatTimeOfDay(epochMs) {
  const date = new Date(epochMs);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Updates an element's text, appending in place when it only grew. */
function setText(el, text) {
  const current = el.textContent;
  if (current === text) return;
  if (current && text.startsWith(current)) el.firstChild.appendData(text.slice(current.length));
  else el.textContent = text;
}

async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    return copied;
  }
}
