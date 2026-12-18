import type { LyricLine, LyricsDocument } from '../types';

export function stabilizeGeneratedLyricLines(lines: LyricLine[]): LyricLine[] {
  const ordered = lines
    .filter(
      line => Number.isFinite(line.startMs) && Number.isFinite(line.endMs),
    )
    .map(line => ({
      ...line,
      startMs: Math.max(0, Math.round(line.startMs)),
      endMs: Math.max(0, Math.round(line.endMs)),
      text: line.text.trim(),
    }))
    .filter(
      line => line.endMs > line.startMs && (line.instrumental || line.text),
    )
    .sort((left, right) => left.startMs - right.startMs);

  const deduplicated: LyricLine[] = [];
  for (const line of ordered) {
    const previous = deduplicated.at(-1);
    const overlap = previous
      ? Math.min(previous.endMs, line.endMs) -
        Math.max(previous.startMs, line.startMs)
      : 0;
    const shorterDuration = previous
      ? Math.min(
          previous.endMs - previous.startMs,
          line.endMs - line.startMs,
        )
      : 0;
    const duplicateOverlap = Math.min(
      600,
      Math.max(160, Math.floor(shorterDuration / 3)),
    );
    if (
      previous &&
      overlap >= duplicateOverlap &&
      lyricMatchKey(line.text) === lyricMatchKey(previous.text)
    ) {
      previous.startMs = Math.min(previous.startMs, line.startMs);
      previous.endMs = Math.max(previous.endMs, line.endMs);
      continue;
    }
    deduplicated.push({ ...line });
  }

  return deduplicated.flatMap((line, index) => {
    const previous = deduplicated[index - 1];
    if (!previous || line.startMs >= previous.endMs) return [line];
    const boundary = Math.round((previous.endMs + line.startMs) / 2);
    previous.endMs = Math.max(previous.startMs + 1, boundary);
    line.startMs = Math.min(line.endMs - 1, boundary);
    return line.endMs > line.startMs ? [line] : [];
  });
}

export function validateLyricLines(lines: LyricLine[]): void {
  let previousEnd = 0;
  lines.forEach((line, index) => {
    if (!Number.isInteger(line.startMs) || !Number.isInteger(line.endMs)) {
      throw new Error(
        `Line ${index + 1} timestamps must use whole milliseconds.`,
      );
    }
    if (line.startMs < 0 || line.endMs <= line.startMs) {
      throw new Error(`Line ${index + 1} has an invalid timestamp range.`);
    }
    if (index > 0 && line.startMs < previousEnd) {
      throw new Error(`Line ${index + 1} overlaps the previous line.`);
    }
    if (!line.instrumental && !line.text.trim()) {
      throw new Error(`Line ${index + 1} is empty.`);
    }
    previousEnd = line.endMs;
  });
}

export function createLyricsExport(
  document: LyricsDocument,
  format: 'txt' | 'lrc' | 'srt',
): string {
  validateLyricLines(document.lines);
  if (format === 'lrc') return createLrc(document);
  if (format === 'srt') return createSrt(document);
  return createTxt(document);
}

function displayText(line: LyricLine): string {
  return line.instrumental && !line.text.trim()
    ? '[Instrumental]'
    : line.text.trim();
}

function createTxt(document: LyricsDocument): string {
  const header = [
    document.title,
    document.artist ? `Artist: ${document.artist}` : '',
    `Language: ${document.languageCode}`,
    `Generated: ${new Date(document.generatedAt).toISOString()}`,
  ].filter(Boolean);
  return `${header.join('\n')}\n\n${document.lines
    .map(displayText)
    .join('\n')}\n`;
}

function createLrc(document: LyricsDocument): string {
  const metadata = [
    `[ti:${escapeLrc(document.title)}]`,
    document.artist ? `[ar:${escapeLrc(document.artist)}]` : '',
    document.album ? `[al:${escapeLrc(document.album)}]` : '',
    `[la:${escapeLrc(document.languageCode)}]`,
    '[by:Vocal Remover - Old Alex Hub]',
  ].filter(Boolean);
  const lines = document.lines.map(
    line => `[${formatLrcTime(line.startMs)}]${displayText(line)}`,
  );
  return `${[...metadata, ...lines].join('\n')}\n`;
}

function createSrt(document: LyricsDocument): string {
  return `${document.lines
    .map(
      (line, index) =>
        `${index + 1}\n${formatSrtTime(line.startMs)} --> ${formatSrtTime(
          line.endMs,
        )}\n${displayText(line)}`,
    )
    .join('\n\n')}\n`;
}

function formatLrcTime(milliseconds: number): string {
  const totalHundredths = Math.floor(milliseconds / 10);
  const minutes = Math.floor(totalHundredths / 6000);
  const seconds = Math.floor((totalHundredths % 6000) / 100);
  const hundredths = totalHundredths % 100;
  return `${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(hundredths, 2)}`;
}

function formatSrtTime(milliseconds: number): string {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const seconds = Math.floor((milliseconds % 60_000) / 1000);
  const millis = milliseconds % 1000;
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(
    millis,
    3,
  )}`;
}

function pad(value: number, length: number): string {
  return Math.floor(value).toString().padStart(length, '0');
}

function escapeLrc(value: string): string {
  return value.replaceAll(']', ')').replaceAll('\n', ' ').trim();
}

function lyricMatchKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{Z}\s]+/gu, '');
}
