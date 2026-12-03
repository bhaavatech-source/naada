import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { getAudioContext, getAudioOutputTime } from '../audio/engine'
import { TALAS } from '../data/talas'
import { kriyaForBeat, talaBeatAtTime, type KriyaAction } from '../music/talaPractice'
import { PRACTICE_TALAS, findPracticeTala } from '../music/practiceTiming'
import type { Tala } from '../types'
import { KriyaIllustration } from './KriyaIllustration'

export interface PracticeClock {
  startAt: number
  endAt: number
  /**
   * Audio times at which each phrase (ārohaṇa, avarohaṇa, exercise section)
   * starts. The hand count restarts on beat 1 at each of these.
   */
  phraseStarts?: number[]
}

// ── Shared hand-guide + practice-tāla settings (persisted) ───────────────────
const STORAGE_KEY = 'nada.handGuide.v4'
/** Practise each exercise in the tāla written in the lesson. */
export const AUTO_TALA = 'auto'
const ADI_FALLBACK: Tala = TALAS.find(item => item.id === 'adi') ?? TALAS[0]

interface StoredGuide { visible: boolean; talaId: string; silentAkshara: boolean }

function readStored(): StoredGuide {
  // The books sing 2nd/3rd kālam straight through, so the silent akshara is off by default.
  const fallback: StoredGuide = { visible: true, talaId: AUTO_TALA, silentAkshara: false }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const value = JSON.parse(raw) as Partial<StoredGuide>
    return {
      visible: typeof value.visible === 'boolean' ? value.visible : fallback.visible,
      talaId: value.talaId === AUTO_TALA || (typeof value.talaId === 'string' && findPracticeTala(value.talaId)) ? String(value.talaId) : fallback.talaId,
      silentAkshara: typeof value.silentAkshara === 'boolean' ? value.silentAkshara : fallback.silentAkshara,
    }
  } catch {
    return fallback
  }
}

export interface HandGuideState {
  visible: boolean
  setVisible: (value: boolean) => void
  /** AUTO_TALA, or an id from PRACTICE_TALAS. */
  talaId: string
  setTalaId: (value: string) => void
  /** True when each exercise is practised in its own (lesson) tāla. */
  auto: boolean
  /** The chosen practice tāla, or null in auto mode. Stable between renders. */
  override: Tala | null
  /** The tāla to practise an exercise in: its own tāla in auto mode, else the chosen one. */
  talaFor: (exerciseTala?: Tala | null) => Tala
  /**
   * Practice aid: one silent akshara between ārohaṇa and avarohaṇa where the
   * phrase ends mid-round (2nd/3rd kālam), counted in the tāla. Off = the books' layout.
   */
  silentAkshara: boolean
  setSilentAkshara: (value: boolean) => void
}

export function useHandGuide(): HandGuideState {
  const [initial] = useState(readStored)
  const [visible, setVisible] = useState(initial.visible)
  const [talaId, setTalaId] = useState(initial.talaId)
  const [silentAkshara, setSilentAkshara] = useState(initial.silentAkshara)
  const override = useMemo(() => talaId === AUTO_TALA ? null : findPracticeTala(talaId)?.tala ?? null, [talaId])
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ visible, talaId, silentAkshara }))
    } catch { /* storage unavailable: settings last for this visit only */ }
  }, [visible, talaId, silentAkshara])
  const talaFor = useCallback((exerciseTala?: Tala | null) => override ?? exerciseTala ?? ADI_FALLBACK, [override])
  return useMemo(() => ({ visible, setVisible, talaId, setTalaId, auto: override === null, override, talaFor, silentAkshara, setSilentAkshara }),
    [visible, talaId, override, talaFor, silentAkshara])
}

