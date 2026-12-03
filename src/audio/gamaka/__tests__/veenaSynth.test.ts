import {
  scheduleVeenaTrajectory,
} from "../veenaSynth";
import type {
  ResolvedGamakaTrajectory,
} from "../../../music/gamaka/pitchResolver";

let passed = 0;
let failed = 0;

function test(name: string, run: () => void) {
  try {
    run();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (error) {
    failed++;
    console.error(`[FAIL] ${name}:`, error);
  }
}

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

class MockParam {
  value = 0;
  calls: Array<{ method: string; value: number; time: number }> = [];

  setValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: "set", value, time });
  }

  linearRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: "linear", value, time });
  }

  exponentialRampToValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: "exponential", value, time });
  }
}

class MockNode {
  connections: unknown[] = [];
  disconnected = false;

  connect(destination: unknown) {
    this.connections.push(destination);
  }

  disconnect() {
    this.disconnected = true;
  }
}

class MockOscillator extends MockNode {
  frequency = new MockParam();
  type = "sine";
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  listeners: Record<string, Array<() => void>> = {};

  start(time: number) {
    this.startedAt = time;
  }

  stop(time: number) {
    this.stoppedAt = time;
  }

  addEventListener(
    event: string,
    callback: () => void,
  ) {
    this.listeners[event] ??= [];
    this.listeners[event].push(callback);
  }

  dispatchEnded() {
    for (const callback of this.listeners["ended"] ?? []) callback();
  }
}

class MockGain extends MockNode {
  gain = new MockParam();
}

class MockFilter extends MockNode {
  type = "lowpass";
  Q = new MockParam();
  frequency = new MockParam();
}

class MockAudioContext {
  currentTime = 10;
  sampleRate = 48000;

  oscillators: MockOscillator[] = [];
  gains: MockGain[] = [];
  filters: MockFilter[] = [];

  createOscillator() {
    const node = new MockOscillator();
    this.oscillators.push(node);
    return node;
  }

  createGain() {
    const node = new MockGain();
    this.gains.push(node);
    return node;
  }

  createBiquadFilter() {
    const node = new MockFilter();
    this.filters.push(node);
    return node;
  }
}

const trajectory = {
  trajectoryId: "veena-test-001",
  anchorPitch: {},
  durationMs: 1000,
  instrument: "veena",
  points: [
    { timeMs: 0, centsFromAnchor: 0, frequencyHz: 261.63 },
    { timeMs: 300, centsFromAnchor: 200, frequencyHz: 293.66 },
    { timeMs: 700, centsFromAnchor: -100, frequencyHz: 246.94 },
    { timeMs: 1000, centsFromAnchor: 0, frequencyHz: 261.63 },
  ],
} as unknown as ResolvedGamakaTrajectory;

function createSetup() {
  const ctx = new MockAudioContext();
  const output = new MockNode();

  const handle = scheduleVeenaTrajectory(
    ctx as unknown as BaseAudioContext,
    output as unknown as AudioNode,
    trajectory,
    { startAt: 10.1 },
  );

  return { ctx, output, handle };
}

test("Generates six harmonic oscillators", () => {
  const { ctx, handle } = createSetup();

  assert(ctx.oscillators.length === 6, "Expected six oscillators");
  assert(handle.activeHarmonics === 6, "Expected six active harmonics");
  assert(handle.sources.length === 6, "Expected six playback sources");
});

test("All harmonic oscillators start at the scheduled time", () => {
  const { ctx } = createSetup();

  assert(
    ctx.oscillators.every(node => node.startedAt === 10.1),
    "Oscillators did not share the scheduled start time",
  );
});

test("Pitch movement is scheduled for every harmonic", () => {
  const { ctx } = createSetup();

  for (let harmonicIndex = 0; harmonicIndex < 6; harmonicIndex++) {
    const oscillator = ctx.oscillators[harmonicIndex];
    const expectedHarmonic = harmonicIndex + 1;

    const ramps = oscillator.frequency.calls.filter(
      call => call.method === "exponential",
    );

    assert(ramps.length === 3, "Expected three pitch ramps per harmonic");

    assert(
      Math.abs(ramps[0].value - 293.66 * expectedHarmonic) < 0.01,
      "First contour pitch is incorrect",
    );

    assert(
      Math.abs(ramps[1].value - 246.94 * expectedHarmonic) < 0.01,
      "Second contour pitch is incorrect",
    );
  }
});

