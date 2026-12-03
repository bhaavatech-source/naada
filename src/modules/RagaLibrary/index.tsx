import { SVARA_REGISTRY } from '../../music/tuning'
import { memo, useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Download } from 'lucide-react'
import { MELAKARTAS, CHAKRA_NAMES } from '../../data/ragas'
import { useAppStore } from '../../store/useAppStore'
import { getAudioContext, getAudioOutputTime, stopSequence } from '../../audio/engine'
import { playInstrumentNote, isSteadySvaraRatio } from '../../audio/instrumentVoice'
import type { Melakarta } from '../../types/index'
import { tokeniseNotation } from '../../audio/engine';
import {
  saraliVarisaiMmg,
  jantaVarisaiMmg,
  dhatuVarisaiMmg,
  melsthayiVarisaiMmg,
  mandrasthayiVarisaiMmg,
  alankaramMmg,
} from '../../data/mmg';
import type { VarisaiExercise } from '../../data/mmg/types';

import {
  getMelakartaCurriculum,
  getPlayerExercises,
} from '../../data/curriculum/service'
import type {
  CurriculumTab,
  PlayerExercise,
} from '../../data/curriculum/service'
import {
  getMelakartaVariantMap,
} from '../../music/svaraMapping'
import { groupNotationTokens } from '../../music/notationLayout'
import { useHandGuide, HandGuideSettings, LiveHandGuide, KriyaMark, KriyaLegend, PracticeTalaSelect, kriyaMarksForSlots, type PracticeClock, type KriyaMarkInfo } from '../../components/RagaHandGuide'
import { exportLessonSequence, type LessonExportFormat } from '../../audio/lessonExport'
import { buildRagaExportSegment } from '../../music/ragaLessonExport'
import { PHRASE_PAUSE_BEATS } from '../../music/janyaCurriculum'
import { KALAMS, phraseBreathSeconds, planPracticeFlow, talaFromCurriculum } from '../../music/practiceTiming'
import { TALAS } from '../../data/talas'
import type { Tala } from '../../types/index'


// ─────────────────────────────────────────────────────────────────────────────
// NOTATION SYSTEM
// s r g m p d n  → middle octave (Madhya Stāyi)
// S R G M P D N  → upper octave (Tāra Stāyi)
// s, r, g, m, p, d, n,  → lower octave (Mandra / Kīḷ Stāyi)
// ,  → extend previous note by 1 mātrā (Dīrgha)
// -  → phrase gap (half-mātrā rest)
// |  → tāla akṣara separator (display only)
// || → tāla āvarta end (display only)
// ─────────────────────────────────────────────────────────────────────────────

// Svara ratios come from the single tuning registry (music/tuning.ts), so the
// Rāga Library, Janya practice and downloads all play identical pitches.
const JI: Record<string, number> = Object.fromEntries(
  Object.values(SVARA_REGISTRY).map(def => [def.id, def.defaultJustRatio.multiplier]),
)


const SVARA_INFO: Record<string, { name: string; meaning: string; colour: string }> = {
  'S' : { name: 'Sa — Ṣaḍja',     meaning: 'Tonic — the anchor of all music',          colour: '#facc15' },
  'R1': { name: 'Ri1 — Ṛṣabha',   meaning: 'Minor 2nd · Śuddha (pure)',                colour: '#f87171' },
  'R2': { name: 'Ri2 — Ṛṣabha',   meaning: 'Major 2nd · Catusruti',                    colour: '#fb923c' },
  'R3': { name: 'Ri3 — Ṛṣabha',   meaning: 'Augmented 2nd · Ṣaṭśruti',               colour: '#fbbf24' },
  'G1': { name: 'Ga1 — Gāndhāra', meaning: 'Shares pitch position with R2',         colour: '#a3e635' },
  'G2': { name: 'Ga2 — Gāndhāra', meaning: 'Shares pitch position with R3',             colour: '#4ade80' },
  'G3': { name: 'Ga3 — Gāndhāra', meaning: 'Pure major 3rd · Antara',           colour: '#34d399' },
  'M1': { name: 'Ma1 — Madhyama', meaning: 'Perfect fourth · Śuddha',                  colour: '#22d3ee' },
  'M2': { name: 'Ma2 — Madhyama', meaning: 'Augmented fourth · Prati/Tīvra',           colour: '#38bdf8' },
  'P' : { name: 'Pa — Pañcama',   meaning: 'Perfect fifth — immovable svara',          colour: '#818cf8' },
  'D1': { name: 'Da1 — Daivata',  meaning: 'Minor 6th · Śuddha',                       colour: '#a78bfa' },
  'D2': { name: 'Da2 — Daivata',  meaning: 'Pure major 6th · Catusruti',               colour: '#c084fc' },
  'D3': { name: 'Da3 — Daivata',  meaning: 'Shares pitch position with N2',        colour: '#e879f9' },
  'N1': { name: 'Ni1 — Niṣāda',  meaning: 'Minor 7th · Kaiśiki',                      colour: '#f472b6' },
  'N2': { name: 'Ni2 — Niṣāda',  meaning: 'Shares pitch position with D3',               colour: '#fb7185' },
  'N3': { name: 'Ni3 — Niṣāda',  meaning: 'Pure major 7th · Kākali',                  colour: '#fda4af' },
}

interface NoteInfo {
  ratio: number
  svaraKey: string
  octave: 'kil' | 'mid' | 'tar'
  token: string
}

function buildNoteInfoMap(raga: Melakarta): Record<string, NoteInfo> {
  const variants = getMelakartaVariantMap(raga.number)
const rKey = variants.R
const gKeyFinal = variants.G
const mKey = variants.M
const dKey = variants.D
const nKey = variants.N

  const mk = (ratio: number, svaraKey: string, octave: NoteInfo['octave'], token: string): NoteInfo =>
    ({ ratio, svaraKey, octave, token })

  return {
    's':  mk(JI['S'],          'S',         'mid', 's'),
    'r':  mk(JI[rKey],         rKey,        'mid', 'r'),
    'g':  mk(JI[gKeyFinal],    gKeyFinal,   'mid', 'g'),
    'm':  mk(JI[mKey],         mKey,        'mid', 'm'),
    'p':  mk(JI['P'],          'P',         'mid', 'p'),
    'd':  mk(JI[dKey],         dKey,        'mid', 'd'),
    'n':  mk(JI[nKey],         nKey,        'mid', 'n'),
    'S':  mk(JI['S']  * 2,     'S',         'tar', 'S'),
    'R':  mk(JI[rKey] * 2,     rKey,        'tar', 'R'),
    'G':  mk(JI[gKeyFinal]*2,  gKeyFinal,   'tar', 'G'),
    'M':  mk(JI[mKey] * 2,     mKey,        'tar', 'M'),
    'P':  mk(JI['P']  * 2,     'P',         'tar', 'P'),
    'D':  mk(JI[dKey] * 2,     dKey,        'tar', 'D'),
    'N':  mk(JI[nKey] * 2,     nKey,        'tar', 'N'),
    's,': mk(JI['S']  / 2,     'S',         'kil', 's,'),
    'r,': mk(JI[rKey] / 2,     rKey,        'kil', 'r,'),
    'g,': mk(JI[gKeyFinal]/2,  gKeyFinal,   'kil', 'g,'),
    'm,': mk(JI[mKey] / 2,     mKey,        'kil', 'm,'),
    'p,': mk(JI['P']  / 2,     'P',         'kil', 'p,'),
    'd,': mk(JI[dKey] / 2,     dKey,        'kil', 'd,'),
    'n,': mk(JI[nKey] / 2,     nKey,        'kil', 'n,'),
    'Ṡ': mk(JI['S']  * 2,     'S',         'tar', 'Ṡ'),
    'Ṙ': mk(JI[rKey] * 2,     rKey,        'tar', 'Ṙ'),
    // Curriculum aliases used in Mel Sthāyi and Janta exercises.
    // P_high is upper-octave Pa; ṇ is lower-octave Ni.
    'P_high': mk(JI['P'] * 2, 'P', 'tar', 'P_high'),
    'ṇ': mk(JI[nKey] / 2, nKey, 'kil', 'ṇ'),
    'Ġ': mk(JI[gKeyFinal]*2,  gKeyFinal,   'tar', 'Ġ'),
    'Ṁ': mk(JI[mKey] * 2,     mKey,        'tar', 'Ṁ'),
    'Ṗ': mk(JI['P']  * 2,     'P',         'tar', 'Ṗ'),
    'Ṅ': mk(JI[nKey] * 2,     nKey,        'tar', 'Ṅ'),
    'Ṣ': mk(JI['S']  / 2,     'S',         'kil', 'Ṣ'),
    'Ṛ': mk(JI[rKey] / 2,     rKey,        'kil', 'Ṛ'),
    'Ṃ': mk(JI[mKey] / 2,     mKey,        'kil', 'Ṃ'),
    'Ḍ': mk(JI[dKey] / 2,     dKey,        'kil', 'Ḍ'),
    'Ṇ': mk(JI[nKey] / 2,     nKey,        'kil', 'Ṇ'),
    'P̣': mk(JI['P'] / 2, 'P', 'kil', 'P̣'),
    'Ṗ2': mk(JI['P'] / 2, 'P', 'kil', 'Ṗ'),
  }
}

