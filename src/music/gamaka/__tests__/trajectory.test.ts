import {
  centsToFrequency,
  interpolateTrajectory
} from "../trajectoryModels";

import { validateTrajectory } from "../trajectoryValidation";
import type { PitchTrajectory } from "../types";

let passed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (error) {
    console.error(`[FAIL] ${name}:`, error);
    throw error;
  }
}

function approximatelyEqual(actual: number, expected: number, tolerance = 0.001) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`Expected ${expected}, received ${actual}`);
  }
}

const points = [
  { timeMs: 0, centsFromAnchor: 0 },
  { timeMs: 500, centsFromAnchor: 200 },
  { timeMs: 1000, centsFromAnchor: 0 }
];

const validTrajectory: PitchTrajectory = {
  id: "test-contour",
  anchorSvaraId: "S",
  octave: 0,
  durationMs: 1000,
  points,
  reviewStatus: "draft"
};

test("0 cents preserves anchor frequency", () => {
  approximatelyEqual(centsToFrequency(220, 0), 220);
});

test("+1200 cents doubles frequency", () => {
  approximatelyEqual(centsToFrequency(220, 1200), 440);
});

test("-1200 cents halves frequency", () => {
  approximatelyEqual(centsToFrequency(220, -1200), 110);
});

test("interpolation returns starting pitch", () => {
  approximatelyEqual(interpolateTrajectory(points, 0), 0);
});

test("interpolation returns midpoint pitch", () => {
  approximatelyEqual(interpolateTrajectory(points, 250), 100);
});

test("interpolation returns exact control point", () => {
  approximatelyEqual(interpolateTrajectory(points, 500), 200);
});

test("interpolation returns final pitch", () => {
  approximatelyEqual(interpolateTrajectory(points, 1000), 0);
});

test("interpolation clamps before and after contour", () => {
  approximatelyEqual(interpolateTrajectory(points, -100), 0);
  approximatelyEqual(interpolateTrajectory(points, 1200), 0);
});

test("valid trajectory passes validation", () => {
  const errors = validateTrajectory(validTrajectory);
  if (errors.length) throw new Error(errors.join("; "));
});

test("invalid svara identifier is rejected", () => {
  const invalid = {
    ...validTrajectory,
    anchorSvaraId: "X"
  } as unknown as PitchTrajectory;

  if (!validateTrajectory(invalid).some(error => error.includes("svara"))) {
    throw new Error("Invalid svara was not rejected.");
  }
});

test("duplicate timestamps are rejected", () => {
  const invalid: PitchTrajectory = {
    ...validTrajectory,
    points: [
      { timeMs: 0, centsFromAnchor: 0 },
      { timeMs: 0, centsFromAnchor: 100 },
      { timeMs: 1000, centsFromAnchor: 0 }
    ]
  };

  if (!validateTrajectory(invalid).some(error => error.includes("timestamps"))) {
    throw new Error("Duplicate timestamps were not rejected.");
  }
});

test("out-of-range amplitude is rejected", () => {
  const invalid: PitchTrajectory = {
    ...validTrajectory,
    points: [
      { timeMs: 0, centsFromAnchor: 0, amplitude: 1.5 },
      { timeMs: 1000, centsFromAnchor: 0 }
    ]
  };

  if (!validateTrajectory(invalid).some(error => error.includes("amplitude"))) {
    throw new Error("Invalid amplitude was not rejected.");
  }
});

test("trajectory with missing endpoint is rejected", () => {
  const invalid: PitchTrajectory = {
    ...validTrajectory,
    points: [
      { timeMs: 0, centsFromAnchor: 0 },
      { timeMs: 800, centsFromAnchor: 100 }
    ]
  };

  if (!validateTrajectory(invalid).some(error => error.includes("final point"))) {
    throw new Error("Missing endpoint was not rejected.");
  }
});

console.log(`\n[PASS] Gamaka trajectory tests: ${passed} checks passed.`);
