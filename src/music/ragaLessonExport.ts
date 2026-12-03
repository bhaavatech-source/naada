import type { LessonExportSegment } from '../audio/lessonExport';
import { resolveSvaraPitch } from './tuning';
import { buildJanyaPlaybackPlan, PHRASE_PAUSE_BEATS, type JanyaNotationMode } from './janyaCurriculum';

export function buildRagaExportSegment(
  title: string,
  phrases: string[],
  notation: string[],
  parent: number,
  bpm: number,
  tonicHz: number,
  notationMode: JanyaNotationMode,
  /** Aksharas per tāla round of this exercise (keeps the pause on sam). */
  talaBeats?: number,
  /** Optional silent akshara between phrases that end mid-round (practice aid). */
  silentAksharas = 0,
): LessonExportSegment {
  const plan = buildJanyaPlaybackPlan(phrases, parent, bpm, 1, notationMode, { phraseGapBeats: PHRASE_PAUSE_BEATS, talaBeats, silentAksharas });
  const notes = plan.events.flatMap(event => {
    if (event.item.kind !== 'note') return [];
    const pitch = resolveSvaraPitch({
      svaraId: event.item.token.svaraId,
      octave: event.item.token.octave,
      tonicHz,
      tuningPolicy: 'just_intonation',
    });
    return [{
      frequencyHz: pitch.frequencyHz,
      startSeconds: event.startSeconds,
      durationSeconds: Math.max(0.05, event.durationSeconds - event.breathSeconds),
      ringOutSeconds: event.ringOutSeconds,
      pulseSeconds: 60 / bpm,
    }];
  });
  return { title, notation, notes, durationSeconds: plan.durationSeconds + 1 };
}
