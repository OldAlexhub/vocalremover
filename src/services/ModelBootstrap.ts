import { useEffect, useState } from 'react';

import {
  downloadEssentialModel,
  getModelStatus,
  onModelDownloadProgress,
} from '../native/Separation';
import {
  downloadLyricsModel,
  getLyricsModelStatus,
  HIGH_ACCURACY_LYRICS_MODEL_ID,
  onLyricsModelDownloadProgress,
} from '../native/Lyrics';
import type { ModelDownloadProgress, ModelStatus } from '../types';

export type AutomaticModelPack = 'separation' | 'lyrics' | null;

export type ModelBootstrapState = {
  separationStatus: ModelStatus | null;
  lyricsStatus: ModelStatus | null;
  separationProgress: ModelDownloadProgress | null;
  lyricsProgress: ModelDownloadProgress | null;
  activePack: AutomaticModelPack;
  checking: boolean;
  error: string | null;
};

const listeners = new Set<(state: ModelBootstrapState) => void>();
let state: ModelBootstrapState = {
  separationStatus: null,
  lyricsStatus: null,
  separationProgress: null,
  lyricsProgress: null,
  activePack: null,
  checking: false,
  error: null,
};
let automaticAttempted = false;
let running: Promise<void> | null = null;

function publish(update: Partial<ModelBootstrapState>) {
  state = { ...state, ...update };
  listeners.forEach(listener => listener(state));
}

function message(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Automatic model installation could not be completed.';
}

export function getModelBootstrapState(): ModelBootstrapState {
  return state;
}

export function useModelBootstrapState(): ModelBootstrapState {
  const [snapshot, setSnapshot] = useState(state);
  useEffect(() => {
    listeners.add(setSnapshot);
    setSnapshot(state);
    return () => {
      listeners.delete(setSnapshot);
    };
  }, []);
  return snapshot;
}

export async function refreshModelBootstrapState(): Promise<ModelBootstrapState> {
  publish({ checking: true });
  try {
    const [separationStatus, lyricsStatus] = await Promise.all([
      getModelStatus(),
      getLyricsModelStatus(),
    ]);
    publish({ separationStatus, lyricsStatus, checking: false });
  } catch (error) {
    publish({ checking: false, error: message(error) });
    throw error;
  }
  return state;
}

/**
 * Installs the two launch-critical model packs once per app process. Native
 * installers retain partial archives, validate storage and SHA-256, and commit
 * extracted files atomically, so a later launch safely resumes interruption.
 */
export function startAutomaticModelInstall(): Promise<void> {
  if (running) return running;
  if (automaticAttempted) return Promise.resolve();
  automaticAttempted = true;

  running = (async () => {
    const separationSubscription = onModelDownloadProgress(progress => {
      publish({ separationProgress: progress, activePack: 'separation' });
    });
    const lyricsSubscription = onLyricsModelDownloadProgress(progress => {
      publish({ lyricsProgress: progress, activePack: 'lyrics' });
    });
    try {
      await refreshModelBootstrapState();
      if (!state.separationStatus?.valid) {
        publish({ activePack: 'separation', error: null });
        try {
          const separationStatus = await downloadEssentialModel();
          publish({ separationStatus, separationProgress: null });
        } catch (error) {
          publish({ error: `Essential model: ${message(error)}` });
        }
      }

      if (
        !state.lyricsStatus?.valid ||
        state.lyricsStatus.id !== HIGH_ACCURACY_LYRICS_MODEL_ID
      ) {
        publish({ activePack: 'lyrics' });
        try {
          const lyricsStatus = await downloadLyricsModel();
          publish({ lyricsStatus, lyricsProgress: null });
        } catch (error) {
          publish({ error: `Lyrics model: ${message(error)}` });
        }
      }
      await refreshModelBootstrapState().catch(() => state);
    } finally {
      separationSubscription.remove();
      lyricsSubscription.remove();
      publish({ activePack: null, checking: false });
      running = null;
    }
  })();

  return running;
}
