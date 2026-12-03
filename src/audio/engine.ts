import type { InstrumentId } from '../types/index'
import type { KriyaAction } from '../music/talaPractice'
import { playInstrumentNote } from './instrumentVoice'


let _ctx: AudioContext | null = null

// Sources created by synthNote are tracked so transport Stop/Pause can release
// scheduled as well as currently sounding synthesized notes.
const activePlaybackSources = new Set<AudioScheduledSourceNode>()

function trackPlaybackSource<T extends AudioScheduledSourceNode>(source: T, shouldTrack = true): T {
  if (shouldTrack) {
    activePlaybackSources.add(source)
    source.addEventListener('ended', () => activePlaybackSources.delete(source), { once: true })
  }
  return source
}

export function stopAllSynthNotes(): void {
  const ctx = _ctx
  if (!ctx) return
  const stopAt = ctx.currentTime + 0.005
  for (const source of Array.from(activePlaybackSources)) {
    try {
      source.stop(stopAt)
    } catch {
      // A source may already have been stopped or may have ended.
      activePlaybackSources.delete(source)
    }
  }
}

let resumeListenersInstalled = false

/**
 * Browsers (especially Android WebView / Chrome on phones) suspend the audio
 * engine when the user switches tab or app. Scheduled notes, highlights and
 * "exercise finished" all run on the audio clock, so a context that is never
 * resumed leaves playback frozen. Resume it as soon as the page is back.
 */
function installResumeListeners(): void {
  if (resumeListenersInstalled || typeof document === 'undefined') return
  resumeListenersInstalled = true
  const resume = () => {
    if (!_ctx || document.visibilityState !== 'visible') return
    if (_ctx.state !== 'running' && _ctx.state !== 'closed') void _ctx.resume().catch(() => { /* needs a user gesture */ })
  }
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('focus', resume)
  window.addEventListener('pageshow', resume)
  // A tap anywhere also unlocks audio if the browser still refuses to resume.
  window.addEventListener('pointerdown', resume, { passive: true })
}

export function getAudioContext(): AudioContext {
  if (!_ctx) {
    _ctx = new (window.AudioContext ?? (window as any).webkitAudioContext)()
    installResumeListeners()
  }
  if (_ctx.state === 'suspended') void _ctx.resume().catch(() => { /* resumed on the next gesture */ })
  return _ctx
}
export function getAudioOutputTime(
  ctx: { currentTime: number; baseLatency?: number; outputLatency?: number; getOutputTimestamp?: () => AudioTimestamp },
  performanceTime = performance.now()
): number {
  const timestamp = ctx.getOutputTimestamp?.()
  if (timestamp?.performanceTime !== undefined && timestamp.performanceTime > 0 && timestamp.contextTime !== undefined) {
    return Math.min(ctx.currentTime, timestamp.contextTime + (performanceTime - timestamp.performanceTime) / 1000)
  }
  return ctx.currentTime - (ctx.baseLatency || 0) - (ctx.outputLatency || 0)
}
export function unlockAudio() {
  const ctx = getAudioContext()
  if (ctx.state === 'suspended') ctx.resume()
}
export function semitonesToHz(tonicHz: number, semitones: number): number {
  return tonicHz * Math.pow(2, semitones / 12)
}

export const NOTE_SEMITONES: Record<string, number> = {
  'S':0,'S.':12,'S,': -12,
  'R':2,'R.':14,'R,': -10,
  'G':4,'G.':16,
  'M':5,'M.':17,
  'P':7,'P.':19,'P,': -5,
  'D':9,'D.':21,'D,': -3,
  'N':11,'N.':23,'N,': -1,
  'R1':1,'R2':2,'R3':3,'G1':3,'G2':4,'G3':4,
  'M1':5,'M2':6,'D1':8,'D2':9,'D3':10,'N1':9,'N2':10,'N3':11,
}