interface NoteEvent {
  noteInfo: NoteInfo | null
  durationMult: number
  token: string
  isRest: boolean
  displayIdx: number
  /** A phrase separation (-) follows this svara: it lifts off slightly; no time is added. */
  breathAfter?: boolean
}

function parseToEvents(noteStr: string, noteInfoMap: Record<string, NoteInfo>): NoteEvent[] {
  const rawTokens = noteStr.trim().split(/\s+/).filter(Boolean)
  const events: NoteEvent[] = []
  let lastNoteIdx = -1

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i]
    if (tok === '|' || tok === '||') continue
    if (tok === ',') {
      if (lastNoteIdx >= 0 && !events[lastNoteIdx].isRest) {
        events[lastNoteIdx].durationMult += 1
      }
      continue
    }
    if (tok === '-') {
      // Phrase separation, not a rest: it takes no time (karnATik Beginners' Lessons
      // Notation, p. 3). The svara before it lifts off slightly so the split is heard.
      if (lastNoteIdx >= 0) events[lastNoteIdx].breathAfter = true
      continue
    }
    let durationMult = 1
    let j = i + 1
    while (j < rawTokens.length && rawTokens[j] === ',') { durationMult += 1; j++ }
    const normTok = tok.normalize('NFC')
    // Curriculum JSON marks the lower octave with an underscore (e.g. n_),
    // while the legacy player uses a trailing comma (n,). Support both.
    const legacyLowerOctaveToken =
      /^[srgmpdn][._]$/.test(tok)
        ? `${tok.slice(0, -1)},`
        : ''
    const info =
      noteInfoMap[normTok] ??
      noteInfoMap[tok] ??
      (legacyLowerOctaveToken ? noteInfoMap[legacyLowerOctaveToken] : null) ??
      null
    events.push({ noteInfo: info, durationMult, token: tok, isRest: !info, displayIdx: i })
    lastNoteIdx = events.length - 1
    if (j > i + 1) i = j - 1
  }
  return events
}

/**
 * Start position (in note slots) of every displayed token, mirroring
 * parseToEvents: a note and each of its ',' holds take one slot; '-' (phrase
 * separation) and bar lines take none (null).
 */
function noteSlotStarts(noteStr: string, noteInfoMap: Record<string, NoteInfo>): (number | null)[] {
  const tokens = noteStr.trim().split(/\s+/).filter(Boolean)
  const slots: (number | null)[] = tokens.map(() => null)
  let cursor = 0
  for (const ev of parseToEvents(noteStr, noteInfoMap)) {
    slots[ev.displayIdx] = cursor
    if (ev.token !== '-') {
      let extra = 1
      for (let t = ev.displayIdx + 1; t < tokens.length && extra < ev.durationMult; t++) {
        if (tokens[t] === ',') slots[t] = cursor + extra++
        else if (tokens[t] !== '|' && tokens[t] !== '||') break
      }
    }
    cursor += ev.durationMult
  }
  return slots
}

export function synthNoteJI(
  tonicHz: number, ratio: number, _prevRatio: number | null,
  durationMult: number, beatSec: number, instrument: string,
  volume: number, startTime: number, ringOutSeconds = 0, pulseSeconds = 0,
): () => void {
  // _prevRatio is kept for call-site compatibility. Plain svaras no longer
  // slide in from the previous note; gamakas belong to the Gamaka engine.
  const note = playInstrumentNote({
    ctx: getAudioContext(),
    hz: tonicHz * ratio,
    startTime,
    duration: beatSec * durationMult,
    instrument,
    volume,
    steady: isSteadySvaraRatio(ratio),
    kampita: durationMult >= 2,
    ringOutSeconds,
    pulseSeconds,
  })
  return () => note.stop()
}

function buildDisplayMap(
  noteStr: string,
  nim: Record<string, NoteInfo>
): (number | null)[] {
  const rawTokens = noteStr.trim().split(/\s+/).filter(Boolean)
  const events = parseToEvents(noteStr, nim)
  const evMap: (number | null)[] = Array(rawTokens.length).fill(null)

  // Map each actual note/rest event to its original token position.
  events.forEach((ev, idx) => {
    if (ev.displayIdx >= 0 && ev.displayIdx < rawTokens.length) {
      evMap[ev.displayIdx] = idx
    }
  })

  // Hold markers belong to the preceding note, even when a tala
  // separator occurs between that note and its continuation marker.
  let previousEvent: number | null = null

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i]

    if (tok === '|' || tok === '||') {
      continue
    }

    if (tok === ',') {
      evMap[i] = previousEvent
      continue
    }

    if (evMap[i] !== null) {
      previousEvent = evMap[i]
    }
  }

  return evMap
}

