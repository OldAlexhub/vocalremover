import {createLyricsExport, validateLyricLines} from '../src/utils/lyrics';
import type {LyricsDocument} from '../src/types';

const document: LyricsDocument = {
  schemaVersion: 1,
  projectId: '00000000-0000-0000-0000-000000000000',
  title: 'Unicode Song',
  artist: 'Artist',
  album: 'Album',
  languageCode: 'ar',
  generatedAt: Date.UTC(2026, 0, 2),
  updatedAt: Date.UTC(2026, 0, 2),
  lines: [
    {id: '1', startMs: 1230, endMs: 4560, text: 'مرحبا', instrumental: false},
    {id: '2', startMs: 5000, endMs: 7000, text: '', instrumental: true},
  ],
};

test('creates valid Unicode LRC timestamps and metadata', () => {
  expect(createLyricsExport(document, 'lrc')).toContain('[01:??]'.replace('01:??', '00:01.23'));
  expect(createLyricsExport(document, 'lrc')).toContain('مرحبا');
  expect(createLyricsExport(document, 'lrc')).toContain('[la:ar]');
});

test('creates numbered SRT ranges', () => {
  const output = createLyricsExport(document, 'srt');
  expect(output).toContain('1\n00:00:01,230 --> 00:00:04,560');
  expect(output).toContain('2\n00:00:05,000 --> 00:00:07,000\n[Instrumental]');
});

test('rejects overlapping lyric ranges', () => {
  expect(() =>
    validateLyricLines([
      document.lines[0],
      {...document.lines[1], startMs: 4000},
    ]),
  ).toThrow('overlaps');
});
