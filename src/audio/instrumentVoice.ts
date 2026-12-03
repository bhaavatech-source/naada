/**
 * Shared instrument voice used by every melodic playback path
 * (Rāga Library, Janya practice, downloads, Music Builder, explorers).
 *
 * Design goals, in order:
 *  1. Click-free: every gain starts at 0 and ramps; nothing starts at unity.
 *  2. Plucked instruments (vīṇā, sitar, piano) decay like a struck string and
 *     get darker as they ring (a closing low-pass filter), instead of holding
 *     flat like an organ.
 *  3. No automatic slide between svaras. Notes start on their own pitch.
 *  4. Kampita/vibrato only on held notes of sustained instruments, never on
 *     Sa or Pa (prakṛti svaras), and it moves the whole tone (oscillator
 *     detune), not just the lower harmonics.
 *  5. All notes share one bus per output with a small room and a safety soft-clipper, so
 *     the sound is not bone-dry and can never clip.
 *
 * These remain synthesized approximations, not recordings of real instruments.
 */

export type VoiceInstrument =
  | 'veena' | 'violin' | 'flute' | 'sitar' | 'harmonium'
  | 'piano' | 'nadaswaram' | 'sarangi' | 'voice'

export interface InstrumentNoteOptions {
  ctx: BaseAudioContext
  /** Final output; defaults to ctx.destination. A shared room/safety bus is inserted before it. */
  destination?: AudioNode
  hz: number
  startTime: number
  /** Nominal note length in seconds (time until the next note). */
  duration: number
  instrument: string
  volume: number
  /** True for Sa and Pa: never oscillate the pitch. */
  steady?: boolean
  /** Allow kampita on this note (it is still only applied to held notes of sustained instruments). */
  kampita?: boolean
  /**
   * Seconds this note may keep sounding after `duration` because a phrase
   * pause follows (e.g. the top Sa before avarohaṇa). Plucked strings keep
   * decaying naturally; sustained instruments taper off gently.
   */
  ringOutSeconds?: number
  /**
   * Length of one akshara (beat) in seconds. When a held svara (dīrgha, e.g.
   * "p , , ,") lasts longer than one akshara, it is gently re-articulated on
   * every akshara so each counted beat of the hold stays clearly audible.
   */
  pulseSeconds?: number
  /** Called for every scheduled source so callers can track/stop them. */
  onSource?: (source: AudioScheduledSourceNode) => void
}

export interface InstrumentNoteHandle {
  /** Time at which the note is fully silent. */
  readonly endTime: number
  /** Fade out quickly (no click) and stop all sources. */
  stop: (at?: number) => void
}

interface PluckProfile {
  kind: 'pluck'
  partials: number[]
  /** Seconds for the note to fall by 60 dB if left ringing. */
  t60: number
  /** Brightness at the pluck (low-pass cutoff as a multiple of f0) and how fast it closes. */
  brightness: number
  darkenTau: number
  pickNoise: number
  body: Array<[freq: number, gainDb: number, q: number]>
  /** Second, slightly detuned string component (cents, level). */
  chorus: [cents: number, level: number]
  level: number
}

interface SustainProfile {
  kind: 'sustain'
  partials: number[]
  attack: number
  release: number
  /** Kampita depth in cents (0 = never). */
  vibratoCents: number
  vibratoRate: number
  breathNoise: number
  body: Array<[freq: number, gainDb: number, q: number]>
  lowpass: number
  level: number
}

type Profile = PluckProfile | SustainProfile

const series = (count: number, fn: (n: number) => number) =>
  Array.from({ length: count }, (_, i) => fn(i + 1))

