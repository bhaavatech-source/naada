import type { SvaraId, Octave } from "../svaraValidation";
import type { TuningPolicy } from "../tuning";

export type GamakaReviewStatus =
  | "draft"
  | "technical_review"
  | "musical_review"
  | "expert_feedback_pending"
  | "revised"
  | "approved"
  | "rejected";

export type GamakaInstrument = "vocal" | "veena" | "venu";

export type GamakaArticulation =
  | "continuous"
  | "attack"
  | "release"
  | "hold"
  | "rearticulation";

export interface TrajectoryPoint {
  readonly timeMs: number;
  /** Pitch displacement relative to the resolved anchor svara, in cents. */
  readonly centsFromAnchor: number;
  readonly amplitude?: number;
  readonly articulation?: GamakaArticulation;
}

export interface PitchTrajectory {
  readonly id: string;
  readonly anchorSvaraId: SvaraId;
  readonly octave: Octave;
  readonly durationMs: number;
  readonly points: readonly TrajectoryPoint[];
  readonly description?: string;
  readonly reviewStatus: GamakaReviewStatus;
}

export interface GamakaDefinition {
  readonly id: string;
  readonly name: string;
  readonly alternateNames?: readonly string[];
  readonly description: string;
  readonly characteristics: readonly string[];
  readonly referenceIds: readonly string[];
  readonly reviewStatus: GamakaReviewStatus;
}

export interface GamakaPhrase {
  readonly id: string;
  readonly ragaId: string;
  readonly notation: string;
  readonly svaraIds: readonly SvaraId[];
  readonly gamakaIds: readonly string[];
  readonly trajectoryIds: readonly string[];
  readonly sourceReferenceIds: readonly string[];
  readonly reviewStatus: GamakaReviewStatus;
}

export interface GamakaPlaybackContext {
  readonly tonicHz: number;
  readonly tuningPolicy: TuningPolicy;
  readonly instrument: GamakaInstrument;
  readonly playbackRate?: number;
  readonly masterGain?: number;
}
