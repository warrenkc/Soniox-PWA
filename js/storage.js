/**
 * Everything the app keeps on the device: settings, saved conversations and the
 * draft of the conversation in progress.
 */
const SETTINGS_KEY = 'soniox_translator_settings';
const HISTORY_KEY = 'soniox_history';
const DRAFT_KEY = 'soniox_draft';

export const HISTORY_LIMIT = 50;

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch (e) {
    return fallback;
  }
}

/** Returns false when the browser refuses (storage full or blocked). */
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn(`[Storage] Could not save ${key}:`, e);
    return false;
  }
}

function remove(key) {
  try { localStorage.removeItem(key); } catch (e) {}
}

export const settingsStore = {
  load: () => read(SETTINGS_KEY, {}),
  save: (settings) => write(SETTINGS_KEY, settings),
};

export const historyStore = {
  list() {
    const items = read(HISTORY_KEY, []);
    return Array.isArray(items) ? items : [];
  },

  /** Adds a conversation, replacing an earlier copy of the same one. */
  save(entry) {
    const others = this.list().filter((item) => item.id !== entry.id);
    return write(HISTORY_KEY, [entry, ...others].slice(0, HISTORY_LIMIT));
  },

  /** Removes a conversation and returns a function that puts it back. */
  remove(id) {
    const items = this.list();
    const index = items.findIndex((item) => String(item.id) === String(id));
    if (index === -1) return null;
    const [removed] = items.splice(index, 1);
    write(HISTORY_KEY, items);
    return () => {
      const current = this.list();
      current.splice(Math.min(index, current.length), 0, removed);
      return write(HISTORY_KEY, current);
    };
  },

  clear: () => remove(HISTORY_KEY),
};

export const draftStore = {
  load: () => read(DRAFT_KEY, null),
  save: (entry) => write(DRAFT_KEY, entry),
  clear: () => remove(DRAFT_KEY),
};
