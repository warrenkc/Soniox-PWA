/**
 * Languages supported by Soniox real-time STT + translation (any pair).
 * https://docs.soniox.com/stt/concepts/supported-languages
 */
export const LANGUAGE_NAMES = {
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

export function languageName(code, fallback = 'English') {
  return LANGUAGE_NAMES[code] || fallback;
}

/**
 * Turns what a person types ("English, es, pt-BR") into Soniox language codes.
 * Anything unrecognized is returned separately so it can be reported instead of
 * making the server reject the whole session.
 */
export function parseLanguageHints(input) {
  const byName = new Map(
    Object.entries(LANGUAGE_NAMES).map(([code, name]) => [name.toLowerCase(), code])
  );
  const codes = [];
  const unknown = [];

  for (const raw of String(input || '').split(/[,;\n]/)) {
    const entry = raw.trim();
    if (!entry) continue;
    const lower = entry.toLowerCase();
    const base = lower.split(/[-_]/)[0];
    const code = byName.get(lower) || (LANGUAGE_NAMES[base] ? base : null);
    if (!code || code === 'any') unknown.push(entry);
    else if (!codes.includes(code)) codes.push(code);
  }
  return { codes, unknown };
}
