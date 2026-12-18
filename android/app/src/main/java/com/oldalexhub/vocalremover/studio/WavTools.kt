package com.oldalexhub.vocalremover.studio

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.tanh

internal data class StemFile(val id: String, val label: String, val file: File)

internal data class StemMix(
  val volume: Float = 1f,
  val pan: Float = 0f,
  val mute: Boolean = false,
  val solo: Boolean = false,
)

internal data class MixConfig(
  val stems: Map<String, StemMix>,
  val masterVolume: Float,
  val speed: Float,
  val loopEnabled: Boolean,
  val loopStartMs: Long,
  val loopEndMs: Long,
) {
  companion object {
    fun default(available: List<StemFile>) = MixConfig(
      stems = available.associate { it.id to StemMix() },
      masterVolume = 1f,
      speed = 1f,
      loopEnabled = false,
      loopStartMs = 0,
      loopEndMs = Long.MAX_VALUE,
    )

    fun parse(value: String, available: List<StemFile>): MixConfig {
      val json = JSONObject(value)
      val stemJson = json.optJSONObject("stems") ?: JSONObject()
      val mixes = available.associate { stem ->
        val item = stemJson.optJSONObject(stem.id) ?: JSONObject()
        stem.id to StemMix(
          volume = item.optDouble("volume", 1.0).toFloat().coerceIn(0f, 1.5f),
          pan = item.optDouble("pan", 0.0).toFloat().coerceIn(-1f, 1f),
          mute = item.optBoolean("mute", false),
          solo = item.optBoolean("solo", false),
        )
      }
      val loopEnabled = json.optBoolean("loopEnabled", false)
      val loopStartMs = json.optLong("loopStartMs", 0).coerceAtLeast(0)
      val loopEndMs = json.optLong("loopEndMs", Long.MAX_VALUE).coerceAtLeast(1)
      require(!loopEnabled || loopEndMs > loopStartMs) {
        "The loop end must be after the loop start."
      }
      return MixConfig(
        stems = mixes,
        masterVolume = json.optDouble("masterVolume", 1.0).toFloat().coerceIn(0f, 1.5f),
        speed = json.optDouble("speed", 1.0).toFloat().coerceIn(0.5f, 1.5f),
        loopEnabled = loopEnabled,
        loopStartMs = loopStartMs,
        loopEndMs = loopEndMs,
      )
    }
  }

  fun toJson(available: List<StemFile>): JSONObject = JSONObject()
    .put("schemaVersion", 1)
    .put("masterVolume", masterVolume.toDouble())
    .put("speed", speed.toDouble())
    .put("loopEnabled", loopEnabled)
    .put("loopStartMs", loopStartMs)
    .put("loopEndMs", loopEndMs)
    .put("stems", JSONObject().also { all ->
      available.forEach { stem ->
        val mix = stems[stem.id] ?: StemMix()
        all.put(
          stem.id,
          JSONObject()
            .put("volume", mix.volume.toDouble())
            .put("pan", mix.pan.toDouble())
            .put("mute", mix.mute)
            .put("solo", mix.solo),
        )
      }
    })
}

internal class Pcm16WavReader(val file: File) : AutoCloseable {
  private val input = RandomAccessFile(file, "r")
  val sampleRate: Int
  val channels: Int
  val frames: Long
  private val dataOffset: Long
  private val blockAlign: Int

  init {
    require(file.isFile) { "Missing WAV stem: ${file.name}" }
    require(readAscii(4) == "RIFF") { "${file.name} is not a RIFF WAV file." }
    readUInt32()
    require(readAscii(4) == "WAVE") { "${file.name} has an invalid WAV header." }
    var rate = 0
    var channelCount = 0
    var align = 0
    var bits = 0
    var format = 0
    var offset = -1L
    var dataBytes = 0L
    while (input.filePointer + 8 <= input.length()) {
      val id = readAscii(4)
      val size = readUInt32()
      val payload = input.filePointer
      when (id) {
        "fmt " -> {
          format = readUInt16()
          channelCount = readUInt16()
          rate = readUInt32().toInt()
          readUInt32()
          align = readUInt16()
          bits = readUInt16()
        }
        "data" -> {
          offset = payload
          dataBytes = size
        }
      }
      input.seek(payload + size + (size and 1L))
      if (offset >= 0 && rate > 0) break
    }
    require(format == 1 && bits == 16 && channelCount in 1..2 && rate > 0 && align > 0 && offset >= 0) {
      "${file.name} must be mono/stereo 16-bit PCM WAV."
    }
    sampleRate = rate
    channels = channelCount
    blockAlign = align
    dataOffset = offset
    frames = dataBytes / align
  }

