export interface VeenaStringOptions {
  readonly frequencyHz: number;
  readonly durationSeconds?: number;
  readonly gain?: number;
  readonly feedback?: number;
  readonly dampingHz?: number;
  readonly excitationSeconds?: number;
  readonly bodyMix?: number;
  readonly startAt?: number;
}

export interface VeenaStringHandle {
  readonly endAt: number;
  stop: () => void;
}

const BODY_MODES = Object.freeze([
  { frequencyHz: 300, q: 1.4, gain: 0.16 },
  { frequencyHz: 650, q: 2.0, gain: 0.10 },
  { frequencyHz: 1200, q: 2.4, gain: 0.055 },
]);

/**
 * Experimental plucked-string prototype.
 *
 * Uses a noise excitation and a delayed feedback loop with damping.
 * Body modes are provisional filters, not measured Vina resonances.
 * This is a Karplus-Strong-inspired Web Audio implementation,
 * not a validated physical model of a Saraswati Vina.
 */
export function scheduleVeenaString(
  ctx: BaseAudioContext,
  output: AudioNode,
  options: VeenaStringOptions,
): VeenaStringHandle {
  const {
    frequencyHz,
    durationSeconds = 2.5,
    gain = 0.35,
    feedback = 0.985,
    dampingHz = 4200,
    excitationSeconds = 0.004,
    bodyMix = 0.35,
    startAt = ctx.currentTime + 0.05,
  } = options;

  const nyquist = ctx.sampleRate / 2;

  if (!Number.isFinite(frequencyHz) || frequencyHz < 40 || frequencyHz >= nyquist / 2) {
    throw new Error("String frequency must be between 40 Hz and half the Nyquist frequency.");
  }

  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0.1 || durationSeconds > 10) {
    throw new Error("String duration must be between 0.1 and 10 seconds.");
  }

  if (!Number.isFinite(gain) || gain < 0 || gain > 1) {
    throw new Error("String gain must be between 0 and 1.");
  }

  if (!Number.isFinite(feedback) || feedback < 0.5 || feedback >= 0.9995) {
    throw new Error("Feedback must be between 0.5 and 0.9995.");
  }

  if (!Number.isFinite(dampingHz) || dampingHz < 100 || dampingHz >= nyquist) {
    throw new Error("Damping frequency is outside the valid range.");
  }

  if (!Number.isFinite(excitationSeconds) || excitationSeconds < 0.001 || excitationSeconds > 0.03) {
    throw new Error("Excitation duration must be between 1 and 30 milliseconds.");
  }

  if (!Number.isFinite(bodyMix) || bodyMix < 0 || bodyMix > 1) {
    throw new Error("Body mix must be between 0 and 1.");
  }

  if (!Number.isFinite(startAt) || startAt < ctx.currentTime) {
    throw new Error("Start time cannot be in the past.");
  }

  const delaySeconds = 1 / frequencyHz;

  if (delaySeconds >= 1) {
    throw new Error("Requested string delay is too long.");
  }

  const endAt = startAt + durationSeconds;

  // Create a short white-noise excitation.
  const noiseDuration = Math.max(0.05, excitationSeconds);
  const noiseBuffer = ctx.createBuffer(
    1,
    Math.ceil(ctx.sampleRate * noiseDuration),
    ctx.sampleRate,
  );

  const noise = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noise.length; i++) {
    noise[i] = Math.random() * 2 - 1;
  }

  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;

  const excitation = ctx.createGain();
  excitation.gain.setValueAtTime(1, startAt);
  excitation.gain.setValueAtTime(1, startAt + excitationSeconds * 0.7);
  excitation.gain.linearRampToValueAtTime(0, startAt + excitationSeconds);

  // The delayed feedback loop is the string model.
  const delay = ctx.createDelay(1);
  delay.delayTime.setValueAtTime(delaySeconds, startAt);

  const damping = ctx.createBiquadFilter();
  damping.type = "lowpass";
  damping.frequency.setValueAtTime(dampingHz, startAt);
  damping.Q.setValueAtTime(0.7, startAt);

  const feedbackGain = ctx.createGain();
  feedbackGain.gain.setValueAtTime(feedback, startAt);

  const stringOutput = ctx.createGain();
  stringOutput.gain.setValueAtTime(gain * (1 - bodyMix * 0.35), startAt);

  source.connect(excitation);
  excitation.connect(delay);

  delay.connect(damping);
  damping.connect(feedbackGain);
  feedbackGain.connect(delay);

  // Direct string output.
  delay.connect(stringOutput);
  stringOutput.connect(output);

  // Experimental body-resonance paths.
  const bodyFilters: BiquadFilterNode[] = [];
  const bodyGains: GainNode[] = [];

  for (const mode of BODY_MODES) {
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(
      Math.min(mode.frequencyHz, nyquist * 0.8),
      startAt,
    );
    filter.Q.setValueAtTime(mode.q, startAt);

    const modeGain = ctx.createGain();
    modeGain.gain.setValueAtTime(gain * bodyMix * mode.gain, startAt);

    delay.connect(filter);
    filter.connect(modeGain);
    modeGain.connect(output);

    bodyFilters.push(filter);
    bodyGains.push(modeGain);
  }

  let stopped = false;

  const disconnect = () => {
    try { source.disconnect(); } catch {}
    try { excitation.disconnect(); } catch {}
    try { delay.disconnect(); } catch {}
    try { damping.disconnect(); } catch {}
    try { feedbackGain.disconnect(); } catch {}
    try { stringOutput.disconnect(); } catch {}

    bodyFilters.forEach(node => node.disconnect());
    bodyGains.forEach(node => node.disconnect());
  };

  source.start(startAt);
  source.stop(startAt + excitationSeconds + 0.002);

  const stop = () => {
    if (stopped) return;
    stopped = true;

    const now = Math.max(ctx.currentTime, startAt);

    try {
      feedbackGain.gain.cancelScheduledValues(now);
      feedbackGain.gain.setValueAtTime(0, now);
    } catch {}

    try { source.stop(now); } catch {}

    disconnect();
  };

  // Automatically release the graph after the scheduled sound duration.
  const cleanupDelay = Math.max(0, (endAt - ctx.currentTime) * 1000 + 100);
  globalThis.setTimeout(stop, cleanupDelay);

  return Object.freeze({ endAt, stop });
}
