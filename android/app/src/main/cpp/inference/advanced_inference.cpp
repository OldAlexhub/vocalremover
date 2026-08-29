#include <jni.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <limits>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

#include "onnxruntime_c_api.h"

namespace {

constexpr int32_t kModelRate = 44100;
constexpr int32_t kChunkFrames = 343980;
constexpr int32_t kOverlapFrames = kChunkFrames / 4;
constexpr int32_t kStrideFrames = kChunkFrames - kOverlapFrames;

uint16_t ReadU16(std::istream &stream) {
  std::array<unsigned char, 2> bytes{};
  stream.read(reinterpret_cast<char *>(bytes.data()), bytes.size());
  if (!stream) throw std::runtime_error("The decoded WAV header is truncated.");
  return static_cast<uint16_t>(bytes[0] | (bytes[1] << 8));
}

uint32_t ReadU32(std::istream &stream) {
  std::array<unsigned char, 4> bytes{};
  stream.read(reinterpret_cast<char *>(bytes.data()), bytes.size());
  if (!stream) throw std::runtime_error("The decoded WAV header is truncated.");
  return static_cast<uint32_t>(bytes[0] | (bytes[1] << 8) |
                               (bytes[2] << 16) | (bytes[3] << 24));
}

class WavReader {
 public:
  explicit WavReader(const char *path) : stream_(path, std::ios::binary) {
    if (!stream_) throw std::runtime_error("The decoded audio file could not be opened.");
    char riff[4]{};
    char wave[4]{};
    stream_.read(riff, 4);
    (void)ReadU32(stream_);
    stream_.read(wave, 4);
    if (std::memcmp(riff, "RIFF", 4) != 0 || std::memcmp(wave, "WAVE", 4) != 0) {
      throw std::runtime_error("The decoder did not produce a valid RIFF/WAVE file.");
    }

    bool found_format = false;
    bool found_data = false;
    while (stream_ && !(found_format && found_data)) {
      char id[4]{};
      stream_.read(id, 4);
      if (!stream_) break;
      const uint32_t size = ReadU32(stream_);
      const auto next = stream_.tellg() + static_cast<std::streamoff>(size + (size & 1));
      if (std::memcmp(id, "fmt ", 4) == 0) {
        format_ = ReadU16(stream_);
        channels_ = ReadU16(stream_);
        sample_rate_ = ReadU32(stream_);
        (void)ReadU32(stream_);
        block_align_ = ReadU16(stream_);
        bits_per_sample_ = ReadU16(stream_);
        found_format = true;
      } else if (std::memcmp(id, "data", 4) == 0) {
        data_offset_ = stream_.tellg();
        data_size_ = size;
        found_data = true;
      }
      stream_.seekg(next);
    }
    if (!found_format || !found_data || format_ != 1 || bits_per_sample_ != 16 ||
        channels_ == 0 || channels_ > 2 || sample_rate_ == 0 || block_align_ == 0) {
      throw std::runtime_error("The decoded WAV must be mono/stereo 16-bit PCM.");
    }
    frames_ = data_size_ / block_align_;
    if (frames_ == 0) throw std::runtime_error("The decoded audio is empty.");
  }

  uint32_t sample_rate() const { return sample_rate_; }
  uint16_t channels() const { return channels_; }
  uint64_t frames() const { return frames_; }

  std::vector<std::vector<float>> Read(uint64_t start, int32_t count) {
    if (count <= 0 || start + static_cast<uint64_t>(count) > frames_) {
      throw std::runtime_error("An invalid decoded-audio segment was requested.");
    }
    const size_t values = static_cast<size_t>(count) * channels_;
    std::vector<int16_t> pcm(values);
    stream_.clear();
    stream_.seekg(data_offset_ + static_cast<std::streamoff>(start * block_align_));
    stream_.read(reinterpret_cast<char *>(pcm.data()),
                 static_cast<std::streamsize>(values * sizeof(int16_t)));
    if (stream_.gcount() != static_cast<std::streamsize>(values * sizeof(int16_t))) {
      throw std::runtime_error("The decoded WAV ended unexpectedly.");
    }
    std::vector<std::vector<float>> result(channels_, std::vector<float>(count));
    for (int32_t frame = 0; frame < count; ++frame) {
      for (uint16_t channel = 0; channel < channels_; ++channel) {
        result[channel][frame] =
            static_cast<float>(pcm[static_cast<size_t>(frame) * channels_ + channel]) /
            32768.0F;
      }
    }
    return result;
  }

