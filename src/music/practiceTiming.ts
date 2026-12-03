import type { Tala } from '../types'

/**
 * Tāla-correct practice timing shared by the Rāga Library, Janya practice,
 * downloads and the hand guide.
 *
 * Carnatic varisai are practised in three kālams (speeds) of chaturaśra
 * nadai: 1st kālam = 1 svara per akshara, 2nd = 2, 3rd = 4.
 */
export const KALAMS = [
  { label: '1st kālam', short: '1st', notesPerBeat: 1, desc: '1 svara per akshara (beat)' },
  { label: '2nd kālam', short: '2nd', notesPerBeat: 2, desc: '2 svaras per akshara' },
  { label: '3rd kālam', short: '3rd', notesPerBeat: 4, desc: '4 svaras per akshara' },
] as const

export type NotesPerBeat = 1 | 2 | 4

const SUBSCRIPTS: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' }

/**
 * Build the tāla an exercise is written in from the curriculum's anga
 * description, e.g. "I4 O I4 I4", "I₇ U O" or the full name
 * "Chaturasra Jāti Tripuṭa Tālam (Ādi Tālam: I₄ O O = 8 Aksharas)".
 * Returns null when no anga pattern can be found.
 */
export function talaFromCurriculum(description?: string | null, name?: string | null): Tala | null {
  const source = [description, name].filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
  for (const text of source) {
    const plain = text.replace(/[₀-₉]/g, char => SUBSCRIPTS[char] ?? char)
    const match = plain.match(/((?:\b(?:I\d+|O|U)\b\s*)+)/)
    if (!match) continue
    const parts = match[1].trim().split(/\s+/)
    const angas = parts.map(part => part === 'O' ? { kind: 'drutam' as const, count: 2 }
      : part === 'U' ? { kind: 'anudrutam' as const, count: 1 }
        : { kind: 'laghu' as const, count: Number(part.slice(1)) })
    if (!angas.length || angas.some(anga => !Number.isInteger(anga.count) || anga.count < 1 || anga.count > 9)) continue
    let beats = 0
    const samBeats = angas.map(anga => { const start = beats; beats += anga.count; return start })
    const label = (name ?? description ?? '').replace(/\s*\(.*$/, '').trim() || parts.join(' ')
    return {
      id: `curriculum:${parts.join('-')}`,
      name: /Ādi/i.test(text) ? 'Ādi Tāla' : label,
      nameTelugu: '', nameTamil: '',
      beats, samBeats,
      angaLabels: Array.from({ length: beats }, (_, i) => String(i + 1)),
      structure: parts.join(' '),
      description: `${parts.join(' ')} = ${beats} aksharas`,
      hindustaniEquivalent: '',
      family: /Ādi/i.test(text) ? 'adi' : 'sapta',
      angas,
    }
  }
  // Names only (e.g. the Janya data: "Dhruva Tala", "Adi Tala (8 beats: 4 + 2 + 2)"):
  // the standard sūlādi sapta tālas used for alankāras, as in the Melakarta curriculum.
  const named = source.join(' ')
  const byName: [RegExp, string][] = [
    [/\b(Ādi|Adi)\b/i, 'I4 O O'],
    [/Dhruva/i, 'I4 O I4 I4'],
    [/Ma[tṭ]h?ya/i, 'I4 O I4'],
    [/R[uū]paka/i, 'O I4'],
    [/Jhampa/i, 'I7 U O'],
    [/Tripu[tṭ]a/i, 'I3 O O'],
    [/\bA[tṭ]a\b/i, 'I5 I5 O O'],
    [/(Sank[iī]e?r[nṇ]a|Saṅkīrṇa|Sankeerna)\s+Eka/i, 'I9'],
    [/\bEka\b/i, 'I4'],
  ]
  const hit = byName.find(([pattern]) => pattern.test(named))
  if (hit) {
    const tala = talaFromCurriculum(hit[1], named.replace(/\s*\(.*$/, '').trim())
    if (tala) return { ...tala, name: /\b(Ādi|Adi)\b/i.test(named) ? 'Ādi Tāla' : tala.name, family: /\b(Ādi|Adi)\b/i.test(named) ? 'adi' : 'sapta' }
  }
  return null
}

export interface FlowPhrase {
  /** Index into the phrase list (ārohaṇa = 0, avarohaṇa = 1, sections …). */
  phraseIndex: number
  /** Which āvṛtti (repetition) of the whole exercise this phrase belongs to. */
  repetition: number
  /** Start, in beats (aksharas) from the start of the flow, pauses included. */
  startBeat: number
  lengthBeats: number
  /** Beat at which the tāla count last restarted on sam (for this phrase's marks). */
  countOriginBeat: number
  /** Silence after this phrase, outside the tāla: the count restarts on sam after it. */
  pauseAfterBeats: number
  /** Silent aksharas after this phrase counted inside the tāla (optional practice aid). */
  gapAfterBeats: number
}

export interface PracticeFlow {
  phrases: FlowPhrase[]
  /** How many times the whole exercise is sung (āvṛttis) so the tāla ends on sam. */
  repetitions: number
  /** Everything, including silent counted beats at the end that bring the tāla back to sam. */
  totalBeats: number
  /** Silent aksharas counted at the end so the exercise finishes on sam (silent-akshara mode only). */
  tailBeats: number
  talaBeats: number
}

const EPS = 1e-6
const isWhole = (value: number) => Math.abs(value - Math.round(value)) < EPS

/**
 * Lay out an exercise in tāla.
 *
 * - The exercise is repeated (up to `maxRepetitions` āvṛttis) until it ends
 *   exactly on sam, e.g. Sarali 1 in 3rd kālam takes half an Ādi round, so it
 *   is sung twice to complete the round.
 * - Phrases flow on in the same tāla count. A breathing pause is placed only
 *   where a phrase ends exactly at the end of a tāla round, and the count
 *   restarts on sam after it, so the tāla is never broken mid-round.
 */
export function planPracticeFlow(
  phraseSlots: readonly number[],
  notesPerBeat: number,
  talaBeats: number,
  options: {
    pauseBeats?: number
    fillRound?: boolean
    maxRepetitions?: number
    /**
     * Optional practice aid (not in the books, which sing 2nd/3rd kālam straight
     * through): silent aksharas between phrases that end mid-round, counted inside
     * the tāla. The number of āvṛttis stays as in the book layout and silent counted
     * beats are added at the end so the exercise still finishes on sam.
     */
    silentAksharas?: number
  } = {},
): PracticeFlow {
  if (!Number.isFinite(notesPerBeat) || notesPerBeat <= 0) throw new Error('Notes per beat must be positive.')
  if (!Number.isInteger(talaBeats) || talaBeats < 1) throw new Error('A tāla needs at least one akshara.')
  const pauseBeats = Math.max(0, options.pauseBeats ?? 0)
  const silentAksharas = Math.max(0, Math.floor(options.silentAksharas ?? 0))
  const lengths = phraseSlots.map(slots => Math.max(0, slots) / notesPerBeat)
  const exerciseBeats = lengths.reduce((sum, value) => sum + value, 0)
  let repetitions = 1
  if (options.fillRound && exerciseBeats > 0) {
    const max = Math.max(1, Math.floor(options.maxRepetitions ?? 4))
    for (let r = 1; r <= max; r++) {
      if (isWhole((r * exerciseBeats) / talaBeats)) { repetitions = r; break }
    }
  }
  const order: { phraseIndex: number; repetition: number; lengthBeats: number }[] = []
  for (let repetition = 0; repetition < repetitions; repetition++) {
    lengths.forEach((lengthBeats, phraseIndex) => { if (lengthBeats > 0) order.push({ phraseIndex, repetition, lengthBeats }) })
  }
  const phrases: FlowPhrase[] = []
  let cursor = 0
  let origin = 0
  order.forEach((item, index) => {
    const phrase: FlowPhrase = { ...item, startBeat: cursor, countOriginBeat: origin, pauseAfterBeats: 0, gapAfterBeats: 0 }
    phrases.push(phrase)
    cursor += item.lengthBeats
    if (index === order.length - 1) return
    // A pause outside the tāla only where a phrase completes whole rounds (count restarts on sam).
    if (pauseBeats > 0 && isWhole((cursor - origin) / talaBeats)) {
      phrase.pauseAfterBeats = pauseBeats
      cursor += pauseBeats
      origin = cursor
    } else if (silentAksharas > 0 && !isWhole((cursor - origin) / talaBeats)) {
      // Mid-round boundary: silent aksharas counted inside the tāla.
      phrase.gapAfterBeats = silentAksharas
      cursor += silentAksharas
    }
  })
  const last = phrases[phrases.length - 1]
  const sungEnd = last ? last.startBeat + last.lengthBeats : 0
  // With silent aksharas the round no longer closes by itself: count silent beats to sam.
  let tailBeats = 0
  if (silentAksharas > 0 && last) {
    const into = (sungEnd - last.countOriginBeat) % talaBeats
    if (!isWhole(into / talaBeats) && into > EPS && talaBeats - into > EPS) tailBeats = talaBeats - into
  }
  return { phrases, repetitions, totalBeats: sungEnd + tailBeats, tailBeats, talaBeats }
}

// ── Practice tāla catalogue ──────────────────────────────────────────────────
// The 35 sūlādi tālas (7 tālas × 5 jātis) and the 4 cāpu tālas, so any
// exercise can be practised in any tāla, not only in Ādi.
const SULADI: { name: string; angas: string; popular?: Partial<Record<number, string>> }[] = [
  { name: 'Dhruva', angas: 'I O I I' },
  { name: 'Maṭhya', angas: 'I O I' },
  { name: 'Rūpaka', angas: 'O I' },
  { name: 'Jhampa', angas: 'I U O' },
  { name: 'Tripuṭa', angas: 'I O O', popular: { 4: 'Ādi' } },
  { name: 'Aṭa', angas: 'I I O O' },
  { name: 'Eka', angas: 'I' },
]
const JATIS: [string, number][] = [['Tiśra', 3], ['Chaturaśra', 4], ['Khaṇḍa', 5], ['Miśra', 7], ['Saṅkīrṇa', 9]]
const CAPUS: [string, number[]][] = [['Tiśra Cāpu', [1, 2]], ['Khaṇḍa Cāpu', [2, 3]], ['Miśra Cāpu', [3, 4]], ['Saṅkīrṇa Cāpu', [4, 5]]]

export interface PracticeTalaOption { id: string; group: string; label: string; tala: Tala }

function buildPracticeTalas(): PracticeTalaOption[] {
  const options: PracticeTalaOption[] = []
  for (const tala of SULADI) {
    for (const [jati, count] of JATIS) {
      const pattern = tala.angas.replace(/I/g, `I${count}`)
      const built = talaFromCurriculum(pattern)
      if (!built) continue
      const popular = tala.popular?.[count]
      const name = `${jati} jāti ${tala.name}${popular ? ` (${popular})` : ''}`
      options.push({
        id: `suladi:${tala.name}:${count}`,
        group: `${tala.name} tāla`,
        label: `${name} · ${built.beats} aksharas`,
        tala: { ...built, id: `suladi:${tala.name}:${count}`, name, family: popular === 'Ādi' ? 'adi' : 'sapta' },
      })
    }
  }
  for (const [name, groups] of CAPUS) {
    let beats = 0
    const samBeats = groups.map(count => { const start = beats; beats += count; return start })
    options.push({
      id: `capu:${name}`,
      group: 'Cāpu tālas',
      label: `${name} (${groups.join(' + ')}) · ${beats} aksharas`,
      tala: {
        id: `capu:${name}`, name, nameTelugu: '', nameTamil: '', beats, samBeats,
        angaLabels: Array.from({ length: beats }, (_, i) => String(i + 1)),
        structure: groups.join(' + '), description: `${name}: ${groups.join(' + ')} = ${beats} aksharas`,
        hindustaniEquivalent: '', family: 'capu',
        angas: groups.map(count => ({ kind: 'group' as const, count })),
      },
    })
  }
  return options
}

export const PRACTICE_TALAS: readonly PracticeTalaOption[] = buildPracticeTalas()

export function findPracticeTala(id: string): PracticeTalaOption | undefined {
  return PRACTICE_TALAS.find(option => option.id === id)
}

/**
 * A short "breath" at the end of a phrase (ārohaṇa → avarohaṇa) when the next
 * phrase follows directly in tāla (2nd / 3rd kālam): the last svara lifts off
 * early so the two directions are heard separately, without moving any beat.
 */
export function phraseBreathSeconds(lastNoteSeconds: number): number {
  if (!(lastNoteSeconds > 0)) return 0
  return Math.min(0.25, Math.max(0.08, lastNoteSeconds * 0.45), lastNoteSeconds * 0.6)
}
