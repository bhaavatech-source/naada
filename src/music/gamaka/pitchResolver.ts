import { resolveSvaraPitch } from "../tuning";
import type { ResolvedPitch } from "../tuning";
import { validateTrajectory } from "./trajectoryValidation";
import type {
  GamakaPlaybackContext,
  PitchTrajectory,
  TrajectoryPoint,
} from "./types";
import { centsToFrequency } from "./trajectoryModels";

export interface ResolvedTrajectoryPoint extends TrajectoryPoint {
  readonly frequencyHz: number;
}

export interface ResolvedGamakaTrajectory {
  readonly trajectoryId: string;
  readonly anchorPitch: ResolvedPitch;
  readonly durationMs: number;
  readonly instrument: GamakaPlaybackContext["instrument"];
  readonly points: readonly ResolvedTrajectoryPoint[];
}

/**
 * Resolves a Gamaka contour against the canonical Carnatic svara pitch
 * resolver. Instrument synthesis must consume these same resolved pitches.
 *
 * This is a technical pitch representation, not a claim of musical approval.
 */
export function resolveGamakaTrajectory(
  trajectory: PitchTrajectory,
  context: GamakaPlaybackContext
): ResolvedGamakaTrajectory {
  const errors = validateTrajectory(trajectory);

  if (errors.length > 0) {
    throw new Error(`Invalid Gamaka trajectory: ${errors.join("; ")}`);
  }

  if (!Number.isFinite(context.tonicHz) || context.tonicHz <= 0) {
    throw new Error("Tonic frequency must be a positive finite number.");
  }

  const anchorPitch = resolveSvaraPitch({
    svaraId: trajectory.anchorSvaraId,
    tonicHz: context.tonicHz,
    octave: trajectory.octave,
    tuningPolicy: context.tuningPolicy,
  });

  const points = trajectory.points.map((point) => ({
    ...point,
    frequencyHz: centsToFrequency(
      anchorPitch.frequencyHz,
      point.centsFromAnchor
    ),
  }));

  return Object.freeze({
    trajectoryId: trajectory.id,
    anchorPitch,
    durationMs: trajectory.durationMs,
    instrument: context.instrument,
    points: Object.freeze(points),
  });
}
