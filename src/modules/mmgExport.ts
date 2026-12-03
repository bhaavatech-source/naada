import { semitonesToHz } from '../audio/engine';
import { exportLessonSequence, type LessonExportFormat, type LessonExportSegment } from '../audio/lessonExport';
import type { VarisaiExercise } from '../data/mmg/types';
import type { AppSettings } from '../types';
import { buildMmgExercisePlaybackPlan } from '../music/mmgExportPlan';

export type MmgExportFormat = LessonExportFormat;

export async function exportMmgPractice(
  exercises: VarisaiExercise[],
  settings: AppSettings,
  format: MmgExportFormat,
  onProgress: (message: string) => void,
): Promise<void> {
  const segments: LessonExportSegment[] = exercises.map(exercise => {
    const plan = buildMmgExercisePlaybackPlan(exercise, Math.max(30, settings.bpm));
    return {
      title: exercise.name,
      notation: exercise.lines.map(line => line.display),
      notes: plan.notes.map(note => ({
        frequencyHz: semitonesToHz(settings.tonicHz, note.semitone),
        startSeconds: note.startSeconds,
        durationSeconds: note.durationSeconds,
      })),
      durationSeconds: plan.durationSeconds,
    };
  });
  await exportLessonSequence('MMG Varisai All', segments, settings, format, onProgress);
}
