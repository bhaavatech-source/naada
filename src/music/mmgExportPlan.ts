import type { VarisaiExercise } from '../data/mmg/types';

export interface MmgPlaybackNote {
  semitone: number;
  startSeconds: number;
  durationSeconds: number;
}

export interface MmgExercisePlaybackPlan {
  notes: MmgPlaybackNote[];
  durationSeconds: number;
}

const MMG_SEMITONES: Record<string, number> = {
  s: 0,
  r: 1,
  g: 4,
  m: 5,
  p: 7,
  d: 8,
  n: 11,
};

const MMG_VARIANTS: Record<string, Record<string, number>> = {
  r: { '1': 1, '2': 2, '3': 3 },
  g: { '1': 3, '2': 4, '3': 4 },
  m: { '1': 5, '2': 6 },
  d: { '1': 8, '2': 9, '3': 10 },
  n: { '1': 9, '2': 10, '3': 11 },
};

function parseMmgNote(token: string): number {
  const match = /^([srgmpdn])([123])?([.,_'^]*)$/i.exec(token);
  if (!match) throw new Error(`Unsupported MMG svara token: "${token}".`);

  const family = match[1].toLowerCase();
  const variant = match[2];
  const semitone = variant ? MMG_VARIANTS[family]?.[variant] : MMG_SEMITONES[family];
  if (semitone === undefined) throw new Error(`Unsupported MMG svara token: "${token}".`);

  let octave = token[0] === token[0].toUpperCase() ? 1 : 0;
  for (const marker of match[3]) {
    if (marker === '.' || marker === ',' || marker === '_') octave--;
    else octave++;
  }
  return semitone + octave * 12;
}

export function buildMmgExercisePlaybackPlan(
  exercise: VarisaiExercise,
  bpm: number,
): MmgExercisePlaybackPlan {
  if (!Number.isFinite(bpm) || bpm <= 0) throw new Error('Playback tempo must be a positive number.');
  if (exercise.lines.length === 0) throw new Error(`Exercise "${exercise.name}" has no notation to play.`);

  const beatSeconds = 60 / bpm;
  const notes: MmgPlaybackNote[] = [];
  let cursor = 0;

  exercise.lines.forEach((line, lineIndex) => {
    const tokens = line.tokens.trim().split(/\s+/).filter(Boolean);
    let previousNote: MmgPlaybackNote | null = null;
    for (const token of tokens) {
      if (token === '|' || token === '||') continue;
      if (token === ',') {
        if (!previousNote) throw new Error(`Exercise "${exercise.name}", line ${lineIndex + 1}: duration marker has no preceding note.`);
        previousNote.durationSeconds += beatSeconds;
        cursor += beatSeconds;
        continue;
      }
      if (token === '-') {
        // Phrase separation, not a rest: no time is added (karnATik Beginners' Lessons
        // Notation, p. 3). The svara before it lifts off slightly so the split is heard.
        if (previousNote) previousNote.durationSeconds = Math.max(beatSeconds * 0.4, previousNote.durationSeconds - Math.min(0.25, beatSeconds * 0.45));
        continue;
      }

      try {
        previousNote = {
          semitone: parseMmgNote(token),
          startSeconds: cursor,
          durationSeconds: beatSeconds,
        };
        notes.push(previousNote);
      } catch (error) {
        throw new Error(`Exercise "${exercise.name}", line ${lineIndex + 1}: ${error instanceof Error ? error.message : String(error)}`);
      }
      cursor += beatSeconds;
    }

    if (lineIndex < exercise.lines.length - 1) cursor += beatSeconds / 2;
  });

  if (notes.length === 0) throw new Error(`Exercise "${exercise.name}" has no playable notes.`);
  return { notes, durationSeconds: cursor + 1 };
}
