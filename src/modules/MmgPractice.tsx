import { useState, useMemo } from 'react';
import {
  saraliVarisaiMmg,
  jantaVarisaiMmg,
  dhatuVarisaiMmg,
  melsthayiVarisaiMmg,
  mandrasthayiVarisaiMmg,
  alankaramMmg,
} from '../data/mmg';
import type { VarisaiKind } from '../data/mmg/types';
import { ExerciseCard } from '../components/ExerciseCard';
import type { MmgExportFormat } from './mmgExport';
import { useAppStore } from '../store/useAppStore';
const TABS: { label: string; kind: VarisaiKind | 'all' }[] = [
  { label: 'All',          kind: 'all'                  },
  { label: 'Sarali',       kind: 'sarali'               },
  { label: 'Janta',        kind: 'janta'                },
  { label: 'Dhātu',        kind: 'dhatu'                },
  { label: 'Mēlsthāyi',   kind: 'melsthayiVarisai'     },
  { label: 'Mandrasthāyi', kind: 'mandhraSthayiVarisai' },
  { label: 'Alankāram',    kind: 'alankaram'            },
];

const ALL_EXERCISES = [
  ...saraliVarisaiMmg,
  ...jantaVarisaiMmg,
  ...dhatuVarisaiMmg,
  ...melsthayiVarisaiMmg,
  ...mandrasthayiVarisaiMmg,
  ...alankaramMmg,
];

export function MmgPractice() {
  const settings = useAppStore((state) => state.settings);
  const [activeTab, setActiveTab] = useState<VarisaiKind | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exportFormat, setExportFormat] = useState<MmgExportFormat>('wav');
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const [exportError, setExportError] = useState('');

  const filtered = useMemo(
    () =>
      activeTab === 'all'
        ? ALL_EXERCISES
        : ALL_EXERCISES.filter((ex) => ex.kind === activeTab),
    [activeTab]
  );

  const saveAllExercises = async () => {
    setExporting(true);
    setExportError('');
    setExportStatus('Preparing the complete practice sequence…');
    try {
      const { exportMmgPractice } = await import('./mmgExport');
      await exportMmgPractice(ALL_EXERCISES, settings, exportFormat, setExportStatus);
      setExportStatus('Your file has been saved.');
    } catch (error) {
      setExportError(error instanceof Error ? error.message : String(error));
      setExportStatus('');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div style={{ maxWidth: 768, margin: '0 auto', padding: 'var(--space-8) var(--space-4)' }}>

      <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 700, marginBottom: 'var(--space-1)' }}>
        MMG Varisai Practice
      </h1>
      <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', marginBottom: 'var(--space-6)' }}>
        Māyāmālavagowla · {ALL_EXERCISES.length} exercises
      </p>

      <section
        aria-label="Save all MMG exercises"
        style={{ marginBottom: 'var(--space-6)', padding: 'var(--space-4)', borderRadius: 'var(--radius-xl)', background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}
      >
        <p style={{ margin: '0 0 var(--space-3)', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
          Save the complete Sarali-to-Alankāram sequence using your current tempo, tonic, instrument, and volume.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-2)' }}>
          <label htmlFor="mmg-export-format" style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>Format</label>
          <select
            id="mmg-export-format"
            value={exportFormat}
            disabled={exporting}
            onChange={(event) => setExportFormat(event.target.value as MmgExportFormat)}
            style={{ minHeight: 38, padding: '0 10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface-offset)', color: 'var(--color-text)' }}
          >
            <option value="wav">WAV audio</option>
            <option value="mp3">MP3 audio</option>
            <option value="mp4">MP4 notation video</option>
          </select>
          <button
            type="button"
            onClick={saveAllExercises}
            disabled={exporting}
            style={{ minHeight: 38, padding: '0 14px', border: 'none', borderRadius: 'var(--radius-full)', background: 'var(--color-primary)', color: '#fff', fontWeight: 650, cursor: exporting ? 'wait' : 'pointer', opacity: exporting ? 0.7 : 1 }}
          >
            {exporting ? 'Creating file…' : `Save all ${ALL_EXERCISES.length} exercises`}
          </button>
        </div>
        <p aria-live="polite" style={{ minHeight: '1.3em', margin: 'var(--space-2) 0 0', fontSize: 'var(--text-xs)', color: exportError ? '#b42318' : 'var(--color-text-muted)' }}>
          {exportError || exportStatus}
        </p>
      </section>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginBottom: 'var(--space-6)' }}>
        {TABS.map((tab) => (
          <button
            key={tab.kind}
            onClick={() => setActiveTab(tab.kind)}
            style={{
              padding: '6px 14px',
              borderRadius: 'var(--radius-full)',
              fontSize: 'var(--text-sm)',
              fontWeight: 500,
              border: 'none',
              cursor: 'pointer',
              background: activeTab === tab.kind ? 'var(--color-primary)' : 'var(--color-surface-offset)',
              color: activeTab === tab.kind ? '#ffffff' : 'var(--color-text-muted)',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 'var(--space-4)' }}>
        Showing {filtered.length} exercise{filtered.length !== 1 ? 's' : ''}
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {filtered.map((exercise) => (
          <ExerciseCard
            key={exercise.id}
            exercise={{
              ...exercise,
              notes: exercise.notes?.replace(
                /(?:;\s*)?transcribed from (?:the supplied )?karnATik Beginners’ Lessons Notation \(January 2002\), pp?\.\s*[\d–-]+\./gi,
                '',
              ).trim(),
            }}
            isActive={selectedId === exercise.id}
            onSelect={setSelectedId}
          />
        ))}
      </div>

      {filtered.length === 0 && (
        <div style={{ textAlign: 'center', padding: 'var(--space-16) var(--space-8)', color: 'var(--color-text-muted)' }}>
          <p style={{ fontSize: 'var(--text-lg)', marginBottom: 'var(--space-2)' }}>No exercises found</p>
          <p style={{ fontSize: 'var(--text-sm)' }}>Try selecting a different category above.</p>
        </div>
      )}

    </div>
  );
}