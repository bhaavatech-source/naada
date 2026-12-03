import { useState } from 'react';
import type { LessonExportFormat } from '../audio/lessonExport';

interface Props {
  ragaName: string;
  exerciseCount: number;
  disabled?: boolean;
  disabledMessage?: string;
  onExport: (format: LessonExportFormat, onProgress: (message: string) => void) => Promise<void>;
}

export function RagaExportPanel({ ragaName, exerciseCount, disabled = false, disabledMessage, onExport }: Props) {
  const [format, setFormat] = useState<LessonExportFormat>('wav');
  const [exporting, setExporting] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const save = async () => {
    setExporting(true);
    setError('');
    setStatus('Preparing this rāga’s full practice…');
    try {
      await onExport(format, setStatus);
      setStatus('Your file has been saved.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setStatus('');
    } finally {
      setExporting(false);
    }
  };

  return (
    <section aria-label={`Save all ${ragaName} practice exercises`} style={{ marginTop: 10, padding: 12, border: '1px solid var(--border)', borderRadius: 12, background: 'var(--surface)' }}>
      <p style={{ margin: '0 0 8px', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
        Save all {exerciseCount} playable exercises for {ragaName} as one file. MP4 shows each exercise’s notation.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <label htmlFor={`raga-export-format-${ragaName}`} style={{ fontSize: '0.75rem', fontWeight: 600 }}>Format</label>
        <select
          id={`raga-export-format-${ragaName}`}
          value={format}
          disabled={exporting}
          onChange={event => setFormat(event.target.value as LessonExportFormat)}
          style={{ minHeight: 34, padding: '0 8px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)' }}
        >
          <option value="wav">WAV audio</option>
          <option value="mp3">MP3 audio</option>
          <option value="mp4">MP4 notation video</option>
        </select>
        <button
          type="button"
          disabled={disabled || exporting || exerciseCount === 0}
          onClick={() => void save()}
          style={{ minHeight: 34, padding: '0 12px', border: '1px solid var(--accent)', borderRadius: 999, background: 'var(--accent)', color: '#000', fontWeight: 650, cursor: disabled || exporting ? 'wait' : 'pointer', opacity: disabled || exporting ? 0.65 : 1 }}
        >
          {exporting ? 'Creating file…' : 'Save full rāga practice'}
        </button>
      </div>
      <p aria-live="polite" role={error ? 'alert' : 'status'} style={{ minHeight: '1.2em', margin: '8px 0 0', fontSize: '0.72rem', color: error ? 'var(--red)' : 'var(--text-muted)' }}>
        {error || status || disabledMessage}
      </p>
    </section>
  );
}