 private:
  std::ifstream stream_;
  std::streamoff data_offset_ = 0;
  uint64_t data_size_ = 0;
  uint64_t frames_ = 0;
  uint32_t sample_rate_ = 0;
  uint16_t format_ = 0;
  uint16_t channels_ = 0;
  uint16_t block_align_ = 0;
  uint16_t bits_per_sample_ = 0;
};

void WriteU16(FILE *file, uint16_t value) {
  const unsigned char bytes[2] = {static_cast<unsigned char>(value),
                                  static_cast<unsigned char>(value >> 8)};
  if (std::fwrite(bytes, 1, sizeof(bytes), file) != sizeof(bytes)) {
    throw std::runtime_error("An output WAV could not be written.");
  }
}

void WriteU32(FILE *file, uint32_t value) {
  const unsigned char bytes[4] = {
      static_cast<unsigned char>(value), static_cast<unsigned char>(value >> 8),
      static_cast<unsigned char>(value >> 16), static_cast<unsigned char>(value >> 24)};
  if (std::fwrite(bytes, 1, sizeof(bytes), file) != sizeof(bytes)) {
    throw std::runtime_error("An output WAV could not be written.");
  }
}

class WavWriter {
 public:
  explicit WavWriter(const std::string &path) : file_(std::fopen(path.c_str(), "wb")) {
    if (file_ == nullptr) throw std::runtime_error("An output WAV could not be created.");
    std::fwrite("RIFF", 1, 4, file_);
    WriteU32(file_, 0);
    std::fwrite("WAVEfmt ", 1, 8, file_);
    WriteU32(file_, 16);
    WriteU16(file_, 1);
    WriteU16(file_, 2);
    WriteU32(file_, kModelRate);
    WriteU32(file_, kModelRate * 4);
    WriteU16(file_, 4);
    WriteU16(file_, 16);
    std::fwrite("data", 1, 4, file_);
    WriteU32(file_, 0);
  }

  ~WavWriter() {
    if (file_ != nullptr) std::fclose(file_);
  }

  void Append(const float *left, const float *right, int32_t count) {
    if (count <= 0) return;
    std::vector<int16_t> pcm(static_cast<size_t>(count) * 2);
    for (int32_t frame = 0; frame < count; ++frame) {
      pcm[static_cast<size_t>(frame) * 2] = static_cast<int16_t>(
          std::lrint(std::clamp(left[frame], -1.0F, 1.0F) * 32767.0F));
      pcm[static_cast<size_t>(frame) * 2 + 1] = static_cast<int16_t>(
          std::lrint(std::clamp(right[frame], -1.0F, 1.0F) * 32767.0F));
    }
    if (std::fwrite(pcm.data(), sizeof(int16_t), pcm.size(), file_) != pcm.size()) {
      throw std::runtime_error("An output WAV could not be written.");
    }
    frames_ += static_cast<uint64_t>(count);
  }

  void Finish() {
    if (file_ == nullptr) return;
    const uint64_t data_bytes_64 = frames_ * 4;
    if (data_bytes_64 > std::numeric_limits<uint32_t>::max() - 36ULL) {
      throw std::runtime_error("The output exceeds the 4 GB RIFF/WAV limit.");
    }
    const auto data_bytes = static_cast<uint32_t>(data_bytes_64);
    std::fseek(file_, 4, SEEK_SET);
    WriteU32(file_, data_bytes + 36);
    std::fseek(file_, 40, SEEK_SET);
    WriteU32(file_, data_bytes);
    if (std::fflush(file_) != 0) {
      throw std::runtime_error("An output WAV could not be finalized.");
    }
    std::fclose(file_);
    file_ = nullptr;
  }

 private:
  FILE *file_ = nullptr;
  uint64_t frames_ = 0;
};

struct PendingAudio {
  std::vector<float> left;
  std::vector<float> right;
};

struct OrtResources {
  const OrtApi *api = nullptr;
  OrtEnv *environment = nullptr;
  OrtSessionOptions *options = nullptr;
  OrtSession *session = nullptr;
  OrtMemoryInfo *memory = nullptr;

