#include <jni.h>

#include <algorithm>
#include <array>
#include <cctype>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <limits>
#include <map>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

#include "sherpa_onnx_offline_asr.h"

namespace {

class JavaString {
 public:
  JavaString(JNIEnv *env, jstring value) : env_(env), value_(value) {
    if (value_ == nullptr) throw std::runtime_error("A required transcription value is missing.");
    chars_ = env_->GetStringUTFChars(value_, nullptr);
    if (chars_ == nullptr) throw std::runtime_error("A transcription value could not be read.");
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
  std::array<unsigned char, 2> bytes{};
  stream.read(reinterpret_cast<char *>(bytes.data()), bytes.size());
  if (!stream) throw std::runtime_error("The vocal WAV header is truncated.");
  return static_cast<uint16_t>(bytes[0] | (bytes[1] << 8));
}

uint32_t ReadU32(std::istream &stream) {
  std::array<unsigned char, 4> bytes{};
  stream.read(reinterpret_cast<char *>(bytes.data()), bytes.size());
  if (!stream) throw std::runtime_error("The vocal WAV header is truncated.");
  return static_cast<uint32_t>(bytes[0] | (bytes[1] << 8) |
                               (bytes[2] << 16) | (bytes[3] << 24));
}

class MonoWavReader {
 public:
  explicit MonoWavReader(const char *path) : stream_(path, std::ios::binary) {
    if (!stream_) throw std::runtime_error("The isolated vocal WAV could not be opened.");
    char riff[4]{};
    char wave[4]{};
    stream_.read(riff, 4);
    (void)ReadU32(stream_);
    stream_.read(wave, 4);
    if (std::memcmp(riff, "RIFF", 4) != 0 || std::memcmp(wave, "WAVE", 4) != 0) {
      throw std::runtime_error("The vocal stem is not a valid RIFF/WAVE file.");
    }

    bool found_format = false;
    bool found_data = false;
    while (stream_ && !(found_format && found_data)) {
      char id[4]{};
      stream_.read(id, 4);
      if (!stream_) break;
      const uint32_t size = ReadU32(stream_);
      const auto next = stream_.tellg() + static_cast<std::streamoff>(size + (size & 1U));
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
      throw std::runtime_error("Lyrics transcription requires a mono/stereo 16-bit PCM vocal WAV.");
    }
    frames_ = data_size_ / block_align_;
    if (frames_ == 0) throw std::runtime_error("The isolated vocal WAV contains no audio.");
  }

  int32_t sample_rate() const { return static_cast<int32_t>(sample_rate_); }
  uint64_t frames() const { return frames_; }