  fun seek(frame: Long) {
    input.seek(dataOffset + frame.coerceIn(0, frames) * blockAlign)
  }

  fun readStereo(target: ShortArray, requestedFrames: Int): Int {
    require(target.size >= requestedFrames * 2)
    val remaining = ((input.length() - input.filePointer) / blockAlign).coerceAtLeast(0).toInt()
    val count = minOf(requestedFrames, remaining)
    for (frame in 0 until count) {
      val left = readInt16().toShort()
      val right = if (channels == 2) readInt16().toShort() else left
      target[frame * 2] = left
      target[frame * 2 + 1] = right
    }
    return count
  }

  override fun close() = input.close()

  private fun readAscii(length: Int): String {
    val bytes = ByteArray(length)
    input.readFully(bytes)
    return bytes.toString(Charsets.US_ASCII)
  }

  private fun readUInt16(): Int {
    val low = input.readUnsignedByte()
    return low or (input.readUnsignedByte() shl 8)
  }

  private fun readInt16(): Int {
    val value = readUInt16()
    return if (value and 0x8000 != 0) value - 0x10000 else value
  }

  private fun readUInt32(): Long =
    input.readUnsignedByte().toLong() or
      (input.readUnsignedByte().toLong() shl 8) or
      (input.readUnsignedByte().toLong() shl 16) or
      (input.readUnsignedByte().toLong() shl 24)
}

internal object WavTools {
  private const val MIX_BUFFER_FRAMES = 2048

  fun waveform(file: File, points: Int = 240): JSONArray {
    Pcm16WavReader(file).use { reader ->
      val result = FloatArray(points)
      val samples = ShortArray(MIX_BUFFER_FRAMES * 2)
      reader.seek(0)
      var cursor = 0L
      while (cursor < reader.frames) {
        val count = reader.readStereo(samples, minOf(MIX_BUFFER_FRAMES.toLong(), reader.frames - cursor).toInt())
        if (count <= 0) break
        repeat(count) { index ->
          val bucket = ((cursor + index) * points / reader.frames).toInt().coerceIn(0, points - 1)
          val peak = maxOf(abs(samples[index * 2].toInt()), abs(samples[index * 2 + 1].toInt())) / 32768f
          if (peak > result[bucket]) result[bucket] = peak
        }
        cursor += count
      }
      return JSONArray().also { array -> result.forEach { array.put(it.toDouble()) } }
    }
  }

  fun mixToWav(
    stems: List<StemFile>,
    config: MixConfig,
    destination: File,
    cancelled: () -> Boolean = { false },
    progress: (Double) -> Unit = {},
  ) {
    require(stems.isNotEmpty()) { "No stems are available for mixing." }
    val readers = stems.map { Pcm16WavReader(it.file) }
    try {
      val sampleRate = readers.first().sampleRate
      val totalFrames = readers.minOf { it.frames }
      require(readers.all { it.sampleRate == sampleRate }) { "Stem sample rates do not match." }
      val writer = Pcm16WavWriter(destination, sampleRate)
      try {
        val buffers = readers.map { ShortArray(MIX_BUFFER_FRAMES * 2) }
        val output = ShortArray(MIX_BUFFER_FRAMES * 2)
        readers.forEach { it.seek(0) }
        var written = 0L
        while (written < totalFrames) {
          if (cancelled()) error("Mix export was cancelled.")
          val frames = minOf(MIX_BUFFER_FRAMES.toLong(), totalFrames - written).toInt()
          readers.forEachIndexed { index, reader ->
            if (reader.readStereo(buffers[index], frames) != frames) error("A stem ended unexpectedly.")
          }
          mixFrames(stems, buffers, config, output, frames)
          writer.append(output, frames)
          written += frames
          progress(written.toDouble() / totalFrames)
        }
        writer.finish()
      } finally {
        writer.close()
      }
    } catch (error: Exception) {
      destination.delete()
      throw error
    } finally {
      readers.forEach { it.close() }
    }
  }