function scheduleSequence(
  events: NoteEvent[], tonicHz: number, beatSec: number,
  instrument: string, volume: number,
  onNote: (idx: number) => void, onDone: (endAt: number) => void,
  onClock: (clock: PracticeClock) => void,
  requestedStartAt?: number,
  finalRingOutSeconds = 0,
  pulseSeconds = 0,
  /** The phrase's last svara lifts off this many seconds early (a breath before the next phrase). */
  finalBreathSeconds = 0,
): () => void {
  const ctx = getAudioContext()
  let cancelled = false
  // Start on the audio clock (sample-accurate) when a start time is given, so
  // the ārohaṇa → avarohaṇa pause does not depend on screen-refresh timers.
  const startAt = Math.max(ctx.currentTime + 0.06, requestedStartAt ?? 0)
  let lastNoteIdx = -1
  events.forEach((ev, i) => { if (!ev.isRest && ev.noteInfo) lastNoteIdx = i })
  let cursor = startAt
  let prevRatio: number | null = null
  const eventStarts: Array<{ idx: number; at: number }> = []
  const cancelNotes: (() => void)[] = []

  const pending: { ev: NoteEvent; i: number; at: number }[] = []
  events.forEach((ev, i) => {
    eventStarts.push({ idx: i, at: cursor })
    if (!ev.isRest && ev.noteInfo) pending.push({ ev, i, at: cursor })
    cursor += beatSec * ev.durationMult
  })
  // Create each note's audio nodes shortly before it sounds instead of all at
  // once: a long alankāram has hundreds of svaras, and building them together
  // froze the page for most of a second when Play was pressed.
  let nextToSynth = 0
  let pumpTimer = 0
  const pump = () => {
    if (cancelled) return
    const horizon = ctx.currentTime + (document.hidden ? 3 : 0.6)
    while (nextToSynth < pending.length && pending[nextToSynth].at < horizon) {
      const { ev, i, at } = pending[nextToSynth++]
      if (!ev.noteInfo) continue
      const breath = i === lastNoteIdx ? Math.min(finalBreathSeconds, beatSec * ev.durationMult * 0.6)
        : ev.breathAfter ? phraseBreathSeconds(beatSec * ev.durationMult) : 0
      cancelNotes.push(synthNoteJI(tonicHz, ev.noteInfo.ratio, prevRatio, ev.durationMult - breath / beatSec, beatSec, instrument, volume, at,
        i === lastNoteIdx ? finalRingOutSeconds : 0, pulseSeconds))
      prevRatio = ev.noteInfo.ratio
    }
    if (nextToSynth < pending.length) pumpTimer = window.setTimeout(pump, 120)
  }
  pump()

  onClock({ startAt, endAt: cursor })
  let raf = 0
  let timer = 0
  let next = 0
  let lastIdx = -1
  let finished = false
  const finish = () => {
    if (finished || cancelled) return
    finished = true
    if (raf) cancelAnimationFrame(raf)
    if (timer) window.clearTimeout(timer)
    onDone(cursor)
  }
  // Screen-refresh ticks stop while the tab is in the background, so a timer on
  // the audio clock also completes the sequence (Loop / Play All keep going).
  const watchdog = () => {
    if (cancelled || finished) return
    if (ctx.currentTime >= cursor + 0.12) { finish(); return }
    timer = window.setTimeout(watchdog, Math.max(50, (cursor + 0.12 - ctx.currentTime) * 1000))
  }
  timer = window.setTimeout(watchdog, Math.max(50, (cursor + 0.12 - ctx.currentTime) * 1000))
  const tick = () => {
    if (cancelled || finished) return
    const now = getAudioOutputTime(ctx)
    while (next < eventStarts.length && eventStarts[next].at <= now) {
      if (eventStarts[next].idx !== lastIdx) {
        lastIdx = eventStarts[next].idx
        onNote(lastIdx)
      }
      next++
    }
    if (now >= cursor && lastIdx !== -1) {
      lastIdx = -1
      onNote(-1)
    }
    if (now >= cursor + 0.12) {
      finish()
      return
    }
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => {
    cancelled = true
    if (raf) cancelAnimationFrame(raf)
    if (timer) window.clearTimeout(timer)
    if (pumpTimer) window.clearTimeout(pumpTimer)
    cancelNotes.forEach(cancel => cancel())
  }
}

// Three kālams in chaturaśra nadai: 1, 2 and 4 svaras per akshara.
const SPEEDS = KALAMS.map(kalam => ({ label: kalam.short, mult: kalam.notesPerBeat, desc: `${kalam.label}: ${kalam.desc}` }))

const ADI_TALA: Tala = TALAS.find(item => item.id === 'adi') ?? TALAS[0]
/** The tāla an exercise is written in (from the curriculum), defaulting to Ādi. */
function exerciseTalaOf(ex: { tala?: string; label?: string }): Tala {
  return talaFromCurriculum(ex.tala, ex.label) ?? ADI_TALA
}
const slotCount = (events: NoteEvent[]) => events.reduce((sum, ev) => sum + ev.durationMult, 0)

type TabKey = 'sarali' | 'janta' | 'dhaatu' | 'mel' | 'kil' | 'alankara'

const TABS: { id: TabKey; label: string }[] = [
  { id: 'sarali',   label: 'Sarali' },
  { id: 'janta',    label: 'Janta' },
  { id: 'dhaatu',   label: 'Dhaatu' },
  { id: 'mel',      label: 'Mel Stāyi' },
  { id: 'kil',      label: 'Kīḷ Stāyi' },
  { id: 'alankara', label: 'Alankāram' },
]

function mmgToEx(ex: VarisaiExercise): { label: string; aro: string; avro: string } {
  const half = Math.max(1, Math.floor(ex.lines.length / 2))
  const aroLines = ex.lines.slice(0, half)
  const avroLines = ex.lines.slice(half)
  const aro = aroLines.map((l) => l.tokens).join(' ')
  const avro = avroLines.length > 0 ? avroLines.map((l) => l.tokens).join(' ') : aro
  return { label: ex.name, aro, avro }
}

const EXERCISES: Record<TabKey, { label: string; aro: string; avro: string; aroSwarasthana?: string; avroSwarasthana?: string }[]> = {
  sarali:   saraliVarisaiMmg.map(mmgToEx),
  janta:    jantaVarisaiMmg.map(mmgToEx),
  dhaatu:   dhatuVarisaiMmg.map(mmgToEx),
  mel:      melsthayiVarisaiMmg.map(mmgToEx),
  kil:      mandrasthayiVarisaiMmg.map(mmgToEx),
  alankara: alankaramMmg.map(mmgToEx),
}

type PlayMode = 'aro' | 'avro' | 'both'
type RagaExportExercise = Pick<PlayerExercise, 'label' | 'aro' | 'avro' | 'tala'>

function tokenColour(tok: string): string {
  if (tok === '|' || tok === '||') return 'rgba(255,255,255,0.18)'
  if (tok === '-') return '#475569'
  if (tok === ',') return '#f59e0b'
  if (tok.endsWith(',')) return '#7dd3fc'
  const t = tok.normalize('NFC')
  if (/^[ṢṚṂḌṆ]/.test(t) || (t[0] === 'P' && t.length > 1) || t[0] === 'Ṗ') return '#7dd3fc'
  if (/^[SRGMPDNṠṘĠṀṖṄ]/.test(t)) return '#c4b5fd'
  return '#e2e8f0'
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
interface RagaExerciseCardProps {
  ex: { label: string; aro: string; avro: string; tala?: string }
  idx: number
  nim: Record<string, NoteInfo>
  playMode: PlayMode
  speedIdx: number
  /** Chosen practice tāla, or null to use the lesson's own tāla. */
  talaOverride: Tala | null
  /** Optional silent akshara between phrases (practice aid). */
  silentAkshara: boolean
  guideVisible: boolean
  isPlaying: boolean
  activeEvIdx: { phase: 'aro' | 'avro'; evIdx: number } | null
  playPhase: 'aro' | 'avro' | null
  playRep: number
  practiceClock: PracticeClock | null
  bpm: number
  exportFormat: LessonExportFormat
  downloadDisabled: boolean
  exportingThis: boolean
  exportBusy: boolean
  onPlay: (idx: number) => void
  onDownload: (ex: RagaExportExercise, idx: number) => void
}

/**
 * One exercise card. Memoised: while an exercise plays, only its own card
 * re-renders on each svara, so the page stays responsive on phones.
 */
const RagaExerciseCard = memo(function RagaExerciseCard({
  ex, idx, nim, playMode, speedIdx, talaOverride, silentAkshara, guideVisible, isPlaying, activeEvIdx, playPhase, playRep,
  practiceClock, bpm, exportFormat, downloadDisabled, exportingThis, exportBusy, onPlay, onDownload,
}: RagaExerciseCardProps) {
  const derived = useMemo(() => {
    const aroTokens = ex.aro.trim().split(/\s+/).filter(Boolean)
    const avroTokens = ex.avro.trim().split(/\s+/).filter(Boolean)
    const aroEvents = parseToEvents(ex.aro, nim)
    const avroEvents = parseToEvents(ex.avro, nim)
    const showAro = playMode === 'both' || playMode === 'aro'
    const showAvro = playMode === 'both' || playMode === 'avro'
    const exTala = exerciseTalaOf(ex)
    const practiceTala = talaOverride ?? exTala
    const speedMult = SPEEDS[speedIdx].mult
    // Lay the exercise out in the practice tāla exactly as playback does, so the
    // marks continue through the round (2nd/3rd kālam) and restart on sam after a pause.
    const shownPhases = ([showAro && aroEvents.length ? 'aro' : null, showAvro && avroEvents.length ? 'avro' : null]
      .filter(Boolean)) as ('aro' | 'avro')[]
    const flow = planPracticeFlow(shownPhases.map(phase => slotCount(phase === 'aro' ? aroEvents : avroEvents)),
      speedMult, practiceTala.beats, { pauseBeats: PHRASE_PAUSE_BEATS, fillRound: true, silentAksharas: silentAkshara ? 1 : 0 })
    return {
      aroGroups: groupNotationTokens(aroTokens), avroGroups: groupNotationTokens(avroTokens),
      aroEvMap: buildDisplayMap(ex.aro, nim), avroEvMap: buildDisplayMap(ex.avro, nim),
      aroEvents, avroEvents, showAro, showAvro, exTala, practiceTala, speedMult, shownPhases, flow,
      aroSlots: noteSlotStarts(ex.aro, nim), avroSlots: noteSlotStarts(ex.avro, nim),
      noteCount: aroEvents.filter(e => !e.isRest).length,
    }
  }, [ex, nim, playMode, speedIdx, talaOverride, silentAkshara])
  const { aroGroups, avroGroups, aroEvMap, avroEvMap, aroEvents, avroEvents, showAro, showAvro, exTala, practiceTala, speedMult, shownPhases, flow, noteCount } = derived
  const rep = isPlaying ? playRep : 0
  const marks = useMemo(() => {
    if (!guideVisible) return { aro: [] as (KriyaMarkInfo | null)[], avro: [] as (KriyaMarkInfo | null)[] }
    const offsetSlots = (phase: 'aro' | 'avro') => {
      const placed = flow.phrases.find(item => shownPhases[item.phraseIndex] === phase && item.repetition === rep)
      return placed ? (placed.startBeat - placed.countOriginBeat) * speedMult : 0
    }
    const shift = (slots: (number | null)[], phase: 'aro' | 'avro') => {
      const offset = offsetSlots(phase)
      return kriyaMarksForSlots(slots.map(slot => slot === null ? null : slot + offset), speedMult, practiceTala)
    }
    return { aro: shift(derived.aroSlots, 'aro'), avro: shift(derived.avroSlots, 'avro') }
  }, [derived, guideVisible, rep, flow, shownPhases, speedMult, practiceTala])
  const aroMarks = marks.aro
  const avroMarks = marks.avro

            return (
              <div key={idx} data-exercise-idx={idx} className="raga-exercise-card" style={{ display: 'block', flex: '0 0 auto', width: '100%', height: 'auto', minHeight: 0, minWidth: 0, background: 'var(--surface)', borderRadius: 'var(--radius)', padding: '14px', border: isPlaying ? '1px solid var(--accent)' : '1px solid var(--border)', transition: 'border-color 0.2s' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>
                    <span style={{ fontSize: '0.6rem', color: 'var(--text-faint)', fontFamily: 'monospace', background: 'var(--surface2)', padding: '1px 5px', borderRadius: 3 }}>{idx + 1}</span>
                    <h4 style={{ fontSize: '0.85rem', fontWeight: 600, color: isPlaying ? 'var(--accent)' : 'var(--text)', margin: 0 }}>{ex.label}</h4>
                    <button
                      type="button"
                      aria-label={`Download ${ex.label} as ${exportFormat.toUpperCase()}`}
                      title={`Download ${ex.label} as ${exportFormat.toUpperCase()}`}
                      disabled={downloadDisabled}
                      onClick={() => onDownload(ex, idx)}
                      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, padding: 0, borderRadius: 99, border: '1px solid var(--border)', color: 'var(--accent)', background: 'var(--surface2)', cursor: exportBusy ? 'wait' : 'pointer', opacity: exportBusy ? 0.65 : 1, flexShrink: 0 }}
                    >
                      {exportingThis ? '…' : <Download size={14} aria-hidden="true" />}
                    </button>
                    <span style={{ fontSize: '0.6rem', color: 'var(--text-faint)' }}>{noteCount} notes</span>
                  </div>
                  <div className="raga-tala-line" style={{ flexBasis: '100%', order: 3, fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                    {practiceTala.name} · {practiceTala.beats} aksharas{talaOverride ? ` (lesson: ${exTala.name})` : ''} · {SPEEDS[speedIdx].desc}
                    {flow.repetitions > 1 && <strong style={{ color: 'var(--accent)' }}> · sung {flow.repetitions}× ({flow.repetitions} āvṛttis) to complete the tāla round{isPlaying ? ` · āvṛtti ${playRep + 1} of ${flow.repetitions}` : ''}</strong>}
                  </div>
                  <button onClick={() => onPlay(idx)}
                    style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '4px 14px', borderRadius: 99, fontSize: '0.75rem', fontWeight: 600, border: `1px solid ${isPlaying ? 'var(--red)' : 'var(--accent)'}`, color: isPlaying ? 'var(--red)' : 'var(--accent)', background: isPlaying ? 'rgba(248,113,113,0.08)' : 'transparent', cursor: 'pointer' }}>
                    {isPlaying ? '⏹ Stop' : '▶ Play'}
                  </button>
                </div>

                {isPlaying && <LiveHandGuide visible={guideVisible} clock={practiceClock} bpm={bpm} tala={practiceTala} />}

                {showAro && (
                  <div className="raga-note-line" style={{ marginBottom: showAvro ? 'var(--space-1)' : 0, lineHeight: 2.0, minWidth: 0 }}>
                    <span style={{ fontSize: '0.58rem', color: '#86efac', opacity: 0.8, marginRight: 6, fontWeight: 700 }}>↑</span>
                    {aroGroups.map((group, gi) => (
                      <span className="raga-phrase-group" key={`aro-group-${gi}`}>
                        {group.map(({ tok, ti }) => {
                      const evIdx = aroEvMap[ti]
                      const isTala = tok === '|' || tok === '||'
                      const isHold = tok === ','
                      const isActive = isPlaying && playPhase === 'aro' && activeEvIdx?.phase === 'aro'
                        && evIdx !== null && activeEvIdx.evIdx === evIdx && !aroEvents[evIdx]?.isRest
                      const col = isActive ? '#172421' : (isTala ? '#8A8175' : '#263D3A')
                      const activeInfo = isActive && evIdx !== null ? aroEvents[evIdx]?.noteInfo : null
                      const activeBg = activeInfo ? (SVARA_INFO[activeInfo.svaraKey]?.colour ?? 'var(--accent)') : 'var(--accent)'
                      const mark = aroMarks[ti] ?? null
                      return (
                        <span key={ti} className="raga-note-cell" style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', padding: isTala ? '0 3px' : '0 1px', marginRight: 2, background: 'transparent', opacity: isTala ? 0.35 : 1 }}>
                          <b style={{ display: 'inline-block', fontFamily: 'monospace', fontSize: '0.98rem', padding: isTala ? 0 : '3px 6px', borderRadius: 4, background: isActive ? activeBg : 'transparent', color: col, fontWeight: isActive ? 800 : isTala ? 300 : 400, transition: 'background 0.05s' }}>
                            {isHold ? '—' : (isActive && activeInfo ? activeInfo.svaraKey : tok)}
                          </b>
                          {guideVisible && !isTala && <KriyaMark mark={mark} active={isActive && !!mark} />}
                        </span>
                      )
                        })}
                      </span>
                    ))}
                  </div>
                )}

                {showAvro && (
                  <div className="raga-note-line" style={{ lineHeight: 2.0, minWidth: 0 }}>
                    <span style={{ fontSize: '0.58rem', color: '#c4b5fd', opacity: 0.8, marginRight: 6, fontWeight: 700 }}>↓</span>
                    {avroGroups.map((group, gi) => (
                      <span className="raga-phrase-group" key={`avro-group-${gi}`}>
                        {group.map(({ tok, ti }) => {
                      const evIdx = avroEvMap[ti]
                      const isTala = tok === '|' || tok === '||'
                      const isHold = tok === ','
                      const isActive = isPlaying && playPhase === 'avro' && activeEvIdx?.phase === 'avro'
                        && evIdx !== null && activeEvIdx.evIdx === evIdx && !avroEvents[evIdx]?.isRest
                      const col = isActive ? '#172421' : (isTala ? '#8A8175' : '#263D3A')
                      const activeInfo = isActive && evIdx !== null ? avroEvents[evIdx]?.noteInfo : null
                      const activeBg = activeInfo ? (SVARA_INFO[activeInfo.svaraKey]?.colour ?? '#c4b5fd') : '#c4b5fd'
                      const mark = avroMarks[ti] ?? null
                      return (
                        <span key={ti} className="raga-note-cell" style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', padding: isTala ? '0 3px' : '0 1px', marginRight: 2, background: 'transparent', opacity: isTala ? 0.35 : 1 }}>
                          <b style={{ display: 'inline-block', fontFamily: 'monospace', fontSize: '0.98rem', padding: isTala ? 0 : '3px 6px', borderRadius: 4, background: isActive ? activeBg : 'transparent', color: col, fontWeight: isActive ? 800 : isTala ? 300 : 400, transition: 'background 0.05s' }}>
                            {isHold ? '—' : (isActive && activeInfo ? activeInfo.svaraKey : tok)}
                          </b>
                          {guideVisible && !isTala && <KriyaMark mark={mark} active={isActive && !!mark} />}
                        </span>
                      )
                        })}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )
})

export default function RagaLibrary({ settingsContainer, initialMelakarta = 15 }: { settingsContainer?: HTMLDivElement | null; initialMelakarta?: number }) {
  const { settings } = useAppStore()
  const [search, setSearch] = useState('')
  const [chakraFilter, setChakraFilter] = useState<number | null>(null)
  const [selectedRaga, setSelectedRaga] = useState<Melakarta>(() => {
    const raga = MELAKARTAS.find(item => item.number === initialMelakarta)
    if (!raga) throw new Error(`Unknown Melakarta practice target: ${initialMelakarta}`)
    return raga
  })
  const [curriculumExercises, setCurriculumExercises] =
  useState<Partial<Record<TabKey, PlayerExercise[]>>>({})
  const [loadedCurriculumNumber, setLoadedCurriculumNumber] = useState<number | null>(null)
  
useEffect(() => {
  let cancelled = false
  setLoadedCurriculumNumber(null)

  async function loadSelectedCurriculum() {
    try {
      const mela = await getMelakartaCurriculum(selectedRaga.number)

      const tabMap: Record<TabKey, CurriculumTab> = {
        sarali: 'sarali',
        janta: 'janta',
        dhaatu: 'dhaatu',
        mel: 'mel',
        kil: 'kil',
        alankara: 'alankara',
      }

      const loaded: Partial<Record<TabKey, PlayerExercise[]>> = {}

      for (const [uiTab, curriculumTab] of Object.entries(tabMap) as [
        TabKey,
        CurriculumTab,
      ][]) {
        loaded[uiTab] = getPlayerExercises(mela, curriculumTab)
      }

      if (!cancelled) {
        setCurriculumExercises(loaded)
        setLoadedCurriculumNumber(selectedRaga.number)
      }
    } catch (error) {
      console.error('Failed to load raga curriculum:', error)

      if (!cancelled) {
        setCurriculumExercises({})
        setLoadedCurriculumNumber(null)
      }
    }
  }

  void loadSelectedCurriculum()

  return () => {
    cancelled = true
  }
}, [selectedRaga.number])

  const [tab, setTab] = useState<TabKey>('sarali')
  const [speedIdx, setSpeedIdx] = useState(0)
  const [playMode, setPlayMode] = useState<PlayMode>('both')
  const [loopMode, setLoopMode] = useState(false)
  const [practiceClock, setPracticeClock] = useState<PracticeClock | null>(null)
  const [handGuideSettingsContainer, setHandGuideSettingsContainer] = useState<HTMLDivElement | null>(null)
  const [playingIdx, setPlayingIdx] = useState(-1)
  const [scalePlaying, setScalePlaying] = useState(false)
  const [scalePlayError, setScalePlayError] = useState('')
  const [exportFormat, setExportFormat] = useState<LessonExportFormat>('wav')
  const [exportingKey, setExportingKey] = useState<string | null>(null)
  const [exportStatus, setExportStatus] = useState('')
  const [exportError, setExportError] = useState('')
  const [activeEvIdx, setActiveEvIdx] = useState<{ phase: 'aro' | 'avro'; evIdx: number } | null>(null)
  const [playPhase, setPlayPhase] = useState<'aro' | 'avro' | null>(null)
  // Which āvṛtti (repetition) of the exercise is sounding (3rd kālam sings it twice per round).
  const [playRep, setPlayRep] = useState(0)
  const [selectedExercise, setSelectedExercise] = useState<{ tab: TabKey; idx: number } | null>(null)
  // ── Mobile master-detail: showList=true → show rāga list, false → show detail
  const [showList, setShowList] = useState(true)
  // ── Desktop: optionally hide the rāga list to give exercises more room
  const [listHidden, setListHidden] = useState(() => { try { return window.localStorage.getItem('nada.ragaListHidden') === '1' } catch { return false } })
  useEffect(() => { try { window.localStorage.setItem('nada.ragaListHidden', listHidden ? '1' : '0') } catch { /* ignore */ } }, [listHidden])
  const handGuide = useHandGuide()
  const exerciseGridRef = useRef<HTMLDivElement | null>(null)
  // Keep the exercise that is playing in view (e.g. during Play All).
  useEffect(() => {
    if (playingIdx < 0) return
    const card = exerciseGridRef.current?.querySelector<HTMLElement>(`[data-exercise-idx="${playingIdx}"]`)
    card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [playingIdx, tab])

  // ── Reactive isMobile — updates on window resize (breakpoint 900px covers phones + tablets)
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 600 : false
  )
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 600)
    window.addEventListener('resize', check)
    check() // run once on mount to ensure correct value
    return () => window.removeEventListener('resize', check)
  }, [])

  const stopRef = useRef<(() => void) | null>(null)
  const loopRef = useRef(false)
  type QueueItem = { tab: TabKey; idx: number }
  const queueRef = useRef<QueueItem[]>([])
  const queueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playbackVersionRef = useRef(0)
  const handlePlayRef = useRef<(idx: number, preserveQueue?: boolean) => void>(() => {})

  const filtered = MELAKARTAS.filter(r => {
    const q = search.toLowerCase()
    const matchSearch = !q || r.name.toLowerCase().includes(q)
      || (r.nameTelugu || '').includes(q) || String(r.number).includes(q)
    const matchChakra = chakraFilter === null || r.chakra === chakraFilter
    return matchSearch && matchChakra
  })

  const exercises = curriculumExercises[tab] ?? EXERCISES[tab]
  const noteInfoMap = useMemo(() => buildNoteInfoMap(selectedRaga), [selectedRaga])
  const ragaExerciseCount = TABS.reduce((count, item) => count + (curriculumExercises[item.id]?.length ?? 0), 0)

  const exportExercises = async (
    key: string,
    title: string,
    items: { tab: TabKey; exercise: RagaExportExercise }[],
  ) => {
    if (exportingKey) return
    if (loadedCurriculumNumber !== selectedRaga.number) {
      setExportError('Wait for this rāga’s full curriculum to load before downloading.')
      return
    }
    setExportingKey(key)
    setExportError('')
    setExportStatus(`Preparing ${title}…`)
    try {
      const segments = items.map(({ tab: itemTab, exercise }) => {
        const category = TABS.find(item => item.id === itemTab)
        const phrases = [exercise.aro, exercise.avro].filter(Boolean)
        const notation = [
          ...(exercise.aro ? [`Ārohaṇa: ${exercise.aro}`] : []),
          ...(exercise.avro ? [`Avarohaṇa: ${exercise.avro}`] : []),
        ]
        return buildRagaExportSegment(
          `${category?.label ?? itemTab} · ${exercise.label}`,
          phrases,
          notation,
          selectedRaga.number,
          settings.bpm,
          settings.tonicHz,
          'solfa',
          handGuide.talaFor(exerciseTalaOf(exercise)).beats,
          handGuide.silentAkshara ? 1 : 0,
        )
      })
      await exportLessonSequence(
        `Melakarta ${selectedRaga.number} ${selectedRaga.name} ${title}`,
        segments,
        settings,
        exportFormat,
        setExportStatus,
      )
      setExportStatus(`${title} saved as ${exportFormat.toUpperCase()}.`)
    } catch (reason) {
      setExportStatus('')
      setExportError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setExportingKey(null)
    }
  };

  // Identify the exact swarasthāna for the currently sounding exercise event.
  const getActiveNoteInfo = (): { info: NoteInfo; svaraInfo: typeof SVARA_INFO[string] } | null => {
    if (!activeEvIdx) return null
    const ex = exercises[playingIdx] as { aro: string; avro: string } | undefined
    const noteStr = scalePlaying
      ? activeEvIdx.phase === 'aro' ? 's r g m p d n S' : 'S n d p m g r s'
      : ex && (activeEvIdx.phase === 'aro' ? ex.aro : ex.avro)
    if (!noteStr) return null
    const events = parseToEvents(noteStr, noteInfoMap)
    const ev = events[activeEvIdx.evIdx]
    if (!ev?.noteInfo) return null
    const si = SVARA_INFO[ev.noteInfo.svaraKey]
    return si ? { info: ev.noteInfo, svaraInfo: si } : null
  }

  const activeNoteDisplay = getActiveNoteInfo()


  const stopCurrent = useCallback(() => {
    playbackVersionRef.current++
    loopRef.current = false
    queueRef.current = []
    if (queueTimerRef.current) { clearTimeout(queueTimerRef.current); queueTimerRef.current = null }
    if (playbackTimerRef.current) { clearTimeout(playbackTimerRef.current); playbackTimerRef.current = null }
    stopRef.current?.()
    stopSequence()
    stopRef.current = null
    setPlayingIdx(-1)
    setScalePlaying(false)
    setActiveEvIdx(null)
    setPlayPhase(null)
    setPracticeClock(null)
  }, [])

  useEffect(() => stopCurrent, [stopCurrent])

  const handleRagaSelect = useCallback((raga: Melakarta) => {
    stopCurrent()
    setSelectedRaga(raga)
    // On mobile/tablet: switch to detail view after selecting
    if (isMobile) {
      setShowList(false)
    }
  }, [stopCurrent, isMobile])

  /**
   * Play phrases (ārohaṇa / avarohaṇa) laid out in the exercise's tāla:
   * 2nd and 3rd kālam continue in the same round, the exercise repeats until
   * it ends on sam (3rd kālam: two āvṛttis per Ādi round), and the breathing
   * pause comes only where a phrase completes a round. All phrases are
   * scheduled on the audio clock at once so there is never a gap mid-round.
   */
  const playFlow = useCallback((
    phases: { phase: 'aro' | 'avro'; events: NoteEvent[] }[],
    tala: Tala,
    playbackVersion: number,
    onFinished: () => void,
  ) => {
    const ctx = getAudioContext()
    const notesPerBeat = SPEEDS[speedIdx].mult
    const masterBeat = 60 / settings.bpm
    const slotSec = masterBeat / notesPerBeat
    const flow = planPracticeFlow(phases.map(item => slotCount(item.events)), notesPerBeat, tala.beats,
      { pauseBeats: PHRASE_PAUSE_BEATS, fillRound: true, silentAksharas: handGuide.silentAkshara ? 1 : 0 })
    const t0 = ctx.currentTime + 0.08
    const flowEnd = t0 + flow.totalBeats * masterBeat
    const origins = Array.from(new Set(flow.phrases.map(item => item.countOriginBeat))).map(beat => t0 + beat * masterBeat)
    setPracticeClock({ startAt: t0, endAt: t0 + flow.totalBeats * masterBeat, phraseStarts: origins })
    const cancels: (() => void)[] = []
    flow.phrases.forEach((item, index) => {
      const { phase, events } = phases[item.phraseIndex]
      const isLast = index === flow.phrases.length - 1
      // Phrase endings: before a pause the svara ends cleanly so the pause is silent;
      // where the next phrase follows directly in tāla, the svara lifts off early (a breath).
      // Only the very last svara of the exercise rings out.
      const ringOut = isLast ? masterBeat : 0
      const lastEvent = [...events].reverse().find(ev => !ev.isRest && ev.noteInfo)
      const breath = !isLast && item.pauseAfterBeats <= 0 && item.gapAfterBeats <= 0 && lastEvent ? phraseBreathSeconds(slotSec * lastEvent.durationMult) : 0
      cancels.push(scheduleSequence(
        events, settings.tonicHz, slotSec, settings.instrument, settings.volume,
        evIdx => {
          if (playbackVersion !== playbackVersionRef.current) return
          if (evIdx < 0) { if (item.pauseAfterBeats > 0) setActiveEvIdx(null); return }
          setPlayPhase(phase)
          setPlayRep(item.repetition)
          setActiveEvIdx({ phase, evIdx })
        },
        () => {
          if (!isLast || playbackVersion !== playbackVersionRef.current) return
          setActiveEvIdx(null)
          // Silent-akshara mode: keep counting the tāla through the silent beats to sam.
          const remaining = flowEnd - ctx.currentTime
          if (flow.tailBeats > 0 && remaining > 0.05) {
            playbackTimerRef.current = setTimeout(() => {
              if (playbackVersion !== playbackVersionRef.current) return
              setPlayPhase(null)
              onFinished()
            }, remaining * 1000)
            return
          }
          setPlayPhase(null)
          onFinished()
        },
        () => { /* the flow sets one clock for the whole exercise */ },
        t0 + item.startBeat * masterBeat, ringOut, masterBeat, breath,
      ))
    })
    stopRef.current = () => cancels.forEach(cancel => cancel())
  }, [settings, speedIdx, handGuide.silentAkshara])

  const handlePlay = useCallback(
    async (idx: number, preserveQueue = false) => {
      if (!preserveQueue && playingIdx === idx) { stopCurrent(); return }
      if (preserveQueue) {
        stopRef.current?.()
        stopSequence()
        stopRef.current = null
        setActiveEvIdx(null)
        setPlayPhase(null)
      } else {
        stopCurrent()
      }
      const playbackVersion = ++playbackVersionRef.current
      const ctx = getAudioContext()
      if (ctx.state === 'suspended') await ctx.resume()
      if (playbackVersion !== playbackVersionRef.current) return
      const ex = exercises[idx] as { label: string; aro: string; avro: string; tala?: string }
      const nim = buildNoteInfoMap(selectedRaga)
      const beatSec = (60 / settings.bpm) / SPEEDS[speedIdx].mult
      const directions: ('aro' | 'avro')[] = playMode === 'aro' ? ['aro'] : playMode === 'avro' ? ['avro'] : ['aro', 'avro']
      const phases = directions
        .map(phase => ({ phase, events: parseToEvents(phase === 'aro' ? ex.aro : ex.avro, nim) }))
        .filter(item => item.events.length > 0)
      loopRef.current = loopMode
      setPlayingIdx(idx)
      setPlayRep(0)
      const runExercise = () => {
        if (playbackVersion !== playbackVersionRef.current) return
        const cleanup = () => {
          if (loopRef.current) { playbackTimerRef.current = setTimeout(runExercise, beatSec * 400) }
          else {
            setPlayingIdx(-1); setActiveEvIdx(null); setPlayPhase(null)
            const next = queueRef.current.shift()
            if (next) {
              queueTimerRef.current = setTimeout(() => {
                setTab(next.tab)
                queueTimerRef.current = setTimeout(() => {
                  handlePlayRef.current(next.idx, true)
                }, 80)
              }, 250)
            }
          }
        }
        if (!phases.length) { cleanup(); return }
        playFlow(phases, handGuide.talaFor(exerciseTalaOf(ex)), playbackVersion, cleanup)
      }
      runExercise()
    },
    [playingIdx, selectedRaga, settings, speedIdx, playMode, loopMode, exercises, stopCurrent, playFlow, handGuide]
  )

  const handleScalePlay = useCallback(async () => {
    stopCurrent()
    setScalePlayError('')
    const playbackVersion = ++playbackVersionRef.current
    try {
      const ctx = getAudioContext()
      if (ctx.state === 'suspended') await ctx.resume()
      if (playbackVersion !== playbackVersionRef.current) return
      if (ctx.state !== 'running') throw new Error('Audio is not running. Check browser audio permissions.')

      const noteInfoMap = buildNoteInfoMap(selectedRaga)
      const aro = { phase: 'aro' as const, events: parseToEvents('s r g m p d n S', noteInfoMap) }
      const avro = { phase: 'avro' as const, events: parseToEvents('S n d p m g r s', noteInfoMap) }
      const phases = playMode === 'aro' ? [aro] : playMode === 'avro' ? [avro] : [aro, avro]
      loopRef.current = loopMode
      setScalePlaying(true)
      const run = () => {
        if (playbackVersion !== playbackVersionRef.current) return
        playFlow(phases, handGuide.talaFor(ADI_TALA), playbackVersion, () => {
          if (loopRef.current) playbackTimerRef.current = setTimeout(run, 300)
          else setScalePlaying(false)
        })
      }
      run()
    } catch (error) {
      if (playbackVersion !== playbackVersionRef.current) return
      stopCurrent()
      setScalePlayError(error instanceof Error ? error.message : String(error))
    }
  }, [loopMode, playMode, selectedRaga, stopCurrent, playFlow, handGuide])

  // Keep a current callable for queue transitions across tab changes.
  handlePlayRef.current = (idx: number, preserveQueue = false) => { void handlePlay(idx, preserveQueue) }
  // Stable callbacks so memoised exercise cards do not re-render on every svara.
  const onPlayCard = useCallback((idx: number) => handlePlayRef.current(idx), [])

  const startPlaybackQueue = useCallback((items: QueueItem[]) => {
    if (!items.length) return
    stopCurrent()
    loopRef.current = false
    setLoopMode(false)
    queueRef.current = items.slice(1)
    const first = items[0]
    setTab(first.tab)
    queueTimerRef.current = setTimeout(() => {
      handlePlayRef.current(first.idx, true)
    }, 80)
  }, [stopCurrent])

  const playAllCurrentCategory = useCallback(() => {
    const list = curriculumExercises[tab] ?? EXERCISES[tab]
    startPlaybackQueue(list.map((_, idx) => ({ tab, idx })))
  }, [curriculumExercises, tab, startPlaybackQueue])

  const playAllSelectedRaga = useCallback(() => {
    const items = TABS.flatMap(t =>
      (curriculumExercises[t.id] ?? EXERCISES[t.id]).map((_, idx) => ({ tab: t.id, idx }))
    )
    startPlaybackQueue(items)
  }, [curriculumExercises, startPlaybackQueue])

  const downloadCurrentCategory = () => {
    const category = TABS.find(item => item.id === tab)
    if (!category) return
    void exportExercises(
      `category:${tab}`,
      `${category.label} Full Practice`,
      exercises.map(exercise => ({ tab, exercise })),
    )
  }

  const downloadFullRaga = () => {
    const items = TABS.flatMap(item =>
      (curriculumExercises[item.id] ?? []).map(exercise => ({ tab: item.id, exercise })),
    )
    void exportExercises('raga:full', 'Full Practice', items)
  }

  const downloadSingleExerciseRef = useRef<(exercise: RagaExportExercise, index: number) => void>(() => {})
  const onDownloadCard = useCallback((exercise: RagaExportExercise, index: number) => downloadSingleExerciseRef.current(exercise, index), [])
  const downloadSingleExercise = (exercise: RagaExportExercise, index: number) => {
    const category = TABS.find(item => item.id === tab)
    if (!category) return
    void exportExercises(
      `exercise:${tab}:${index}`,
      exercise.label,
      [{ tab, exercise }],
    )
  }
  downloadSingleExerciseRef.current = downloadSingleExercise

  const handleTabChange = useCallback((t: TabKey) => {
    stopCurrent(); setTab(t)
  }, [stopCurrent])

  const playSingleNote = useCallback((info: NoteInfo) => {
    stopCurrent()
    const ctx = getAudioContext()
    stopRef.current = synthNoteJI(settings.tonicHz, info.ratio, null, 1.5, 0.6, settings.instrument, settings.volume, ctx.currentTime + 0.02)
  }, [settings, stopCurrent])

  

  // ── RENDER ────────────────────────────────────────────────────────────────
  return (
    <div className="raga-library-root" style={{ display: 'flex', height: '100%', width: '100%', minWidth: 0, overflow: 'hidden' }}>

      {/* ── Left panel: Rāga Picker ──
          Desktop: always visible (256px)
          Mobile: full screen when showList=true, hidden when showList=false */}
      <div style={{
        width: isMobile ? '100%' : 256,
        flexShrink: 0,
        minWidth: 0,
        borderRight: isMobile ? 'none' : '1px solid var(--border)',
        display: (isMobile && !showList) || (!isMobile && listHidden) ? 'none' : 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}>
        <div style={{ flex: 1, overflowY: 'auto', padding: 'var(--space-2)' }}>
          {filtered.map(raga => (
            <button key={raga.number} onClick={() => handleRagaSelect(raga)}
              style={{ width: '100%', textAlign: 'left', padding: isMobile ? '10px var(--space-3)' : '5px var(--space-3)', borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer', background: selectedRaga.number === raga.number ? 'var(--accent-dim)' : 'transparent', color: selectedRaga.number === raga.number ? 'var(--accent)' : 'var(--text)', marginBottom: 1, display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
              <span style={{ fontSize: '0.62rem', color: 'var(--text-faint)', fontFamily: 'monospace', minWidth: 22 }}>{raga.number}</span>
              <div>
                <div style={{ fontSize: isMobile ? '1rem' : '0.78rem', fontWeight: 600 }}>{raga.name}</div>
                <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)' }}>{raga.nameTelugu} · {raga.chakraName}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* ── Right panel: Detail view ──
          Desktop: always visible
          Mobile: full screen when showList=false, hidden when showList=true */}
      <div style={{
        flex: 1,
        minWidth: 0,
        display: isMobile && showList ? 'none' : 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        width: isMobile ? '100%' : undefined,
      }}>

        {/* Rāga header */}
        <div style={{ padding: 'var(--space-3) var(--space-4)', borderBottom: '1px solid var(--border)', background: 'var(--surface)', flexShrink: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-3)' }}>
              {/* Back to list button — mobile only */}
              {isMobile && (
                <button
                  onClick={() => { stopCurrent(); setShowList(true) }}
                  style={{ padding: '6px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', background: 'var(--surface2)', color: 'var(--accent)', fontSize: '0.8rem', cursor: 'pointer', flexShrink: 0, marginTop: 2 }}
                >← Rāgas</button>
              )}
              {!isMobile && (
                <button type="button" className="raga-list-toggle" aria-pressed={!listHidden} onClick={() => setListHidden(!listHidden)}
                  title={listHidden ? 'Show the list of rāgas' : 'Hide the list of rāgas to give the exercises more room'}>
                  {listHidden ? '☰ Show rāgas' : '◀ Hide rāgas'}
                </button>
              )}
              <div>
                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.4rem', color: 'var(--accent)', margin: 0 }}>{selectedRaga.name}</h2>
              </div>
            </div>

          </div>

        </div>

        {settingsContainer && createPortal(
          <div className="raga-practice-settings" style={{ padding: '0 16px 16px', minWidth: 0 }}>
          <div ref={setHandGuideSettingsContainer}/>
          <h3 style={{ fontSize: '1rem', marginTop: 12 }}>Choose a rāga</h3>
          <label style={{ display: 'block' }}>Search rāga or number
            <input aria-label="Search rāga or number" placeholder="Search rāga or number" value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ width: '100%', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '6px 10px', color: 'var(--text)' }} />
          </label>
          <div role="group" aria-label="Chakra filter" style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 8 }}>
            <button onClick={() => setChakraFilter(null)} aria-pressed={chakraFilter === null}>All</button>
            {CHAKRA_NAMES.map((name, index) => <button key={name} aria-pressed={chakraFilter === index + 1}
              onClick={() => setChakraFilter(chakraFilter === index + 1 ? null : index + 1)}>{name}</button>)}
          </div>
          <label style={{ display: 'block', marginTop: 8 }}>Selected rāga
            <select aria-label="Selected Melakarta" value={filtered.some(raga => raga.number === selectedRaga.number) ? selectedRaga.number : ''}
              onChange={event => { const raga = filtered.find(value => value.number === Number(event.target.value)); if (raga) handleRagaSelect(raga) }}
              style={{ width: '100%', padding: 6 }}>
              {!filtered.some(raga => raga.number === selectedRaga.number) && <option value="">Choose a matching rāga</option>}
              {filtered.map(raga => <option key={raga.number} value={raga.number}>{raga.number}. {raga.name}</option>)}
            </select>
          </label>
          <h3 style={{ fontSize: '1rem', marginTop: 12 }}>{selectedRaga.name}</h3>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{selectedRaga.nameDevanagari} · {selectedRaga.nameTelugu}</div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-faint)', marginTop: 2 }}>
            #{selectedRaga.number} · Chakra {selectedRaga.chakra}: {selectedRaga.chakraName} · {selectedRaga.notes.M === 5 ? 'Śuddha Madhyama' : 'Prati Madhyama'}
          </div>
          <h3 style={{ fontSize: '1rem', marginTop: 12 }}>Swarasthānas</h3>
          <div aria-live="polite" style={{ marginTop: 8, minHeight: 54, padding: '7px 11px', borderRadius: 'var(--radius-sm)', display: 'flex', alignItems: 'center', gap: 10, background: activeNoteDisplay ? `${activeNoteDisplay.svaraInfo.colour}18` : '#F3F0E8', border: `1px solid ${activeNoteDisplay ? `${activeNoteDisplay.svaraInfo.colour}70` : '#D9D2C5'}`, color: '#203633' }}>
            {activeNoteDisplay ? (
              <>
                <div style={{ width: 38, height: 38, borderRadius: 10, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: activeNoteDisplay.svaraInfo.colour, color: '#172421', fontSize: '1rem', fontWeight: 800, fontFamily: 'monospace' }}>{activeNoteDisplay.info.token}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.9rem', lineHeight: 1.35, fontWeight: 800, color: '#173E42' }}>{activeNoteDisplay.svaraInfo.name} <span style={{ fontFamily: 'monospace' }}>({activeNoteDisplay.info.svaraKey})</span></div>
                  <div style={{ fontSize: '0.76rem', lineHeight: 1.4, color: '#394D49' }}>{activeNoteDisplay.svaraInfo.meaning}</div>
                  <div style={{ fontSize: '0.72rem', color: '#52615D', fontFamily: 'monospace' }}>{activeNoteDisplay.info.octave === 'kil' ? '↓ Mandra sthāyi' : activeNoteDisplay.info.octave === 'tar' ? '↑ Tāra sthāyi' : '· Madhya sthāyi'}</div>
                </div>
              </>
            ) : (
              <div style={{ fontSize: '0.8rem', color: '#52615D' }}>Live swarasthāna appears here during playback · Select a note to hear its pitch</div>
            )}
          </div>

          {/* Scale display */}
          <div style={{ marginTop: 'var(--space-2)', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.6rem', color: 'var(--text-faint)', marginRight: 2, minWidth: 40 }}>↑ Āro</span>
              {Object.entries(noteInfoMap).filter(([k]) => /^[srgmpdn]$/.test(k)).map(([k, info]) => (
                <button key={'asc-' + k} onClick={() => playSingleNote(info)}
                  aria-current={scalePlaying && activeNoteDisplay?.info.token === info.token ? 'true' : undefined}
                  title={`${SVARA_INFO[info.svaraKey]?.name} — play swara`}
                  style={{ padding: '3px 10px', borderRadius: 'var(--radius-sm)', border: `1px solid ${SVARA_INFO[info.svaraKey]?.colour ?? 'var(--border)'}44`, background: scalePlaying && activeNoteDisplay?.info.token === info.token ? '#facc15' : 'var(--surface2)', color: scalePlaying && activeNoteDisplay?.info.token === info.token ? '#172421' : SVARA_INFO[info.svaraKey]?.colour ?? 'var(--text)', fontSize: '0.75rem', fontFamily: 'monospace', cursor: 'pointer', fontWeight: 600 }}>
                  <span>{k}</span><span style={{ display: 'block', marginTop: 1, fontSize: '0.62rem', color: '#243B38', fontWeight: 800 }}>{SVARA_INFO[info.svaraKey]?.name}</span>
                </button>
              ))}
              {(() => { const info = noteInfoMap['S']; return info ? (
                <button key="upper-S" onClick={() => playSingleNote(info)}
                  aria-current={scalePlaying && activeNoteDisplay?.info.token === info.token ? 'true' : undefined}
                  title={`${SVARA_INFO['S']?.name} — play swara`}
                  style={{ padding: '3px 10px', borderRadius: 'var(--radius-sm)', border: `1px solid ${SVARA_INFO['S']?.colour ?? 'var(--border)'}44`, background: scalePlaying && activeNoteDisplay?.info.token === info.token ? '#facc15' : 'var(--surface2)', color: scalePlaying && activeNoteDisplay?.info.token === info.token ? '#172421' : '#c4b5fd', fontSize: '0.75rem', fontFamily: 'monospace', cursor: 'pointer', fontWeight: 600 }}>
                  <span>S</span><span style={{ display: 'block', marginTop: 1, fontSize: '0.62rem', color: '#243B38', fontWeight: 800 }}>{SVARA_INFO.S.name}</span>
                </button>
              ) : null })()}
            </div>
          </div>

          {/* Notation legend */}
            <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', marginTop: 2 }}>
              {[
                { sample: 's r g m p d n', desc: 'middle octave', col: 'var(--text)' },
                { sample: 'S R G M P D N', desc: 'upper (Tāra)',  col: 'var(--accent)' },
                { sample: 's, r, g,',      desc: 'lower (Kīḷ)',   col: 'var(--accent2)' },
                { sample: ',',             desc: 'hold (Dīrgha)', col: '#f59e0b' },
                { sample: '| ||',          desc: 'tāla markers',  col: 'var(--text-muted)' },
              ].map(({ sample, desc, col }) => (
                <span key={desc} style={{ fontSize: '0.6rem', fontFamily: 'monospace' }}>
                  <span style={{ color: col }}>{sample}</span>
                  <span style={{ color: 'var(--text-faint)' }}> = {desc}</span>
                </span>
              ))}
            </div>

          <h3 style={{ fontSize: '1rem', marginTop: 16 }}>Playback</h3>
          <div style={{ marginTop: 'var(--space-2)', display: 'flex', gap: 'var(--space-3)', alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={() => scalePlaying ? stopCurrent() : void handleScalePlay()}
              style={{ padding: '4px 12px', borderRadius: 99, fontSize: '0.7rem', fontWeight: 600, border: '1px solid var(--accent)', cursor: 'pointer', background: scalePlaying ? 'var(--accent)' : 'var(--surface2)', color: scalePlaying ? '#000' : 'var(--accent)' }}>
              {scalePlaying ? '⏹ Stop scale' : `▶ Play ${playMode === 'aro' ? 'Ārohaṇa' : playMode === 'avro' ? 'Avarohaṇa' : 'both scales'}`}
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ fontSize: '0.65rem', color: 'var(--text-faint)' }}>Speed</span>
              {SPEEDS.map((sp, i) => (
                <button key={i} onClick={() => { stopCurrent(); setSpeedIdx(i) }} title={sp.desc} aria-pressed={speedIdx === i}
                  style={{ padding: '2px 9px', borderRadius: 99, fontSize: '0.7rem', fontWeight: 600, border: '1px solid', cursor: 'pointer', background: speedIdx === i ? 'var(--accent)' : 'var(--surface2)', borderColor: speedIdx === i ? 'var(--accent)' : 'var(--border)', color: speedIdx === i ? '#000' : 'var(--text-muted)' }}>
                  {sp.label}
                </button>
              ))}
            </div>
            <div style={{ width: 1, height: 18, background: 'var(--border)' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ fontSize: '0.65rem', color: 'var(--text-faint)' }}>Play</span>
              {(['aro', 'both', 'avro'] as PlayMode[]).map(pm => (
                <button key={pm} onClick={() => { stopCurrent(); setPlayMode(pm) }} aria-pressed={playMode === pm}
                  style={{ padding: '2px 9px', borderRadius: 99, fontSize: '0.7rem', fontWeight: 600, border: '1px solid', cursor: 'pointer', background: playMode === pm ? 'var(--accent)' : 'var(--surface2)', borderColor: playMode === pm ? 'var(--accent)' : 'var(--border)', color: playMode === pm ? '#000' : 'var(--text-muted)' }}>
                  {pm === 'aro' ? '↑ Āro' : pm === 'avro' ? '↓ Avro' : '↑↓ Both'}
                </button>
              ))}
            </div>
            <div style={{ width: 1, height: 18, background: 'var(--border)' }} />
            <button aria-pressed={loopMode} onClick={() => { const n = !loopMode; setLoopMode(n); loopRef.current = n }}
              style={{ padding: '2px 11px', borderRadius: 99, fontSize: '0.7rem', fontWeight: 600, border: '1px solid', cursor: 'pointer', background: loopMode ? 'var(--accent)' : 'var(--surface2)', borderColor: loopMode ? 'var(--accent)' : 'var(--border)', color: loopMode ? '#000' : 'var(--text-muted)' }}>
              🔁 Loop
            </button>
          </div>
          {scalePlayError && <p role="alert" style={{ color: 'var(--red)', fontSize: '0.75rem', margin: '6px 0 0' }}>Scale playback unavailable: {scalePlayError}</p>}

          {/* Playing status bar */}
          {playingIdx !== -1 && (
            <div style={{ marginTop: 'var(--space-2)', display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
              <div style={{ display: 'flex', gap: 3 }}>
                {[0, 1, 2].map(d => <div key={d} style={{ width: 3, height: 11, borderRadius: 2, background: 'var(--accent)', opacity: 0.7, animation: `bounce 0.7s ${d * 0.15}s ease-in-out infinite alternate` }} />)}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--accent)' }}>{exercises[playingIdx].label}</span>
              {playPhase && (
                <span style={{ fontSize: '0.68rem', padding: '1px 7px', borderRadius: 99, background: playPhase === 'aro' ? 'rgba(100,200,100,0.12)' : 'rgba(200,150,255,0.12)', color: playPhase === 'aro' ? '#86efac' : '#c4b5fd', border: `1px solid ${playPhase === 'aro' ? 'rgba(100,200,100,0.3)' : 'rgba(200,150,255,0.3)'}` }}>
                  {playPhase === 'aro' ? '↑ Ārohaṇa' : '↓ Avarohaṇa'}
                </span>
              )}
              <button onClick={stopCurrent} style={{ fontSize: '0.7rem', padding: '2px 9px', borderRadius: 99, border: '1px solid var(--red)', color: 'var(--red)', cursor: 'pointer', background: 'rgba(248,113,113,0.1)' }}>⏹ Stop</button>
            </div>
          )}

        {/* ── Tab bar ── */}
        <h3 style={{ fontSize: '1rem', marginTop: 16 }}>Exercises</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', borderBottom: '1px solid var(--border)', background: 'var(--surface)', flexShrink: 0 }}>
          {TABS.map(t => (
            <button key={t.id} onClick={() => handleTabChange(t.id)} aria-pressed={tab === t.id}
              style={{ padding: 'var(--space-2) var(--space-3)', fontSize: '0.78rem', fontWeight: tab === t.id ? 600 : 400, color: tab === t.id ? 'var(--accent)' : 'var(--text-muted)', borderBottom: tab === t.id ? '2px solid var(--accent)' : '2px solid transparent', cursor: 'pointer', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 4 }}>
              {t.label}
              <span style={{ fontSize: '0.58rem', background: 'var(--surface2)', padding: '0px 4px', borderRadius: 99, color: 'var(--text-faint)' }}>{(curriculumExercises[t.id] ?? EXERCISES[t.id]).length}</span>
            </button>
          ))}
        </div>

        {/* ── Sequential playback controls ── */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px var(--space-3)', borderBottom: '1px solid var(--border)', background: 'var(--surface2)', flexShrink: 0 }}>
          <button onClick={playAllCurrentCategory}
            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 11px', borderRadius: 99, border: '1px solid var(--accent)', color: 'var(--accent)', background: 'transparent', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
            ▶ Play All {TABS.find(t => t.id === tab)?.label} ({exercises.length})
          </button>
          <button onClick={playAllSelectedRaga}
            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 11px', borderRadius: 99, border: '1px solid var(--accent)', color: 'var(--accent)', background: 'transparent', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
            ▶ Play Rāga — all categories
          </button>
          {queueRef.current.length > 0 && (
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Queue: {queueRef.current.length} exercises remaining</span>
          )}
          {(playingIdx !== -1 || queueRef.current.length > 0) && (
            <button onClick={stopCurrent} style={{ padding: '5px 11px', borderRadius: 99, border: '1px solid var(--red)', color: 'var(--red)', background: 'transparent', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>⏹ Stop queue</button>
          )}
        </div>

          <h3 style={{ fontSize: '1rem', marginTop: 16 }}>Downloads</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label htmlFor="melakarta-export-format" style={{ fontSize: '0.72rem', fontWeight: 600 }}>Format</label>
            <select
              id="melakarta-export-format"
              value={exportFormat}
              disabled={exportingKey !== null}
              onChange={event => setExportFormat(event.target.value as LessonExportFormat)}
              style={{ minHeight: 32, padding: '0 8px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)' }}
            >
              <option value="wav">WAV audio</option>
              <option value="mp3">MP3 audio</option>
              <option value="mp4">MP4 notation video</option>
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6, marginTop: 8 }}>
            <button
              type="button"
              disabled={loadedCurriculumNumber !== selectedRaga.number || exportingKey !== null || exercises.length === 0}
              onClick={downloadCurrentCategory}
              style={{ minHeight: 34, padding: '5px 8px', borderRadius: 99, border: '1px solid var(--accent)', background: 'var(--surface2)', color: 'var(--accent)', fontSize: '0.7rem', fontWeight: 600, cursor: exportingKey ? 'wait' : 'pointer', opacity: exportingKey ? 0.65 : 1 }}
            >
              {exportingKey === `category:${tab}` ? 'Creating file…' : `↓ Download all ${TABS.find(item => item.id === tab)?.label ?? tab} (${exercises.length})`}
            </button>
            <button
              type="button"
              disabled={loadedCurriculumNumber !== selectedRaga.number || exportingKey !== null || ragaExerciseCount === 0}
              onClick={downloadFullRaga}
              style={{ minHeight: 34, padding: '5px 8px', borderRadius: 99, border: '1px solid var(--accent)', background: 'var(--surface2)', color: 'var(--accent)', fontSize: '0.7rem', fontWeight: 600, cursor: exportingKey ? 'wait' : 'pointer', opacity: exportingKey ? 0.65 : 1 }}
            >
              {exportingKey === 'raga:full' ? 'Creating file…' : `↓ Download full rāga (${ragaExerciseCount})`}
            </button>
          </div>
          <p aria-live="polite" role={exportError ? 'alert' : 'status'} style={{ minHeight: '1.2em', margin: '8px 0 0', fontSize: '0.72rem', color: exportError ? 'var(--red)' : 'var(--text-muted)' }}>
            {exportError || exportStatus || `Each download uses the selected format. MP4 includes exercise notation.`}
          </p>
          </div>,
          settingsContainer
        )}

        {/* ── Exercise grid ── */}
        <HandGuideSettings guide={handGuide} bpm={settings.bpm} container={handGuideSettingsContainer} />
        <div ref={exerciseGridRef} className={`raga-exercise-grid raga-tab-${tab}`} style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', padding: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: '14px', alignItems: 'stretch' }}>
          <div className="kriya-legend-row">
            <PracticeTalaSelect guide={handGuide} id="raga-practice-tala" />
            {handGuide.visible && <KriyaLegend tala={handGuide.override} />}
          </div>
          {exercises.map((ex, idx) => {
            const isPlaying = playingIdx === idx
            return <RagaExerciseCard key={idx} ex={ex} idx={idx} nim={noteInfoMap} playMode={playMode} speedIdx={speedIdx}
              talaOverride={handGuide.override} silentAkshara={handGuide.silentAkshara} guideVisible={handGuide.visible} isPlaying={isPlaying}
              activeEvIdx={isPlaying ? activeEvIdx : null} playPhase={isPlaying ? playPhase : null} playRep={isPlaying ? playRep : 0}
              practiceClock={isPlaying ? practiceClock : null} bpm={settings.bpm} exportFormat={exportFormat}
              downloadDisabled={loadedCurriculumNumber !== selectedRaga.number || exportingKey !== null}
              exportingThis={exportingKey === `exercise:${tab}:${idx}`} exportBusy={exportingKey !== null}
              onPlay={onPlayCard} onDownload={onDownloadCard} />
          })}
        </div>
      </div>
    </div>
  )
}