  std::vector<float> ReadMono(uint64_t start, int32_t count) {
    if (count <= 0 || start + static_cast<uint64_t>(count) > frames_) {
      throw std::runtime_error("An invalid transcription segment was requested.");
    }
    const size_t value_count = static_cast<size_t>(count) * channels_;
    std::vector<int16_t> pcm(value_count);
    stream_.clear();
    stream_.seekg(data_offset_ + static_cast<std::streamoff>(start * block_align_));
    stream_.read(reinterpret_cast<char *>(pcm.data()),
                 static_cast<std::streamsize>(value_count * sizeof(int16_t)));
    if (stream_.gcount() != static_cast<std::streamsize>(value_count * sizeof(int16_t))) {
      throw std::runtime_error("The isolated vocal WAV ended unexpectedly.");
    }
    std::vector<float> mono(static_cast<size_t>(count));
    for (int32_t frame = 0; frame < count; ++frame) {
      const size_t offset = static_cast<size_t>(frame) * channels_;
      float value = static_cast<float>(pcm[offset]);
      if (channels_ == 2) value = (value + static_cast<float>(pcm[offset + 1])) * 0.5F;
      mono[static_cast<size_t>(frame)] = value / 32768.0F;
    }
    return mono;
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

struct LyricLine {
  int64_t start_ms;
  int64_t end_ms;
  std::string text;
};

std::string Trim(std::string value) {
  const auto not_space = [](unsigned char character) { return std::isspace(character) == 0; };
  value.erase(value.begin(), std::find_if(value.begin(), value.end(), not_space));
  value.erase(std::find_if(value.rbegin(), value.rend(), not_space).base(), value.end());
  return value;
}

std::string EscapeJson(const std::string &value) {
  std::ostringstream output;
  static constexpr char kHex[] = "0123456789abcdef";
  for (const unsigned char character : value) {
    switch (character) {
      case '"': output << "\\\""; break;
      case '\\': output << "\\\\"; break;
      case '\b': output << "\\b"; break;
      case '\f': output << "\\f"; break;
      case '\n': output << "\\n"; break;
      case '\r': output << "\\r"; break;
      case '\t': output << "\\t"; break;
      default:
        if (character < 0x20U) {
          output << "\\u00" << kHex[character >> 4] << kHex[character & 0x0fU];
        } else {
          output << static_cast<char>(character);
        }
    }
  }
  return output.str();
}

bool IsCancelled(JNIEnv *env, jobject listener, jmethodID method) {
  return env->CallBooleanMethod(listener, method) == JNI_TRUE;
}

void ReportProgress(JNIEnv *env, jobject listener, jmethodID method, double progress) {
  env->CallVoidMethod(listener, method, progress);
  if (env->ExceptionCheck()) throw std::runtime_error("Transcription progress callback failed.");
}

void ThrowJava(JNIEnv *env, const char *message) {
  if (env->ExceptionCheck()) return;
  jclass error = env->FindClass("java/lang/IllegalStateException");
  if (error != nullptr) env->ThrowNew(error, message);
}

jbyteArray ToByteArray(JNIEnv *env, const std::string &value) {
  if (value.size() > static_cast<size_t>(std::numeric_limits<jsize>::max())) {
    throw std::runtime_error("The generated lyrics document is too large.");
  }
  const auto size = static_cast<jsize>(value.size());
  jbyteArray result = env->NewByteArray(size);
  if (result == nullptr) throw std::runtime_error("The lyrics document could not be allocated.");
  env->SetByteArrayRegion(result, 0, size, reinterpret_cast<const jbyte *>(value.data()));
  return result;
}

}  // namespace

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_oldalexhub_vocalremover_lyrics_LyricsEngine_nativeTranscribeWav(
    JNIEnv *env, jobject, jstring input_path, jstring encoder_path,
    jstring decoder_path, jstring tokens_path, jstring language_value,
    jint requested_threads, jobject listener) {
  try {
    JavaString input(env, input_path);
    JavaString encoder(env, encoder_path);
    JavaString decoder(env, decoder_path);
    JavaString tokens(env, tokens_path);
    JavaString language(env, language_value);
    if (listener == nullptr) throw std::runtime_error("The transcription callback is missing.");
    jclass listener_class = env->GetObjectClass(listener);
    jmethodID progress_method = env->GetMethodID(listener_class, "onNativeProgress", "(D)V");
    jmethodID cancelled_method = env->GetMethodID(listener_class, "isCancelled", "()Z");
    if (progress_method == nullptr || cancelled_method == nullptr) {
      throw std::runtime_error("The transcription callback is invalid.");
    }

    MonoWavReader reader(input.get());
    SherpaOnnxOfflineRecognizerConfig config{};
    config.feat_config.sample_rate = 16000;
    config.feat_config.feature_dim = 80;
    config.model_config.whisper.encoder = encoder.get();
    config.model_config.whisper.decoder = decoder.get();
    config.model_config.whisper.language = language.get();
    config.model_config.whisper.task = "transcribe";
    config.model_config.whisper.tail_paddings = -1;
    config.model_config.whisper.enable_token_timestamps = 1;
    config.model_config.whisper.enable_segment_timestamps = 1;
    config.model_config.tokens = tokens.get();
    config.model_config.num_threads = std::clamp(static_cast<int32_t>(requested_threads), 1, 4);
    config.model_config.provider = "cpu";
    config.decoding_method = "greedy_search";

    const SherpaOnnxOfflineRecognizer *recognizer = SherpaOnnxCreateOfflineRecognizer(&config);
    if (recognizer == nullptr) throw std::runtime_error("The Whisper model could not be loaded.");

    std::vector<LyricLine> lines;
    std::map<std::string, int32_t> detected_languages;
    try {
      const uint64_t sample_rate = static_cast<uint64_t>(reader.sample_rate());
      const uint64_t core_frames = sample_rate * 28U;
      const uint64_t context_frames = sample_rate;
      const uint64_t total_frames = reader.frames();
      const uint64_t chunk_count = (total_frames + core_frames - 1U) / core_frames;
      const int64_t total_ms = static_cast<int64_t>(total_frames * 1000U / sample_rate);

      for (uint64_t chunk_index = 0; chunk_index < chunk_count; ++chunk_index) {
        if (IsCancelled(env, listener, cancelled_method)) {
          throw std::runtime_error("Lyrics transcription was cancelled.");
        }
        const uint64_t core_start = chunk_index * core_frames;
        const uint64_t core_end = std::min(total_frames, core_start + core_frames);
        const uint64_t input_start = chunk_index == 0 ? 0 : core_start - context_frames;
        const uint64_t input_end = std::min(
            total_frames, core_end + (core_end < total_frames ? context_frames : 0U));
        const uint64_t input_frames = input_end - input_start;
        if (input_frames > static_cast<uint64_t>(std::numeric_limits<int32_t>::max())) {
          throw std::runtime_error("A transcription segment exceeds the native sample limit.");
        }
        auto samples = reader.ReadMono(input_start, static_cast<int32_t>(input_frames));
        const SherpaOnnxOfflineStream *stream = SherpaOnnxCreateOfflineStream(recognizer);
        if (stream == nullptr) throw std::runtime_error("A Whisper stream could not be created.");
        try {
          SherpaOnnxAcceptWaveformOffline(stream, reader.sample_rate(), samples.data(),
                                          static_cast<int32_t>(samples.size()));
          SherpaOnnxDecodeOfflineStream(recognizer, stream);
          const SherpaOnnxOfflineRecognizerResult *result =
              SherpaOnnxGetOfflineStreamResult(stream);
          if (result == nullptr) throw std::runtime_error("Whisper returned no transcription result.");
          try {
            if (result->lang != nullptr && result->lang[0] != '\0') {
              detected_languages[result->lang] += 1;
            }
            const double input_start_seconds = static_cast<double>(input_start) / sample_rate;
            const double core_start_seconds = static_cast<double>(core_start) / sample_rate;
            const double core_end_seconds = static_cast<double>(core_end) / sample_rate;
            bool used_segments = false;
            if (result->segment_count > 0 && result->segment_texts_arr != nullptr &&
                result->segment_timestamps != nullptr) {
              for (int32_t index = 0; index < result->segment_count; ++index) {
                std::string text = Trim(result->segment_texts_arr[index] == nullptr
                                            ? ""
                                            : result->segment_texts_arr[index]);
                if (text.empty()) continue;
                const double relative_start = std::max(0.0F, result->segment_timestamps[index]);
                const double duration = result->segment_durations == nullptr
                                            ? 2.0
                                            : std::max(0.25F, result->segment_durations[index]);
                const double absolute_start = input_start_seconds + relative_start;
                const double absolute_end = absolute_start + duration;
                const double midpoint = (absolute_start + absolute_end) * 0.5;
                const bool belongs = midpoint >= core_start_seconds &&
                    (chunk_index + 1U == chunk_count || midpoint < core_end_seconds);
                if (!belongs) continue;
                int64_t start_ms = static_cast<int64_t>(absolute_start * 1000.0);
                int64_t end_ms = static_cast<int64_t>(absolute_end * 1000.0);
                start_ms = std::clamp<int64_t>(start_ms, 0, total_ms);
                end_ms = std::clamp<int64_t>(std::max(end_ms, start_ms + 250), 0, total_ms);
                if (end_ms <= start_ms) continue;
                if (!lines.empty() && lines.back().text == text &&
                    start_ms < lines.back().end_ms + 500) {
                  lines.back().end_ms = std::max(lines.back().end_ms, end_ms);
                } else {
                  if (!lines.empty()) start_ms = std::max(start_ms, lines.back().end_ms);
                  end_ms = std::min(total_ms, std::max(end_ms, start_ms + 250));
                  if (end_ms > start_ms) {
                    lines.push_back({start_ms, end_ms, std::move(text)});
                  }
                }
                used_segments = true;
              }
            }
            if (!used_segments && result->text != nullptr) {
              std::string text = Trim(result->text);
              if (!text.empty()) {
                const int64_t start_ms = static_cast<int64_t>(core_start * 1000U / sample_rate);
                const int64_t end_ms = static_cast<int64_t>(core_end * 1000U / sample_rate);
                lines.push_back({start_ms, std::max(start_ms + 250, end_ms), std::move(text)});
              }
            }
          } catch (...) {
            SherpaOnnxDestroyOfflineRecognizerResult(result);
            throw;
          }
          SherpaOnnxDestroyOfflineRecognizerResult(result);
        } catch (...) {
          SherpaOnnxDestroyOfflineStream(stream);
          throw;
        }
        SherpaOnnxDestroyOfflineStream(stream);
        ReportProgress(env, listener, progress_method,
                       static_cast<double>(chunk_index + 1U) / chunk_count);
      }
    } catch (...) {
      SherpaOnnxDestroyOfflineRecognizer(recognizer);
      throw;
    }
    SherpaOnnxDestroyOfflineRecognizer(recognizer);

    std::string detected = language.get();
    if (detected.empty() && !detected_languages.empty()) {
      detected = std::max_element(
          detected_languages.begin(), detected_languages.end(),
          [](const auto &left, const auto &right) { return left.second < right.second; })
                     ->first;
    }
    if (detected.empty()) detected = "und";

    std::ostringstream json;
    json << "{\"languageCode\":\"" << EscapeJson(detected) << "\",\"lines\":[";
    for (size_t index = 0; index < lines.size(); ++index) {
      if (index != 0) json << ',';
      json << "{\"id\":\"line-" << index << "\",\"startMs\":"
           << lines[index].start_ms << ",\"endMs\":" << lines[index].end_ms
           << ",\"text\":\"" << EscapeJson(lines[index].text)
           << "\",\"instrumental\":false}";
    }
    json << "]}";
    return ToByteArray(env, json.str());
  } catch (const std::exception &error) {
    ThrowJava(env, error.what());
  } catch (...) {
    ThrowJava(env, "Native lyrics transcription failed for an unknown reason.");
  }
  return nullptr;
}
