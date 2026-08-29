export type TabName = 'home' | 'projects' | 'models' | 'settings';

export type ImportedMedia = {
  uri: string;
  name: string;
  mimeType: string | null;
};

export type MediaMetadata = {
  uri: string;
  name: string;
  mimeType: string | null;
  durationMs: number;
  sizeBytes: number;
  sampleRate: number;
  channels: number;
  bitrate: number;
  hasAudio: boolean;
  hasVideo: boolean;
};

export type SeparationMode = '2-stem' | '4-stem' | '6-stem';

export type AudioExportFormat = 'wav' | 'm4a';

export type ModelStatus = {
  id: string;
  name: string;
  installed: boolean;
  valid: boolean;
  downloadBytes: number;
  installedBytes: number;
  partialBytes: number;
  archiveSha256: string;
  runtimeVersion: string;
  error: string | null;
  capable?: boolean;
  capabilityMessage?: string;
};

export type ModelDownloadProgress = {
  downloadedBytes: number;
  totalBytes: number;
  progress: number;
  phase: string;
};

export type SeparationProgress = {
  stage: 'verify' | 'decode' | 'separate' | 'complete';
  progress: number;
  message: string;
};

export type RecoverableSeparationJob = {
  sourceUri: string;
  displayName: string;
  mode: SeparationMode;
  status: 'interrupted' | 'failed';
  stage: string;
  progress: number;
  message: string;
  startedAt: number;
  updatedAt: number;
  error: string | null;
};

export type SeparationProject = {
  id: string;
  name: string;
  createdAt: number;
  mode: SeparationMode;
  stems: Record<string, string>;
  vocalsPath: string;
  instrumentalPath: string | null;
  sampleRate: number;
};

export type LyricLine = {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  instrumental: boolean;
};

export type LyricsDocument = {
  schemaVersion: 1;
  projectId: string;
  title: string;
  artist: string;
  album: string;
  languageCode: string;
  generatedAt: number;
  updatedAt: number;
  lines: LyricLine[];
};

export type LyricsProgress = {
  progress: number;
  phase: string;
};

export type Palette = {
  background: string;
  surface: string;
  surfaceRaised: string;
  text: string;
  muted: string;
  border: string;
  primary: string;
  primarySoft: string;
  success: string;
  warning: string;
  danger: string;
};
