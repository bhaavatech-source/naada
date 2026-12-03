import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = JSON.parse(fs.readFileSync(new URL('../public/data/janya_vakra_ragas_exercises_200.json', import.meta.url), 'utf8'))
assert.ok(Array.isArray(source.ragas), 'Expected ragas array')
const pitch = { S: 0, R1: 1, R2: 2, R3: 3, G1: 2, G2: 3, G3: 4, M1: 5, M2: 6, P: 7, D1: 8, D2: 9, D3: 10, N1: 9, N2: 10, N3: 11 }
const counts = {}
const examples = {}
const note = (key, example) => {
  counts[key] = (counts[key] ?? 0) + 1
  if ((examples[key] ?? []).length < 3) (examples[key] ??= []).push(example)
}
function parseScale(phrase, label) {
  assert.equal(typeof phrase, 'string', 'Missing scale')
  return phrase.split(/\s*-\s*|\s+/).filter(Boolean).map(token => {
    const match = /^([SRGMPDN](?:[1-3])?)('?)$/.exec(token)
    if (!match || !Object.hasOwn(pitch, match[1])) {
      note('unsupported_scale_tokens', `${label}: ${token}`)
      return { token, swara: null }
    }
    return { token, swara: match[1], cents: (pitch[match[1]] + (match[2] ? 12 : 0)) * 100 }
  })
}
const seenNames = new Set()
let exercises = 0
let sections = 0
for (const raga of source.ragas) {
  assert.equal(typeof raga.name, 'string')
  assert.ok(Number.isInteger(raga.mela_number) && raga.mela_number >= 1 && raga.mela_number <= 72, `${raga.name}: invalid parent`)
  if (seenNames.has(raga.name.toLowerCase())) note('duplicate_names', raga.name)
  seenNames.add(raga.name.toLowerCase())
  if (!raga.review_status || !raga.source_reference) note('missing_review_or_source', raga.name)
  const ascent = parseScale(raga.arohanam, `${raga.name}/arohanam`)
  const descent = parseScale(raga.avarohanam, `${raga.name}/avarohanam`)
  const groups = raga.exercise_notes
  assert.ok(groups && typeof groups === 'object', `${raga.name}: missing exercises`)
  const allGroups = {
    sarali: groups.sarali_varisais, janta: groups.janta_varisais,
    dhaatu: groups.dhaatu_varisais, kil: groups.sthaayi_varisais?.kil_sthaayi_exercises,
    mel: groups.sthaayi_varisais?.mel_sthaayi_exercises, alankaram: groups.sapta_alankaras,
  }
  if (groups.sapta_alankaras?.length !== 7) note('sapta_group_includes_additional_forms', `${raga.name}: ${groups.sapta_alankaras?.length}`)
  for (const [category, entries] of Object.entries(allGroups)) {
    assert.ok(Array.isArray(entries), `${raga.name}/${category}: expected exercise array`)
    for (const [index, exercise] of entries.entries()) {
      exercises++
      for (const [direction, scale] of [['arohanam', ascent], ['avarohanam', descent]]) {
        const phrase = exercise[`${direction}_exercise`] ?? exercise[direction]
        assert.equal(typeof phrase, 'string', `${raga.name}/${category}/${index + 1}/${direction}: missing notation`)
        sections++
        const label = `${raga.name}/${category}/${index + 1}/${direction}: ${phrase}`
        const allowed = new Set(scale.map(item => item.swara))
        const unsupported = phrase.split(/\s+/).filter(token =>
          token && !['|', '||', ',', '-'].includes(token) && !/^(?:[SRGMPDNsrgmpdn](?:[1-3])?'?)+$/.test(token))
        if (unsupported.length) note('unsupported_exercise_tokens', `${label} (unknown: ${[...new Set(unsupported)].join(', ')})`)
        // Audit lexical issues only; do not rewrite packed doublets or guess octave conventions.
        if (phrase.split(/\s+/).some(token => /^(?:[SRGMPDN][1-3]?'?){2,}$/.test(token))) note('packed_note_sections', label)
        if (/[srgmpdn]/.test(phrase)) note('lowercase_octave_sections_without_guide', label)
        const notes = phrase.match(/[SRGMPDN](?:[1-3])?'?/g) ?? []
        if (!allowed.has(null) && notes.some(token => !allowed.has(token.replace(/'$/, '')))) note('notes_outside_directional_scale', label)
        if (category === 'sarali' && index === 0 && direction === 'avarohanam' && notes[0] !== "S'") {
          note('first_linear_descent_not_upper_sa', label)
        }
        if (category === 'alankaram' && Number.isInteger(exercise.beats)) {
          const cycles = phrase.split('||').map(cycle => cycle.trim()).filter(Boolean)
          if (cycles.some(cycle => (cycle.match(/[SRGMPDN](?:[1-3])?'?|,/g) ?? []).length !== exercise.beats)) {
            note('alankaram_duration_not_stated_beats', `${label} (stated ${exercise.beats} beats; counting each note and comma hold as one beat)`)
          }
        }
      }
    }
  }
}
assert.equal(source.total_ragas_count, source.ragas.length, 'Declared count must match records')
console.log(JSON.stringify({
  status: 'NOT_READY_FOR_TEACHING_INTEGRATION',
  ragas: source.ragas.length, exercises, sections,
  notes: 'Structural/notation audit only, not musical certification. Beat-count mismatches require explicit durations/subdivisions before they can be judged.',
  counts, examples,
}, null, 2))
