import { scheduleVeenaString } from "../veenaStringSynth";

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

  cancelScheduledValues(_time: number) {}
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

class MockBufferSource extends MockNode {
  buffer: unknown = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(time: number) {
    this.startedAt = time;
  }

  stop(time: number) {
    this.stoppedAt = time;
  }
}

class MockGain extends MockNode {
  gain = new MockParam();
}

class MockDelay extends MockNode {
  delayTime = new MockParam();
}

class MockFilter extends MockNode {
  type = "lowpass";
  frequency = new MockParam();
  Q = new MockParam();
}

class MockBuffer {
  private channel = new Float32Array(4800);

  getChannelData(_channel: number) {
    return this.channel;
  }
}

class MockAudioContext {
  currentTime = 10;
  sampleRate = 48000;

  sources: MockBufferSource[] = [];
  gains: MockGain[] = [];
  delays: MockDelay[] = [];
  filters: MockFilter[] = [];

  createBuffer(_channels: number, _length: number, _sampleRate: number) {
    return new MockBuffer();
  }

  createBufferSource() {
    const node = new MockBufferSource();
    this.sources.push(node);
    return node;
  }

  createGain() {
    const node = new MockGain();
    this.gains.push(node);
    return node;
  }

  createDelay(_maxDelayTime?: number) {
    const node = new MockDelay();
    this.delays.push(node);
    return node;
  }

  createBiquadFilter() {
    const node = new MockFilter();
    this.filters.push(node);
    return node;
  }
}


function setup(
  options: {
    frequencyHz?: number;
    durationSeconds?: number;
    startAt?: number;
    gain?: number;
  } = {},
) {
  const ctx = new MockAudioContext();
  const output = new MockNode();

  const handle = scheduleVeenaString(
    ctx as unknown as BaseAudioContext,
    output as unknown as AudioNode,
    {
      frequencyHz: options.frequencyHz ?? 261.63,
      durationSeconds: options.durationSeconds ?? 2.5,
      gain: options.gain ?? 0.35,
      startAt: options.startAt ?? 10.1,
    },
  );

  return { ctx, output, handle };
}

test("Schedules one pluck at the requested time", () => {
  const { ctx, handle } = setup();

  assert(ctx.sources.length === 1, "Expected one noise source");
  assert(ctx.sources[0].startedAt === 10.1, "Incorrect source start time");
  assert(handle.endAt === 12.6, "Incorrect playback end time");
});

test("Creates the string feedback network", () => {
  const { ctx } = setup();

  assert(ctx.delays.length === 1, "Expected one delay node");
  assert(ctx.filters.length === 4, "Expected one damping and three body filters");
  assert(
    ctx.delays[0].delayTime.value > 0,
    "String delay was not configured",
  );
});

test("Schedules two independent plucks at different times", () => {
  const ctx = new MockAudioContext();
  const output = new MockNode();

  const first = scheduleVeenaString(
    ctx as unknown as BaseAudioContext,
    output as unknown as AudioNode,
    { frequencyHz: 261.63, startAt: 10.1 },
  );

  const second = scheduleVeenaString(
    ctx as unknown as BaseAudioContext,
    output as unknown as AudioNode,
    { frequencyHz: 293.66, startAt: 10.35 },
  );

  assert(ctx.sources.length === 2, "Expected two separate noise sources");
  assert(ctx.delays.length === 2, "Expected two independent string networks");
  assert(ctx.sources[0].startedAt === 10.1, "First pluck has wrong start time");
  assert(ctx.sources[1].startedAt === 10.35, "Second pluck has wrong start time");
  assert(first.endAt !== second.endAt, "Expected separate event end times");
});

test("Stopping one pluck does not disconnect another pluck", () => {
  const ctx = new MockAudioContext();
  const output = new MockNode();

  const first = scheduleVeenaString(
    ctx as unknown as BaseAudioContext,
    output as unknown as AudioNode,
    { frequencyHz: 261.63, startAt: 10.1 },
  );

  const second = scheduleVeenaString(
    ctx as unknown as BaseAudioContext,
    output as unknown as AudioNode,
    { frequencyHz: 293.66, startAt: 10.35 },
  );

  first.stop();

  assert(ctx.delays[0].disconnected, "First string network was not disconnected");
  assert(!ctx.delays[1].disconnected, "Second string was incorrectly disconnected");

  second.stop();
});

test("Repeated stop calls are safe", () => {
  const { ctx, handle } = setup();

  handle.stop();
  const firstStopTime = ctx.sources[0].stoppedAt;

  handle.stop();

  assert(
    ctx.sources[0].stoppedAt === firstStopTime,
    "Repeated stop changed the source stop time",
  );
  assert(ctx.delays[0].disconnected, "String network was not disconnected");
});

test("Rejects an invalid frequency", () => {
  let rejected = false;

  try {
    setup({ frequencyHz: 10 });
  } catch {
    rejected = true;
  }

  assert(rejected, "Invalid frequency was accepted");
});

test("Rejects a frequency above the permitted range", () => {
  let rejected = false;

  try {
    setup({ frequencyHz: 15000 });
  } catch {
    rejected = true;
  }

  assert(rejected, "Out-of-range frequency was accepted");
});

test("Rejects an invalid duration", () => {
  let rejected = false;

  try {
    setup({ durationSeconds: 0.05 });
  } catch {
    rejected = true;
  }

  assert(rejected, "Invalid duration was accepted");
});

test("Rejects an invalid gain", () => {
  let rejected = false;

  try {
    setup({ gain: 1.5 });
  } catch {
    rejected = true;
  }

  assert(rejected, "Invalid gain was accepted");
});

test("Rejects a start time in the past", () => {
  let rejected = false;

  try {
    setup({ startAt: 9 });
  } catch {
    rejected = true;
  }

  assert(rejected, "Past start time was accepted");
});


console.log(`\n[RESULT] ${passed} passed, ${failed} failed.`);


if (failed > 0) process.exitCode = 1;

