import test from 'node:test';
import assert from 'node:assert/strict';
import { groupTokens, joinText, msToSrtTime, splitTokens, toSrt, toTxt } from '../js/transcript.js';
import { parseLanguageHints } from '../js/languages.js';

const tok = (text, extra = {}) => ({ text, is_final: true, segment: 1, ...extra });

test('speech already in the target language shows in both panes', () => {
  const { original, translation } = splitTokens([
    tok('Hola', { speaker: '2', translation_status: 'original' }),
    tok('Hello', { translation_status: 'translation' }),
    tok(' Fine', { speaker: '1', translation_status: 'none' }),
  ]);
  assert.equal(joinText(original), 'Hola Fine');
  assert.equal(joinText(translation), 'Hello Fine');
  assert.equal(translation[0].speaker, '2');
});

test('resuming starts a new line instead of gluing words together', () => {
  assert.equal(joinText([tok('One.'), tok('Two', { segment: 2 }), tok(' three', { segment: 2 })]), 'One.\nTwo three');
});

test('groups by speaker and keeps interim text separate', () => {
  const groups = groupTokens([
    tok('Hi', { speaker: '1' }), tok(' there', { speaker: '1', is_final: false }), tok('Yo', { speaker: '2' }),
  ], { bySpeaker: true });
  assert.deepEqual(groups.map((g) => [g.speaker, g.final, g.interim]), [['1', 'Hi', ' there'], ['2', 'Yo', '']]);
});

test('blocks carry the start of the turn, in both panes', () => {
  const { original, translation } = splitTokens([
    tok('Hola', { speaker: '1', translation_status: 'original', spoken_at: 1000 }),
    tok(' amigo', { speaker: '1', translation_status: 'original', spoken_at: 1500 }),
    tok('Oui', { speaker: '2', translation_status: 'original', spoken_at: 65000 }),
    tok('Hello friend', { speaker: '1', translation_status: 'translation' }),
    tok('Yes', { translation_status: 'translation' }),
    tok('Ja', { speaker: '2', translation_status: 'original', spoken_at: 90000, segment: 2 }),
    tok('Yes', { translation_status: 'translation', segment: 2 }),
  ]);
  const starts = (tokens) => groupTokens(tokens, { bySpeaker: true }).map((g) => [g.speaker, g.spokenAt]);
  const expected = [['1', 1000], ['2', 65000], ['2', 90000]];
  assert.deepEqual(starts(original), expected);
  assert.deepEqual(starts(translation), expected);
});

test('txt export separates original and translation', () => {
  const tokens = [
    tok('Hola', { speaker: '1', translation_status: 'original' }),
    tok('Hello', { speaker: '1', translation_status: 'translation' }),
  ];
  assert.equal(toTxt(tokens, 'English'), 'ORIGINAL\n\n[Speaker 1]: Hola\n\nTRANSLATION (English)\n\n[Speaker 1]: Hello');
  assert.equal(toTxt(tokens), '[Speaker 1]: Hola');
});

test('srt never splits words or decimals and leaves translations out', () => {
  const srt = toSrt([
    tok('Pi', { start_ms: 0, end_ms: 100 }), tok(' is 3.', { start_ms: 100, end_ms: 200 }),
    tok('14.', { start_ms: 200, end_ms: 300 }), tok('Pi es', { translation_status: 'translation' }),
    tok(' Next', { start_ms: 400, end_ms: 500 }),
  ]);
  assert.equal(srt, '1\n00:00:00,000 --> 00:00:00,300\nPi is 3.14.\n\n2\n00:00:00,400 --> 00:00:00,500\nNext\n');
  assert.equal(msToSrtTime(3723004), '01:02:03,004');
});

test('language hints accept names, codes and regional variants', () => {
  assert.deepEqual(parseLanguageHints('English, es, pt-BR, en, Klingon'), { codes: ['en', 'es', 'pt'], unknown: ['Klingon'] });
});
