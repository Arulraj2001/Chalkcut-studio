import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { KOKORO_VOICES, resolveKokoroVoice, splitKokoroChunks } from './kokoroTtsEngine';

describe('kokoroTtsEngine', () => {
  it('provides curated US & UK male and female voices matching kokoro-js', () => {
    assert.ok(KOKORO_VOICES.length >= 10);
    assert.ok(KOKORO_VOICES.some((v) => v.id === 'af_heart' && v.gender === 'female'));
    assert.ok(KOKORO_VOICES.some((v) => v.id === 'am_michael' && v.gender === 'male'));
    assert.ok(KOKORO_VOICES.some((v) => v.id === 'bf_emma' && v.accent === 'UK'));
    assert.ok(KOKORO_VOICES.some((v) => v.id === 'bm_george' && v.accent === 'UK'));
  });

  it('falls back safely to af_heart for unknown voice IDs', () => {
    assert.equal(resolveKokoroVoice('nonexistent_voice').id, 'af_heart');
  });

  it('splits long narration cleanly at sentence boundaries', () => {
    const longText = Array.from({ length: 20 }, (_, i) => `Concept ${i + 1} explains an important theorem clearly.`).join(' ');
    const chunks = splitKokoroChunks(longText, 240);
    assert.ok(chunks.length >= 4);
    assert.ok(chunks.every((c) => c.length <= 240));
  });
});