const PROFILES: Record<VoiceInstrument, Profile> = {
  veena: {
    kind: 'pluck',
    partials: [1, 0.72, 0.58, 0.44, 0.36, 0.27, 0.21, 0.16, 0.12, 0.09, 0.07, 0.05, 0.035, 0.025],
    t60: 3.2, brightness: 16, darkenTau: 0.28, pickNoise: 0.10,
    body: [[210, 4, 1.1], [520, 2, 1.4], [2300, 3, 1.2]],
    chorus: [2.5, 0.12],
    level: 0.55,
  },
  sitar: {
    kind: 'pluck',
    partials: series(16, n => Math.pow(n, -0.75)),
    t60: 2.4, brightness: 22, darkenTau: 0.22, pickNoise: 0.14,
    body: [[260, 3, 1.2], [1700, 4, 1.0], [3400, 3, 1.5]],
    chorus: [4, 0.18],
    level: 0.48,
  },
  piano: {
    kind: 'pluck',
    partials: [1, 0.55, 0.32, 0.2, 0.13, 0.08, 0.05, 0.03, 0.02],
    t60: 3.8, brightness: 10, darkenTau: 0.35, pickNoise: 0.05,
    body: [[180, 2, 1.0]],
    chorus: [1.5, 0.3],
    level: 0.55,
  },
  voice: {
    kind: 'sustain',
    partials: series(14, n => Math.pow(n, -1.5)),
    attack: 0.09, release: 0.14, vibratoCents: 28, vibratoRate: 5.6, breathNoise: 0.015,
    body: [[700, 9, 3], [1150, 6, 4], [2600, 4, 5]],
    lowpass: 4800, level: 0.28,
  },
  violin: {
    kind: 'sustain',
    partials: series(16, n => Math.pow(n, -1.05)),
    attack: 0.07, release: 0.12, vibratoCents: 24, vibratoRate: 6.1, breathNoise: 0.012,
    body: [[290, 5, 1.6], [1000, -3, 1.2], [2800, 4, 1.4]],
    lowpass: 6500, level: 0.3,
  },
  sarangi: {
    kind: 'sustain',
    partials: series(16, n => Math.pow(n, -1.1)),
    attack: 0.1, release: 0.16, vibratoCents: 30, vibratoRate: 5.8, breathNoise: 0.012,
    body: [[330, 4, 1.4], [800, 5, 2.5], [2400, 3, 1.6]],
    lowpass: 5200, level: 0.3,
  },
  flute: {
    kind: 'sustain',
    partials: [1, 0.32, 0.1, 0.045, 0.02],
    attack: 0.08, release: 0.1, vibratoCents: 16, vibratoRate: 5.2, breathNoise: 0.05,
    body: [],
    lowpass: 7000, level: 0.42,
  },
  harmonium: {
    kind: 'sustain',
    partials: series(16, n => Math.pow(n, -0.85) * (n % 2 ? 1 : 0.7)),
    attack: 0.025, release: 0.06, vibratoCents: 0, vibratoRate: 0, breathNoise: 0.006,
    body: [[900, 3, 1.5]],
    lowpass: 5000, level: 0.3,
  },
  nadaswaram: {
    kind: 'sustain',
    partials: series(16, n => Math.pow(n, -0.7)),
    attack: 0.04, release: 0.1, vibratoCents: 30, vibratoRate: 5.0, breathNoise: 0.02,
    body: [[1200, 5, 1.6], [2500, 3, 1.5]],
    lowpass: 7500, level: 0.26,
  },
}

export function getVoiceProfileKind(instrument: string): 'pluck' | 'sustain' {
  return (PROFILES[instrument as VoiceInstrument] ?? PROFILES.violin).kind
}

// ── Per-context caches ───────────────────────────────────────────────────────
const waveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>()
const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>()
const busCache = new WeakMap<AudioNode, AudioNode>()

function getWave(ctx: BaseAudioContext, key: string, partials: number[]): PeriodicWave {
  let map = waveCache.get(ctx)
  if (!map) { map = new Map(); waveCache.set(ctx, map) }
  let wave = map.get(key)
  if (!wave) {
    const real = new Float32Array(partials.length + 1)
    const imag = new Float32Array(partials.length + 1)
    partials.forEach((a, i) => { imag[i + 1] = a })
    wave = ctx.createPeriodicWave(real, imag)
    map.set(key, wave)
  }
  return wave
}

function getNoise(ctx: BaseAudioContext): AudioBuffer {
  let buf = noiseCache.get(ctx)
  if (!buf) {
    buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 1.5), ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    noiseCache.set(ctx, buf)
  }
  return buf
}

function makeRoomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const channels = Math.min(2, Math.max(1, ctx.destination.channelCount || 1))
  const length = Math.ceil(ctx.sampleRate * 1.3)
  const ir = ctx.createBuffer(channels, length, ctx.sampleRate)
  const preDelay = Math.floor(ctx.sampleRate * 0.012)
  for (let c = 0; c < channels; c++) {
    const d = ir.getChannelData(c)
    let lp = 0
    for (let i = preDelay; i < length; i++) {
      const t = (i - preDelay) / ctx.sampleRate
      // The tail gets darker as it decays, like a real room.
      const coeff = Math.min(0.92, 0.25 + t * 1.6)
      lp = lp * coeff + (Math.random() * 2 - 1) * (1 - coeff)
      d[i] = lp * Math.exp(-t / 0.22)
    }
    // Normalise to unit energy so the wet level is predictable.
    let energy = 0
    for (let i = 0; i < length; i++) energy += d[i] * d[i]
    const scale = energy > 0 ? 1 / Math.sqrt(energy) : 0
    for (let i = 0; i < length; i++) d[i] *= scale
  }
  return ir
}

function makeSoftClipCurve() {
  const n = 4097
  const curve = new Float32Array(n)
  const knee = 0.7
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    const a = Math.abs(x)
    const y = a <= knee ? a : knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee))
    curve[i] = Math.sign(x) * y
  }
  return curve
}

/** One shared room + safety clipper per output node. */
export function getVoiceBus(ctx: BaseAudioContext, destination: AudioNode = ctx.destination): AudioNode {
  const cached = busCache.get(destination)
  if (cached) return cached
  const input = ctx.createGain()
  // Safety soft-clipper instead of a compressor: a compressor's automatic
  // make-up gain "pumps" plucked notes back up as they decay, which sounds
  // artificial. This curve is perfectly linear below 0.7 and only rounds off
  // the rare peak that would otherwise clip.
  const safety = ctx.createWaveShaper()
  safety.curve = makeSoftClipCurve()
  safety.oversample = '2x'
  const room = ctx.createConvolver()
  room.normalize = false
  room.buffer = makeRoomImpulse(ctx)
  const wet = ctx.createGain()
  wet.gain.value = 0.35
  input.connect(safety)
  input.connect(room); room.connect(wet); wet.connect(safety)
  safety.connect(destination)
  busCache.set(destination, input)
  return input
}

function addBody(ctx: BaseAudioContext, from: AudioNode, body: PluckProfile['body']): AudioNode {
  let node = from
  for (const [freq, gainDb, q] of body) {
    if (freq >= ctx.sampleRate * 0.45) continue
    const f = ctx.createBiquadFilter()
    f.type = 'peaking'; f.frequency.value = freq; f.gain.value = gainDb; f.Q.value = q
    node.connect(f); node = f
  }
  return node
}

/** Drop partials that would sit above ~0.45 × sample rate (prevents aliasing at 22/44 kHz). */
function partialsBelowNyquist(ctx: BaseAudioContext, hz: number, partials: number[]): number[] {
  const max = Math.max(1, Math.floor((ctx.sampleRate * 0.45) / hz))
  return partials.slice(0, max)
}

