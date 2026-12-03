import type { PitchTrajectory, TrajectoryPoint } from "./types";

export function centsToFrequency(anchorHz: number, cents: number): number {
  if (!Number.isFinite(anchorHz) || anchorHz <= 0) {
    throw new Error("Anchor frequency must be a positive finite number.");
  }

  if (!Number.isFinite(cents)) {
    throw new Error("Pitch displacement must be finite.");
  }

  return anchorHz * Math.pow(2, cents / 1200);
}

export function interpolateTrajectory(
  points: readonly TrajectoryPoint[],
  timeMs: number
): number {
  if (points.length < 2) {
    throw new Error("At least two trajectory points are required.");
  }

  if (!Number.isFinite(timeMs)) {
    throw new Error("Playback time must be finite.");
  }

  if (timeMs <= points[0].timeMs) {
    return points[0].centsFromAnchor;
  }

  const last = points[points.length - 1];

  if (timeMs >= last.timeMs) {
    return last.centsFromAnchor;
  }

  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const next = points[index];

    if (timeMs <= next.timeMs) {
      const span = next.timeMs - previous.timeMs;
      const progress = (timeMs - previous.timeMs) / span;

      return previous.centsFromAnchor +
        (next.centsFromAnchor - previous.centsFromAnchor) * progress;
    }
  }

  return last.centsFromAnchor;
}

export function getTrajectoryFrequency(
  trajectory: PitchTrajectory,
  anchorFrequencyHz: number,
  timeMs: number
): number {
  const cents = interpolateTrajectory(trajectory.points, timeMs);
  return centsToFrequency(anchorFrequencyHz, cents);
}