export function tryParseNoteToken(token: string): number | null {
  const normalized = token.trim()
  if (!normalized || normalized === '|' || normalized === '||') return null
  const value = NOTE_SEMITONES[normalized]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Backwards-compatible parser. New playback code should use tryParseNoteToken
 * when it must distinguish an unknown token from the tonic (0 semitones). */
export function parseNoteToken(token: string): number {
  return tryParseNoteToken(token) ?? 0
}

// ─── Main synth ────────────────────────────────────────────────────────────────
// All instruments now come from the shared voice in instrumentVoice.ts, so live
// playback, Music Builder and downloads sound identical and are click-free.
export function synthNote(
  hz: number, duration: number, instrument: InstrumentId, volume: number,
  when?: number, targetContext?: BaseAudioContext, targetDestination?: AudioNode,
  ringOutSeconds = 0,
  pulseSeconds = 0,
) {
  const ctx = targetContext ?? getAudioContext()
  // Live playback gets a tiny scheduling lead; offline renders stay sample-aligned.
  const now = targetContext
    ? Math.max(ctx.currentTime, when ?? ctx.currentTime)
    : Math.max(ctx.currentTime + 0.005, when ?? ctx.currentTime)
  return playInstrumentNote({
    ctx,
    destination: targetDestination ?? ctx.destination,
    hz,
    startTime: now,
    duration: Math.max(duration, 0.15),
    instrument,
    volume,
    // These callers pass bare frequencies (no svara identity), so no kampita.
    kampita: false,
    ringOutSeconds,
    pulseSeconds,
    onSource: source => { trackPlaybackSource(source, ctx === _ctx) },
  })
}

let clapBuffer: AudioBuffer | null = null

/** A short filtered noise burst distinguishes a hand clap from counting cues. */
export function playKriyaSound(action: KriyaAction, volume: number, accent: boolean, when: number): AudioScheduledSourceNode {
  if (action !== 'tap') {
    return playClick(action === 'wave' ? 660 : 1100, volume * (accent ? 0.5 : 0.38), 0.045, when)
  }
  const ctx = getAudioContext()
  if (!clapBuffer) {
    clapBuffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.13), ctx.sampleRate)
    const data = clapBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) {
      const t = i / ctx.sampleRate
      const burst = Math.exp(-t * 45) + (t >= 0.012 ? 0.6 * Math.exp(-(t - 0.012) * 65) : 0)
      data[i] = (Math.random() * 2 - 1) * burst * 0.6
    }
  }
  const source = ctx.createBufferSource()
  source.buffer = clapBuffer
  const filter = ctx.createBiquadFilter()
  filter.type = 'highpass'
  filter.frequency.value = 700
  const gain = ctx.createGain()
  gain.gain.value = Math.max(0, Math.min(1, volume)) * (accent ? 0.85 : 0.65)
  source.connect(filter)
  filter.connect(gain)
  gain.connect(ctx.destination)
  source.addEventListener('ended', () => { source.disconnect(); filter.disconnect(); gain.disconnect() }, { once: true })
  source.start(Math.max(ctx.currentTime, when))
  return source
}

export function playClick(freq: number, vol: number, duration: number, when?: number) {
  const ctx = getAudioContext()
  const startAt = Math.max(ctx.currentTime, when ?? ctx.currentTime)
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = 'sine'; osc.frequency.value = freq
  g.gain.setValueAtTime(Math.max(0.0001, vol), startAt)
  g.gain.exponentialRampToValueAtTime(0.001, startAt + duration)
  osc.connect(g); g.connect(ctx.destination)
  osc.start(startAt); osc.stop(startAt + duration + 0.01)
  osc.addEventListener('ended', () => { osc.disconnect(); g.disconnect() }, { once: true })
  return osc
}

interface SequenceNote { hz: number; duration: number }
let _seqStop = false
export function stopSequence() { _seqStop = true }

export function playSequence(
  notes: SequenceNote[],
  instrument: InstrumentId,
  volume: number,
  onNote: (idx: number) => void,
  onDone: () => void
): () => void {
  _seqStop = false
  let i = 0
  const step = () => {
    if (_seqStop || i >= notes.length) { onDone(); return }
    const note = notes[i]
    onNote(i)
    synthNote(note.hz, note.duration * 0.9, instrument, volume)
    i++
    setTimeout(step, note.duration * 1000)
  }
  step()
  return () => { _seqStop = true }
}

// ── Tanpura drone ─────────────────────────────────────────────────────────────
const tanpuraState = { nodes: [] as OscillatorNode[], active: false }
export const tanpura = {
  start(tonicHz: number, volume: number) {
    if (tanpuraState.active) this.stop()
    const ctx = getAudioContext()
    const master = ctx.createGain()
    master.gain.value = volume * 0.18
    master.connect(ctx.destination)
    // Sa Pa Sa (lower) Sa (upper) — standard tanpura tuning
    const drones = [tonicHz, tonicHz * 1.5, tonicHz * 0.5, tonicHz * 2]
    drones.forEach((h, i) => {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'; osc.frequency.value = h
      g.gain.setValueAtTime(0, ctx.currentTime)
      g.gain.linearRampToValueAtTime(0.25, ctx.currentTime + 0.3 + i * 0.2)
      osc.connect(g); g.connect(master)
      osc.start(); tanpuraState.nodes.push(osc)
    })
    tanpuraState.active = true
  },
  stop() {
    const ctx = getAudioContext()
    tanpuraState.nodes.forEach(osc => { try { osc.stop(ctx.currentTime + 0.1) } catch {} })
    tanpuraState.nodes = []; tanpuraState.active = false
  }
}