/** Visible tāla chooser (and the optional silent akshara) placed next to the exercises. */
export function PracticeTalaSelect({ guide, id }: { guide: HandGuideState; id: string }) {
  const groups = Array.from(new Set(PRACTICE_TALAS.map(option => option.group)))
  return <div className="practice-tala-controls">
    <label className="practice-tala-select" htmlFor={id}>
    <b>Tāla</b>
    <select id={id} value={guide.talaId} onChange={event => guide.setTalaId(event.target.value)}
      title="Practise the exercises in the tāla written in the lesson, or in any other tāla">
      <option value={AUTO_TALA}>As written in the lesson (recommended)</option>
      {groups.map(group => <optgroup key={group} label={group}>
        {PRACTICE_TALAS.filter(option => option.group === group).map(option =>
          <option key={option.id} value={option.id}>{option.label}</option>)}
      </optgroup>)}
    </select>
    </label>
    <label className="practice-pause-toggle" title="The books (karnATik Beginners' Lessons, Sangeeta Praveshika) sing 2nd and 3rd kālam straight through. Turn this on to hear one silent akshara between ārohaṇa and avarohaṇa; it is counted in the tāla and the exercise still ends on sam.">
      <input type="checkbox" checked={guide.silentAkshara} onChange={event => guide.setSilentAkshara(event.target.checked)} />
      <span>Silent akshara between ārohaṇa and avarohaṇa <small>(practice aid; off = as in the books)</small></span>
    </label>
  </div>
}

// ── Beat marks for notation ──────────────────────────────────────────────────
export interface KriyaMarkInfo { action: KriyaAction; beatNo: number }

/**
 * Given each displayed token's start position in note slots (null for bar
 * lines etc.) and the playback speed (notes per beat), return the hand action
 * for tokens that begin a beat. The count restarts at beat 1 for each phrase.
 */
export function kriyaMarksForSlots(slots: readonly (number | null)[], speed: number, tala: Tala): (KriyaMarkInfo | null)[] {
  return slots.map(slot => {
    if (slot === null) return null
    const beats = slot / speed
    const whole = Math.round(beats)
    if (Math.abs(beats - whole) > 1e-6) return null
    const beat = ((whole % tala.beats) + tala.beats) % tala.beats
    return { action: kriyaForBeat(tala, beat), beatNo: beat + 1 }
  })
}

const MARK_WORDS: Record<KriyaAction, string> = {
  tap: 'Clap', wave: 'Wave', little: 'Little', ring: 'Ring', middle: 'Middle', index: 'Index',
}
const MARK_HELP: Record<KriyaAction, string> = {
  tap: 'Clap: bring the palm down on the thigh',
  wave: 'Wave: turn the palm up / outward',
  little: 'Count the little finger',
  ring: 'Count the ring finger',
  middle: 'Count the middle finger',
  index: 'Count the index finger',
}
const MARK_COLOURS: Record<KriyaAction, string> = {
  tap: '#0b7a6e', wave: '#7c4dbd', little: '#b8620c', ring: '#b8620c', middle: '#b8620c', index: '#b8620c',
}

function KriyaIcon({ action, colour }: { action: KriyaAction; colour: string }) {
  if (action === 'tap') {
    return <svg viewBox="0 0 28 22" width="26" height="20" aria-hidden="true" focusable="false">
      <rect x="5" y="3" width="18" height="8" rx="4" fill={colour} />
      <path d="M14 12 L14 17 M10.5 14.5 L14 18 L17.5 14.5" stroke={colour} strokeWidth="2" fill="none" strokeLinecap="round" />
      <path d="M3 20.5 H25" stroke={colour} strokeWidth="1.6" opacity=".5" strokeLinecap="round" />
    </svg>
  }
  if (action === 'wave') {
    return <svg viewBox="0 0 28 22" width="26" height="20" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="11" height="15" rx="4" fill="none" stroke={colour} strokeWidth="2" />
      <path d="M18 5 Q26 11 18 18 M17 14.5 L18 18.5 L22 17.5" stroke={colour} strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  }
  const order = ['little', 'ring', 'middle', 'index'] as const
  const heights = [10, 13, 15, 13]
  return <svg viewBox="0 0 28 22" width="26" height="20" aria-hidden="true" focusable="false">
    {order.map((finger, i) => {
      const selected = finger === action
      const h = heights[i]
      return <rect key={finger} x={3 + i * 6} y={20 - h} width="4.5" height={h} rx="2.2"
        fill={selected ? colour : 'none'} stroke={colour} strokeWidth={selected ? 0 : 1.2} opacity={selected ? 1 : 0.55} />
    })}
  </svg>
}

