import type {
  NotationMap,
  ParsedPhrase,
  PhraseEvent,
  PhraseNoteEvent
} from './phraseTypes';

export interface ParseNotationOptions {
  notationMap: NotationMap;
  allowRests?: boolean;
}

export function parseNotation(
  source: string,
  options: ParseNotationOptions
): ParsedPhrase {
  const events: PhraseEvent[] = [];
  const notes: PhraseNoteEvent[] = [];
  const errors: string[] = [];

  let eventIndex = 0;

  const tokens = source.match(/\|\||[a-zA-Z]+|,|\||\S/g) ?? [];
  let searchFrom = 0;

  for (const token of tokens) {
    const sourceIndex = source.indexOf(token, searchFrom);
    searchFrom = sourceIndex + token.length;

    if (token === '|') {
      events.push({
        kind: 'boundary',
        boundary: 'bar',
        sourceIndex
      });
      continue;
    }

    if (token === '||') {
      events.push({
        kind: 'boundary',
        boundary: 'double_bar',
        sourceIndex
      });
      continue;
    }

    if (token === ',') {
      if (options.allowRests === false) {
        errors.push(`Rest not allowed at position ${sourceIndex}`);
      } else {
        events.push({
          kind: 'rest',
          token: ',',
          sourceIndex
        });
      }
      continue;
    }

    const notation = options.notationMap[token];

    if (!notation) {
      errors.push(
        `Unknown notation token "${token}" at position ${sourceIndex}`
      );
      continue;
    }

    const note: PhraseNoteEvent = {
      kind: 'note',
      token,
      svaraId: notation.svaraId,
      octave: notation.octave,
      sourceIndex,
      eventIndex: eventIndex++
    };

    events.push(note);
    notes.push(note);
  }

  return {
    source,
    events,
    notes,
    errors
  };
}