test("All harmonics stop at the trajectory end time", () => {
  const { ctx, handle } = createSetup();

  assert(handle.endAt === 11.1, "Incorrect playback end time");

  assert(
    ctx.oscillators.every(node => node.stoppedAt === 11.1),
    "Harmonics have inconsistent stop times",
  );
});

test("Plucked envelope schedules attack and decay", () => {
  const { ctx } = createSetup();

  const envelope = ctx.gains[0].gain;

  assert(
    envelope.calls.some(call => call.method === "linear"),
    "Missing linear attack ramp",
  );

  assert(
    envelope.calls.some(call => call.method === "exponential"),
    "Missing exponential decay ramp",
  );

  assert(
    envelope.calls.some(call => call.value === 1),
    "Missing attack peak",
  );
});

test("Resonance and brightness are configured", () => {
  const { ctx } = createSetup();
  const filter = ctx.filters[0];

  assert(filter.type === "lowpass", "Expected low-pass filter");
  assert(filter.Q.value === 0.7, "Incorrect resonance");
  assert(filter.frequency.value === 5200, "Incorrect brightness");
});

test("Playback cancellation stops every harmonic", () => {
  const { ctx, handle } = createSetup();

  handle.stop();

  assert(
    ctx.oscillators.every(node => node.stoppedAt === ctx.currentTime),
    "Not all oscillators were stopped immediately",
  );
});

test("Repeated cancellation does not schedule additional stops", () => {
  const { ctx, handle } = createSetup();

  handle.stop();
  const firstStopTimes = ctx.oscillators.map(node => node.stoppedAt);

  handle.stop();
  const secondStopTimes = ctx.oscillators.map(node => node.stoppedAt);

  assert(
    JSON.stringify(firstStopTimes) === JSON.stringify(secondStopTimes),
    "Repeated cancellation changed stop scheduling",
  );
});

test("Invalid gain is rejected", () => {
  const ctx = new MockAudioContext();

  let rejected = false;

  try {
    scheduleVeenaTrajectory(
      ctx as unknown as BaseAudioContext,
      new MockNode() as unknown as AudioNode,
      trajectory,
      { gain: 1.5, startAt: 10.1 },
    );
  } catch {
    rejected = true;
  }

  assert(rejected, "Invalid gain was accepted");
});

test("Wrong instrument is rejected", () => {
  const ctx = new MockAudioContext();

  const wrongInstrument = {
    ...trajectory,
    instrument: "vocal",
  } as unknown as ResolvedGamakaTrajectory;

  let rejected = false;

  try {
    scheduleVeenaTrajectory(
      ctx as unknown as BaseAudioContext,
      new MockNode() as unknown as AudioNode,
      wrongInstrument,
      { startAt: 10.1 },
    );
  } catch {
    rejected = true;
  }

  assert(rejected, "Wrong instrument was accepted");
});

test("Out-of-range pitch is rejected", () => {
  const ctx = new MockAudioContext();

  const invalidTrajectory = {
    ...trajectory,
    points: [
      { timeMs: 0, frequencyHz: 261.63 },
      { timeMs: 500, frequencyHz: 30000 },
      { timeMs: 1000, frequencyHz: 261.63 },
    ],
  } as unknown as ResolvedGamakaTrajectory;

  let rejected = false;

  try {
    scheduleVeenaTrajectory(
      ctx as unknown as BaseAudioContext,
      new MockNode() as unknown as AudioNode,
      invalidTrajectory,
      { startAt: 10.1 },
    );
  } catch {
    rejected = true;
  }

  assert(rejected, "Out-of-range pitch was accepted");
});

console.log(`\n[RESULT] ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exitCode = 1;
