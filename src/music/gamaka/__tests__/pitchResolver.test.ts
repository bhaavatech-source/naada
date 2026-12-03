import { resolveGamakaTrajectory } from "../pitchResolver";
import { resolveSvaraPitch } from "../../tuning";
import type { PitchTrajectory, GamakaInstrument } from "../types";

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

function approximatelyEqual(actual: number, expected: number, tolerance = 0.001) {
  assert(
    Math.abs(actual - expected) <= tolerance,
    `Expected ${expected}, received ${actual}`
  );
}

const trajectory: PitchTrajectory = {
  id: "test-gamaka-001",
  anchorSvaraId: "S",
  octave: 0,
  durationMs: 100,
  points: [
    { timeMs: 0, centsFromAnchor: 0 },
    { timeMs: 50, centsFromAnchor: 200 },
    { timeMs: 100, centsFromAnchor: 0 },
  ],
  reviewStatus: "draft",
};

const baseContext = {
  tonicHz: 261.63,
  tuningPolicy: "just_intonation" as const,
  instrument: "vocal" as const,
};

test("Sa resolves to the selected tonic", () => {
  const result = resolveGamakaTrajectory(trajectory, baseContext);
  approximatelyEqual(result.anchorPitch.frequencyHz, 261.63);
});

test("Equal Temperament uses the canonical pitch resolver", () => {
  const input = { ...trajectory, anchorSvaraId: "R2" as const };
  const context = { ...baseContext, tuningPolicy: "equal_temperament" as const };

  const result = resolveGamakaTrajectory(input, context);
  const expected = resolveSvaraPitch({
    svaraId: "R2",
    tonicHz: context.tonicHz,
    octave: input.octave,
    tuningPolicy: context.tuningPolicy,
  });

  approximatelyEqual(result.anchorPitch.frequencyHz, expected.frequencyHz);
});

test("Just Intonation uses the canonical pitch resolver", () => {
  const input = { ...trajectory, anchorSvaraId: "R2" as const };

  const result = resolveGamakaTrajectory(input, baseContext);
  const expected = resolveSvaraPitch({
    svaraId: "R2",
    tonicHz: baseContext.tonicHz,
    octave: input.octave,
    tuningPolicy: "just_intonation",
  });

  approximatelyEqual(result.anchorPitch.frequencyHz, expected.frequencyHz);
});

test("One octave above Sa doubles the frequency", () => {
  const input = { ...trajectory, octave: 1 as const };
  const result = resolveGamakaTrajectory(input, baseContext);
  approximatelyEqual(result.anchorPitch.frequencyHz, baseContext.tonicHz * 2);
});

test("One octave below Sa halves the frequency", () => {
  const input = { ...trajectory, octave: -1 as const };
  const result = resolveGamakaTrajectory(input, baseContext);
  approximatelyEqual(result.anchorPitch.frequencyHz, baseContext.tonicHz / 2);
});

test("Trajectory cents are converted into actual frequencies", () => {
  const result = resolveGamakaTrajectory(trajectory, baseContext);
  const expected = baseContext.tonicHz * Math.pow(2, 200 / 1200);
  approximatelyEqual(result.points[1].frequencyHz, expected);
});

test("Vocal, Veena and Venu receive identical pitch contours", () => {
  const instruments: GamakaInstrument[] = ["vocal", "veena", "venu"];

  const results = instruments.map((instrument) =>
    resolveGamakaTrajectory(trajectory, {
      ...baseContext,
      instrument,
    })
  );

  const reference = results[0].points.map((point) => point.frequencyHz);

  for (const result of results.slice(1)) {
    const actual = result.points.map((point) => point.frequencyHz);
    assert(
      JSON.stringify(actual) === JSON.stringify(reference),
      "Instrument pitch contours differ"
    );
  }
});

test("Invalid tonic frequency is rejected", () => {
  let rejected = false;

  try {
    resolveGamakaTrajectory(trajectory, {
      ...baseContext,
      tonicHz: 0,
    });
  } catch {
    rejected = true;
  }

  assert(rejected, "Expected invalid tonic frequency to be rejected");
});

console.log(`\n[RESULT] ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exitCode = 1;