  ~OrtResources() {
    if (api == nullptr) return;
    api->ReleaseMemoryInfo(memory);
    api->ReleaseSession(session);
    api->ReleaseSessionOptions(options);
    api->ReleaseEnv(environment);
  }
};

void CheckOrt(const OrtApi *api, OrtStatus *status) {
  if (status == nullptr) return;
  const std::string message = api->GetErrorMessage(status);
  api->ReleaseStatus(status);
  throw std::runtime_error("ONNX Runtime: " + message);
}

std::string JavaUtf8(JNIEnv *env, jstring value) {
  if (value == nullptr) throw std::runtime_error("A required path is missing.");
  const char *characters = env->GetStringUTFChars(value, nullptr);
  if (characters == nullptr) throw std::runtime_error("A path could not be read.");
  const std::string result(characters);
  env->ReleaseStringUTFChars(value, characters);
  return result;
}

std::vector<std::string> JavaPaths(JNIEnv *env, jobjectArray values) {
  if (values == nullptr) throw std::runtime_error("Output paths are missing.");
  const jsize count = env->GetArrayLength(values);
  std::vector<std::string> result;
  result.reserve(static_cast<size_t>(count));
  for (jsize index = 0; index < count; ++index) {
    auto value = static_cast<jstring>(env->GetObjectArrayElement(values, index));
    try {
      result.push_back(JavaUtf8(env, value));
    } catch (...) {
      env->DeleteLocalRef(value);
      throw;
    }
    env->DeleteLocalRef(value);
  }
  return result;
}

std::vector<float> ReadModelInput(WavReader &reader, uint64_t output_start,
                                  int32_t valid_frames) {
  std::vector<float> input(static_cast<size_t>(kChunkFrames) * 2, 0.0F);
  if (valid_frames <= 0) return input;
  const double ratio = static_cast<double>(reader.sample_rate()) / kModelRate;
  uint64_t source_start = static_cast<uint64_t>(std::floor(output_start * ratio));
  source_start = std::min(source_start, reader.frames() - 1);
  const double final_position = (output_start + static_cast<uint64_t>(valid_frames - 1)) * ratio;
  uint64_t source_end = static_cast<uint64_t>(std::floor(final_position)) + 2;
  source_end = std::min(source_end, reader.frames());
  if (source_end <= source_start) source_end = std::min(reader.frames(), source_start + 1);
  const int32_t source_count = static_cast<int32_t>(source_end - source_start);
  const auto source = reader.Read(source_start, source_count);

  for (int32_t frame = 0; frame < valid_frames; ++frame) {
    const double position = (output_start + static_cast<uint64_t>(frame)) * ratio;
    const uint64_t absolute_left =
        std::min(static_cast<uint64_t>(std::floor(position)), reader.frames() - 1);
    const uint64_t absolute_right = std::min(absolute_left + 1, reader.frames() - 1);
    const int32_t left_index = static_cast<int32_t>(absolute_left - source_start);
    const int32_t right_index = static_cast<int32_t>(absolute_right - source_start);
    const float fraction = static_cast<float>(position - std::floor(position));
    for (int32_t channel = 0; channel < 2; ++channel) {
      const int32_t source_channel = std::min<int32_t>(channel, reader.channels() - 1);
      const float left = source[source_channel][left_index];
      const float right = source[source_channel][right_index];
      input[static_cast<size_t>(channel) * kChunkFrames + frame] =
          left + (right - left) * fraction;
    }
  }
  return input;
}

bool IsCancelled(JNIEnv *env, jobject listener, jmethodID method) {
  return env->CallBooleanMethod(listener, method) == JNI_TRUE;
}

void ReportProgress(JNIEnv *env, jobject listener, jmethodID method, double progress) {
  env->CallVoidMethod(listener, method, progress);
  if (env->ExceptionCheck()) throw std::runtime_error("Progress callback failed.");
}

void ThrowJava(JNIEnv *env, const char *message) {
  if (env->ExceptionCheck()) return;
  jclass error = env->FindClass("java/lang/IllegalStateException");
  if (error != nullptr) env->ThrowNew(error, message);
}

int32_t ModelStemForOutput(int32_t mode, int32_t output_index) {
  // Model order: drums, bass, other, vocals, guitar, piano.
  constexpr std::array<int32_t, 6> six_stem_order{3, 0, 1, 4, 5, 2};
  constexpr std::array<int32_t, 4> four_stem_order{3, 0, 1, -1};
  return mode == 6 ? six_stem_order[output_index] : four_stem_order[output_index];
}

}  // namespace

