/**
 * Pure helpers that turn Soniox tokens into text, display blocks and export files.
 * No DOM access, so they can be unit tested in Node.
 *
 * Tokens carry a `segment` number (added by SonioxService) that increases each
 * time a recording is resumed or its connection is restarted.
 */

const SRT_MAX_CHARS = 80;
const SRT_MAX_GAP_MS = 1500;

/**
 * Splits tokens into the original speech and the translation.
 * Speech that is already in the target language comes back from Soniox with
 * status 'none' and is never translated, so it belongs in both panes.
 */
export function splitTokens(tokens) {
  const original = [];
  const translation = [];
  let speaker = null;
  let segment = null;
  const turnStarts = new Map(); // speaker -> when their latest turn began

  for (const token of tokens) {
    if (token.translation_status === 'translation') {
      // Translated tokens may omit the speaker: they follow the speech they translate.
      // They have no timing either, so they take the start of that speaker's turn.
      const translated = { ...token, speaker: token.speaker ?? speaker };
      translated.spoken_at ??= turnStarts.get(translated.speaker);
      translation.push(translated);
      continue;
    }
    const newTurn = token.segment !== segment || (token.speaker != null && token.speaker !== speaker);
    segment = token.segment;
    if (token.speaker != null) speaker = token.speaker;
    if (newTurn) turnStarts.set(speaker, token.spoken_at);
    original.push(token);
    if (token.translation_status === 'none') translation.push(token);
  }
  return { original, translation };
}

/** Joins token text, starting a new line wherever the recording was resumed. */
export function joinText(tokens) {
  let text = '';
  let segment = null;
  for (const token of tokens) {
    if (text && token.segment !== segment) text = `${text.trimEnd()}\n${token.text.trimStart()}`;
    else text += token.text;
    segment = token.segment;
  }
  return text.trim();
}

/** Groups consecutive tokens into the blocks shown on screen. */
export function groupTokens(tokens, { bySpeaker = false } = {}) {
  const groups = [];
  let current = null;
  for (const token of tokens) {
    const speaker = bySpeaker && token.speaker != null ? String(token.speaker) : (bySpeaker && current?.speaker) || null;
    if (!current || current.segment !== token.segment || current.speaker !== speaker) {
      current = { speaker, segment: token.segment, spokenAt: token.spoken_at ?? null, final: '', interim: '' };
      groups.push(current);
    }
    if (token.is_final) current.final += token.text;
    else current.interim += token.text;
  }
  return groups;
}

function toSpeakerText(tokens) {
  return groupTokens(tokens, { bySpeaker: true })
    .map((g) => {
      const text = (g.final + g.interim).trim();
      return g.speaker ? `[Speaker ${g.speaker}]: ${text}` : text;
    })
    .join('\n\n');
}

/** Plain text export. Pass a language name to include the translation section. */
export function toTxt(tokens, translationLanguage = null) {
  const { original, translation } = splitTokens(tokens);
  if (!translationLanguage || translation.length === 0) return toSpeakerText(original);
  return [
    'ORIGINAL',
    toSpeakerText(original),
    `TRANSLATION (${translationLanguage})`,
    toSpeakerText(translation),
  ].join('\n\n');
}

/** SubRip export of the original speech (Soniox gives no timing for translations). */
export function toSrt(tokens) {
  const cues = [];
  let cue = null;

  for (const token of splitTokens(tokens).original) {
    if (token.start_ms == null || token.end_ms == null) {
      if (cue) cue.text += token.text;
      continue;
    }
    // Tokens can be parts of words, so only break where a new word begins.
    const startsWord = /^\s/.test(token.text);
    const shouldBreak = cue && (
      token.segment !== cue.segment ||
      token.speaker !== cue.speaker ||
      token.start_ms - cue.end > SRT_MAX_GAP_MS ||
      /[。？！]\s*$/.test(cue.text) ||
      (startsWord && (/[.?!…]["')\]]?\s*$/.test(cue.text) || cue.text.length >= SRT_MAX_CHARS)) ||
      cue.text.length >= SRT_MAX_CHARS * 1.5
    );
    if (!cue || shouldBreak) {
      cue = { start: token.start_ms, end: token.end_ms, text: '', segment: token.segment, speaker: token.speaker };
      cues.push(cue);
    }
    cue.text += token.text;
    cue.end = Math.max(cue.end, token.end_ms);
  }

  return cues
    .filter((c) => c.text.trim())
    .map((c, i) => `${i + 1}\n${msToSrtTime(c.start)} --> ${msToSrtTime(c.end)}\n${c.text.trim()}\n`)
    .join('\n');
}

export function toJson(tokens) {
  return JSON.stringify({ exportedAt: new Date().toISOString(), tokensCount: tokens.length, tokens }, null, 2);
}

export function msToSrtTime(ms) {
  const pad = (n, width = 2) => String(Math.floor(n)).padStart(width, '0');
  return `${pad(ms / 3600000)}:${pad((ms / 60000) % 60)}:${pad((ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}