/** Small hand mark shown under a note. Uses no <span>s so page notation CSS cannot restyle it. */
export const KriyaMark = memo(function KriyaMark({ mark, active = false }: { mark: KriyaMarkInfo | null; active?: boolean }) {
  if (!mark) return <i className="kriya-mark kriya-mark-empty" aria-hidden="true" />
  const colour = MARK_COLOURS[mark.action]
  return <i className={`kriya-mark${active ? ' kriya-mark-active' : ''}`} title={`Beat ${mark.beatNo} · ${MARK_HELP[mark.action]}`}
    style={{ borderColor: active ? colour : 'transparent', background: active ? `${colour}1f` : 'transparent' }}>
    <small className="kriya-mark-beat">{mark.beatNo}</small>
    <KriyaIcon action={mark.action} colour={colour} />
    <small className="kriya-mark-word" style={{ color: colour }}>{MARK_WORDS[mark.action]}</small>
  </i>
})

/** One-line key explaining each mark. */
export function KriyaLegend({ tala }: { tala?: Tala | null }) {
  const actions: KriyaAction[] = tala
    ? Array.from(new Set(Array.from({ length: tala.beats }, (_, beat) => kriyaForBeat(tala, beat))))
    : ['tap', 'little', 'ring', 'middle', 'index', 'wave']
  return <div className="kriya-legend" role="note" aria-label="How to read the hand marks">
    <strong>Hand marks{tala ? ` · ${tala.name}` : ''}</strong>
    {actions.map(action => <em key={action}><KriyaIcon action={action} colour={MARK_COLOURS[action]} />{MARK_HELP[action]}</em>)}
    <small>Shown under each svara that falls on an akshara, in the exercise's own tāla. The count runs on through the round (in 2nd and 3rd kālam avarohaṇa continues in the same round) and starts again on sam after a pause.</small>
  </div>
}

// ── Live moving hand (shown inside the exercise that is playing) ─────────────
export function LiveHandGuide({ visible, clock, bpm, tala }: { visible: boolean; clock: PracticeClock | null; bpm: number; tala: Tala }) {
  const [beat, setBeat] = useState(0)
  const beats = tala.beats
  useEffect(() => {
    setBeat(0)
    if (!visible || !clock) return
    let frame = 0
    const tick = () => {
      const now = getAudioOutputTime(getAudioContext())
      const starts = clock.phraseStarts?.length ? clock.phraseStarts : [clock.startAt]
      let origin = starts[0]
      for (const start of starts) if (start <= now) origin = start
      setBeat(talaBeatAtTime(Math.min(now, clock.endAt - 0.000001) - origin, bpm, beats))
      if (now < clock.endAt) frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [visible, clock, bpm, beats])
  if (!visible) return null
  return <div className="live-hand-guide" aria-live="off">
    <KriyaIllustration action={kriyaForBeat(tala, Math.min(beat, beats - 1))} beatNo={beat + 1} compact />
  </div>
}

// ── Settings panel controls ──────────────────────────────────────────────────
export function HandGuideSettings({ guide, container }: { guide: HandGuideState; bpm?: number; container?: HTMLDivElement | null }) {
  const { visible, setVisible } = guide
  const controls = <section aria-label="Hand guide settings" style={{ minWidth: 0, marginBottom: 16 }}>
    <h3 style={{ fontSize: '1rem', marginTop: 12 }}>Hand guide</h3>
    <button type="button" aria-pressed={visible} onClick={() => setVisible(!visible)}
      style={{ padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 8, background: visible ? 'var(--accent-dim)' : 'var(--surface)', color: 'var(--text)', cursor: 'pointer' }}>
      {visible ? 'Hide hand guide' : 'Show hand guide'}
    </button>
    <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
      A hand mark (Clap, Wave or finger count) appears under every svara that falls on an akshara, and a moving hand
      appears inside the exercise that is playing. Choose the tāla with the <b>Tāla</b> selector above the exercises:
      the lesson's own tāla, any of the 35 sūlādi tālas, or a cāpu tāla. Eduppu is taken as sama.
    </p>
  </section>
  return container ? createPortal(controls, container) : controls
}
