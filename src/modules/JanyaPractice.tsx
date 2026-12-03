import { createPortal } from 'react-dom'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getAudioContext, getAudioOutputTime } from '../audio/engine'
import { exportLessonSequence, type LessonExportFormat } from '../audio/lessonExport'
import { MELAKARTAS } from '../data/ragas'
import { useAppStore } from '../store/useAppStore'
import { SVARA_REGISTRY, resolveSvaraPitch } from '../music/tuning'
import { SvaraValidationError } from '../music/svaraValidation'
import { KALAMS, planPracticeFlow, talaFromCurriculum } from '../music/practiceTiming'
import { TALAS } from '../data/talas'
import type { Tala } from '../types/index'
import {
  JANYA_CATEGORIES, normalizeJanyaName, validateJanyaExercise,
  buildJanyaPlaybackPlan, janyaNotationTokens, janyaEventIndexAtTime, PHRASE_PAUSE_BEATS,
  type JanyaCategory, type JanyaExercise, type JanyaPracticeData, type JanyaSpeed, type JanyaDirection,
} from '../music/janyaCurriculum'
import { synthNoteJI } from './RagaLibrary'
import './janya-practice.css'
import { useHandGuide, HandGuideSettings, LiveHandGuide, KriyaMark, KriyaLegend, PracticeTalaSelect, kriyaMarksForSlots, type PracticeClock, type KriyaMarkInfo } from '../components/RagaHandGuide'
import { RagaExportPanel } from '../components/RagaExportPanel'
import { integrateJanyaBooklet } from '../music/janyaBooklet'
import { buildRagaExportSegment } from '../music/ragaLessonExport'

type PracticeTab = 'scale' | 'exercises' | JanyaCategory | 'about'
type Segment = { key: string; notation: string; category?: JanyaCategory; displayTokenIndex?: number }
type ActiveNote = { key: string; tokenIndex: number; token: string; svaraId: keyof typeof SVARA_REGISTRY; octave: number; repetition: number }

const ADI_TALA: Tala = TALAS.find(item => item.id === 'adi') ?? TALAS[0]
const exerciseTalaOf = (exercise: JanyaExercise): Tala => talaFromCurriculum(exercise.tala, exercise.name) ?? ADI_TALA

/** Note slots (1st kālam aksharas) of one phrase; 0 if it cannot be read. */
function phraseSlots(notation: string, parent: number): number {
  try { return buildJanyaPlaybackPlan([notation], parent, 60, 1).durationSeconds } catch { return 0 }
}