  fun mixToM4a(
    stems: List<StemFile>,
    config: MixConfig,
    destination: File,
    cancelled: () -> Boolean = { false },
    progress: (Double) -> Unit = {},
  ) {
    require(stems.isNotEmpty()) { "No stems are available for mixing." }
    val readers = stems.map { Pcm16WavReader(it.file) }
    try {
      val sampleRate = readers.first().sampleRate
      val totalFrames = readers.minOf { it.frames }
      require(readers.all { it.sampleRate == sampleRate }) { "Stem sample rates do not match." }
      val buffers = readers.map { ShortArray(MIX_BUFFER_FRAMES * 2) }.toMutableList()
      readers.forEach { it.seek(0) }
      var renderedFrames = 0L
      AacM4aEncoder.encodeStereo(
        sampleRate = sampleRate,
        totalFrames = totalFrames,
        destination = destination,
        cancelled = cancelled,
        progress = progress,
      ) { output, requestedFrames ->
        val frameCount = minOf(requestedFrames.toLong(), totalFrames - renderedFrames).toInt()
        if (frameCount <= 0) return@encodeStereo 0
        readers.forEachIndexed { index, reader ->
          if (buffers[index].size < frameCount * 2) buffers[index] = ShortArray(frameCount * 2)
          if (reader.readStereo(buffers[index], frameCount) != frameCount) error("A stem ended unexpectedly.")
        }
        mixFrames(stems, buffers, config, output, frameCount)
        renderedFrames += frameCount
        frameCount
      }
    } catch (error: Exception) {
      destination.delete()
      throw error
    } finally {
      readers.forEach { it.close() }
    }
  }

  fun mixFrames(
    stems: List<StemFile>,
    buffers: List<ShortArray>,
    config: MixConfig,
    output: ShortArray,
    frames: Int,
  ) {
    val solo = stems.any { config.stems[it.id]?.solo == true }
    repeat(frames) { frame ->
      var left = 0f
      var right = 0f
      stems.forEachIndexed { index, stem ->
        val mix = config.stems[stem.id] ?: StemMix()
        val audible = !mix.mute && (!solo || mix.solo)
        if (audible) {
          val leftGain = mix.volume * if (mix.pan > 0f) 1f - mix.pan else 1f
          val rightGain = mix.volume * if (mix.pan < 0f) 1f + mix.pan else 1f
          left += buffers[index][frame * 2] / 32768f * leftGain
          right += buffers[index][frame * 2 + 1] / 32768f * rightGain
        }
      }
      output[frame * 2] = (tanh(left * config.masterVolume) * 32767f).roundToInt().toShort()
      output[frame * 2 + 1] = (tanh(right * config.masterVolume) * 32767f).roundToInt().toShort()
    }
  }

  fun zipProject(project: File, stems: List<StemFile>, destination: File) {
    ZipOutputStream(destination.outputStream().buffered()).use { zip ->
      stems.forEach { stem -> addToZip(zip, stem.file, stem.file.name) }
      val lyricsFile = File(project, "lyrics.json")
      val lyrics = lyricsFile.takeIf(File::isFile)?.let { file ->
        addToZip(zip, file, file.name)
        runCatching { JSONObject(file.readText(Charsets.UTF_8)) }.getOrNull()
      }
      listOf("txt", "lrc", "srt").forEach { format ->
        val existing = File(project, "lyrics.$format")
        if (existing.isFile) {
          addToZip(zip, existing, existing.name)
        } else if (lyrics != null) {
          addTextToZip(zip, "lyrics.$format", formatLyrics(lyrics, format))
        }
      }
      File(project, "mix-preset.json").takeIf(File::isFile)?.let {
        addToZip(zip, it, it.name)
      }
    }
  }

  private fun addToZip(zip: ZipOutputStream, file: File, name: String) {
    zip.putNextEntry(ZipEntry(name))
    file.inputStream().buffered().use { it.copyTo(zip, 128 * 1024) }
    zip.closeEntry()
  }

