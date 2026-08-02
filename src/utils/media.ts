import type {MediaMetadata, SeparationMode} from '../types';

const SUPPORTED_AUDIO = new Set([
  'audio/aac',
  'audio/flac',
  'audio/m4a',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/opus',
  'audio/wav',
  'audio/x-wav',
]);

const SUPPORTED_VIDEO = new Set([
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
]);

export function formatDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return '0:00';
  }
  const totalSeconds = Math.floor(durationMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(
      seconds,
    ).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return 'Unknown';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index === 0 || value >= 100 ? 0 : 1)} ${units[index]}`;
}

export function validateMedia(metadata: MediaMetadata): string | null {
  if (!metadata.hasAudio) {
    return 'The selected file does not contain a readable audio track.';
  }
  if (!Number.isFinite(metadata.durationMs) || metadata.durationMs <= 0) {
    return 'The selected file has an invalid or unreadable duration.';
  }
  const mime = metadata.mimeType?.toLowerCase() ?? '';
  if (mime && !SUPPORTED_AUDIO.has(mime) && !SUPPORTED_VIDEO.has(mime)) {
    return `This build cannot validate the ${mime} format.`;
  }
  return null;
}

export function estimateWorkingStorage(
  metadata: Pick<MediaMetadata, 'durationMs'>,
  mode: SeparationMode,
): number {
  const stemCount = mode === '2-stem' ? 2 : mode === '4-stem' ? 4 : 6;
  const seconds = Math.max(0, metadata.durationMs / 1000);
  const stereoFloatPcmPerSecond = 44_100 * 2 * 4;
  const decodedAndOutput = seconds * stereoFloatPcmPerSecond * (stemCount + 1);
  return Math.ceil(decodedAndOutput * 1.25);
}