async function fetchData(name: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${name}`, { signal })
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
  return response.json()
}

function exerciseSegments(exercise: JanyaExercise, category: JanyaCategory, direction: JanyaDirection): Segment[] {
  const hasParts = exercise.sections.some(section => !section.direction)
  return exercise.sections.flatMap((section, index) =>
    (hasParts ? !section.direction : direction === 'both' || section.direction === direction)
      ? [{ key: `${category}:${exercise.id}:${index}`, notation: section.notation.swarasthana, category }]
      : [])
}

function notationError(segments: Segment[], parent: number): string {
  if (!segments.length) return 'No notation is supplied for this direction.'
  try {
    for (const segment of segments) {
      if (!janyaNotationTokens(segment.notation, parent).some(token => token.item?.kind === 'note')) {
        return 'No playable notes are supplied.'
      }
    }
    return ''
  } catch (error) {
    if (!(error instanceof SvaraValidationError)) throw error
    return 'This exercise notation needs correction. Practise the rāga scale above instead.'
  }
}

/** Hand-guide mark for each displayed token of one phrase, shifted to its place in the tāla round. */
function janyaMarks(notation: string, parent: number, speed: number, tala: Tala, offsetSlots: number): (KriyaMarkInfo | null)[] {
  let tokens: ReturnType<typeof janyaNotationTokens>
  let plan: ReturnType<typeof buildJanyaPlaybackPlan>
  // At 60 BPM and 1st kālam, seconds equal note slots.
  try {
    tokens = janyaNotationTokens(notation, parent)
    plan = buildJanyaPlaybackPlan([notation], parent, 60, 1)
  } catch { return [] }
  const slots: (number | null)[] = tokens.map(() => null)
  for (const event of plan.events) {
    slots[event.tokenIndex] = event.startSeconds
    let extra = 1
    for (let t = event.tokenIndex + 1; t < tokens.length && extra < event.item.durationBeats; t++) {
      if (tokens[t].raw === ',') slots[t] = event.startSeconds + extra++
      else if (tokens[t].item?.kind !== 'bar') break
    }
  }
  return kriyaMarksForSlots(slots.map(slot => slot === null ? null : slot + offsetSlots), speed, tala)
}

/** Where each phrase sits in its tāla round (note slots from the last sam), as playback lays it out. */
function janyaFlow(notations: string[], parent: number, speed: number, tala: Tala, silentAksharas = 0) {
  return planPracticeFlow(notations.map(notation => phraseSlots(notation, parent)), speed, tala.beats,
    { pauseBeats: PHRASE_PAUSE_BEATS, fillRound: true, silentAksharas })
}
function flowOffsets(flow: ReturnType<typeof janyaFlow>, count: number, speed: number, repetition: number): number[] {
  return Array.from({ length: count }, (_, index) => {
    const placed = flow.phrases.find(item => item.phraseIndex === index && item.repetition === repetition)
      ?? flow.phrases.find(item => item.phraseIndex === index)
    return placed ? (placed.startBeat - placed.countOriginBeat) * speed : 0
  })
}

/** Read-only notation line (exercise cards). Memoised so idle cards never re-render. */
const JanyaNotationLine = memo(function JanyaNotationLine({ notation, parent, activeTokenIndex, marks, guideVisible }: {
  notation: string; parent: number; activeTokenIndex: number; marks: (KriyaMarkInfo | null)[]; guideVisible: boolean
}) {
  let tokens: ReturnType<typeof janyaNotationTokens>
  try { tokens = janyaNotationTokens(notation, parent) } catch (error) {
    if (!(error instanceof SvaraValidationError)) throw error
    return <span>{notation}</span>
  }
  return <>{tokens.map(({ raw, item }, tokenIndex) => {
    const active = activeTokenIndex === tokenIndex
    const node = <span key={tokenIndex} className={active ? 'janya-note-active' : 'janya-note'} aria-current={active ? 'true' : undefined}>{raw === ',' ? '—' : raw}{' '}</span>
    if (!guideVisible || item?.kind === 'bar') return node
    const mark = marks[tokenIndex] ?? null
    return <span key={tokenIndex} className="janya-note-cell">{node}<KriyaMark mark={mark} active={active && !!mark} /></span>
  })}</>
})

interface JanyaExerciseCardProps {
  exercise: JanyaExercise
  segments: Segment[]
  error: string
  exerciseCategory: JanyaCategory
  showCategory: boolean
  parent: number
  speed: JanyaSpeed
  direction: JanyaDirection
  /** Chosen practice tāla, or null for the lesson's own tāla. */
  talaOverride: Tala | null
  /** Optional silent akshara between phrases (practice aid). */
  silentAkshara: boolean
  guideVisible: boolean
  isPlaying: boolean
  /** Only set for the card that is playing. */
  active: ActiveNote | null
  practiceClock: PracticeClock | null
  bpm: number
  onPlay: (segments: Segment[], label: string, key: string, tala: Tala) => void
  onStop: () => void
}

/** One Janya exercise card. Memoised: only the playing card re-renders on each svara. */
const JanyaExerciseCard = memo(function JanyaExerciseCard({
  exercise, segments, error, exerciseCategory, showCategory, parent, speed, direction, talaOverride, silentAkshara, guideVisible,
  isPlaying, active, practiceClock, bpm, onPlay, onStop,
}: JanyaExerciseCardProps) {
  const key = `${exerciseCategory}:${exercise.id}`
  const exTala = useMemo(() => exerciseTalaOf(exercise), [exercise])
  const practiceTala = talaOverride ?? exTala
  const notations = useMemo(() => segments.map(segment => segment.notation), [segments])
  const flow = useMemo(() => janyaFlow(notations, parent, speed, practiceTala, silentAkshara ? 1 : 0), [notations, parent, speed, practiceTala, silentAkshara])
  const repetition = isPlaying ? active?.repetition ?? 0 : 0
  const offsets = useMemo(() => flowOffsets(flow, notations.length, speed, repetition), [flow, notations.length, speed, repetition])
  const sections = useMemo(() => exercise.sections
    .map((section, sectionIndex) => ({ section, sectionIndex }))
    .filter(({ section }) => !section.direction || direction === 'both' || section.direction === direction), [exercise, direction])
  const marksBySection = useMemo(() => sections.map(({ section, sectionIndex }) => {
    if (!guideVisible) return []
    const position = segments.findIndex(segment => segment.key === `${key}:${sectionIndex}`)
    return janyaMarks(section.notation.swarasthana, parent, speed, practiceTala, position >= 0 ? offsets[position] : 0)
  }), [sections, guideVisible, segments, key, parent, speed, practiceTala, offsets])
  const kalam = KALAMS.find(item => item.notesPerBeat === speed)?.label
  return <section className={`janya-exercise-card${isPlaying ? ' is-playing' : ''}`}>
    <div className="janya-exercise-heading"><h3>{showCategory ? `${JANYA_CATEGORIES[exerciseCategory]} · ` : ''}{exercise.name}</h3>
      <button disabled={!!error} onClick={() => isPlaying ? onStop() : onPlay(segments, exercise.name, key, practiceTala)}>{isPlaying ? 'Stop' : 'Play'}</button>
    </div>
    <p className="janya-tala">Tāla: {talaOverride ? practiceTala.name : exercise.tala ?? exTala.name} · {practiceTala.beats} aksharas
      {talaOverride && ` (lesson: ${exercise.tala ?? exTala.name})`}
      {flow.repetitions > 1 && <strong> · {kalam}: sung {flow.repetitions}× ({flow.repetitions} āvṛttis) to complete the tāla round{isPlaying ? ` · āvṛtti ${repetition + 1} of ${flow.repetitions}` : ''}</strong>}</p>
    {isPlaying && <LiveHandGuide visible={guideVisible} clock={practiceClock} bpm={bpm} tala={practiceTala} />}
    {error && <p className="janya-unplayable">{error}</p>}
    {sections.map(({ section, sectionIndex }, index) => <div className="janya-exercise-section" key={sectionIndex}><h4>{section.label}</h4>
      <div className="janya-notation"><JanyaNotationLine notation={section.notation.swarasthana} parent={parent}
        activeTokenIndex={active && active.key === `${key}:${sectionIndex}` ? active.tokenIndex : -1}
        marks={marksBySection[index]} guideVisible={guideVisible} /></div>
    </div>)}
  </section>
})

export default function JanyaPractice({ settingsContainer, initialRagaId }: { settingsContainer?: HTMLDivElement | null; initialRagaId?: string }) {
  const settings = useAppStore(state => state.settings)
  const [data, setData] = useState<(JanyaPracticeData & { bookletReview?: ReturnType<typeof integrateJanyaBooklet>['bookletReview'] }) | null>(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('all')
  const [parent, setParent] = useState('')
  const [page, setPage] = useState(0)
  const [selectedId, setSelectedId] = useState(initialRagaId ?? '')
  const [category, setCategory] = useState<PracticeTab>('exercises')
  const [playingKey, setPlayingKey] = useState('')
  const [speed, setSpeed] = useState<JanyaSpeed>(1)
  const [direction, setDirection] = useState<JanyaDirection>('both')
  const [loop, setLoop] = useState(false)
  const [practiceClock, setPracticeClock] = useState<PracticeClock | null>(null)
  const [handGuideSettingsContainer, setHandGuideSettingsContainer] = useState<HTMLDivElement | null>(null)
  const handGuide = useHandGuide()
  const [listHidden, setListHidden] = useState(() => { try { return window.localStorage.getItem('nada.janyaListHidden') === '1' } catch { return false } })
  useEffect(() => { try { window.localStorage.setItem('nada.janyaListHidden', listHidden ? '1' : '0') } catch { /* ignore */ } }, [listHidden])
  const loopRef = useRef(false)
  const [playStatus, setPlayStatus] = useState('')
  const [playError, setPlayError] = useState('')
  const [activeNote, setActiveNote] = useState<ActiveNote | null>(null)
  const version = useRef(0)
  const animation = useRef(0)
  const stopScheduler = useRef<(() => void) | null>(null)
  const cancelNotes = useRef<{ end: number; cancel: () => void }[]>([])
  const practiceContent = useRef<HTMLDivElement | null>(null)
  const pageSize = 60

  useEffect(() => {
    const controller = new AbortController()
    setData(null)
    setLoadError('')
    fetchData('janya_vakra_ragas_exercises_200.json', controller.signal).then(booklet => {
      if (!controller.signal.aborted) {
        const integrated = integrateJanyaBooklet(booklet)
        if (initialRagaId && !integrated.ragas.some(raga => raga.id === initialRagaId)) {
          throw new Error(`The linked rāga is not available for practice: ${initialRagaId}`)
        }
        if (initialRagaId) setPage(Math.floor(integrated.ragas.findIndex(raga => raga.id === initialRagaId) / pageSize))
        setData(integrated)
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : String(error))
    })
    return () => controller.abort()
  }, [attempt, initialRagaId])

  const matches = useMemo(() => {
    const query = normalizeJanyaName(search)
    return (data?.ragas ?? []).filter(raga =>
      (!query || normalizeJanyaName(raga.name).includes(query) || normalizeJanyaName(raga.id).includes(query) || String(raga.parent) === search.trim()) &&
      (!parent || raga.parent === Number(parent)) &&
      (kind !== 'curriculum' || Object.values(raga.exercises).some(exercises => exercises.length > 0)) &&
      (kind !== 'vakra' || raga.isVakra))
  }, [data, search, parent, kind])
  const selected = matches.find(raga => raga.id === selectedId) ?? matches[0]
  const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1)
  const currentPage = Math.min(page, lastPage)
  const exercisePlans = useMemo(() => selected ? (Object.keys(JANYA_CATEGORIES) as JanyaCategory[]).flatMap(key =>
    (selected.exercises[key] ?? []).map(exercise => {
      const segments = exerciseSegments(exercise, key, direction)
      const issues = validateJanyaExercise(selected, exercise, data?.releaseStatus)
      return { exercise, category: key, segments, error: issues.length ? issues.join(' ') : notationError(segments, selected.parent) }
    })) : [], [selected, direction, data?.releaseStatus])
  const exportableExercisePlans = selected ? exercisePlans.filter(plan => {
    const allDirections = exerciseSegments(plan.exercise, plan.category, 'both')
    return validateJanyaExercise(selected, plan.exercise, data?.releaseStatus).length === 0 &&
      notationError(allDirections, selected.parent) === ''
  }) : []
  const visibleExercisePlans = category === 'exercises' ? exercisePlans : exercisePlans.filter(plan => plan.category === category)
  const selectedExerciseCount = selected?.exerciseReviewSummary?.accepted ?? 0

  const exportSelectedRaga = async (
    format: LessonExportFormat,
    onProgress: (message: string) => void,
  ) => {
    if (!selected || !data) throw new Error('Load a rāga with a verified exercise curriculum before saving.');
    if (exportableExercisePlans.length === 0) throw new Error('This rāga has no playable curriculum exercises to save.');

    const segments = exportableExercisePlans.map(plan => {
      const sections = plan.exercise.sections;
      const phrases = sections.map(section => section.notation.swarasthana);
      const notation = sections.map(section => `${section.label}: ${section.notation.swarasthana}`);
      return buildRagaExportSegment(
        `${JANYA_CATEGORIES[plan.category]} · ${plan.exercise.name}`,
        phrases,
        notation,
        selected.parent,
        settings.bpm,
        settings.tonicHz,
        'swarasthana',
        handGuide.talaFor(exerciseTalaOf(plan.exercise)).beats,
        handGuide.silentAkshara ? 1 : 0,
      );
    });
    await exportLessonSequence(
      `Janya ${selected.name} Full Practice`,
      segments,
      settings,
      format,
      onProgress,
    );
  };

  useEffect(() => {
    setCategory('exercises')
    if (practiceContent.current) practiceContent.current.scrollTop = 0
  }, [selected?.id])

  const stop = useCallback(() => {
    version.current++
    cancelAnimationFrame(animation.current)
    stopScheduler.current?.()
    stopScheduler.current = null
    cancelNotes.current.forEach(note => note.cancel())
    cancelNotes.current = []
    setPlayingKey('')
    setPlayStatus('')
    setActiveNote(null)
    setPracticeClock(null)
  }, [])

  useEffect(() => {
    stop()
    setPlayError('')
    return stop
  }, [selected?.id, speed, direction, settings.tonicHz, settings.bpm, settings.instrument, settings.volume, stop])

  const play = async (segments: Segment[], label: string, key: string, tala?: Tala | null) => {
    stop()
    setPlayError('')
    if (!selected) return
    const playbackVersion = version.current
    try {
      if (selected.scalePlaybackBlocked) throw new Error('Playback is unavailable until this source interpretation or variant has been reviewed.')
      for (const segment of segments) {
        if (!segment.category) continue
        const exercisePlan = exercisePlans.find(plan => plan.category === segment.category && plan.segments.some(item => item.key === segment.key))
        if (!exercisePlan || exercisePlan.error) throw new Error(exercisePlan?.error || 'Exercise has not passed review.')
      }
      const error = notationError(segments, selected.parent)
      if (error) throw new Error(error)
      // The display and audio consume the same explicit notation. Never substitute solfa.
      const plan = buildJanyaPlaybackPlan(segments.map(segment => segment.notation), selected.parent, settings.bpm, speed, 'swarasthana',
        { phraseGapBeats: PHRASE_PAUSE_BEATS, talaBeats: tala?.beats, fillRound: !!tala, silentAksharas: tala && handGuide.silentAkshara ? 1 : 0 })
      const ctx = getAudioContext()
      if (ctx.state === 'suspended') await ctx.resume()
      if (playbackVersion !== version.current) return
      if (ctx.state !== 'running') throw new Error('Audio is not running. Check browser audio permissions.')
      setPlayingKey(key)
      setPlayStatus(`Playing ${label} · ${settings.bpm} BPM · ${speed}×`)
      let startAt = ctx.currentTime + 0.08
      // Times at which the tāla count restarts on sam (after a pause).
      const phraseOffsets = Array.from(new Set(plan.events.map(event => event.countOriginSeconds)))
      setPracticeClock({ startAt, endAt: startAt + plan.durationSeconds, phraseStarts: phraseOffsets.map(offset => startAt + offset) })
      let nextToSchedule = 0
      let displayedIndex = -1

      const fail = (error: unknown) => {
        stop()
        setPlayError(error instanceof Error ? error.message : String(error))
      }
      let suspendedSince = 0
      const scheduleAudio = () => {
        if (version.current !== playbackVersion) return
        try {
          if (ctx.state !== 'running') {
            // The browser suspends audio while the tab or app is in the background.
            // The whole timeline runs on the audio clock, so simply resume and carry on;
            // only give up if audio stays blocked while the page is visible.
            if (ctx.state !== 'closed') void ctx.resume().catch(() => { /* waits for a tap */ })
            if (document.hidden) { suspendedSince = 0; return }
            if (!suspendedSince) suspendedSince = performance.now()
            if (performance.now() - suspendedSince < 4000) return
            throw new Error('Audio was interrupted. Tap Play to continue.')
          }
          suspendedSince = 0
          const now = ctx.currentTime
          cancelNotes.current = cancelNotes.current.filter(note => note.end > now)
          // Keep audio independent of animation frames; allow for background timer throttling.
          const lookahead = document.hidden ? 2 : 0.25
          while (nextToSchedule < plan.events.length && startAt + plan.events[nextToSchedule].startSeconds < now + lookahead) {
            const event = plan.events[nextToSchedule++]
            if (event.item.kind !== 'note') continue
            const at = startAt + event.startSeconds
            const end = at + event.durationSeconds - event.breathSeconds
            if (end <= now) continue
            const pitch = resolveSvaraPitch({
              svaraId: event.item.token.svaraId, octave: event.item.token.octave,
              tonicHz: settings.tonicHz, tuningPolicy: 'just_intonation',
            })
            cancelNotes.current.push({
              end: end + event.ringOutSeconds + 0.5,
              cancel: synthNoteJI(settings.tonicHz, pitch.frequencyHz / settings.tonicHz, null,
                event.item.durationBeats, (end - Math.max(at, now)) / event.item.durationBeats,
                settings.instrument, settings.volume, Math.max(at, now), event.ringOutSeconds, 60 / settings.bpm),
            })
          }
          if (getAudioOutputTime(ctx) - startAt >= plan.durationSeconds + 0.3) {
            if (loopRef.current) {
              startAt = ctx.currentTime + 0.08
              setPracticeClock({ startAt, endAt: startAt + plan.durationSeconds, phraseStarts: phraseOffsets.map(offset => startAt + offset) })
              nextToSchedule = 0
              displayedIndex = -1
              setActiveNote(null)
            } else {
              stop()
              setPlayStatus(`Finished ${label}.`)
              return
            }
          }
        } catch (error) {
          fail(error)
        }
      }
      const tick = () => {
        if (version.current !== playbackVersion) return
        // Use the speaker/output clock for visuals, not the render-ahead audio clock.
        const activeIndex = janyaEventIndexAtTime(plan.events, getAudioOutputTime(ctx) - startAt)
        const event = plan.events[activeIndex]
        if (activeIndex !== displayedIndex) {
          displayedIndex = activeIndex
          if (activeIndex >= 0 && event.item.kind === 'note') {
            const segment = segments[event.phraseIndex]
            setActiveNote({
              key: segment.key, tokenIndex: segment.displayTokenIndex ?? event.tokenIndex,
              token: event.item.token.raw, svaraId: event.item.token.svaraId, octave: event.item.token.octave,
              repetition: event.repetition,
            })
            if (segment.category) setCategory(current => current === 'exercises' ? current : segment.category ?? current)
          } else setActiveNote(null)
        }
        animation.current = requestAnimationFrame(tick)
      }
      const timer = window.setInterval(scheduleAudio, 50)
      document.addEventListener('visibilitychange', scheduleAudio)
      stopScheduler.current = () => {
        clearInterval(timer)
        document.removeEventListener('visibilitychange', scheduleAudio)
      }
      scheduleAudio()
      tick()
    } catch (error) {
      if (version.current !== playbackVersion) return
      stop()
      setPlayError(error instanceof Error ? error.message : String(error))
    }
  }

  const playRef = useRef(play)
  playRef.current = play
  const onPlayExercise = useCallback((segments: Segment[], label: string, key: string, tala: Tala) => {
    void playRef.current(segments, label, key, tala)
  }, [])

  const playScale = (scaleDirection: JanyaDirection = direction) => {
    if (!selected) return
    const directions = scaleDirection === 'both' ? ['arohana', 'avarohana'] as const : [scaleDirection]
    void play(directions.map(value => ({ key: value, notation: selected[value] })), `${selected.name} ${scaleDirection}`, `scale:${scaleDirection}`, handGuide.talaFor(ADI_TALA))
  }
  const selectTab = (tab: PracticeTab) => {
    stop()
    setPlayError('')
    setCategory(tab)
    if (practiceContent.current) practiceContent.current.scrollTop = 0
  }
  const tabs = [
    { id: 'scale' as const, label: 'Scale', count: undefined },
    { id: 'exercises' as const, label: 'Exercises', count: selectedExerciseCount },
    ...Object.entries(JANYA_CATEGORIES).filter(([key]) => (selected?.exercises[key as JanyaCategory]?.length ?? 0) > 0).map(([key, label]) => ({
      id: key as JanyaCategory, label, count: selected?.exercises[key as JanyaCategory]?.length ?? 0,
    })),
    { id: 'about' as const, label: 'About', count: undefined },
  ]

  const notationMarks = (notation: string, offsetSlots = 0, tala: Tala = ADI_TALA): (KriyaMarkInfo | null)[] =>
    selected && handGuide.visible ? janyaMarks(notation, selected.parent, speed, handGuide.talaFor(tala), offsetSlots) : []

  const renderNotation = (notation: string, key: string, interactive = false, offsetSlots = 0, tala: Tala = ADI_TALA) => {
    if (!selected) return null
    try {
      const marks = notationMarks(notation, offsetSlots, tala)
      const withMark = (tokenIndex: number, active: boolean, isBar: boolean, node: ReactNode) =>
        handGuide.visible && !isBar
          ? <span key={tokenIndex} className="janya-note-cell">{node}<KriyaMark mark={marks[tokenIndex] ?? null} active={active && !!marks[tokenIndex]} /></span>
          : node
      return janyaNotationTokens(notation, selected.parent).map(({ raw, item }, tokenIndex) => {
        const active = activeNote?.key === key && activeNote.tokenIndex === tokenIndex
        const className = active ? 'janya-note-active' : 'janya-note'
        const isBar = item?.kind === 'bar'
        if (interactive && !selected.scalePlaybackBlocked && item?.kind === 'note') {
          const definition = SVARA_REGISTRY[item.token.svaraId]
          return withMark(tokenIndex, active, false, <button key={tokenIndex} className={className} aria-current={active ? 'true' : undefined}
            title={`${definition.traditionalName} · ${item.token.octave === 1 ? 'upper' : item.token.octave < 0 ? 'lower' : 'middle'} octave`}
            onClick={() => void play([{ key, notation: raw, displayTokenIndex: tokenIndex }], `${selected.name} ${raw}`, `note:${key}:${tokenIndex}`)}>
            {raw}
          </button>)
        }
        return withMark(tokenIndex, active, isBar, <span key={tokenIndex} className={className} aria-current={active ? 'true' : undefined}>{raw === ',' ? '—' : raw}{' '}</span>)
      })
    } catch (error) {
      if (!(error instanceof SvaraValidationError)) throw error
      return <span>{notation}</span>
    }
  }

  const renderScales = () => selected && <div className="janya-scale-cards">
    {(['arohana', 'avarohana'] as const).map(value => {
      const count = janyaNotationTokens(selected[value], selected.parent).filter(token => token.item?.kind === 'note').length
      return <section className="janya-scale-card" key={value}>
        <div className="janya-exercise-heading">
          <h3>{value === 'arohana' ? '↑ Arohaṇa' : '↓ Avarohaṇa'}</h3>
          <button disabled={selected.scalePlaybackBlocked} onClick={() => playingKey === `scale:${value}` ? stop() : playScale(value)}>{playingKey === `scale:${value}` ? 'Stop' : 'Play'}</button>
        </div>
        {value === 'arohana' && playingKey.startsWith('scale:') && <LiveHandGuide visible={handGuide.visible} clock={practiceClock} bpm={settings.bpm} tala={handGuide.talaFor(ADI_TALA)} />}
        <div className="janya-setting-notation" data-scale={value}>{renderNotation(selected[value], value, true,
          direction === 'both' ? flowOffsets(janyaFlow([selected.arohana, selected.avarohana], selected.parent, speed, handGuide.talaFor(ADI_TALA), handGuide.silentAkshara ? 1 : 0), 2, speed,
            activeNote?.repetition ?? 0)[value === 'arohana' ? 0 : 1] : 0, ADI_TALA)}</div>
        <small>{count} notes in this direction · {selected.scalePlaybackBlocked ? 'Playback awaits source/variant review' : 'Select any note to hear it'}</small>
      </section>
    })}
  </div>

  const filters = <div className="janya-filters">
    <label>Search rāga or parent number<input aria-label="Search rāgas" value={search} placeholder="Name or parent number"
      onChange={event => { stop(); setSearch(event.target.value); setPage(0) }} /></label>
    <label>Show<select aria-label="Show rāgas" value={kind} onChange={event => { stop(); setKind(event.target.value); setPage(0) }}>
      <option value="all">All Janyas & Vakras ({data?.ragas.length ?? 0})</option>
      <option value="vakra">Vakras only</option>
      <option value="curriculum">With exercise notes ({data?.curriculumCount ?? 0})</option>
    </select></label>
    <label>Parent Melakarta<select aria-label="Parent Melakarta" value={parent} onChange={event => { stop(); setParent(event.target.value); setPage(0) }}>
      <option value="">All parents</option>
      {MELAKARTAS.map(mela => <option key={mela.number} value={mela.number}>{mela.number}. {mela.name}</option>)}
    </select></label>
  </div>

  return <div className="janya-practice">
    {!data && !loadError && <p role="status">Loading Janya catalogue and exercise notes…</p>}
    {loadError && <div role="alert"><p>Could not load Janya practice: {loadError}</p><button onClick={() => setAttempt(value => value + 1)}>Retry loading</button></div>}
    {data && <>
      <div className="janya-browser">
        <label>Choose a Janya or Vakra rāga<select aria-label="Choose a Janya or Vakra rāga" value={selected?.id ?? ''}
          onChange={event => { stop(); setSelectedId(event.target.value); setCategory('exercises'); setPage(Math.floor(matches.findIndex(raga => raga.id === event.target.value) / pageSize)) }}>
          {!matches.length && <option value="">No matching rāgas</option>}
          {matches.map(raga => <option key={raga.id} value={raga.id}>{raga.name} · Mel {raga.parent}{raga.isVakra ? ' · Vakra' : ''}</option>)}
        </select></label>
        <p className="janya-match-count" role="status">{matches.length.toLocaleString()} rāgas · Choose above or tap one in the list</p>
      </div>
      <HandGuideSettings guide={handGuide} bpm={settings.bpm} container={handGuideSettingsContainer} />
      <div className={`janya-layout${listHidden ? ' janya-list-hidden' : ''}`}>
        <aside className="janya-list-pane" aria-label="Janya and Vakra rāgas" hidden={listHidden}>
          <div className="janya-list-heading"><strong>Browse rāgas</strong><span>Scroll the list to see more</span></div>
          <div className="janya-results">
            {matches.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(raga =>
              <button key={raga.id} aria-pressed={selected?.id === raga.id}
                onClick={() => { stop(); setSelectedId(raga.id); setCategory('exercises') }}>
                <strong>{raga.name}</strong><small>Mel {raga.parent}{raga.isVakra ? ' · Vakra' : ''} · {raga.exerciseReviewSummary?.accepted ?? 0} exercises</small>
              </button>)}
          </div>
          <div className="janya-pages">
            <button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
            <span>Page {currentPage + 1} of {lastPage + 1}</span>
            <button disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Next</button>
          </div>
        </aside>
        <article className="janya-detail-pane">
          <header className="janya-detail-header">
            <button type="button" className="raga-list-toggle" aria-pressed={!listHidden} onClick={() => setListHidden(!listHidden)}
              title={listHidden ? 'Show the list of rāgas' : 'Hide the list of rāgas to give the exercises more room'}>
              {listHidden ? '☰ Show rāgas' : '◀ Hide rāgas'}
            </button>
            <h2>{selected?.name ?? 'No matching rāgas'}</h2>
            {playingKey && <button onClick={stop}>Stop playback</button>}
          </header>
          {selected && <RagaExportPanel
            key={selected.id}
            ragaName={selected.name}
            exerciseCount={exportableExercisePlans.length}
            disabled={!data || exportableExercisePlans.length === 0}
            disabledMessage={!data ? 'Loading the verified rāga curriculum…' : exportableExercisePlans.length === 0 ? 'No verified exercises are available for this rāga.' : undefined}
            onExport={exportSelectedRaga}
          />}
          {selected && <nav className="janya-tabs" aria-label="Practice sections">{tabs.map(tab =>
            <button key={tab.id} aria-pressed={category === tab.id} onClick={() => selectTab(tab.id)}>
              {tab.label}{tab.count !== undefined && <span>{tab.count}</span>}
            </button>)}</nav>}
          {(playStatus || playError) && <p className={playError ? 'janya-play-error' : 'janya-play-status'} role={playError ? 'alert' : 'status'}>{playError || playStatus}</p>}
          <div className="janya-practice-content" ref={practiceContent}>
            {!selected ? <p>No matching rāgas. Change the search or filters in Settings.</p> : <>
              {!!selected.exerciseReviewSummary?.issues?.length && <p className="janya-unplayable" role="alert">
                Some exercise groups could not be assessed: {selected.exerciseReviewSummary.issues.join(' ')} The verified scale is still available.
              </p>}
              {category === 'scale' || category === 'about' ? renderScales() :
                <details className="janya-notice"><summary>Playable scale · Arohaṇa & Avarohaṇa</summary>{renderScales()}</details>}
              <div className="kriya-legend-row">
                <PracticeTalaSelect guide={handGuide} id="janya-practice-tala" />
                {handGuide.visible && <KriyaLegend tala={handGuide.override} />}
              </div>
              {activeNote && <p className="janya-live-note" aria-live="polite">{activeNote.token} · {SVARA_REGISTRY[activeNote.svaraId].traditionalName} · {activeNote.octave > 0 ? 'Upper' : activeNote.octave < 0 ? 'Lower' : 'Middle'} octave</p>}
              {category === 'about' ? <section className="janya-about">
                <h3>About {selected.name}</h3>
                <dl><dt>Rāga type</dt><dd>{selected.isVakra ? 'Vakra Janya rāga' : 'Janya rāga'}</dd>
                  <dt>Parent Melakarta</dt><dd>{selected.parent}. {MELAKARTAS.find(mela => mela.number === selected.parent)?.name}</dd></dl>
              </section> : category !== 'scale' && <section aria-label="Exercise notes">
                <h3>{category === 'exercises' ? 'Exercise notes' : `${JANYA_CATEGORIES[category]} exercise notes`}</h3>
                {!visibleExercisePlans.length && <div className="janya-notice">
                  <p>No exercise notes available. You can practise the scale in the Scale tab.</p>
                  <button onClick={() => { stop(); setSearch(''); setParent(''); setKind('curriculum'); setSelectedId(''); setPage(0); setCategory('exercises') }}>
                    Show rāgas with exercise notes ({data.curriculumCount})
                  </button>
                </div>}
                {visibleExercisePlans.map(({ exercise, segments, error, category: exerciseCategory }) => {
                  const key = `${exerciseCategory}:${exercise.id}`
                  const isPlaying = playingKey === key || !!activeNote?.key.startsWith(`${key}:`)
                  return <JanyaExerciseCard key={key} exercise={exercise} segments={segments} error={error}
                    exerciseCategory={exerciseCategory} showCategory={category === 'exercises'} parent={selected.parent}
                    speed={speed} direction={direction} talaOverride={handGuide.override} silentAkshara={handGuide.silentAkshara} guideVisible={handGuide.visible}
                    isPlaying={isPlaying} active={isPlaying ? activeNote : null} practiceClock={isPlaying ? practiceClock : null}
                    bpm={settings.bpm} onPlay={onPlayExercise} onStop={stop} />
                })}
              </section>}
            </>}
          </div>
        </article>
      </div>
    </>}
    {settingsContainer && createPortal(<div className="janya-settings">
      <div ref={setHandGuideSettingsContainer}/>
      <h3>Choose a rāga</h3>{filters}
      {selected && <>
        <h3>{selected.name} · Swarasthānas</h3>
        <div className="janya-live-note" aria-live="polite">{activeNote
          ? `${activeNote.token} · ${SVARA_REGISTRY[activeNote.svaraId].traditionalName} · ${activeNote.octave > 0 ? 'Upper' : activeNote.octave < 0 ? 'Lower' : 'Middle'} octave`
          : 'Play a scale or select a note to hear its pitch.'}</div>
        {renderScales()}
        <h3>Playback</h3>
        <div className="janya-setting-controls">
          <button className="janya-primary-play" disabled={selected.scalePlaybackBlocked} onClick={() => playingKey ? stop() : playScale()}>{playingKey ? 'Stop' : 'Play scale'}</button>
          <div role="group" aria-label="Practice kālam (speed)">{KALAMS.map(kalam =>
            <button key={kalam.notesPerBeat} aria-pressed={speed === kalam.notesPerBeat} title={kalam.desc}
              onClick={() => setSpeed(kalam.notesPerBeat)}>{kalam.short}</button>)}</div>
          <div role="group" aria-label="Playback direction">{(['arohana', 'both', 'avarohana'] as const).map(value =>
            <button key={value} aria-pressed={direction === value} onClick={() => setDirection(value)}>
              {value === 'arohana' ? '↑ Aro' : value === 'avarohana' ? '↓ Avro' : '↑↓ Both'}</button>)}</div>
        </div>
        <button className="janya-loop-toggle" aria-pressed={loop} onClick={() => { loopRef.current = !loop; setLoop(!loop) }}>{loop ? '✓ Loop enabled' : '↻ Loop'}</button>
        <p>{settings.bpm} BPM · {KALAMS.find(kalam => kalam.notesPerBeat === speed)?.label}: {speed} {speed === 1 ? 'svara' : 'svaras'} per akshara · {settings.instrument}</p>
        <h3>{data?.exerciseCount ? 'Exercises' : 'Practice details'}</h3>
        <nav className="janya-setting-tabs" aria-label="Exercise groups in settings">{tabs.map(tab =>
          <button key={tab.id} aria-pressed={category === tab.id} onClick={() => selectTab(tab.id)}>{tab.label}{tab.count !== undefined && <small>{tab.count}</small>}</button>)}</nav>
        {!!selectedExerciseCount && <div className="janya-setting-controls">
          <button disabled={!visibleExercisePlans.some(plan => !plan.error) || category === 'scale' || category === 'about'}
            onClick={() => void play(visibleExercisePlans.filter(plan => !plan.error).flatMap(plan => plan.segments), `${selected.name} exercise group`, 'queue')}>Play All in group</button>
          <button disabled={!exercisePlans.some(plan => !plan.error)}
            onClick={() => void play(exercisePlans.filter(plan => !plan.error).flatMap(plan => plan.segments), `${selected.name} exercises`, 'queue')}>Play Rāga — all categories</button>
        </div>}
        {playError && <p role="alert" className="janya-play-error">{playError}</p>}
      </>}
    </div>, settingsContainer)}
  </div>
}
