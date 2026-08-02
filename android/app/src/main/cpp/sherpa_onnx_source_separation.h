// Source-separation declarations from sherpa-onnx v1.13.4.
// Copyright (c) 2025 Xiaomi Corporation. Apache License 2.0.

#ifndef VOCALREMOVER_SHERPA_ONNX_SOURCE_SEPARATION_H_
#define VOCALREMOVER_SHERPA_ONNX_SOURCE_SEPARATION_H_

#include <cstdint>

extern "C" {

typedef struct SherpaOnnxOfflineSourceSeparationSpleeterModelConfig {
  const char *vocals;
  const char *accompaniment;
} SherpaOnnxOfflineSourceSeparationSpleeterModelConfig;

typedef struct SherpaOnnxOfflineSourceSeparationUvrModelConfig {
  const char *model;
} SherpaOnnxOfflineSourceSeparationUvrModelConfig;

typedef struct SherpaOnnxOfflineSourceSeparationModelConfig {
  SherpaOnnxOfflineSourceSeparationSpleeterModelConfig spleeter;
  SherpaOnnxOfflineSourceSeparationUvrModelConfig uvr;
  int32_t num_threads;
  int32_t debug;
  const char *provider;
} SherpaOnnxOfflineSourceSeparationModelConfig;

typedef struct SherpaOnnxOfflineSourceSeparationConfig {
  SherpaOnnxOfflineSourceSeparationModelConfig model;
} SherpaOnnxOfflineSourceSeparationConfig;

typedef struct SherpaOnnxOfflineSourceSeparation
    SherpaOnnxOfflineSourceSeparation;

typedef struct SherpaOnnxSourceSeparationStem {
  float **samples;
  int32_t num_channels;
  int32_t n;
} SherpaOnnxSourceSeparationStem;

typedef struct SherpaOnnxSourceSeparationOutput {
  const SherpaOnnxSourceSeparationStem *stems;
  int32_t num_stems;
  int32_t sample_rate;
} SherpaOnnxSourceSeparationOutput;

const SherpaOnnxOfflineSourceSeparation *
SherpaOnnxCreateOfflineSourceSeparation(
    const SherpaOnnxOfflineSourceSeparationConfig *config);

void SherpaOnnxDestroyOfflineSourceSeparation(
    const SherpaOnnxOfflineSourceSeparation *ss);

const SherpaOnnxSourceSeparationOutput *
SherpaOnnxOfflineSourceSeparationProcess(
    const SherpaOnnxOfflineSourceSeparation *ss, const float *const *samples,
    int32_t num_channels, int32_t num_samples, int32_t sample_rate);

void SherpaOnnxDestroySourceSeparationOutput(
    const SherpaOnnxSourceSeparationOutput *output);

}  // extern "C"

#endif  // VOCALREMOVER_SHERPA_ONNX_SOURCE_SEPARATION_H_
