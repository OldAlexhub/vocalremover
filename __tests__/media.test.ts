import type {MediaMetadata} from '../src/types';
import {
  estimateWorkingStorage,
  formatBytes,
  formatDuration,
  validateMedia,
} from '../src/utils/media';

const validMetadata: MediaMetadata = {
  uri: 'content://fixture/song.mp3',
  name: 'song.mp3',
  mimeType: 'audio/mpeg',
  durationMs: 185_400,
  sizeBytes: 7_500_000,
  sampleRate: 44_100,
  channels: 2,
  bitrate: 320_000,
  hasAudio: true,
  hasVideo: false,
};

describe('media formatting', () => {
  test('formats normal and long durations', () => {
    expect(formatDuration(185_400)).toBe('3:05');
    expect(formatDuration(3_665_000)).toBe('1:01:05');
    expect(formatDuration(Number.NaN)).toBe('0:00');
  });

  test('formats byte counts without fake precision', () => {
    expect(formatBytes(0)).toBe('Unknown');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(150 * 1024 * 1024)).toBe('150 MB');
  });
});

describe('media validation', () => {
  test('accepts readable supported audio', () => {
    expect(validateMedia(validMetadata)).toBeNull();
  });

  test('rejects missing audio and invalid duration', () => {
    expect(validateMedia({...validMetadata, hasAudio: false})).toMatch(
      /audio track/,
    );
    expect(validateMedia({...validMetadata, durationMs: 0})).toMatch(
      /duration/,
    );
  });

  test('rejects a known unsupported container', () => {
    expect(
      validateMedia({...validMetadata, mimeType: 'application/pdf'}),
    ).toMatch(/cannot validate/);
  });
});

describe('working-storage estimate', () => {
  test('increases with stem count and duration', () => {
    const twoStem = estimateWorkingStorage(validMetadata, '2-stem');
    const fourStem = estimateWorkingStorage(validMetadata, '4-stem');
    const sixStem = estimateWorkingStorage(validMetadata, '6-stem');

    expect(twoStem).toBeGreaterThan(0);
    expect(fourStem).toBeGreaterThan(twoStem);
    expect(sixStem).toBeGreaterThan(fourStem);
    expect(
      estimateWorkingStorage({...validMetadata, durationMs: 370_800}, '2-stem'),
    ).toBe(twoStem * 2);
  });
});
