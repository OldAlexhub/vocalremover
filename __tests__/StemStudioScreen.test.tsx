import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

import {
  normalizeStudioPreset,
  StemStudioScreen,
} from '../src/screens/StemStudioScreen';
import { colors } from '../src/theme';
import type { SeparationProject } from '../src/types';
import { openStudioProject } from '../src/native/Studio';

jest.mock('../src/native/Studio', () => ({
  exportStudioMix: jest.fn(),
  exportStudioZip: jest.fn(),
  onStudioError: jest.fn(() => ({ remove: jest.fn() })),
  onStudioExportProgress: jest.fn(() => ({ remove: jest.fn() })),
  onStudioPlayback: jest.fn(() => ({ remove: jest.fn() })),
  openStudioProject: jest.fn(),
  pauseStudioPlayback: jest.fn(),
  resumeStudioPlayback: jest.fn(),
  saveStudioPreset: jest.fn(),
  seekStudioPlayback: jest.fn(),
  startStudioPlayback: jest.fn(),
  stopStudioPlayback: jest.fn(),
  updateStudioMix: jest.fn(),
}));

const project: SeparationProject = {
  id: '00000000-0000-0000-0000-000000000000',
  name: 'Fixture',
  createdAt: 0,
  mode: '2-stem',
  stems: { vocals: 'vocals.wav', instrumental: 'instrumental.wav' },
  vocalsPath: 'vocals.wav',
  instrumentalPath: 'instrumental.wav',
  sampleRate: 44_100,
};

test('opens a native project and renders mixer controls', async () => {
  (openStudioProject as jest.Mock).mockResolvedValue({
    projectId: project.id,
    name: project.name,
    sampleRate: 44_100,
    durationMs: 10_000,
    stems: [
      {
        id: 'vocals',
        label: 'Vocals',
        path: 'vocals.wav',
        waveform: [0.1, 0.5],
      },
      {
        id: 'instrumental',
        label: 'Instrumental',
        path: 'instrumental.wav',
        waveform: [0.2, 0.4],
      },
    ],
    preset: {
      schemaVersion: 1,
      masterVolume: 1,
      speed: 1,
      loopEnabled: false,
      loopStartMs: 0,
      loopEndMs: 10_000,
      stems: {},
    },
  });

  let renderer: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <StemStudioScreen
        project={project}
        palette={colors.light}
        onBack={jest.fn()}
      />,
    );
    await Promise.resolve();
  });

  expect(JSON.stringify(renderer!.toJSON())).toContain('Save mix preset');
  expect(JSON.stringify(renderer!.toJSON())).toContain('Vocals');
});

test('sanitizes incomplete and invalid saved mixer values', () => {
  const normalized = normalizeStudioPreset({
    projectId: project.id,
    name: project.name,
    sampleRate: 44_100,
    durationMs: 10_000,
    stems: [
      {
        id: 'vocals',
        label: 'Vocals',
        path: 'vocals.wav',
        waveform: [],
      },
    ],
    preset: {
      schemaVersion: 1,
      masterVolume: Number.NaN,
      speed: Number.POSITIVE_INFINITY,
      loopEnabled: true,
      loopStartMs: 20_000,
      loopEndMs: -50,
      stems: { vocals: { volume: Number.NaN } },
    } as never,
  });

  expect(normalized.masterVolume).toBe(1);
  expect(normalized.speed).toBe(1);
  expect(normalized.loopEnabled).toBe(false);
  expect(normalized.loopStartMs).toBe(10_000);
  expect(normalized.loopEndMs).toBe(10_000);
  expect(normalized.stems.vocals).toEqual({
    volume: 1,
    pan: 0,
    mute: false,
    solo: false,
  });
});
