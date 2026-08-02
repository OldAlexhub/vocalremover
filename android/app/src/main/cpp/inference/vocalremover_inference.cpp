#include <jni.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>

#include "sherpa_onnx_source_separation.h"

namespace {

class JavaString {
 public:
  JavaString(JNIEnv *env, jstring value) : env_(env), value_(value) {
    if (value_ == nullptr) throw std::runtime_error("A required path is missing.");
    chars_ = env_->GetStringUTFChars(value_, nullptr);
    if (chars_ == nullptr) throw std::runtime_error("A path could not be read.");
  }

  ~JavaString() {
    if (chars_ != nullptr) env_->ReleaseStringUTFChars(value_, chars_);
  }

  const char *get() const { return chars_; }

 private:
  JNIEnv *env_;
  jstring value_;
  const char *chars_ = nullptr;
};

uint16_t ReadU16(std::istream &stream) {
  std::array<unsigned char, 2> b{};
  stream.read(reinterpret_cast<char *>(b.data()), b.size());
  if (!stream) throw std::runtime_error("The decoded WAV header is truncated.");
  return static_cast<uint16_t>(b[0] | (b[1] << 8));
}

uint32_t ReadU32(std::istream &stream) {
  std::array<unsigned char, 4> b{};
  stream.read(reinterpret_cast<char *>(b.data()), b.size());
  if (!stream) throw std::runtime_error("The decoded WAV header is truncated.");
  return static_cast<uint32_t>(b[0] | (b[1] << 8) | (b[2] << 16) |
                               (b[3] << 24));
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
    if (frames_ == 0 || frames_ > static_cast<uint64_t>(std::numeric_limits<int32_t>::max()) * 100ULL) {
      throw std::runtime_error("The decoded audio contains no usable samples or is too large.");
    }
  }

  int32_t sample_rate() const { return static_cast<int32_t>(sample_rate_); }
  int32_t channels() const { return static_cast<int32_t>(channels_); }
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
  const unsigned char b[2] = {static_cast<unsigned char>(value),
                              static_cast<unsigned char>(value >> 8)};
  if (std::fwrite(b, 1, sizeof(b), file) != sizeof(b)) {
    throw std::runtime_error("An output WAV could not be written.");
  }
}

void WriteU32(FILE *file, uint32_t value) {
  const unsigned char b[4] = {
      static_cast<unsigned char>(value), static_cast<unsigned char>(value >> 8),
      static_cast<unsigned char>(value >> 16), static_cast<unsigned char>(value >> 24)};
  if (std::fwrite(b, 1, sizeof(b), file) != sizeof(b)) {
    throw std::runtime_error("An output WAV could not be written.");
  }
}

class WavWriter {
 public:
  WavWriter(const char *path, int32_t sample_rate)
      : file_(std::fopen(path, "wb")), sample_rate_(sample_rate) {
    if (file_ == nullptr) throw std::runtime_error("An output WAV could not be created.");
    std::fwrite("RIFF", 1, 4, file_);
    WriteU32(file_, 0);
    std::fwrite("WAVEfmt ", 1, 8, file_);
    WriteU32(file_, 16);
    WriteU16(file_, 1);
    WriteU16(file_, 2);
    WriteU32(file_, sample_rate_);
    WriteU32(file_, static_cast<uint32_t>(sample_rate_) * 4);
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
    std::vector<int16_t> interleaved(static_cast<size_t>(count) * 2);
    for (int32_t i = 0; i < count; ++i) {
      const float l = std::clamp(left[i], -1.0F, 1.0F);
      const float r = std::clamp(right[i], -1.0F, 1.0F);
      interleaved[static_cast<size_t>(i) * 2] =
          static_cast<int16_t>(std::lrint(l * 32767.0F));
      interleaved[static_cast<size_t>(i) * 2 + 1] =
          static_cast<int16_t>(std::lrint(r * 32767.0F));
    }
    if (std::fwrite(interleaved.data(), sizeof(int16_t), interleaved.size(), file_) !=
        interleaved.size()) {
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
    if (std::fflush(file_) != 0) throw std::runtime_error("An output WAV could not be finalized.");
    std::fclose(file_);
    file_ = nullptr;
  }

 private:
  FILE *file_ = nullptr;
  int32_t sample_rate_;
  uint64_t frames_ = 0;
};

struct PendingAudio {
  std::vector<float> left;
  std::vector<float> right;
};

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

}  // namespace