// src/audio/engine.ts

/**
 * Tokenise a svara notation string into playable tokens.
 * Strips tāla bar markers (| and ||) so they are never mapped to pitches.
 * This is the SINGLE place where notation → tokens conversion happens
 * for the entire app.
 */
export function tokeniseNotation(notation: string): string[] {
  return notation
    .split(/\s+/)
    .filter(Boolean)
    .filter(t => t !== '|' && t !== '||');
}


export interface GamakaPitchPoint {
  t_ms: number
  cents: number
}

/**
 * Plays a continuous Vina-style harmonic glide.
 * cents are measured relative to the tonic (Sa).
 */


export function playGamakaGlide(
  tonicHz: number,
  points: GamakaPitchPoint[],
  durationMs: number,
  volume = 0.18,
  instrument: InstrumentId = 'veena',
): void {
  if (
    !Number.isFinite(tonicHz) ||
    tonicHz <= 0 ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0 ||
    points.length < 2 ||
    !Number.isFinite(volume) ||
    volume <= 0
  ) {
    return
  }

  // Keep only valid points within the glide duration.
  const validPoints = points
    .filter(
      p =>
        Number.isFinite(p.t_ms) &&
        Number.isFinite(p.cents) &&
        p.t_ms >= 0 &&
        p.t_ms <= durationMs,
    )
    .map(p => ({ t_ms: p.t_ms, cents: p.cents }))
    .sort((a, b) => a.t_ms - b.t_ms)

  if (validPoints.length < 2) return

  // Resolve duplicate timestamps deterministically: the last point wins.
  const sortedPoints: GamakaPitchPoint[] = []
  for (const point of validPoints) {
    const last = sortedPoints[sortedPoints.length - 1]
    if (last && last.t_ms === point.t_ms) {
      sortedPoints[sortedPoints.length - 1] = point
    } else {
      sortedPoints.push(point)
    }
  }

  if (sortedPoints.length < 2) return

  // Extend the contour to the start and end if necessary.
  if (sortedPoints[0].t_ms > 0) {
    sortedPoints.unshift({
      t_ms: 0,
      cents: sortedPoints[0].cents,
    })
  }

  if (sortedPoints[sortedPoints.length - 1].t_ms < durationMs) {
    sortedPoints.push({
      t_ms: durationMs,
      cents: sortedPoints[sortedPoints.length - 1].cents,
    })
  }

  const ctx = getAudioContext()

  // Resume a suspended context when the browser permits it.
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {
      // Playback may require a user gesture or browser permission.
    })
  }

  const startAt = ctx.currentTime + 0.02
  const duration = durationMs / 1000
  const endAt = startAt + duration

  // Instrument-specific approximations using the existing InstrumentId.
  // These shape the sound; they do not model the full acoustics of
  // the corresponding physical instruments.
  const profiles: Record<
    InstrumentId,
    {
      harmonics: number[]
      waveform: OscillatorType
      attack: number
      release: number
      sustain: number
    }
  > = {
    veena: {
      harmonics: [1, 0.55, 0.32, 0.18, 0.09],
      waveform: 'sawtooth',
      attack: 0.012,
      release: 0.12,
      sustain: 0.72,
    },
    violin: {
      harmonics: [1, 0.4, 0.24, 0.13, 0.06],
      waveform: 'sawtooth',
      attack: 0.07,
      release: 0.12,
      sustain: 0.9,
    },
    flute: {
      harmonics: [1, 0.12, 0.045, 0.015],
      waveform: 'sine',
      attack: 0.09,
      release: 0.1,
      sustain: 0.92,
    },
    sitar: {
      harmonics: [1, 0.65, 0.4, 0.24, 0.14, 0.07],
      waveform: 'sawtooth',
      attack: 0.008,
      release: 0.14,
      sustain: 0.68,
    },
    harmonium: {
      harmonics: [1, 0.34, 0.16, 0.07],
      waveform: 'square',
      attack: 0.025,
      release: 0.08,
      sustain: 0.9,
    },
    piano: {
      harmonics: [1, 0.45, 0.22, 0.1, 0.04],
      waveform: 'triangle',
      attack: 0.006,
      release: 0.18,
      sustain: 0.58,
    },
    nadaswaram: {
      harmonics: [1, 0.68, 0.44, 0.27, 0.16, 0.08],
      waveform: 'sawtooth',
      attack: 0.025,
      release: 0.1,
      sustain: 0.86,
    },
    sarangi: {
      harmonics: [1, 0.48, 0.3, 0.16, 0.08],
      waveform: 'sawtooth',
      attack: 0.055,
      release: 0.13,
      sustain: 0.88,
    },
    voice: {
      harmonics: [1, 0.3, 0.13, 0.055],
      waveform: 'sine',
      attack: 0.06,
      release: 0.1,
      sustain: 0.88,
    },
  }

  const profile = profiles[instrument] ?? profiles.veena

  // Normalize harmonic energy to avoid excessive volume as harmonics change.
  const totalLevel = profile.harmonics.reduce(
    (sum, level) => sum + level,
    0,
  )
  const normalizedLevels = profile.harmonics.map(
    level => level / Math.max(totalLevel, 0.001),
  )

  const master = ctx.createGain()
  master.gain.setValueAtTime(1, startAt)
  master.connect(ctx.destination)

  const attack = Math.min(profile.attack, duration * 0.25)
  const release = Math.min(profile.release, duration * 0.4)
  const releaseAt = Math.max(startAt + attack, endAt - release)
  const peak = Math.min(volume, 1) * profile.sustain

  master.gain.setValueAtTime(0.0001, startAt)
  master.gain.linearRampToValueAtTime(
    Math.max(peak, 0.0001),
    startAt + attack,
  )
  master.gain.setValueAtTime(
    Math.max(peak, 0.0001),
    releaseAt,
  )
  master.gain.linearRampToValueAtTime(0.0001, endAt)

  const interpolateCents = (timeMs: number): number => {
    if (timeMs <= sortedPoints[0].t_ms) {
      return sortedPoints[0].cents
    }

    for (let i = 0; i < sortedPoints.length - 1; i++) {
      const left = sortedPoints[i]
      const right = sortedPoints[i + 1]

      if (timeMs <= right.t_ms) {
        const span = right.t_ms - left.t_ms
        const fraction =
          span > 0 ? (timeMs - left.t_ms) / span : 1

        return left.cents + (right.cents - left.cents) * fraction
      }
    }

    return sortedPoints[sortedPoints.length - 1].cents
  }

  // Schedule interpolated pitches on the audio clock. Intermediate
  // samples approximate a linear-in-cents trajectory.
  const stepMs = 10

  const harmonics = profile.harmonics.map((_, index) => {
    const oscillator = ctx.createOscillator()
    const harmonicGain = ctx.createGain()

    oscillator.type = profile.waveform

    const initialCents = interpolateCents(0)
    const initialHz =
      tonicHz * 2 ** (initialCents / 1200)

    oscillator.frequency.setValueAtTime(
      initialHz,
      startAt,
    )

    for (
      let timeMs = stepMs;
      timeMs < durationMs;
      timeMs += stepMs
    ) {
      const cents = interpolateCents(timeMs)
      const frequency = tonicHz * 2 ** (cents / 1200)

      oscillator.frequency.linearRampToValueAtTime(
        frequency,
        startAt + timeMs / 1000,
      )
    }

    const finalCents = interpolateCents(durationMs)
    oscillator.frequency.linearRampToValueAtTime(
      tonicHz * 2 ** (finalCents / 1200),
      endAt,
    )

    harmonicGain.gain.setValueAtTime(
      normalizedLevels[index],
      startAt,
    )

    oscillator.connect(harmonicGain)
    harmonicGain.connect(master)

    oscillator.start(startAt)
    oscillator.stop(endAt + 0.02)

    return { oscillator, harmonicGain }
  })

  // Disconnect nodes after their scheduled stop to release resources.
  const cleanup = () => {
    for (const node of harmonics) {
      try {
        node.oscillator.disconnect()
        node.harmonicGain.disconnect()
      } catch {
        // Already disconnected.
      }
    }

    try {
      master.disconnect()
    } catch {
      // Already disconnected.
    }
  }

  // The oscillator end time is scheduled independently of this timer.
  // This timer only performs cleanup; it does not schedule pitch changes.
  const cleanupDelay = Math.max(
    0,
    (endAt - ctx.currentTime + 0.1) * 1000,
  )
  setTimeout(cleanup, cleanupDelay)
}

  