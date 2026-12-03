import { parseNotation } from '../notationParser';
import { MMG_NOTATION } from '../mmgNotation';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function test(name: string, run: () => void): void {
  run();
  console.log(`[PASS] ${name}`);
}

test('parses Janta notation', () => {
  const result = parseNotation(
    's s r r | g g | m m ||',
    { notationMap: MMG_NOTATION }
  );

  assert(result.errors.length === 0, 'Unexpected parsing errors');
  assert(result.notes.length === 8, 'Expected eight notes');

  const expected = [
    'S', 'S', 'R1', 'R1',
    'G3', 'G3', 'M1', 'M1'
  ];

  assert(
    result.notes.map(note => note.svaraId).join(',') === expected.join(','),
    'Incorrect svara sequence'
  );
});

test('preserves separate attacks for repeated notes', () => {
  const result = parseNotation(
    's s s s',
    { notationMap: MMG_NOTATION }
  );

  assert(result.notes.length === 4, 'Expected four note events');
  assert(
    new Set(result.notes.map(note => note.eventIndex)).size === 4,
    'Repeated notes must have distinct event indexes'
  );
});

test('recognises upper Sa as tara octave', () => {
  const result = parseNotation(
    'S S',
    { notationMap: MMG_NOTATION }
  );

  assert(result.errors.length === 0, 'Unexpected parsing errors');
  assert(
    result.notes.every(note =>
      note.svaraId === 'S' && note.octave === 1
    ),
    'Upper Sa must resolve to tara octave'
  );
});

test('recognises phrase boundaries', () => {
  const result = parseNotation(
    's r | g m ||',
    { notationMap: MMG_NOTATION }
  );

  const boundaries = result.events.filter(
    event => event.kind === 'boundary'
  );

  assert(boundaries.length === 2, 'Expected two boundaries');

  assert(
    boundaries[0].kind === 'boundary' &&
    boundaries[0].boundary === 'bar',
    'Expected bar boundary'
  );

  assert(
    boundaries[1].kind === 'boundary' &&
    boundaries[1].boundary === 'double_bar',
    'Expected double-bar boundary'
  );
});

test('recognises rests', () => {
  const result = parseNotation(
    's r , g m',
    { notationMap: MMG_NOTATION }
  );

  assert(result.errors.length === 0, 'Unexpected parsing errors');
  assert(result.notes.length === 4, 'Expected four notes');
  assert(
    result.events.some(event => event.kind === 'rest'),
    'Expected rest event'
  );
});

test('reports unknown notation', () => {
  const result = parseNotation(
    's x r',
    { notationMap: MMG_NOTATION }
  );

  assert(result.notes.length === 2, 'Expected two valid notes');
  assert(result.errors.length === 1, 'Expected one parsing error');
});

test('preserves original notation', () => {
  const source = 's s r r | g g | m m ||';
  const result = parseNotation(
    source,
    { notationMap: MMG_NOTATION }
  );

  assert(result.source === source, 'Source notation was modified');
});

test('rejects rests when disabled', () => {
  const result = parseNotation(
    's , r',
    {
      notationMap: MMG_NOTATION,
      allowRests: false
    }
  );

  assert(result.errors.length === 1, 'Expected rest validation error');
});
