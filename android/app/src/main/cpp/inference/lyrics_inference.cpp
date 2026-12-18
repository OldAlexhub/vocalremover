#include <jni.h>

#include <algorithm>
#include <array>
#include <cctype>
#include <cstdint>
#include <cstring>
#include <cmath>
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
    double left_energy = 0.0;
    double right_energy = 0.0;
    double correlation = 0.0;
    if (channels_ == 2) {
      for (int32_t frame = 0; frame < count; ++frame) {
        const size_t offset = static_cast<size_t>(frame) * 2U;
        const double left = pcm[offset];
        const double right = pcm[offset + 1U];
        left_energy += left * left;
        right_energy += right * right;
        correlation += left * right;
      }
    }
    const double normalized_correlation = channels_ == 2 && left_energy > 0.0 && right_energy > 0.0
        ? correlation / std::sqrt(left_energy * right_energy)
        : 1.0;
    const bool phase_risk = channels_ == 2 && normalized_correlation < 0.15;
    const bool prefer_left = channels_ == 2 &&
        (left_energy > right_energy * 1.45 || (phase_risk && left_energy >= right_energy));
    const bool prefer_right = channels_ == 2 &&
        (right_energy > left_energy * 1.45 || (phase_risk && right_energy > left_energy));
    for (int32_t frame = 0; frame < count; ++frame) {
      const size_t offset = static_cast<size_t>(frame) * channels_;
      float value = static_cast<float>(pcm[offset]);
      if (channels_ == 2) {
        const float right = static_cast<float>(pcm[offset + 1]);
        if (prefer_right) {
          value = right;
        } else if (!prefer_left) {
          value = (value + right) * 0.5F;
        }
      }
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

struct ActivityEnvelope {
  static constexpr int64_t kBucketMs = 20;
  std::vector<float> rms;
  float threshold = 0.004F;
};

struct TranscriptionWindow {
  int64_t start_ms;
  int64_t end_ms;
};

std::string Trim(std::string value) {
  const auto not_space = [](unsigned char character) { return std::isspace(character) == 0; };
  value.erase(value.begin(), std::find_if(value.begin(), value.end(), not_space));
  value.erase(std::find_if(value.rbegin(), value.rend(), not_space).base(), value.end());
  return value;
}

size_t Utf8Characters(const std::string &value) {
  size_t count = 0;
  for (const unsigned char character : value) {
    if ((character & 0xC0U) != 0x80U) ++count;
  }
  return count;
}

bool EndsPhrase(const std::string &value) {
  const std::string trimmed = Trim(value);
  if (trimmed.empty()) return false;
  const unsigned char last = static_cast<unsigned char>(trimmed.back());
  if (last == '.' || last == '!' || last == '?' || last == ';' || last == ':') return true;
  // Common UTF-8 sentence-ending punctuation: 。！？，؛؟
  static const std::array<const char *, 6> endings = {"。", "！", "？", "，", "؛", "؟"};
  return std::any_of(endings.begin(), endings.end(), [&](const char *ending) {
    const size_t length = std::strlen(ending);
    return trimmed.size() >= length && trimmed.compare(trimmed.size() - length, length, ending) == 0;
  });
}

std::string MatchKey(const std::string &value) {
  std::string key;
  key.reserve(value.size());
  for (const unsigned char character : value) {
    if (character < 0x80U) {
      if (std::isalnum(character) != 0) key.push_back(static_cast<char>(std::tolower(character)));
    } else {
      key.push_back(static_cast<char>(character));
    }
  }
  return key;
}

bool DuplicateText(const std::string &left, const std::string &right) {
  const std::string left_key = MatchKey(left);
  const std::string right_key = MatchKey(right);
  if (left_key.empty() || right_key.empty()) return false;
  if (left_key == right_key) return true;
  const size_t shorter = std::min(left_key.size(), right_key.size());
  if (shorter < 8U) return false;
  return left_key.find(right_key) != std::string::npos ||
         right_key.find(left_key) != std::string::npos;
}

ActivityEnvelope AnalyzeActivity(MonoWavReader &reader) {
  ActivityEnvelope envelope;
  const int32_t bucket_frames = std::max<int32_t>(1, reader.sample_rate() *
      static_cast<int32_t>(ActivityEnvelope::kBucketMs) / 1000);
  for (uint64_t start = 0; start < reader.frames(); start += bucket_frames) {
    const int32_t count = static_cast<int32_t>(
        std::min<uint64_t>(bucket_frames, reader.frames() - start));
    const auto samples = reader.ReadMono(start, count);
    double sum = 0.0;
    for (const float sample : samples) sum += static_cast<double>(sample) * sample;
    envelope.rms.push_back(static_cast<float>(std::sqrt(sum / samples.size())));
  }
  if (!envelope.rms.empty()) {
    std::vector<float> ordered = envelope.rms;
    std::sort(ordered.begin(), ordered.end());
    const float noise = ordered[ordered.size() / 5U];
    const float vocal = ordered[(ordered.size() * 17U) / 20U];
    envelope.threshold = std::max(0.0025F, noise + (vocal - noise) * 0.22F);
  }
  return envelope;
}

void PrepareForRecognition(std::vector<float> *samples, int32_t sample_rate) {
  if (samples == nullptr || samples->empty()) return;
  double mean = 0.0;
  for (const float sample : *samples) mean += sample;
  mean /= samples->size();

  double energy = 0.0;
  float peak = 0.0F;
  float previous_input = 0.0F;
  float previous_output = 0.0F;
  for (float &sample : *samples) {
    const float centered = sample - static_cast<float>(mean);
    const float filtered = centered - previous_input + 0.995F * previous_output;
    previous_input = centered;
    previous_output = filtered;
    sample = filtered;
    energy += static_cast<double>(filtered) * filtered;
    peak = std::max(peak, std::abs(filtered));
  }
  const float rms = static_cast<float>(std::sqrt(energy / samples->size()));
  if (rms < 1.0e-5F || peak < 1.0e-5F) return;
  const float gain = std::clamp(std::min(0.16F / rms, 0.96F / peak), 0.35F, 8.0F);
  for (float &sample : *samples) sample = std::clamp(sample * gain, -1.0F, 1.0F);

  const size_t fade_frames = std::min<size_t>(
      samples->size() / 4U, static_cast<size_t>(std::max(1, sample_rate / 100)));
  for (size_t index = 0; index < fade_frames; ++index) {
    const float amount = static_cast<float>(index + 1U) / fade_frames;
    (*samples)[index] *= amount;
    (*samples)[samples->size() - 1U - index] *= amount;
  }
}

std::vector<TranscriptionWindow> BuildTranscriptionWindows(
    const ActivityEnvelope &activity, int64_t total_ms) {
  std::vector<TranscriptionWindow> active_ranges;
  if (activity.rms.empty() || total_ms <= 0) return active_ranges;
  std::vector<bool> active(activity.rms.size(), false);
  for (size_t index = 0; index < activity.rms.size(); ++index) {
    active[index] = activity.rms[index] >= activity.threshold;
  }

  const size_t bridge_buckets = 500U / ActivityEnvelope::kBucketMs;
  for (size_t index = 0; index < active.size();) {
    if (active[index]) {
      ++index;
      continue;
    }
    const size_t start = index;
    while (index < active.size() && !active[index]) ++index;
    if (start > 0 && index < active.size() && index - start <= bridge_buckets) {
      std::fill(active.begin() + static_cast<std::ptrdiff_t>(start),
                active.begin() + static_cast<std::ptrdiff_t>(index), true);
    }
  }

  for (size_t index = 0; index < active.size();) {
    if (!active[index]) {
      ++index;
      continue;
    }
    const size_t start = index;
    while (index < active.size() && active[index]) ++index;
    const int64_t raw_start = static_cast<int64_t>(start) * ActivityEnvelope::kBucketMs;
    const int64_t raw_end = static_cast<int64_t>(index) * ActivityEnvelope::kBucketMs;
    if (raw_end - raw_start < 240) continue;
    active_ranges.push_back({std::max<int64_t>(0, raw_start - 350),
                             std::min(total_ms, raw_end + 450)});
  }

  std::vector<TranscriptionWindow> merged;
  for (const auto &range : active_ranges) {
    if (!merged.empty() && range.start_ms - merged.back().end_ms <= 1400 &&
        range.end_ms - merged.back().start_ms <= 26'000) {
      merged.back().end_ms = std::max(merged.back().end_ms, range.end_ms);
    } else {
      merged.push_back(range);
    }
  }

  std::vector<TranscriptionWindow> windows;
  for (const auto &range : merged) {
    int64_t start = range.start_ms;
    while (range.end_ms - start > 26'000) {
      windows.push_back({start, start + 26'000});
      start += 26'000;
    }
    if (range.end_ms > start) windows.push_back({start, range.end_ms});
  }
  return windows;
}

double ActivityRatio(const LyricLine &line, const ActivityEnvelope &activity) {
  if (activity.rms.empty()) return 1.0;
  const int64_t first = std::clamp<int64_t>(
      line.start_ms / ActivityEnvelope::kBucketMs, 0,
      static_cast<int64_t>(activity.rms.size() - 1U));
  const int64_t last = std::clamp<int64_t>(
      (line.end_ms + ActivityEnvelope::kBucketMs - 1) / ActivityEnvelope::kBucketMs,
      first + 1, static_cast<int64_t>(activity.rms.size()));
  int64_t active = 0;
  for (int64_t index = first; index < last; ++index) {
    if (activity.rms[static_cast<size_t>(index)] >= activity.threshold) ++active;
  }
  return static_cast<double>(active) / std::max<int64_t>(1, last - first);
}

bool IsNonLyricCue(const std::string &text) {
  const std::string key = MatchKey(text);
  static const std::array<const char *, 12> cues = {
      "music", "instrumental", "applause", "laughter", "laughing", "silence",
      "backgroundmusic", "musicalinterlude", "intro", "outro", "foreign", "inaudible"};
  return std::any_of(cues.begin(), cues.end(), [&](const char *cue) { return key == cue; });
}

bool IsCommonHallucination(const std::string &text) {
  const std::string key = MatchKey(text);
  static const std::array<const char *, 7> phrases = {
      "thankyouforwatching", "thanksforwatching", "pleasesubscribe",
      "likeandsubscribe", "subscribetomychannel", "copyright", "allrightsreserved"};
  return std::any_of(phrases.begin(), phrases.end(),
                     [&](const char *phrase) { return key == phrase; });
}

void SnapToActivity(LyricLine *line, const ActivityEnvelope &envelope,
                    int64_t total_ms) {
  if (line == nullptr || envelope.rms.empty()) return;
  const auto active = [&](int64_t bucket) {
    return bucket >= 0 && bucket < static_cast<int64_t>(envelope.rms.size()) &&
           envelope.rms[static_cast<size_t>(bucket)] >= envelope.threshold;
  };
  const int64_t maximum_buckets = 350 / ActivityEnvelope::kBucketMs;
  int64_t start_bucket = line->start_ms / ActivityEnvelope::kBucketMs;
  int64_t nearest_start = -1;
  for (int64_t distance = 0; distance <= maximum_buckets && nearest_start < 0; ++distance) {
    if (active(start_bucket - distance)) nearest_start = start_bucket - distance;
    if (nearest_start < 0 && active(start_bucket + distance)) nearest_start = start_bucket + distance;
  }
  if (nearest_start >= 0) {
    while (nearest_start > 0 && active(nearest_start - 1) &&
           start_bucket - nearest_start < maximum_buckets) {
      --nearest_start;
    }
    line->start_ms = std::max<int64_t>(0, nearest_start * ActivityEnvelope::kBucketMs);
  }

  int64_t end_bucket = line->end_ms / ActivityEnvelope::kBucketMs;
  int64_t nearest_end = -1;
  for (int64_t distance = 0; distance <= maximum_buckets && nearest_end < 0; ++distance) {
    if (active(end_bucket + distance)) nearest_end = end_bucket + distance;
    if (nearest_end < 0 && active(end_bucket - distance)) nearest_end = end_bucket - distance;
  }
  if (nearest_end >= 0) {
    while (nearest_end + 1 < static_cast<int64_t>(envelope.rms.size()) &&
           active(nearest_end + 1) && nearest_end - end_bucket < maximum_buckets) {
      ++nearest_end;
    }
    line->end_ms = std::min(total_ms, (nearest_end + 1) * ActivityEnvelope::kBucketMs);
  }
}

void AddCandidate(std::vector<LyricLine> *lines, int64_t start_ms,
                  int64_t end_ms, std::string text, int64_t total_ms) {
  text = Trim(std::move(text));
  start_ms = std::clamp<int64_t>(start_ms, 0, total_ms);
  end_ms = std::clamp<int64_t>(std::max(end_ms, start_ms + 200), 0, total_ms);
  if (lines != nullptr && !text.empty() && end_ms > start_ms) {
    lines->push_back({start_ms, end_ms, std::move(text)});
  }
}

std::vector<std::string> SplitFallbackPhrases(std::string text) {
  text = Trim(std::move(text));
  if (text.empty()) return {};
  std::vector<std::string> phrases;
  size_t start = 0;
  for (size_t index = 0; index < text.size();) {
    size_t punctuation_bytes = 0;
    const unsigned char character = static_cast<unsigned char>(text[index]);
    if (character == ',' || character == ';' || character == ':' ||
        character == '.' || character == '!' || character == '?' ||
        character == '\n' || character == '\r') {
      punctuation_bytes = 1;
    } else {
      static const std::array<const char *, 8> punctuation = {
          "\xE3\x80\x81", "\xE3\x80\x82", "\xEF\xBC\x8C", "\xEF\xBC\x9B",
          "\xEF\xBC\x81", "\xEF\xBC\x9F", "\xD8\x8C", "\xD8\x9F"};
      for (const char *candidate : punctuation) {
        const size_t length = std::strlen(candidate);
        if (text.size() - index >= length && text.compare(index, length, candidate) == 0) {
          punctuation_bytes = length;
          break;
        }
      }
    }
    if (punctuation_bytes == 0) {
      ++index;
      continue;
    }
    const size_t end = index + punctuation_bytes;
    std::string phrase = Trim(text.substr(start, end - start));
    if (Utf8Characters(phrase) >= 4U) {
      phrases.push_back(std::move(phrase));
      start = end;
    }
    index = end;
  }
  std::string tail = Trim(text.substr(start));
  if (!tail.empty()) phrases.push_back(std::move(tail));
  if (phrases.empty()) phrases.push_back(std::move(text));

  // Keep long unpunctuated decoder fallbacks readable without splitting UTF-8 bytes.
  std::vector<std::string> wrapped;
  for (auto &phrase : phrases) {
    while (Utf8Characters(phrase) > 64U) {
      size_t split = std::string::npos;
      size_t characters = 0;
      for (size_t index = 0; index < phrase.size(); ++index) {
        const unsigned char value = static_cast<unsigned char>(phrase[index]);
        if ((value & 0xC0U) != 0x80U) ++characters;
        if (characters >= 32U && characters <= 56U && std::isspace(value) != 0) split = index;
        if (characters > 56U) break;
      }
      if (split == std::string::npos) break;
      wrapped.push_back(Trim(phrase.substr(0, split)));
      phrase = Trim(phrase.substr(split + 1U));
    }
    if (!phrase.empty()) wrapped.push_back(std::move(phrase));
  }
  return wrapped;
}

void AddActivityAlignedFallback(std::vector<LyricLine> *lines, int64_t start_ms,
                                int64_t end_ms, std::string text,
                                const ActivityEnvelope &activity, int64_t total_ms) {
  auto phrases = SplitFallbackPhrases(std::move(text));
  if (phrases.empty()) return;
  start_ms = std::clamp<int64_t>(start_ms, 0, total_ms);
  end_ms = std::clamp<int64_t>(end_ms, start_ms, total_ms);
  if (phrases.size() == 1U || activity.rms.empty()) {
    AddCandidate(lines, start_ms, end_ms, std::move(phrases.front()), total_ms);
    return;
  }

  const int64_t first_bucket = std::clamp<int64_t>(
      start_ms / ActivityEnvelope::kBucketMs, 0,
      static_cast<int64_t>(activity.rms.size() - 1U));
  const int64_t last_bucket = std::clamp<int64_t>(
      (end_ms + ActivityEnvelope::kBucketMs - 1) / ActivityEnvelope::kBucketMs,
      first_bucket + 1, static_cast<int64_t>(activity.rms.size()));
  int64_t first_active = first_bucket;
  while (first_active < last_bucket &&
         activity.rms[static_cast<size_t>(first_active)] < activity.threshold) {
    ++first_active;
  }
  int64_t last_active = last_bucket - 1;
  while (last_active > first_active &&
         activity.rms[static_cast<size_t>(last_active)] < activity.threshold) {
    --last_active;
  }
  int64_t aligned_start = std::max<int64_t>(
      start_ms, first_active * ActivityEnvelope::kBucketMs - 80);
  int64_t aligned_end = std::min<int64_t>(
      end_ms, (last_active + 1) * ActivityEnvelope::kBucketMs + 100);
  constexpr int64_t kMinimumLineMs = 500;
  const size_t maximum_phrases = static_cast<size_t>(
      std::max<int64_t>(1, (aligned_end - aligned_start) / kMinimumLineMs));
  while (phrases.size() > maximum_phrases && phrases.size() > 1U) {
    phrases[phrases.size() - 2U] += " " + phrases.back();
    phrases.pop_back();
  }
  if (phrases.size() == 1U) {
    AddCandidate(lines, aligned_start, aligned_end, std::move(phrases.front()), total_ms);
    return;
  }

  std::vector<size_t> weights;
  size_t total_weight = 0;
  for (const auto &phrase : phrases) {
    const size_t weight = std::max<size_t>(1U, Utf8Characters(phrase));
    weights.push_back(weight);
    total_weight += weight;
  }

  std::vector<int64_t> boundaries{aligned_start};
  size_t consumed_weight = 0;
  const int64_t radius_buckets = 700 / ActivityEnvelope::kBucketMs;
  const int64_t minimum_buckets = kMinimumLineMs / ActivityEnvelope::kBucketMs;
  for (size_t index = 0; index + 1U < phrases.size(); ++index) {
    consumed_weight += weights[index];
    const double fraction = static_cast<double>(consumed_weight) / total_weight;
    const int64_t target_ms = aligned_start + static_cast<int64_t>(
        std::round((aligned_end - aligned_start) * fraction));
    const int64_t target_bucket = target_ms / ActivityEnvelope::kBucketMs;
    const int64_t lower = std::max<int64_t>(
        boundaries.back() / ActivityEnvelope::kBucketMs + minimum_buckets,
        target_bucket - radius_buckets);
    const int64_t remaining = static_cast<int64_t>(phrases.size() - index - 1U);
    const int64_t upper = std::min<int64_t>(
        aligned_end / ActivityEnvelope::kBucketMs - remaining * minimum_buckets,
        target_bucket + radius_buckets);
    int64_t best_bucket = std::clamp(target_bucket, lower, std::max(lower, upper));
    float best_score = std::numeric_limits<float>::max();
    for (int64_t bucket = lower; bucket <= upper; ++bucket) {
      float local = 0.0F;
      int count = 0;
      for (int64_t offset = -2; offset <= 2; ++offset) {
        const int64_t sample = std::clamp<int64_t>(
            bucket + offset, first_bucket, last_bucket - 1);
        local += activity.rms[static_cast<size_t>(sample)];
        ++count;
      }
      local /= count;
      const float distance = static_cast<float>(std::abs(bucket - target_bucket)) /
          std::max<int64_t>(1, radius_buckets);
      const float score = local + activity.threshold * 0.35F * distance;
      if (score < best_score) {
        best_score = score;
        best_bucket = bucket;
      }
    }
    boundaries.push_back(best_bucket * ActivityEnvelope::kBucketMs);
  }
  boundaries.push_back(aligned_end);
  for (size_t index = 0; index < phrases.size(); ++index) {
    AddCandidate(lines, boundaries[index], boundaries[index + 1U],
                 std::move(phrases[index]), total_ms);
  }
}

bool AddTokenTimedLines(const SherpaOnnxOfflineRecognizerResult *result,
                        double input_start_seconds, double core_start_seconds,
                        double core_end_seconds, bool last_chunk,
                        int64_t total_ms, std::vector<LyricLine> *lines) {
  if (result == nullptr || result->count <= 0 || result->tokens_arr == nullptr ||
      result->timestamps == nullptr || result->durations == nullptr) {
    return false;
  }
  bool used = false;
  LyricLine current{0, 0, ""};
  const auto flush = [&]() {
    if (!current.text.empty()) {
      AddCandidate(lines, current.start_ms, current.end_ms, std::move(current.text), total_ms);
      current = {0, 0, ""};
      used = true;
    }
  };
  for (int32_t index = 0; index < result->count; ++index) {
    if (result->tokens_arr[index] == nullptr) continue;
    std::string token = result->tokens_arr[index];
    if (token.empty() || (token.size() >= 2U && token[0] == '<' && token[1] == '|')) continue;
    const double relative_start = std::max(0.0F, result->timestamps[index]);
    const double duration = std::max(0.08F, result->durations[index]);
    const double absolute_start = input_start_seconds + relative_start;
    const double absolute_end = absolute_start + duration;
    const double midpoint = (absolute_start + absolute_end) * 0.5;
    if (midpoint < core_start_seconds || (!last_chunk && midpoint >= core_end_seconds)) continue;
    const int64_t start_ms = static_cast<int64_t>(absolute_start * 1000.0);
    const int64_t end_ms = static_cast<int64_t>(absolute_end * 1000.0);
    if (!current.text.empty()) {
      const int64_t gap = start_ms - current.end_ms;
      const bool phrase_complete = EndsPhrase(current.text);
      const bool too_long = current.end_ms - current.start_ms >= 6000 ||
                            Utf8Characters(current.text) >= 72U;
      if (gap >= 650 || phrase_complete || too_long) flush();
    }
    if (current.text.empty()) {
      current.start_ms = start_ms;
      current.end_ms = end_ms;
    } else {
      current.end_ms = std::max(current.end_ms, end_ms);
    }
    current.text += token;
  }
  flush();
  return used;
}

std::vector<LyricLine> FinalizeLines(std::vector<LyricLine> candidates,
                                     const ActivityEnvelope &activity,
                                     int64_t total_ms) {
  std::stable_sort(candidates.begin(), candidates.end(), [](const auto &left, const auto &right) {
    return left.start_ms < right.start_ms;
  });
  std::vector<LyricLine> deduplicated;
  for (auto &candidate : candidates) {
    const double activity_ratio = ActivityRatio(candidate, activity);
    if (IsNonLyricCue(candidate.text) || activity_ratio < 0.04 ||
        (activity_ratio < 0.16 && IsCommonHallucination(candidate.text))) {
      continue;
    }
    SnapToActivity(&candidate, activity, total_ms);
    const int64_t overlap = deduplicated.empty() ? 0 :
        std::min(deduplicated.back().end_ms, candidate.end_ms) -
            std::max(deduplicated.back().start_ms, candidate.start_ms);
    const int64_t shorter_duration = deduplicated.empty() ? 0 :
        std::min(deduplicated.back().end_ms - deduplicated.back().start_ms,
                 candidate.end_ms - candidate.start_ms);
    const int64_t duplicate_overlap = std::min<int64_t>(
        600, std::max<int64_t>(160, shorter_duration / 3));
    if (!deduplicated.empty() && DuplicateText(deduplicated.back().text, candidate.text) &&
        overlap >= duplicate_overlap) {
      LyricLine &previous = deduplicated.back();
      previous.start_ms = std::min(previous.start_ms, candidate.start_ms);
      previous.end_ms = std::max(previous.end_ms, candidate.end_ms);
      if (Utf8Characters(candidate.text) > Utf8Characters(previous.text)) {
        previous.text = std::move(candidate.text);
      }
      continue;
    }
    deduplicated.push_back(std::move(candidate));
  }

  std::vector<LyricLine> result;
  for (auto &line : deduplicated) {
    if (!result.empty() && line.start_ms < result.back().end_ms) {
      const int64_t earliest = result.back().start_ms + 200;
      const int64_t latest = line.end_ms - 200;
      if (latest <= earliest) {
        if (DuplicateText(result.back().text, line.text)) {
          result.back().end_ms = std::max(result.back().end_ms, line.end_ms);
        }
        continue;
      }
      const int64_t boundary = std::clamp(
          (result.back().end_ms + line.start_ms) / 2, earliest, latest);
      result.back().end_ms = boundary;
      line.start_ms = boundary;
    }
    if (line.end_ms - line.start_ms >= 200) result.push_back(std::move(line));
  }
  return result;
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

    std::vector<LyricLine> candidates;
    std::map<std::string, int32_t> detected_languages;
    try {
      const uint64_t sample_rate = static_cast<uint64_t>(reader.sample_rate());
      const uint64_t total_frames = reader.frames();
      const int64_t total_ms = static_cast<int64_t>(total_frames * 1000U / sample_rate);
      const ActivityEnvelope activity = AnalyzeActivity(reader);
      const auto windows = BuildTranscriptionWindows(activity, total_ms);
      const uint64_t context_frames = sample_rate * 750U / 1000U;
      const uint64_t chunk_count = windows.size();

      for (uint64_t chunk_index = 0; chunk_index < chunk_count; ++chunk_index) {
        if (IsCancelled(env, listener, cancelled_method)) {
          throw std::runtime_error("Lyrics transcription was cancelled.");
        }
        const uint64_t core_start = std::min<uint64_t>(
            total_frames, static_cast<uint64_t>(windows[chunk_index].start_ms) * sample_rate / 1000U);
        const uint64_t core_end = std::min<uint64_t>(
            total_frames, static_cast<uint64_t>(windows[chunk_index].end_ms) * sample_rate / 1000U);
        const uint64_t input_start = core_start > context_frames ? core_start - context_frames : 0;
        const uint64_t input_end = std::min(
            total_frames, core_end + (core_end < total_frames ? context_frames : 0U));
        const uint64_t input_frames = input_end - input_start;
        if (input_frames > static_cast<uint64_t>(std::numeric_limits<int32_t>::max())) {
          throw std::runtime_error("A transcription segment exceeds the native sample limit.");
        }
        auto samples = reader.ReadMono(input_start, static_cast<int32_t>(input_frames));
        PrepareForRecognition(&samples, reader.sample_rate());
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
            bool used_segments = AddTokenTimedLines(
                result, input_start_seconds, core_start_seconds, core_end_seconds,
                chunk_index + 1U == chunk_count, total_ms, &candidates);
            if (!used_segments && result->segment_count > 0 && result->segment_texts_arr != nullptr &&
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
                AddActivityAlignedFallback(
                    &candidates, start_ms, end_ms, std::move(text), activity, total_ms);
                used_segments = true;
              }
            }
            if (!used_segments && result->text != nullptr) {
              std::string text = Trim(result->text);
              if (!text.empty()) {
                const int64_t start_ms = static_cast<int64_t>(core_start * 1000U / sample_rate);
                const int64_t end_ms = static_cast<int64_t>(core_end * 1000U / sample_rate);
                AddActivityAlignedFallback(
                    &candidates, start_ms, std::max(start_ms + 250, end_ms),
                    std::move(text), activity, total_ms);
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
      candidates = FinalizeLines(std::move(candidates), activity, total_ms);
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
    for (size_t index = 0; index < candidates.size(); ++index) {
      if (index != 0) json << ',';
      json << "{\"id\":\"line-" << index << "\",\"startMs\":"
           << candidates[index].start_ms << ",\"endMs\":" << candidates[index].end_ms
           << ",\"text\":\"" << EscapeJson(candidates[index].text)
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
