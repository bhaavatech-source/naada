import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';
import classWorkerURL from '@ffmpeg/ffmpeg/worker?worker&url';
import { audioBufferToWav, downloadBlob } from './wavExport';
import { synthNote } from './engine';
import type { AppSettings } from '../types';

export type LessonExportFormat = 'wav' | 'mp3' | 'mp4';

export interface LessonExportNote {
  frequencyHz: number;
  startSeconds: number;
  durationSeconds: number;
  /** Let this note ring on into a phrase pause (seconds). */
  ringOutSeconds?: number;
  /** One akshara in seconds: held svaras are re-articulated on each akshara. */
  pulseSeconds?: number;
}

export interface LessonExportSegment {
  title: string;
  notation: string[];
  notes: LessonExportNote[];
  durationSeconds: number;
}

const EXPORT_SAMPLE_RATE = 44100;

function encodeNotationCard(segment: LessonExportSegment, courseTitle: string): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not create the notation video.');

  context.fillStyle = '#f6efdf';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#17675a';
  context.fillRect(0, 0, canvas.width, 12);
  context.fillStyle = '#17675a';
  context.font = '700 22px Arial, sans-serif';
  context.fillText(courseTitle, 72, 76, 1136);
  context.fillStyle = '#25213a';
  context.font = '700 38px Georgia, serif';
  context.fillText(segment.title, 72, 140, 1136);

  const fontSize = Math.min(30, Math.floor(480 / Math.max(1, segment.notation.length)));
  context.fillStyle = '#302b43';
  context.font = `${fontSize}px "Courier New", monospace`;
  segment.notation.forEach((line, index) => {
    context.fillText(line, 80, 220 + index * Math.min(48, 480 / Math.max(1, segment.notation.length)), 1120);
  });

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Could not render the notation video frame.'));
    }, 'image/png');
  });
}

async function createSegmentAudio(
  segment: LessonExportSegment,
  settings: AppSettings,
): Promise<Blob> {
  const context = new OfflineAudioContext(1, Math.ceil(segment.durationSeconds * EXPORT_SAMPLE_RATE), EXPORT_SAMPLE_RATE);
  for (const note of segment.notes) {
    synthNote(
      note.frequencyHz,
      note.durationSeconds * 0.9,
      settings.instrument,
      settings.volume,
      note.startSeconds,
      context,
      context.destination,
      note.ringOutSeconds ?? 0,
      note.pulseSeconds ?? 0,
    );
  }
  return audioBufferToWav(await context.startRendering());
}

function joinWavSegments(segments: Blob[], sampleRate: number): Blob {
  if (segments.length === 0) throw new Error('There is no audio to save.');
  const pcmSegments = segments.map(segment => segment.slice(44));
  const dataBytes = pcmSegments.reduce((sum, segment) => sum + segment.size, 0);
  if (dataBytes > 0xffffffff - 36) throw new Error('The WAV export is too large for the standard WAV format.');

  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, dataBytes, true);
  return new Blob([header, ...pcmSegments], { type: 'audio/wav' });
}

async function loadFfmpeg(onProgress: (message: string) => void) {
  const { FFmpeg } = await import('@ffmpeg/ffmpeg');
  const ffmpeg = new FFmpeg();
  onProgress('Loading the on-device media converter…');
  try {
    await ffmpeg.load({ coreURL, wasmURL, classWorkerURL });
  } catch (error) {
    ffmpeg.terminate();
    throw error;
  }
  return ffmpeg;
}

async function writeBlob(ffmpeg: Awaited<ReturnType<typeof loadFfmpeg>>, name: string, blob: Blob) {
  await ffmpeg.writeFile(name, new Uint8Array(await blob.arrayBuffer()));
}

async function readOutput(ffmpeg: Awaited<ReturnType<typeof loadFfmpeg>>, filename: string, mimeType: string): Promise<Blob> {
  const data = await ffmpeg.readFile(filename);
  if (typeof data === 'string') throw new Error('The media converter returned an invalid file.');
  return new Blob([new Uint8Array(data)], { type: mimeType });
}

async function exportCompressed(
  courseTitle: string,
  segments: LessonExportSegment[],
  settings: AppSettings,
  format: Exclude<LessonExportFormat, 'wav'>,
  onProgress: (message: string) => void,
): Promise<Blob> {
  const ffmpeg = await loadFfmpeg(onProgress);
  const segmentFiles: string[] = [];
  try {
    for (let index = 0; index < segments.length; index++) {
      const segment = segments[index];
      onProgress(`Rendering ${index + 1} of ${segments.length}: ${segment.title}`);
      const wav = await createSegmentAudio(segment, settings);
      const segmentName = `lesson-${String(index).padStart(4, '0')}.${format}`;
      await writeBlob(ffmpeg, 'lesson-audio.wav', wav);

      if (format === 'mp3') {
        const code = await ffmpeg.exec([
          '-i', 'lesson-audio.wav', '-vn', '-c:a', 'libmp3lame', '-q:a', '2', '-y', segmentName,
        ]);
        if (code !== 0) throw new Error('MP3 encoding failed. This FFmpeg build may not include an MP3 encoder.');
      } else {
        await writeBlob(ffmpeg, 'lesson-card.png', await encodeNotationCard(segment, courseTitle));
        const code = await ffmpeg.exec([
          '-loop', '1', '-framerate', '10', '-i', 'lesson-card.png', '-i', 'lesson-audio.wav',
          '-t', segment.durationSeconds.toFixed(3), '-c:v', 'mpeg4', '-q:v', '8', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-y', segmentName,
        ]);
        if (code !== 0) throw new Error('MP4 encoding failed. This FFmpeg build may not include the required audio/video encoders.');
        await ffmpeg.deleteFile('lesson-card.png');
      }

      await ffmpeg.deleteFile('lesson-audio.wav');
      segmentFiles.push(segmentName);
    }

    onProgress(`Combining ${segmentFiles.length} ${format.toUpperCase()} segments…`);
    const concatList = segmentFiles.map(name => `file '${name}'`).join('\n');
    await ffmpeg.writeFile('lesson-concat.txt', new TextEncoder().encode(concatList));
    const output = `lesson-all.${format}`;
    const code = await ffmpeg.exec([
      '-f', 'concat', '-safe', '0', '-i', 'lesson-concat.txt', '-c', 'copy', '-y', output,
    ]);
    if (code !== 0) throw new Error(`Could not combine the ${format.toUpperCase()} exercise files.`);
    return await readOutput(ffmpeg, output, format === 'mp3' ? 'audio/mpeg' : 'video/mp4');
  } finally {
    ffmpeg.terminate();
  }
}

function fileSlug(value: string): string {
  const slug = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!slug) throw new Error('The rāga name cannot be used to create a filename.');
  return slug;
}

export async function exportLessonSequence(
  courseTitle: string,
  segments: LessonExportSegment[],
  settings: AppSettings,
  format: LessonExportFormat,
  onProgress: (message: string) => void,
): Promise<void> {
  if (segments.length === 0) throw new Error('There are no playable exercises to save.');
  let blob: Blob;
  if (format === 'wav') {
    const audioSegments: Blob[] = [];
    for (let index = 0; index < segments.length; index++) {
      onProgress(`Rendering ${index + 1} of ${segments.length}: ${segments[index].title}`);
      audioSegments.push(await createSegmentAudio(segments[index], settings));
    }
    blob = joinWavSegments(audioSegments, EXPORT_SAMPLE_RATE);
  } else {
    blob = await exportCompressed(courseTitle, segments, settings, format, onProgress);
  }

  downloadBlob(blob, `${fileSlug(courseTitle)}.${format}`);
}
