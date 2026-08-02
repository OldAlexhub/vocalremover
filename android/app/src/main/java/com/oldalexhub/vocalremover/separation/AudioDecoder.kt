package com.oldalexhub.vocalremover.separation

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

object AudioDecoder {
  data class Result(val sampleRate: Int, val channels: Int, val frames: Long)

  fun decodeToPcmWav(
    context: Context,
    uri: Uri,
    output: File,
    cancelled: AtomicBoolean,
    progress: (Double) -> Unit,
  ): Result {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    var writer: PcmWavWriter? = null
    try {
      setExtractorSource(context, extractor, uri)
      val trackIndex = (0 until extractor.trackCount).firstOrNull { index ->
        extractor.getTrackFormat(index).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
      } ?: error("The selected media has no decodable audio track.")
      extractor.selectTrack(trackIndex)
      val inputFormat = extractor.getTrackFormat(trackIndex)
      val mime = inputFormat.getString(MediaFormat.KEY_MIME) ?: error("The audio codec is unknown.")
      val durationUs = inputFormat.longOrZero(MediaFormat.KEY_DURATION)
      if (inputFormat.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
        inputFormat.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
      }

      val activeCodec = MediaCodec.createDecoderByType(mime).apply {
        configure(inputFormat, null, null, 0)
        start()
      }
      codec = activeCodec

      val info = MediaCodec.BufferInfo()
      var inputEnded = false
      var outputEnded = false
      var outputSampleRate = 0
      var outputChannels = 0
      var outputEncoding = AudioFormat.ENCODING_PCM_16BIT

      while (!outputEnded) {
        if (cancelled.get()) error("Processing was cancelled.")
        if (!inputEnded) {
          val inputIndex = activeCodec.dequeueInputBuffer(10_000)
          if (inputIndex >= 0) {
            val buffer = activeCodec.getInputBuffer(inputIndex) ?: error("The decoder input buffer is unavailable.")
            val size = extractor.readSampleData(buffer, 0)
            if (size < 0) {
              activeCodec.queueInputBuffer(inputIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputEnded = true
            } else {
              activeCodec.queueInputBuffer(inputIndex, 0, size, extractor.sampleTime, extractor.sampleFlags)
              if (durationUs > 0) progress((extractor.sampleTime.toDouble() / durationUs).coerceIn(0.0, 1.0))
              extractor.advance()
            }
          }
        }

        when (val outputIndex = activeCodec.dequeueOutputBuffer(info, 10_000)) {
          MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
            val format = activeCodec.outputFormat
            outputSampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            outputChannels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            outputEncoding = format.intOrDefault(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
            if (outputChannels !in 1..8 || outputSampleRate <= 0) error("The decoder returned an invalid PCM format.")
            writer = PcmWavWriter(output, outputSampleRate)
          }
          MediaCodec.INFO_TRY_AGAIN_LATER, MediaCodec.INFO_OUTPUT_BUFFERS_CHANGED -> Unit
          else -> if (outputIndex >= 0) {
            if (info.size > 0) {
              val buffer = activeCodec.getOutputBuffer(outputIndex) ?: error("The decoder output buffer is unavailable.")
              buffer.position(info.offset)
              buffer.limit(info.offset + info.size)
              val activeWriter = writer ?: error("The decoder produced audio before its output format.")
              activeWriter.write(buffer.slice().order(ByteOrder.LITTLE_ENDIAN), outputChannels, outputEncoding)
            }
            outputEnded = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
            activeCodec.releaseOutputBuffer(outputIndex, false)
          }
        }
      }

      val activeWriter = writer ?: error("The decoder produced no audio.")
      val frames = activeWriter.finish()
      writer = null
      if (frames == 0L) error("The decoder produced an empty audio stream.")
      progress(1.0)
      return Result(outputSampleRate, minOf(outputChannels, 2), frames)
    } catch (error: Exception) {
      output.delete()
      throw error
    } finally {
      writer?.close()
      try {
        codec?.stop()
      } catch (_: Exception) {
      }
      codec?.release()
      extractor.release()
    }
  }

  private fun setExtractorSource(context: Context, extractor: MediaExtractor, uri: Uri) {
    if (uri.scheme == "file") {
      extractor.setDataSource(requireNotNull(uri.path))
      return
    }
    context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { descriptor ->
      if (descriptor.declaredLength >= 0) {
        extractor.setDataSource(descriptor.fileDescriptor, descriptor.startOffset, descriptor.declaredLength)
      } else {
        extractor.setDataSource(descriptor.fileDescriptor)
      }
    } ?: error("Android could not open the selected media URI.")
  }

  private fun MediaFormat.longOrZero(key: String): Long = if (containsKey(key)) getLong(key) else 0L
  private fun MediaFormat.intOrDefault(key: String, fallback: Int): Int = if (containsKey(key)) getInteger(key) else fallback

  private class PcmWavWriter(file: File, private val sampleRate: Int) {
    private val output = RandomAccessFile(file, "rw")
    private var frames = 0L

    init {
      output.setLength(0)
      output.writeBytes("RIFF")
      writeIntLe(0)
      output.writeBytes("WAVEfmt ")
      writeIntLe(16)
      writeShortLe(1)
      writeShortLe(2)
      writeIntLe(sampleRate)
      writeIntLe(sampleRate * 4)
      writeShortLe(4)
      writeShortLe(16)
      output.writeBytes("data")
      writeIntLe(0)
    }

    fun write(buffer: ByteBuffer, sourceChannels: Int, encoding: Int) {
      val bytesPerSample = when (encoding) {
        AudioFormat.ENCODING_PCM_8BIT -> 1
        AudioFormat.ENCODING_PCM_16BIT -> 2
        AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3
        AudioFormat.ENCODING_PCM_32BIT, AudioFormat.ENCODING_PCM_FLOAT -> 4
        else -> error("Android returned unsupported PCM encoding $encoding.")
      }
      val frameCount = buffer.remaining() / (bytesPerSample * sourceChannels)
      val converted = ByteBuffer.allocate(frameCount * 4).order(ByteOrder.LITTLE_ENDIAN)
      repeat(frameCount) {
        var left = 0f
        var right = 0f
        repeat(sourceChannels) { channel ->
          val sample = readSample(buffer, encoding)
          if (channel == 0) left = sample
          if (channel == 1) right = sample
        }
        if (sourceChannels == 1) right = left
        converted.putShort((left.coerceIn(-1f, 1f) * 32767f).roundToInt().toShort())
        converted.putShort((right.coerceIn(-1f, 1f) * 32767f).roundToInt().toShort())
      }
      output.write(converted.array())
      frames += frameCount
    }

    fun finish(): Long {
      val dataBytes = frames * 4
      if (dataBytes > UInt.MAX_VALUE.toLong() - 36) error("Decoded audio exceeds the RIFF/WAV 4 GB limit.")
      output.seek(4)
      writeIntLe((dataBytes + 36).toInt())
      output.seek(40)
      writeIntLe(dataBytes.toInt())
      output.fd.sync()
      output.close()
      return frames
    }

    fun close() = output.close()

    private fun readSample(buffer: ByteBuffer, encoding: Int): Float = when (encoding) {
      AudioFormat.ENCODING_PCM_8BIT -> ((buffer.get().toInt() and 0xff) - 128) / 128f
      AudioFormat.ENCODING_PCM_16BIT -> buffer.short / 32768f
      AudioFormat.ENCODING_PCM_24BIT_PACKED -> {
        val b0 = buffer.get().toInt() and 0xff
        val b1 = buffer.get().toInt() and 0xff
        val b2 = buffer.get().toInt()
        ((b0 or (b1 shl 8) or (b2 shl 16)) / 8_388_608f)
      }
      AudioFormat.ENCODING_PCM_32BIT -> buffer.int / 2_147_483_648f
      AudioFormat.ENCODING_PCM_FLOAT -> buffer.float
      else -> 0f
    }

    private fun writeShortLe(value: Int) {
      output.write(value and 0xff)
      output.write(value ushr 8 and 0xff)
    }

    private fun writeIntLe(value: Int) {
      output.write(value and 0xff)
      output.write(value ushr 8 and 0xff)
      output.write(value ushr 16 and 0xff)
      output.write(value ushr 24 and 0xff)
    }
  }
}