  private fun addTextToZip(zip: ZipOutputStream, name: String, contents: String) {
    zip.putNextEntry(ZipEntry(name))
    zip.write(contents.toByteArray(Charsets.UTF_8))
    zip.closeEntry()
  }

  private fun formatLyrics(document: JSONObject, format: String): String {
    val lines = document.optJSONArray("lines") ?: JSONArray()
    val values = (0 until lines.length()).mapNotNull(lines::optJSONObject)
    val display: (JSONObject) -> String = { line ->
      val text = line.optString("text", "").trim()
      if (line.optBoolean("instrumental", false) && text.isBlank()) "[Instrumental]" else text
    }
    return when (format) {
      "lrc" -> buildList {
        add("[ti:${escapeLrc(document.optString("title", "Lyrics"))}]")
        document.optString("artist", "").takeIf(String::isNotBlank)?.let { add("[ar:${escapeLrc(it)}]") }
        document.optString("album", "").takeIf(String::isNotBlank)?.let { add("[al:${escapeLrc(it)}]") }
        add("[la:${document.optString("languageCode", "und")}]")
        add("[by:Vocal Remover - Old Alex Hub]")
        values.forEach { line -> add("[${lrcTime(line.optLong("startMs"))}]${display(line)}") }
      }.joinToString("\n", postfix = "\n")
      "srt" -> values.mapIndexed { index, line ->
        "${index + 1}\n${srtTime(line.optLong("startMs"))} --> ${srtTime(line.optLong("endMs"))}\n${display(line)}"
      }.joinToString("\n\n", postfix = "\n")
      else -> buildList {
        add(document.optString("title", "Lyrics"))
        document.optString("artist", "").takeIf(String::isNotBlank)?.let { add("Artist: $it") }
        add("Language: ${document.optString("languageCode", "und")}")
        add("")
        values.forEach { add(display(it)) }
      }.joinToString("\n", postfix = "\n")
    }
  }

  private fun escapeLrc(value: String) = value.replace(']', ')').replace('\n', ' ').trim()

  private fun lrcTime(milliseconds: Long): String {
    val hundredths = milliseconds.coerceAtLeast(0) / 10
    return "%02d:%02d.%02d".format(
      java.util.Locale.ROOT,
      hundredths / 6000,
      hundredths % 6000 / 100,
      hundredths % 100,
    )
  }

  private fun srtTime(milliseconds: Long): String {
    val value = milliseconds.coerceAtLeast(0)
    return "%02d:%02d:%02d,%03d".format(
      java.util.Locale.ROOT,
      value / 3_600_000,
      value % 3_600_000 / 60_000,
      value % 60_000 / 1000,
      value % 1000,
    )
  }
}

internal class Pcm16WavWriter(private val file: File, private val sampleRate: Int) : AutoCloseable {
  private val output = RandomAccessFile(file, "rw")
  private var frames = 0L
  private var finished = false

  init {
    output.setLength(0)
    output.writeBytes("RIFF")
    writeInt(0)
    output.writeBytes("WAVEfmt ")
    writeInt(16)
    writeShort(1)
    writeShort(2)
    writeInt(sampleRate)
    writeInt(sampleRate * 4)
    writeShort(4)
    writeShort(16)
    output.writeBytes("data")
    writeInt(0)
  }

  fun append(samples: ShortArray, frameCount: Int) {
    repeat(frameCount * 2) { value -> writeShort(samples[value].toInt()) }
    frames += frameCount
  }

  fun finish() {
    val bytes = frames * 4
    require(bytes <= UInt.MAX_VALUE.toLong() - 36) { "The WAV export exceeds the 4 GB RIFF limit." }
    output.seek(4)
    writeInt((bytes + 36).toInt())
    output.seek(40)
    writeInt(bytes.toInt())
    output.fd.sync()
    finished = true
    output.close()
  }

  override fun close() {
    if (!finished) runCatching { output.close() }
  }

  private fun writeShort(value: Int) {
    output.write(value and 0xff)
    output.write(value ushr 8 and 0xff)
  }

  private fun writeInt(value: Int) {
    output.write(value and 0xff)
    output.write(value ushr 8 and 0xff)
    output.write(value ushr 16 and 0xff)
    output.write(value ushr 24 and 0xff)
  }
}
