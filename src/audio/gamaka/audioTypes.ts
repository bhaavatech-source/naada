import type { GamakaInstrument, PitchTrajectory } from "../../music/gamaka/types";

export interface InstrumentPrototypeProfile {
  readonly instrument: GamakaInstrument;
  readonly modelVersion: string;
  readonly status: "prototype";
  readonly description: string;
  readonly parameters: Readonly<Record<string, number>>;
}

export interface GamakaAudioRequest {
  readonly trajectory: PitchTrajectory;
  readonly anchorFrequencyHz: number;
  readonly instrument: GamakaInstrument;
  readonly durationMs: number;
  readonly playbackRate: number;
  readonly gain: number;
}
