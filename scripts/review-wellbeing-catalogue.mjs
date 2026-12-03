import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dataPath = name => path.join(root, 'src', 'data', name)
const read = name => JSON.parse(fs.readFileSync(dataPath(name), 'utf8').replace(/^\uFEFF/, ''))
const databaseName = 'raga-healing-therapy-database-v2_2.json'
const libraryName = 'therapeutic-keerthanas-library-v1_2.json'
const database = read(databaseName)
const library = read(libraryName)
const references = read('janya-pdf-review.json')
const approved = references.decisions.filter(row => ['EXCEL_SCALE_VERIFIED', 'PDF_SCALE_VERIFIED'].includes(row.status))
const janyaIds = {
  hamsadhwani: 'hamsadhwani', bhoopalam: 'bhoopalam', neelambari: 'neelambari',
  bilahari: 'bilahari', ananda_bhairavi: 'anandhabhairavi', kapi: 'kapi',
  ahiri: 'ahiri', asaveri: 'asaveri', dhanyasi: 'dhanyasi', punnagavarali: 'punnagavarali',
  sindhu_bhairavi: 'sindhubhairavi', kalagada: 'kalagada', vasanthabhairavi: 'vasanthabhairavi',
  ardradesi: 'ardradesi', bouli: 'bauli', gaula: 'gowla', malahari: 'malahari',
  mechabauli: 'mechabauli', saveri: 'saveri', gaurimanohari_janya_vasanta: 'vasanta',
  purnalalita: 'purnalalita', amrtavahini: 'amrithavahini', bhairavi: 'bhairavi',
  ghanta: 'ghanta', gopikavasantam: 'gopikavasantham', hindolam: 'hindolam',
  jayantasri: 'jayanthasri', manji: 'manji',
}
const melaIds = { shankarabharanam: 29, kalyani: 65, charukesi: 26, todi: 8 }
const listening = {
  hamsadhwani: [['uplifting'], 'Traditionally associated with bright, welcoming expression.'],
  shankarabharanam: [['calm', 'uplifting'], 'Traditionally associated with serenity and grandeur.'],
  kalyani: [['uplifting', 'devotional'], 'Often explored for expansive, luminous expression.'],
  charukesi: [['reflective', 'devotional'], 'Often associated with poignant, devotional expression.'],
  bhoopalam: [['calm', 'reflective'], 'Traditionally associated with contemplative morning listening.'],
  neelambari: [['calm'], 'Traditionally associated with lullabies and gentle expression.'],
  bilahari: [['uplifting'], 'Often associated with bright, energetic expression.'],
  ananda_bhairavi: [['reflective', 'devotional'], 'Often associated with tenderness and devotional expression.'],
  todi: [['reflective', 'devotional'], 'Often explored for depth and contemplative expression.'],
  kapi: [['reflective', 'devotional'], 'Often associated with yearning and devotional expression.'],
  bageshri: [['reflective'], 'Traditionally associated with inward, lyrical expression.'],
  darbari_kanada: [['reflective'], 'Traditionally associated with grave, dignified expression.'],
}
const names = {
  shankarabharanam: 'Dhīraśaṅkarābharaṇam', kalyani: 'Mēcakalyāṇi',
  bhoopalam: 'Bhūpālam', kapi: 'Kāpi',
}
const signature = phrase => phrase.replace(/Ṡ|S['.]/g, 'S').replace(/[',]/g, '').trim().split(/\s+/).join(' ')
const rg = [['R1', 'G1'], ['R1', 'G2'], ['R1', 'G3'], ['R2', 'G2'], ['R2', 'G3'], ['R3', 'G3']]
const dn = [['D1', 'N1'], ['D1', 'N2'], ['D1', 'N3'], ['D2', 'N2'], ['D2', 'N3'], ['D3', 'N3']]
const ragas = []
const ids = new Set()
for (const row of database.therapeutic_ragas_catalog) {
  if (ids.has(row.raga_id)) throw new Error(`Duplicate rāga: ${row.raga_id}`)
  ids.add(row.raga_id)
  const key = row.raga_id.replace(/^raga_/, '')
  const mela = melaIds[key] ?? Number(/Janaka \(Melakarta #(\d+)/.exec(row.scale_structure.type)?.[1])
  let practiceTarget = null
  let scale = null
  if (mela) {
    if (!Number.isInteger(mela) || mela < 1 || mela > 72) throw new Error(`Invalid Melakarta: ${row.raga_id}`)
    const index = (mela - 1) % 36
    const [r, g] = rg[Math.floor(index / 6)], [d, n] = dn[index % 6]
    const ascending = ['S', r, g, mela <= 36 ? 'M1' : 'M2', 'P', d, n, 'S']
    if (signature(row.scale_structure.arohana) !== ascending.join(' ') ||
        signature(row.scale_structure.avarohana) !== [...ascending].reverse().join(' ')) {
      throw new Error(`${row.raga_id}: Melakarta formula mismatch.`)
    }
    practiceTarget = { family: 'melakarta', number: mela }
    scale = { arohana: [...ascending.slice(0, -1), 'Ṡ'].join(' '), avarohana: ['Ṡ', ...ascending.slice(0, -1).reverse()].join(' ') }
    row.verification.scale_status = 'verified against the 72-Melakarta formula'
  } else {
    const reference = approved.find(item => item.key === janyaIds[key])
    if (reference) {
      practiceTarget = { family: 'janya', id: reference.key }
      scale = { arohana: reference.ascent, avarohana: reference.descent }
      if (row.scale_structure.arohana !== scale.arohana || row.scale_structure.avarohana !== scale.avarohana) {
        row.previous_scale_structure ??= structuredClone(row.scale_structure)
      }
      Object.assign(row.scale_structure, scale)
      row.parent_mela_or_thaat = `Janya of Melakarta ${reference.parent}; selected local-reference version`
      row.verification.scale_status = 'matched to the selected local-reference practice scale'
      row.verification.practice_reference_key = reference.key
    }
  }
  const noteCount = phrase => new Set(signature(phrase).split(' ').map(token => token[0])).size
  row.scale_structure.notes_count_arohana = noteCount(row.scale_structure.arohana)
  row.scale_structure.notes_count_avarohana = noteCount(row.scale_structure.avarohana)
  if (practiceTarget?.family === 'janya') {
    row.scale_structure.notes_count = row.scale_structure.notes_count_arohana
    row.scale_structure.type = `Janya scale outline (${row.scale_structure.notes_count_arohana} ascending, ${row.scale_structure.notes_count_avarohana} descending; selected reference version)`
  }
  if (key === 'bageshri') {
    row.scale_structure.notes_count = 5
    row.scale_structure.type = 'Audava - Sampurna (five ascending, seven descending)'
  }
  if (['bageshri', 'darbari_kanada'].includes(key)) row.tradition = 'Hindustani; proposed Carnatic adaptation unverified'
  if (names[key]) row.raga_name = names[key]
  const [tags, note] = listening[key] ?? [[], 'Explore its musical character through attentive listening.']
  row.catalogue_review = {
    status: practiceTarget ? 'scale-linked' : 'metadata-only',
    practice_target: practiceTarget,
    clinical_recommendations_enabled: false,
    listening_tags: tags,
    listening_note: note,
  }
  ragas.push({
    id: row.raga_id, name: row.raga_name,
    tradition: row.tradition, tags, note,
    practiceTarget, scale,
  })
}
const compositions = library.keerthanas.map(row => {
  if (!ids.has(row.raga_id)) throw new Error(`${row.id}: unknown rāga link.`)
  const original = row.composer.startsWith('Original ')
  row.catalogue_review = {
    kind: original ? 'project-original' : 'traditional',
    playback_enabled: false,
    notation_status: 'unverified-illustrative-outline',
    lyrics_status: 'unverified-or-placeholder',
    timing_status: 'duration-units-and-eduppu-require-verification',
  }
  if (original) row.tradition = 'Project-created study; not a traditional composition'
  const raga = ragas.find(item => item.id === row.raga_id)
  const sourceRaga = database.therapeutic_ragas_catalog.find(item => item.raga_id === row.raga_id)
  const target = raga.practiceTarget
  const parent = target?.family === 'melakarta' ? target.number :
    target?.family === 'janya' ? approved.find(item => item.key === target.id)?.parent : undefined
  if (!parent || !sourceRaga) throw new Error(`${row.id}: composition rāga needs an exact reviewed scale link.`)
  if (row.mela_number !== parent || row.raga_name !== raga.name) {
    row.previous_raga_metadata ??= { mela_number: row.mela_number, raga_name: row.raga_name }
  }
  row.mela_number = parent
  row.raga_name = raga.name
  return {
    id: row.id,
    title: original ? `${raga.name} - project study` : row.title,
    composer: original ? 'Medhā Nādopāsanā project' : row.composer,
    kind: original ? 'project-original' : 'traditional',
    ragaId: row.raga_id, tala: row.tala_name, playbackEnabled: false,
  }
})
const policy = {
  version: 1, reviewed_at: '2026-10-26',
  purpose: 'Cultural education and personal listening, not medical treatment.',
  public_projection: 'raga-wellbeing-catalogue.json',
  excluded_fields: ['clinical_condition_index', '_deprecated_generated_condition_index', 'dosha_effect',
    'therapeutic_benefits', 'ayurvedic_clinical_indication', 'original_claims_unverified',
    'legacy_template_text', 'listening_guidelines', 'recommended_time', 'ayurvedic_srd_framework'],
  source_limits: [
    'an_introduction_to_indian_music_therapy.13.pdf is a two-page book review, not the reviewed book.',
    'Raaga_and_Healing.pdf is exploratory; waveform/FFT analysis does not establish clinical efficacy and its scale table contains inconsistencies.',
    'The scanned historical book has no extractable text; sampled OCR was unreliable. No per-entry verification is claimed from it.',
  ],
}
database.integration_policy = policy
library.integration_policy = {
  ...policy,
  composition_playback_enabled: false,
  reason: 'Published melodies, lyrics alignment, duration units and eduppu are not verified. Scale membership alone does not verify a composition.',
}
const catalogue = {
  version: 1,
  notice: 'For cultural learning and personal listening - not medical treatment.',
  moods: ['calm', 'reflective', 'uplifting', 'devotional'],
  ragas, compositions,
}
for (const [name, value] of [[databaseName, database], [libraryName, library], ['raga-wellbeing-catalogue.json', catalogue]]) {
  const output = JSON.stringify(value, null, 2) + '\n'
  if (process.argv.includes('--apply')) fs.writeFileSync(dataPath(name), output)
  else if (!fs.existsSync(dataPath(name)) || fs.readFileSync(dataPath(name), 'utf8') !== output) {
    throw new Error(`${name} differs. Inspect changes and regenerate with --apply.`)
  }
}
console.log(JSON.stringify({
  ragas: ragas.length, practiceLinks: ragas.filter(row => row.practiceTarget).length,
  metadataOnly: ragas.filter(row => !row.practiceTarget).map(row => row.id),
  compositions: compositions.length, compositionPlaybackEnabled: false,
}, null, 2))
