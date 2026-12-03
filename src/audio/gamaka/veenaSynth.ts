import type { ResolvedGamakaTrajectory } from "../../music/gamaka/pitchResolver";

export interface VeenaSynthesisOptions {
  readonly gain?: number;
  readonly attackSeconds?: number;
  readonly decaySeconds?: number;
  readonly resonance?: number;
  readonly brightnessHz?: number;
  readonly startAt?: number;
}

export interface VeenaPlaybackHandle {
  readonly sources: readonly OscillatorNode[];
  readonly activeHarmonics: number;
  readonly endAt: number;
  stop: () => void;
}

const HARMONICS = Object.freeze([
  1.0,
  0.55,
  0.32,
  0.18,
  0.10,
  0.055,
]);

const MIN_FREQUENCY_HZ = 20;
const MIN_GAIN = 0;
const MAX_GAIN = 1;

/**
 * Initial engineering prototype for plucked-string synthesis.
 *
 * This is not a validated physical Vina model. Harmonic amplitudes,
 * resonance and envelope parameters are provisional.
 *
 * All pitch values come from the shared resolved Gamaka trajectory.
 */
export function scheduleVeenaTrajectory(
  ctx: BaseAudioContext,
  output: AudioNode,
  trajectory: ResolvedGamakaTrajectory,
  options: VeenaSynthesisOptions = {},
): VeenaPlaybackHandle {
  const {
    gain = 0.35,
    attackSeconds = 0.008,
    decaySeconds = 0.8,
    resonance = 0.7,
    brightnessHz = 5200,
    startAt = ctx.currentTime + 0.03,
  } = options;

  if (trajectory.instrument !== "veena") {
    throw new Error("Vina synthesis requires a veena trajectory.");
  }

  if (
    !Number.isFinite(trajectory.durationMs) ||
    trajectory.durationMs <= 0 ||
    trajectory.points.length < 2
  ) {
    throw new Error("Invalid Vina trajectory duration or control points.");
  }

  if (
    !Number.isFinite(gain) ||
    gain < MIN_GAIN ||
    gain > MAX_GAIN
  ) {
    throw new Error("Vina gain must be between 0 and 1.");
  }

  if (
    !Number.isFinite(attackSeconds) ||
    attackSeconds <= 0 ||
    !Number.isFinite(decaySeconds) ||
    decaySeconds <= 0
  ) {
    throw new Error("Vina attack and decay must be positive.");
  }

  if (
    !Number.isFinite(resonance) ||
    resonance < 0.1 ||
    resonance > 12
  ) {
    throw new Error("Vina resonance must be between 0.1 and 12.");
  }

  if (
    !Number.isFinite(brightnessHz) ||
    brightnessHz <= 0
  ) {
    throw new Error("Vina brightness must be a positive frequency.");
  }

  if (
    !Number.isFinite(startAt) ||
    startAt < ctx.currentTime
  ) {
    throw new Error("Vina start time cannot be in the past.");
  }

  const durationSeconds = trajectory.durationMs / 1000;
  const endAt = startAt + durationSeconds;
  const nyquist = ctx.sampleRate / 2;

  if (!Number.isFinite(endAt)) {
    throw new Error("Invalid Vina playback end time.");
  }

  let previousTime = -1;

  for (const point of trajectory.points) {
    if (
      !Number.isFinite(point.timeMs) ||
      !Number.isFinite(point.frequencyHz) ||
      point.frequencyHz < MIN_FREQUENCY_HZ ||
      point.frequencyHz >= nyquist ||
      point.timeMs <= previousTime ||
      point.timeMs < 0 ||
      point.timeMs > trajectory.durationMs
    ) {
      throw new Error("Invalid Vina pitch trajectory point.");
    }

    previousTime = point.timeMs;
  }

  if (
    trajectory.points[0].timeMs !== 0 ||
    Math.abs(previousTime - trajectory.durationMs) > 0.001
  ) {
    throw new Error("Vina trajectory must span its complete duration.");
  }

  const attack = Math.min(attackSeconds, durationSeconds * 0.15);
  const decay = Math.min(
    decaySeconds,
    durationSeconds * 0.75,
  );

  const decayEnd = Math.min(
    startAt + attack + decay,
    endAt - durationSeconds * 0.05,
  );

  const envelope = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  filter.type = "lowpass";
  filter.Q.setValueAtTime(resonance, startAt);
  filter.frequency.setValueAtTime(
    Math.min(brightnessHz, nyquist * 0.45),
    startAt,
  );

  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.linearRampToValueAtTime(1, startAt + attack);
  envelope.gain.exponentialRampToValueAtTime(
    0.25,
    Math.max(startAt + attack + 0.001, decayEnd),
  );
  envelope.gain.exponentialRampToValueAtTime(
    0.0001,
    endAt,
  );

  filter.connect(envelope);
  envelope.connect(output);

  const totalWeight = HARMONICS.reduce(
    (sum, amplitude) => sum + amplitude,
    0,
  );

  const sources: OscillatorNode[] = [];
  const partialNodes: GainNode[] = [];

  for (const amplitude of HARMONICS) {
    const harmonic = HARMONICS.indexOf(amplitude) + 1;

    // Omit upper partials that would exceed Nyquist anywhere
    // along the trajectory. The fundamental is always retained.
    const exceedsNyquist = trajectory.points.some(
      point => point.frequencyHz * harmonic >= nyquist,
    );

    if (exceedsNyquist) continue;

    const oscillator = ctx.createOscillator();
    const partialGain = ctx.createGain();

    oscillator.type = "sine";
    partialGain.gain.setValueAtTime(
      (amplitude / totalWeight) * gain,
      startAt,
    );

    oscillator.frequency.setValueAtTime(
      trajectory.points[0].frequencyHz * harmonic,
      startAt,
    );

    for (const point of trajectory.points.slice(1)) {
      oscillator.frequency.exponentialRampToValueAtTime(
        point.frequencyHz * harmonic,
        startAt + point.timeMs / 1000,
      );
    }

    oscillator.connect(partialGain);
    partialGain.connect(filter);

    oscillator.start(startAt);
    oscillator.stop(endAt);

    sources.push(oscillator);
    partialNodes.push(partialGain);
  }

  if (sources.length === 0) {
    filter.disconnect();
    envelope.disconnect();
    throw new Error("No playable Vina harmonics were generated.");
  }

  let remainingSources = sources.length;
  let stopped = false;

  const cleanup = () => {
    remainingSources--;

    if (remainingSources <= 0) {
      partialNodes.forEach(node => node.disconnect());
      filter.disconnect();
      envelope.disconnect();
    }
  };

  sources.forEach(source => {
    source.addEventListener("ended", cleanup, { once: true });
  });

  return {
    sources: Object.freeze(sources),
    activeHarmonics: sources.length,
    endAt,

    stop: () => {
      if (stopped) return;
      stopped = true;

      const stopTime = ctx.currentTime;

      sources.forEach(source => {
        try {
          source.stop(stopTime);
        } catch {
          // The source may already have stopped.
        }
      });
    },
  };
}
