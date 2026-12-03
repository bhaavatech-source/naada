import type { PitchTrajectory } from "./types";
import { isValidOctave, isValidSvaraId } from "../svaraValidation";

export function validateTrajectory(
  trajectory: PitchTrajectory
): string[] {
  const errors: string[] = [];

  if (!trajectory.id.trim()) {
    errors.push("Trajectory ID is required.");
  }

  if (!isValidSvaraId(trajectory.anchorSvaraId)) {
    errors.push("Invalid anchor svara ID.");
  }

  if (!isValidOctave(trajectory.octave)) {
    errors.push("Invalid octave.");
  }

  if (!Number.isFinite(trajectory.durationMs) || trajectory.durationMs <= 0) {
    errors.push("Duration must be a positive finite number.");
  }

  if (!Array.isArray(trajectory.points) || trajectory.points.length < 2) {
    errors.push("At least two trajectory points are required.");
    return errors;
  }

  trajectory.points.forEach((point, index) => {
    if (!Number.isFinite(point.timeMs)) {
      errors.push(`Point ${index}: time must be finite.`);
    }

    if (!Number.isFinite(point.centsFromAnchor)) {
      errors.push(`Point ${index}: pitch displacement must be finite.`);
    }

    if (
      point.amplitude !== undefined &&
      (!Number.isFinite(point.amplitude) ||
        point.amplitude < 0 ||
        point.amplitude > 1)
    ) {
      errors.push(`Point ${index}: amplitude must be between 0 and 1.`);
    }

    if (
      index > 0 &&
      point.timeMs <= trajectory.points[index - 1].timeMs
    ) {
      errors.push(`Point ${index}: timestamps must strictly increase.`);
    }

    if (point.timeMs < 0 || point.timeMs > trajectory.durationMs) {
      errors.push(`Point ${index}: timestamp is outside trajectory duration.`);
    }
  });

  if (trajectory.points[0].timeMs !== 0) {
    errors.push("The first point must start at 0 ms.");
  }

  if (
    trajectory.points[trajectory.points.length - 1].timeMs !==
    trajectory.durationMs
  ) {
    errors.push("The final point must match the trajectory duration.");
  }

  return errors;
}