extern "C" JNIEXPORT void JNICALL
Java_com_oldalexhub_vocalremover_separation_AdvancedSeparationEngine_nativeSeparateAdvancedWav(
    JNIEnv *env, jobject, jstring input_path, jstring model_path,
    jobjectArray output_paths, jint requested_mode, jint requested_threads,
    jobject listener) {
  try {
    const int32_t mode = static_cast<int32_t>(requested_mode);
    if (mode != 4 && mode != 6) throw std::runtime_error("Advanced mode must request four or six stems.");
    const auto input = JavaUtf8(env, input_path);
    const auto model = JavaUtf8(env, model_path);
    const auto paths = JavaPaths(env, output_paths);
    if (paths.size() != static_cast<size_t>(mode)) {
      throw std::runtime_error("The advanced output path count is invalid.");
    }
    if (listener == nullptr) throw std::runtime_error("The processing callback is missing.");
    jclass listener_class = env->GetObjectClass(listener);
    jmethodID progress_method = env->GetMethodID(listener_class, "onNativeProgress", "(D)V");
    jmethodID cancelled_method = env->GetMethodID(listener_class, "isCancelled", "()Z");
    if (progress_method == nullptr || cancelled_method == nullptr) {
      throw std::runtime_error("The processing callback is invalid.");
    }

    WavReader reader(input.c_str());
    const uint64_t total_frames = static_cast<uint64_t>(std::llround(
        static_cast<long double>(reader.frames()) * kModelRate / reader.sample_rate()));
    if (total_frames == 0 || total_frames > (std::numeric_limits<uint32_t>::max() - 36ULL) / 4) {
      throw std::runtime_error("The resampled audio duration cannot be represented as a WAV file.");
    }

    OrtResources ort;
    ort.api = OrtGetApiBase()->GetApi(ORT_API_VERSION);
    if (ort.api == nullptr) throw std::runtime_error("The bundled ONNX Runtime API is incompatible.");
    CheckOrt(ort.api, ort.api->CreateEnv(ORT_LOGGING_LEVEL_WARNING, "VocalRemoverAdvanced",
                                        &ort.environment));
    CheckOrt(ort.api, ort.api->CreateSessionOptions(&ort.options));
    CheckOrt(ort.api, ort.api->SetIntraOpNumThreads(
                          ort.options, std::clamp(static_cast<int32_t>(requested_threads), 1, 4)));
    CheckOrt(ort.api, ort.api->SetSessionGraphOptimizationLevel(ort.options, ORT_ENABLE_ALL));
    CheckOrt(ort.api, ort.api->CreateSession(ort.environment, model.c_str(), ort.options,
                                            &ort.session));
    CheckOrt(ort.api, ort.api->CreateCpuMemoryInfo(OrtArenaAllocator, OrtMemTypeDefault,
                                                  &ort.memory));

    std::vector<std::unique_ptr<WavWriter>> writers;
    writers.reserve(paths.size());
    for (const auto &path : paths) writers.push_back(std::make_unique<WavWriter>(path));
    std::vector<PendingAudio> pending(paths.size());
    const uint64_t chunks = std::max<uint64_t>(
        1, (total_frames + static_cast<uint64_t>(kStrideFrames) - 1) / kStrideFrames);
    const int64_t input_shape[3] = {1, 2, kChunkFrames};
    const char *input_names[1] = {"mix"};
    const char *output_names[1] = {"stems"};

    for (uint64_t chunk_index = 0; chunk_index < chunks; ++chunk_index) {
      if (IsCancelled(env, listener, cancelled_method)) {
        throw std::runtime_error("Processing was cancelled.");
      }
      const uint64_t start = chunk_index * static_cast<uint64_t>(kStrideFrames);
      const int32_t valid_frames = static_cast<int32_t>(
          std::min<uint64_t>(kChunkFrames, total_frames - start));
      const bool final_chunk = chunk_index + 1 == chunks;
      auto model_input = ReadModelInput(reader, start, valid_frames);
      OrtValue *input_value = nullptr;
      OrtValue *output_value = nullptr;
      OrtTensorTypeAndShapeInfo *shape_info = nullptr;
      try {
        CheckOrt(ort.api, ort.api->CreateTensorWithDataAsOrtValue(
                              ort.memory, model_input.data(), model_input.size() * sizeof(float),
                              input_shape, 3, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT, &input_value));
        CheckOrt(ort.api, ort.api->Run(ort.session, nullptr, input_names,
                                      const_cast<const OrtValue *const *>(&input_value), 1,
                                      output_names, 1, &output_value));
        CheckOrt(ort.api, ort.api->GetTensorTypeAndShape(output_value, &shape_info));
        size_t dimension_count = 0;
        CheckOrt(ort.api, ort.api->GetDimensionsCount(shape_info, &dimension_count));
        std::array<int64_t, 4> dimensions{};
        if (dimension_count != dimensions.size()) {
          throw std::runtime_error("The advanced model returned an unexpected output rank.");
        }
        CheckOrt(ort.api, ort.api->GetDimensions(shape_info, dimensions.data(), dimensions.size()));
        ONNXTensorElementDataType element_type = ONNX_TENSOR_ELEMENT_DATA_TYPE_UNDEFINED;
        CheckOrt(ort.api, ort.api->GetTensorElementType(shape_info, &element_type));
        if (dimensions != std::array<int64_t, 4>{1, 6, 2, kChunkFrames} ||
            element_type != ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT) {
          throw std::runtime_error("The advanced model returned an unexpected tensor shape or type.");
        }
        void *raw_output = nullptr;
        CheckOrt(ort.api, ort.api->GetTensorMutableData(output_value, &raw_output));
        const auto *stems = static_cast<const float *>(raw_output);

        for (int32_t output_index = 0; output_index < mode; ++output_index) {
          const int32_t model_stem = ModelStemForOutput(mode, output_index);
          std::vector<float> composite_left;
          std::vector<float> composite_right;
          const float *left = nullptr;
          const float *right = nullptr;
          if (model_stem >= 0) {
            left = stems + (static_cast<size_t>(model_stem) * 2) * kChunkFrames;
            right = left + kChunkFrames;
          } else {
            composite_left.resize(kChunkFrames);
            composite_right.resize(kChunkFrames);
            for (int32_t frame = 0; frame < kChunkFrames; ++frame) {
              composite_left[frame] =
                  stems[(static_cast<size_t>(2) * 2) * kChunkFrames + frame] +
                  stems[(static_cast<size_t>(4) * 2) * kChunkFrames + frame] +
                  stems[(static_cast<size_t>(5) * 2) * kChunkFrames + frame];
              composite_right[frame] =
                  stems[(static_cast<size_t>(2) * 2 + 1) * kChunkFrames + frame] +
                  stems[(static_cast<size_t>(4) * 2 + 1) * kChunkFrames + frame] +
                  stems[(static_cast<size_t>(5) * 2 + 1) * kChunkFrames + frame];
            }
            left = composite_left.data();
            right = composite_right.data();
          }

          int32_t cursor = 0;
          auto &tail = pending[output_index];
          if (!tail.left.empty()) {
            const int32_t crossfade = std::min<int32_t>(tail.left.size(), valid_frames);
            std::vector<float> mixed_left(crossfade);
            std::vector<float> mixed_right(crossfade);
            for (int32_t frame = 0; frame < crossfade; ++frame) {
              const float fraction = crossfade <= 1
                  ? 1.0F
                  : static_cast<float>(frame) / static_cast<float>(crossfade - 1);
              mixed_left[frame] = tail.left[frame] * (1.0F - fraction) + left[frame] * fraction;
              mixed_right[frame] = tail.right[frame] * (1.0F - fraction) + right[frame] * fraction;
            }
            writers[output_index]->Append(mixed_left.data(), mixed_right.data(), crossfade);
            cursor = crossfade;
            tail = {};
          }

          if (final_chunk) {
            writers[output_index]->Append(left + cursor, right + cursor, valid_frames - cursor);
          } else {
            const int32_t middle_end = std::min(kStrideFrames, valid_frames);
            writers[output_index]->Append(left + cursor, right + cursor, middle_end - cursor);
            if (valid_frames > middle_end) {
              tail.left.assign(left + middle_end, left + valid_frames);
              tail.right.assign(right + middle_end, right + valid_frames);
            }
          }
        }
      } catch (...) {
        ort.api->ReleaseTensorTypeAndShapeInfo(shape_info);
        ort.api->ReleaseValue(output_value);
        ort.api->ReleaseValue(input_value);
        throw;
      }
      ort.api->ReleaseTensorTypeAndShapeInfo(shape_info);
      ort.api->ReleaseValue(output_value);
      ort.api->ReleaseValue(input_value);
      ReportProgress(env, listener, progress_method,
                     static_cast<double>(chunk_index + 1) / chunks);
    }
    for (auto &writer : writers) writer->Finish();
  } catch (const std::exception &error) {
    ThrowJava(env, error.what());
  } catch (...) {
    ThrowJava(env, "Advanced native separation failed for an unknown reason.");
  }
}
