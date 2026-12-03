import type { SvaraId, Octave } from '../../svaraValidation';

export type PhraseBoundary = 'bar' | 'double_bar';

export interface SvaraNotation {
  readonly svaraId: SvaraId;
  readonly octave: Octave;
}

export interface PhraseNoteEvent {
  readonly kind: 'note';
  readonly token: string;
  readonly svaraId: SvaraId;
  readonly octave: Octave;
  readonly sourceIndex: number;
  readonly eventIndex: number;
}

export interface PhraseBoundaryEvent {
  readonly kind: 'boundary';
  readonly boundary: PhraseBoundary;
  readonly sourceIndex: number;
}

export interface PhraseRestEvent {
  readonly kind: 'rest';
  readonly token: ',';
  readonly sourceIndex: number;
}

export type PhraseEvent =
  | PhraseNoteEvent
  | PhraseBoundaryEvent
  | PhraseRestEvent;

export interface ParsedPhrase {
  readonly source: string;
  readonly events: readonly PhraseEvent[];
  readonly notes: readonly PhraseNoteEvent[];
  readonly errors: readonly string[];
}

export type NotationMap = Readonly<Record<string, SvaraNotation>>;
