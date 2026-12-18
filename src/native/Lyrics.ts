import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

import type {
  LyricsDocument,
  LyricsProgress,
  ModelDownloadProgress,
  ModelStatus,
} from '../types';
import { stabilizeGeneratedLyricLines } from '../utils/lyrics';

type Subscription = { remove(): void };
type SavedLyrics = { uri: string; name: string };

export const HIGH_ACCURACY_LYRICS_MODEL_ID = 'whisper-small-multilingual-int8';

export type LyricsPlaybackEvent = {
  positionMs: number;
  durationMs: number;
  playing: boolean;
  paused: boolean;
};

type LyricsNativeModule = {
  getLyricsModelStatus(): Promise<ModelStatus>;
  downloadLyricsModel(): Promise<ModelStatus>;
  cancelLyricsModelDownload(): void;
  deleteLyricsModel(): Promise<ModelStatus>;
  transcribeLyrics(projectId: string, languageCode: string): Promise<string>;
  cancelLyricsTranscription(): void;
  getLyrics(projectId: string): Promise<string | null>;
  saveLyrics(projectId: string, documentJson: string): Promise<string>;
  exportLyrics(
    projectId: string,
    format: LyricsExportFormat,
    content: string,
  ): Promise<SavedLyrics | null>;
  playLyricsLine(
    projectId: string,
    startMs: number,
    endMs: number,
    speed: number,
    loop: boolean,
  ): Promise<void>;
  playLyricsTimeline(
    projectId: string,
    startMs: number,
    speed: number,
  ): Promise<void>;
  pauseLyricsPlayback(): void;
  resumeLyricsPlayback(): void;
  seekLyricsPlayback(positionMs: number): void;
  stopLyricsPlayback(): void;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
};

export type LyricsExportFormat = 'txt' | 'lrc' | 'srt';

function getModule(): LyricsNativeModule {
  const module = NativeModules.LyricsModule as LyricsNativeModule | undefined;
  if (!module) {
    throw new Error(
      Platform.OS === 'android'
        ? 'The Android lyrics module is not registered. Rebuild the native app.'
        : 'On-device lyrics are available only in the Android build.',
    );
  }
  return module;
}

function parseDocument(value: string): LyricsDocument {
  return JSON.parse(value) as LyricsDocument;
}

export const getLyricsModelStatus = () => getModule().getLyricsModelStatus();
export const downloadLyricsModel = () => getModule().downloadLyricsModel();
export const cancelLyricsModelDownload = () =>
  getModule().cancelLyricsModelDownload();
export const deleteLyricsModel = () => getModule().deleteLyricsModel();

export async function transcribeLyrics(
  projectId: string,
  languageCode = '',
): Promise<LyricsDocument> {
  const document = parseDocument(
    await getModule().transcribeLyrics(projectId, languageCode),
  );
  return { ...document, lines: stabilizeGeneratedLyricLines(document.lines) };
}

export const cancelLyricsTranscription = () =>
  getModule().cancelLyricsTranscription();

export async function getLyrics(
  projectId: string,
): Promise<LyricsDocument | null> {
  const value = await getModule().getLyrics(projectId);
  return value ? parseDocument(value) : null;
}

export async function saveLyrics(
  projectId: string,
  document: LyricsDocument,
): Promise<LyricsDocument> {
  return parseDocument(
    await getModule().saveLyrics(projectId, JSON.stringify(document)),
  );
}

export const exportLyrics = (
  projectId: string,
  format: LyricsExportFormat,
  content: string,
) => getModule().exportLyrics(projectId, format, content);

export const playLyricsLine = (
  projectId: string,
  startMs: number,
  endMs: number,
  speed: number,
  loop: boolean,
) => getModule().playLyricsLine(projectId, startMs, endMs, speed, loop);

export const playLyricsTimeline = (
  projectId: string,
  startMs: number,
  speed: number,
) => getModule().playLyricsTimeline(projectId, startMs, speed);

export const pauseLyricsPlayback = () => getModule().pauseLyricsPlayback();
export const resumeLyricsPlayback = () => getModule().resumeLyricsPlayback();
export const seekLyricsPlayback = (positionMs: number) =>
  getModule().seekLyricsPlayback(positionMs);

export const stopLyricsPlayback = () => getModule().stopLyricsPlayback();

export function onLyricsModelDownloadProgress(
  listener: (event: ModelDownloadProgress) => void,
): Subscription {
  return new NativeEventEmitter(getModule()).addListener(
    'lyricsModelDownloadProgress',
    listener,
  );
}

export function onLyricsTranscriptionProgress(
  listener: (event: LyricsProgress) => void,
): Subscription {
  return new NativeEventEmitter(getModule()).addListener(
    'lyricsTranscriptionProgress',
    listener,
  );
}

export function onLyricsPlayback(
  listener: (event: LyricsPlaybackEvent) => void,
): Subscription {
  return new NativeEventEmitter(getModule()).addListener(
    'lyricsPlayback',
    listener,
  );
}