export function playInstrumentNote(opts: InstrumentNoteOptions): InstrumentNoteHandle {
  const { ctx, hz, instrument, onSource } = opts
  const profile = PROFILES[instrument as VoiceInstrument] ?? PROFILES.violin
  const t0 = Math.max(opts.startTime, ctx.currentTime)
  const dur = Math.max(0.08, opts.duration)
  const volume = Math.max(0, Math.min(1.5, opts.volume))
  const ringOut = Math.max(0, opts.ringOutSeconds ?? 0)
  const pulse = opts.pulseSeconds ?? 0
  // Times (after the onset) at which a held note is re-articulated: one per akshara.
  const pulseTimes: number[] = []
  if (pulse >= 0.12) {
    for (let t = t0 + pulse; t < t0 + dur - 0.06; t += pulse) pulseTimes.push(t)
  }
  const bus = getVoiceBus(ctx, opts.destination ?? ctx.destination)
  const sources: AudioScheduledSourceNode[] = []
  const track = <T extends AudioScheduledSourceNode>(s: T): T => { sources.push(s); onSource?.(s); return s }

  const noteOut = ctx.createGain()
  noteOut.gain.value = 1
  noteOut.connect(bus)

  const partials = partialsBelowNyquist(ctx, hz, profile.partials)
  const wave = getWave(ctx, `${instrument}:${partials.length}`, partials)
  let endTime: number

  if (profile.kind === 'pluck') {
    // A little natural variation in how hard each string is plucked.
    const velocity = 0.9 + Math.random() * 0.14
    const peak = volume * profile.level * velocity
    const tau = profile.t60 / 6.9
    // When the next svara is played, the string is re-stopped: damp quickly.
    // Before a phrase pause the string simply keeps ringing until the pause ends.
    const damp = t0 + dur + ringOut
    endTime = damp + 0.25

    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0, t0)
    amp.gain.linearRampToValueAtTime(peak, t0 + 0.003)
    amp.gain.setTargetAtTime(0, t0 + 0.003, tau)
    // Held svara: a lighter pluck on each further akshara keeps the hold audible.
    const repluck = peak * 0.62
    for (const t of pulseTimes) {
      amp.gain.setTargetAtTime(repluck, t, 0.0025)
      amp.gain.setTargetAtTime(0, t + 0.012, tau)
    }
    amp.gain.setTargetAtTime(0, damp, 0.035)

    const tone = ctx.createBiquadFilter()
    tone.type = 'lowpass'
    tone.Q.value = 0.8
    const nyq = ctx.sampleRate * 0.45
    const bright = Math.min(nyq, hz * profile.brightness * (0.9 + Math.random() * 0.2))
    const dark = Math.min(nyq, hz * 2.2)
    tone.frequency.setValueAtTime(bright, t0)
    tone.frequency.setTargetAtTime(dark, t0 + 0.005, profile.darkenTau)
    for (const t of pulseTimes) {
      tone.frequency.setTargetAtTime(bright * 0.75, t, 0.002)
      tone.frequency.setTargetAtTime(dark, t + 0.01, profile.darkenTau)
    }

    const osc = track(ctx.createOscillator())
    osc.setPeriodicWave(wave)
    osc.frequency.setValueAtTime(hz, t0)
    osc.connect(tone)

    const [chorusCents, chorusLevel] = profile.chorus
    const osc2 = track(ctx.createOscillator())
    osc2.setPeriodicWave(wave)
    osc2.frequency.setValueAtTime(hz, t0)
    osc2.detune.setValueAtTime(chorusCents, t0)
    const g2 = ctx.createGain(); g2.gain.value = chorusLevel
    osc2.connect(g2); g2.connect(tone)

    tone.connect(amp)
    const bodyOut = addBody(ctx, amp, profile.body)
    bodyOut.connect(noteOut)

    // Pick / plectrum transient.
    if (profile.pickNoise > 0) {
      const pick = track(ctx.createBufferSource())
      pick.buffer = getNoise(ctx)
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'; bp.frequency.value = Math.min(nyq, 3200); bp.Q.value = 0.9
      const pg = ctx.createGain()
      pg.gain.setValueAtTime(0, t0)
      pg.gain.linearRampToValueAtTime(peak * profile.pickNoise, t0 + 0.001)
      pg.gain.setTargetAtTime(0, t0 + 0.001, 0.006)
      pick.connect(bp); bp.connect(pg); pg.connect(noteOut)
      pick.start(t0, Math.random() * 0.5); pick.stop(t0 + 0.06)
      for (const t of pulseTimes) {
        const again = track(ctx.createBufferSource())
        again.buffer = getNoise(ctx)
        const ag = ctx.createGain()
        ag.gain.setValueAtTime(0, t)
        ag.gain.linearRampToValueAtTime(repluck * profile.pickNoise, t + 0.001)
        ag.gain.setTargetAtTime(0, t + 0.001, 0.006)
        const abp = ctx.createBiquadFilter()
        abp.type = 'bandpass'; abp.frequency.value = Math.min(nyq, 3200); abp.Q.value = 0.9
        again.connect(abp); abp.connect(ag); ag.connect(noteOut)
        again.start(t, Math.random() * 0.5); again.stop(t + 0.05)
      }
    }

    for (const s of [osc, osc2]) { s.start(t0); s.stop(endTime) }
  } else {
    const velocity = 0.95 + Math.random() * 0.06
    const level = volume * profile.level * velocity
    const attack = Math.min(profile.attack, dur * 0.4)
    // A phrase-final note tapers off over part of the pause, like a player lifting off.
    const release = ringOut > 0 ? Math.max(profile.release, Math.min(0.4, ringOut * 0.5)) : profile.release
    const offAt = t0 + dur
    endTime = offAt + release * 4

    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0, t0)
    amp.gain.linearRampToValueAtTime(level, t0 + attack)
    // Gentle natural swell/settle rather than a perfectly flat hold.
    amp.gain.setTargetAtTime(level * 0.9, t0 + attack, Math.max(0.05, dur * 0.4))
    // Held svara: a soft swell on each akshara, like a singer marking the count.
    for (const t of pulseTimes) {
      amp.gain.setTargetAtTime(level * 1.02, t, 0.02)
      amp.gain.setTargetAtTime(level * 0.88, t + 0.09, 0.12)
    }
    amp.gain.setTargetAtTime(0, offAt, release / 2.5)

    const osc = track(ctx.createOscillator())
    osc.setPeriodicWave(wave)
    osc.frequency.setValueAtTime(hz, t0)

    // Slow, tiny pitch drift: real players are never perfectly fixed.
    if (profile.vibratoCents > 0) {
      const drift = track(ctx.createOscillator())
      drift.frequency.value = 0.25 + Math.random() * 0.35
      const dg = ctx.createGain(); dg.gain.value = 2.5
      drift.connect(dg); dg.connect(osc.detune)
      drift.start(t0); drift.stop(endTime)
    }

    // Kampita on held notes only, never on Sa/Pa; moves the whole tone via detune.
    const held = dur >= 0.45
    if (opts.kampita !== false && !opts.steady && held && profile.vibratoCents > 0) {
      const lfo = track(ctx.createOscillator())
      lfo.frequency.value = profile.vibratoRate * (0.96 + Math.random() * 0.08)
      const depth = ctx.createGain()
      const onset = t0 + Math.min(0.35, dur * 0.25)
      depth.gain.setValueAtTime(0, t0)
      depth.gain.setValueAtTime(0, onset)
      depth.gain.linearRampToValueAtTime(profile.vibratoCents, onset + 0.3)
      lfo.connect(depth); depth.connect(osc.detune)
      lfo.start(t0); lfo.stop(endTime)
    }

    let chain: AudioNode = osc
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'; lp.frequency.value = Math.min(ctx.sampleRate * 0.45, profile.lowpass); lp.Q.value = 0.6
    chain.connect(lp); chain = lp
    chain = addBody(ctx, chain, profile.body)
    chain.connect(amp)
    amp.connect(noteOut)

    // Breath / bow noise riding on the tone.
    if (profile.breathNoise > 0) {
      const noise = track(ctx.createBufferSource())
      noise.buffer = getNoise(ctx)
      noise.loop = true
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = Math.min(ctx.sampleRate * 0.45, hz * 2.5)
      bp.Q.value = 1.2
      const ng = ctx.createGain(); ng.gain.value = profile.breathNoise / Math.max(0.05, profile.level)
      noise.connect(bp); bp.connect(ng); ng.connect(amp)
      noise.start(t0, Math.random()); noise.stop(endTime)
    }

    osc.start(t0); osc.stop(endTime)
  }

  let stopped = false
  return {
    endTime,
    stop(at?: number) {
      if (stopped) return
      stopped = true
      const when = Math.max(ctx.currentTime, at ?? ctx.currentTime)
      noteOut.gain.cancelScheduledValues(when)
      noteOut.gain.setValueAtTime(noteOut.gain.value, when)
      noteOut.gain.linearRampToValueAtTime(0, when + 0.02)
      for (const s of sources) {
        try { s.stop(when + 0.03) } catch { /* already stopped */ }
      }
    },
  }
}

/** True when a ratio (relative to Sa) is Sa or Pa in any octave. */
export function isSteadySvaraRatio(ratio: number): boolean {
  if (!(ratio > 0)) return false
  const folded = ratio / Math.pow(2, Math.floor(Math.log2(ratio) + 1e-9))
  return Math.abs(folded - 1) < 1e-3 || Math.abs(folded - 2) < 1e-3 || Math.abs(folded - 1.5) < 1e-3
}
