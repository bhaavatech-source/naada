import fs from 'node:fs';
import assert from 'node:assert/strict';

const file = new URL('../public/data/master-1000-ragas-database.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const apply = process.argv.includes('--apply');
if (apply) {
  const reviewFile = new URL('../src/data/carnatic-ragas-pending-review.json', import.meta.url);
  const pending = data.ragas.filter(raga => raga.raga_type === 'janya' && !['malahari', 'mohanam', 'abhogi'].includes(raga.raga_id));
  if (pending.length) {
    assert.ok(!fs.existsSync(reviewFile), 'Review archive already exists; reconcile manually before migrating again.');
    fs.writeFileSync(reviewFile, `${JSON.stringify({
      title: 'Carnatic source transcriptions pending review - NOT a teaching source',
      quality_status: 'EXCLUDED_FROM_TEACHING_CORE',
      description: 'Preserved for subsequent individual musical review. Not loaded by the application. No Hindustani records.',
      ragas: pending,
    }, null, 2)}\n`);
  }
  data.ragas = data.ragas.filter(raga => raga.raga_type === 'melakarta' || ['malahari', 'mohanam', 'abhogi'].includes(raga.raga_id));
  data.version = '4.0.0-carnatic-core';
  data.title = 'Carnatic Scale Study Core';
  data.description = '72 formula-checked Melakarta scales and three individually reference-checked Janya scale outlines. Written scale study only: not a gamaka guide, exercise curriculum, or certification of performance practice.';
  data.quality_status = 'SCALE_REFERENCE_CHECKED_NOT_PERFORMANCE_CERTIFIED';
  data.teaching_core_only = true;
  data.total_ragas_cataloged = 75;
  data.total_carnatic_janyas = 3;
  delete data.total_hindustani_ragas;
  delete data.treatise_bibliography;
  data.sources = (data.sources ?? []).filter(source => ['SRC-01', 'SRC-02'].includes(source.id));
  data.notation_guide = {
    S: 'Middle-octave Sa; bare note letters are middle octave.',
    upper_octave: 'An above-dot marks the upper octave, for example Ṡ.',
    variants: 'R/G/M/D/N numbers identify swarasthanas, not octaves.',
    scope: 'Parent labels use the cited conventional classification, not an exclusive pitch-set derivation. Scales alone do not define a raga.',
  };
  for (const raga of data.ragas) {
    delete raga.primary_rasa;
    delete raga.rasa_review_status;
    delete raga.hindustaniEquivalent;
    if (raga.raga_type === 'melakarta') {
      raga.review_status = 'FORMULA_CHECKED';
      raga.review_note = 'Swara sequence checked against the 72-Melakarta formula; performance practice is outside this review.';
    } else {
      const page = { malahari: 'Malahari', mohanam: 'Mohanam', abhogi: 'Abhogi' }[raga.raga_id];
      raga.review_status = 'SCALE_REFERENCE_CHECKED';
      raga.review_note = 'Written ascending/descending notes, octaves and conventional parent compared with the cited source table and linked secondary reference on 2026-10-26. Not a musician certification; gamakas and exercises are not covered.';
      raga.scale_references = [raga.source_reference, `https://en.wikipedia.org/wiki/${page}`];
      raga.parent_classification_note = 'Conventional parent retained; other parent assignments may exist. Parent-set membership alone does not establish raga identity.';
    }
  }
}

const counts = Object.fromEntries(['melakarta', 'janya', 'hindustani'].map(type =>
  [type, data.ragas.filter(raga => raga.raga_type === type).length]));
assert.deepEqual(counts, { melakarta: 72, janya: 3, hindustani: 0 });
assert.equal(new Set(data.ragas.map(raga => raga.raga_id)).size, data.ragas.length);
assert.equal(data.total_ragas_cataloged, data.ragas.length);
const coreScales = {
  malahari: ['S R1 M1 P D1 Ṡ', 'Ṡ D1 P M1 G3 R1 S', 15],
  mohanam: ['S R2 G3 P D2 Ṡ', 'Ṡ D2 P G3 R2 S', 28],
  abhogi: ['S R2 G2 M1 D2 Ṡ', 'Ṡ D2 M1 G2 R2 S', 22],
};
for (const [id, [ascent, descent, parent]] of Object.entries(coreScales)) {
  const raga = data.ragas.find(item => item.raga_id === id);
  assert.equal(raga?.arohana_pattern, ascent);
  assert.equal(raga?.avarohana_pattern, descent);
  assert.equal(raga?.mela_number, parent);
  assert.equal(raga.review_status, 'SCALE_REFERENCE_CHECKED');
  assert.equal(raga.scale_references.length, 2);
}
const semitones = { S: 0, R1: 1, R2: 2, R3: 3, G1: 2, G2: 3, G3: 4, M1: 5, M2: 6, P: 7, D1: 8, D2: 9, D3: 10, N1: 9, N2: 10, N3: 11 };
const upper = Object.fromEntries([...'\u1e60\u1e58\u0120\u1e40\u1e56\u1e0a\u1e44'].map((letter, i) => [letter, 'SRGMPDN'[i]]));
const lower = Object.fromEntries([...'\u1e63\u1e5b\u0121\u1e43\u1e0d\u1e47'].map((letter, i) => [letter, 'SRGMDN'[i]]));
const rg = [['R1', 'G1'], ['R1', 'G2'], ['R1', 'G3'], ['R2', 'G2'], ['R2', 'G3'], ['R3', 'G3']];
const dn = [['D1', 'N1'], ['D1', 'N2'], ['D1', 'N3'], ['D2', 'N2'], ['D2', 'N3'], ['D3', 'N3']];
const expected = n => ['S', ...rg[Math.floor((n - 1) / 6) % 6], n <= 36 ? 'M1' : 'M2', 'P', ...dn[(n - 1) % 6]];
const sorted = values => [...new Set(values)].sort();
const parse = phrase => phrase.split(/\s+/).map(token => {
  if (token === 'p\u0323' || token === 'P\u0323') return { note: 'P', pitch: -5 };
  const octave = upper[token[0]] ? 1 : lower[token[0]] ? -1 : 0;
  const note = (upper[token[0]] || lower[token[0]] || token[0]) + token.slice(1);
  assert.ok(Object.hasOwn(semitones, note), `Unknown scale token: ${token}`);
  return { note, pitch: semitones[note] + 12 * octave };
});
const melaNumbers = data.ragas.filter(raga => raga.raga_type === 'melakarta').map(raga => raga.mela_number);
assert.deepEqual([...melaNumbers].sort((a, b) => a - b), Array.from({ length: 72 }, (_, i) => i + 1));
for (const raga of data.ragas) {
  assert.ok(raga.review_status, `${raga.raga_id}: missing review status`);
  assert.equal(raga.tradition, 'Carnatic');
  assert.ok(!Object.hasOwn(raga, 'primary_rasa'), 'Unverified rasa claims must not enter the scale core');
  {
    const ascent = parse(raga.arohana_pattern), descent = parse(raga.avarohana_pattern);
    const parent = expected(raga.mela_number);
    if (raga.raga_type === 'melakarta') {
      assert.deepEqual(raga.swarasthana_codes, parent);
      assert.deepEqual(ascent.map(point => point.pitch), [...parent.map(note => semitones[note]), 12]);
      assert.deepEqual(descent.map(point => point.pitch), [12, ...[...parent].reverse().map(note => semitones[note])]);
    } else {
      assert.equal(raga.raga_type, 'janya');
      const anya = sorted([...ascent, ...descent].map(point => point.note).filter(note => !parent.includes(note)));
      assert.deepEqual(sorted(raga.anya_svaras), anya);
      assert.equal(raga.is_bhashanga, anya.length > 0);
      const vakra = ascent.some((point, i) => i > 0 && point.pitch < ascent[i - 1].pitch)
        || descent.some((point, i) => i > 0 && point.pitch > descent[i - 1].pitch);
      assert.equal(raga.is_vakra, vakra, `${raga.raga_id}: directional reversal flag`);
      const jati = [ascent, descent].map(points => {
        const count = new Set(points.map(point => point.note[0])).size;
        return ({ 4: '4-note', 5: 'audava', 6: 'shadava', 7: 'sampurna' })[count];
      }).join('-');
      assert.equal(raga.jati, jati);
    }
  }
}
assert.equal(data.teaching_core_only, true);
assert.equal(data.total_carnatic_janyas, 3);
assert.equal(data.total_melakartas, 72);
const reviewFile = new URL('../src/data/carnatic-ragas-pending-review.json', import.meta.url);
const archive = JSON.parse(fs.readFileSync(reviewFile, 'utf8'));
assert.equal(archive.ragas.length, 210);
assert.ok(archive.ragas.every(raga => raga.tradition === 'Carnatic' && raga.raga_type === 'janya'));
assert.ok(archive.ragas.every(raga => !data.ragas.some(core => core.raga_id === raga.raga_id)));
if (apply) fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
console.log('[PASS] Carnatic-only core: 72 Melakartas, 3 reference-checked Janya scales, 0 Hindustani entries.');