extern "C" JNIEXPORT void JNICALL
Java_com_oldalexhub_vocalremover_separation_SeparationEngine_nativeSeparateWav(
    JNIEnv *env, jobject, jstring input_path, jstring vocals_model,
    jstring accompaniment_model, jstring vocals_output,
    jstring instrumental_output, jint requested_threads, jobject listener) {
  try {
    JavaString input(env, input_path);
    JavaString vocals_model_path(env, vocals_model);
    JavaString accompaniment_model_path(env, accompaniment_model);
    JavaString vocals_output_path(env, vocals_output);
    JavaString instrumental_output_path(env, instrumental_output);
    if (listener == nullptr) throw std::runtime_error("The processing callback is missing.");

    jclass listener_class = env->GetObjectClass(listener);
    jmethodID progress_method = env->GetMethodID(listener_class, "onNativeProgress", "(D)V");
    jmethodID cancelled_method = env->GetMethodID(listener_class, "isCancelled", "()Z");
    if (progress_method == nullptr || cancelled_method == nullptr) {
      throw std::runtime_error("The processing callback is invalid.");
    }

    WavReader reader(input.get());
    SherpaOnnxOfflineSourceSeparationConfig config{};
    config.model.spleeter.vocals = vocals_model_path.get();
    config.model.spleeter.accompaniment = accompaniment_model_path.get();
    config.model.num_threads = std::clamp(static_cast<int32_t>(requested_threads), 1, 4);
    config.model.provider = "cpu";

    const SherpaOnnxOfflineSourceSeparation *engine =
        SherpaOnnxCreateOfflineSourceSeparation(&config);
    if (engine == nullptr) throw std::runtime_error("The Spleeter model could not be loaded.");

    try {
      constexpr int32_t kOutputRate = 44100;
      const int32_t segment_frames = reader.sample_rate() * 30;
      const int32_t overlap_frames = reader.sample_rate() * 4;
      const int32_t step_frames = segment_frames - overlap_frames;
      const uint64_t total_frames = reader.frames();
      const uint64_t segment_count =
          total_frames <= static_cast<uint64_t>(segment_frames)
              ? 1
              : 1 + (total_frames - segment_frames + step_frames - 1) / step_frames;

      WavWriter vocals_writer(vocals_output_path.get(), kOutputRate);
      WavWriter instrumental_writer(instrumental_output_path.get(), kOutputRate);
      std::array<WavWriter *, 2> writers{&vocals_writer, &instrumental_writer};
      std::array<PendingAudio, 2> pending;

      uint64_t start = 0;
      for (uint64_t segment_index = 0; segment_index < segment_count; ++segment_index) {
        if (IsCancelled(env, listener, cancelled_method)) {
          throw std::runtime_error("Processing was cancelled.");
        }
        const int32_t count = static_cast<int32_t>(
            std::min<uint64_t>(segment_frames, total_frames - start));
        const bool final_segment = start + static_cast<uint64_t>(count) >= total_frames;
        auto channels = reader.Read(start, count);
        std::array<const float *, 2> channel_ptrs{};
        for (int32_t channel = 0; channel < reader.channels(); ++channel) {
          channel_ptrs[channel] = channels[channel].data();
        }

        const SherpaOnnxSourceSeparationOutput *output =
            SherpaOnnxOfflineSourceSeparationProcess(
                engine, channel_ptrs.data(), reader.channels(), count,
                reader.sample_rate());
        if (output == nullptr || output->num_stems != 2 || output->sample_rate != kOutputRate) {
          if (output != nullptr) SherpaOnnxDestroySourceSeparationOutput(output);
          throw std::runtime_error("The model returned an invalid two-stem result.");
        }

        try {
          const int32_t desired_overlap = static_cast<int32_t>(std::llround(
              static_cast<double>(overlap_frames) * kOutputRate / reader.sample_rate()));
          for (int32_t stem_index = 0; stem_index < 2; ++stem_index) {
            const auto &stem = output->stems[stem_index];
            if (stem.num_channels < 1 || stem.n <= 0 || stem.samples == nullptr) {
              throw std::runtime_error("The model returned an empty stem.");
            }
            const float *left = stem.samples[0];
            const float *right = stem.num_channels > 1 ? stem.samples[1] : stem.samples[0];
            int32_t cursor = 0;

            if (!pending[stem_index].left.empty()) {
              const int32_t crossfade = std::min<int32_t>(
                  {static_cast<int32_t>(pending[stem_index].left.size()), stem.n,
                   desired_overlap});
              std::vector<float> mixed_left(crossfade);
              std::vector<float> mixed_right(crossfade);
              for (int32_t i = 0; i < crossfade; ++i) {
                const float t = crossfade <= 1 ? 1.0F :
                    static_cast<float>(i) / static_cast<float>(crossfade - 1);
                mixed_left[i] = pending[stem_index].left[i] * (1.0F - t) + left[i] * t;
                mixed_right[i] = pending[stem_index].right[i] * (1.0F - t) + right[i] * t;
              }
              writers[stem_index]->Append(mixed_left.data(), mixed_right.data(), crossfade);
              cursor = crossfade;
              pending[stem_index] = {};
            }

            if (final_segment) {
              writers[stem_index]->Append(left + cursor, right + cursor, stem.n - cursor);
            } else {
              const int32_t tail = std::min(desired_overlap, stem.n - cursor);
              const int32_t middle_end = stem.n - tail;
              writers[stem_index]->Append(left + cursor, right + cursor, middle_end - cursor);
              pending[stem_index].left.assign(left + middle_end, left + stem.n);
              pending[stem_index].right.assign(right + middle_end, right + stem.n);
            }
          }
        } catch (...) {
          SherpaOnnxDestroySourceSeparationOutput(output);
          throw;
        }
        SherpaOnnxDestroySourceSeparationOutput(output);

        ReportProgress(env, listener, progress_method,
                       static_cast<double>(segment_index + 1) / segment_count);
        if (final_segment) break;
        start += step_frames;
      }

      vocals_writer.Finish();
      instrumental_writer.Finish();
    } catch (...) {
      SherpaOnnxDestroyOfflineSourceSeparation(engine);
      throw;
    }
    SherpaOnnxDestroyOfflineSourceSeparation(engine);
  } catch (const std::exception &error) {
    ThrowJava(env, error.what());
  } catch (...) {
    ThrowJava(env, "Native separation failed for an unknown reason.");
  }
}
