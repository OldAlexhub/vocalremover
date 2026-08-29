package com.oldalexhub.vocalremover.studio

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteOrder
import java.util.Locale

internal enum class AudioExportFormat(
  val id: String,
  val extension: String,
  val mimeType: String,
) {
  WAV("wav", "wav", "audio/wav"),
  M4A("m4a", "m4a", "audio/mp4");

  companion object {
    fun parse(value: String): AudioExportFormat = entries.firstOrNull { it.id == value.lowercase(Locale.ROOT) }
      ?: error("Unsupported audio export format '$value'.")
  }
}

internal object AacM4aEncoder {
  const val BIT_RATE = 192_000
  private const val CHANNELS = 2
  private const val BYTES_PER_FRAME = CHANNELS * 2
  private const val CODEC_TIMEOUT_US = 10_000L

  fun encodeWav(
    source: File,
    destination: File,
    cancelled: () -> Boolean = { false },
    progress: (Double) -> Unit = {},
  ) {
    Pcm16WavReader(source).use { reader ->
      encodeStereo(
        sampleRate = reader.sampleRate,
        totalFrames = reader.frames,
        destination = destination,
        cancelled = cancelled,
        progress = progress,
        readFrames = reader::readStereo,
      )
    }
  }

  fun encodeStereo(
    sampleRate: Int,
    totalFrames: Long,
    destination: File,
    cancelled: () -> Boolean = { false },
    progress: (Double) -> Unit = {},
    readFrames: (target: ShortArray, requestedFrames: Int) -> Int,
  ) {
    require(sampleRate in 8_000..48_000) { "AAC export requires a sample rate from 8 to 48 kHz." }
    require(totalFrames > 0) { "AAC export has no audio frames." }
    destination.parentFile?.mkdirs()
    if (destination.exists() && !destination.delete()) error("The previous M4A export could not be replaced.")

    var codec: MediaCodec? = null
    var muxer: MediaMuxer? = null
    var codecStarted = false
    var muxerStarted = false
    var completed = false

    try {
      val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, sampleRate, CHANNELS).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, BIT_RATE)
        setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16 * 1024)
      }
      codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC).apply {
        configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        start()
      }
      codecStarted = true
      muxer = MediaMuxer(destination.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)

      val bufferInfo = MediaCodec.BufferInfo()
      var trackIndex = -1
      var queuedFrames = 0L
      var inputEnded = false
      var outputEnded = false
      var samples = ShortArray(0)

      while (!outputEnded) {
        if (!inputEnded) {
          if (cancelled()) error("M4A export was cancelled.")
          val inputIndex = codec.dequeueInputBuffer(CODEC_TIMEOUT_US)
          if (inputIndex >= 0) {
            val input = codec.getInputBuffer(inputIndex) ?: error("The AAC encoder input buffer is unavailable.")
            input.clear()
            input.order(ByteOrder.LITTLE_ENDIAN)
            val requestedFrames = input.remaining() / BYTES_PER_FRAME
            if (samples.size < requestedFrames * CHANNELS) samples = ShortArray(requestedFrames * CHANNELS)
            val frameCount = readFrames(samples, requestedFrames)
            require(frameCount in 0..requestedFrames) { "The PCM source returned an invalid frame count." }
            val presentationTimeUs = queuedFrames * 1_000_000L / sampleRate
            if (frameCount == 0) {
              codec.queueInputBuffer(
                inputIndex,
                0,
                0,
                presentationTimeUs,
                MediaCodec.BUFFER_FLAG_END_OF_STREAM,
              )
              inputEnded = true
            } else {
              repeat(frameCount * CHANNELS) { index -> input.putShort(samples[index]) }
              codec.queueInputBuffer(
                inputIndex,
                0,
                frameCount * BYTES_PER_FRAME,
                presentationTimeUs,
                0,
              )
              queuedFrames += frameCount
              progress((queuedFrames.toDouble() / totalFrames).coerceIn(0.0, 1.0))
            }
          }
        }

        when (val outputIndex = codec.dequeueOutputBuffer(bufferInfo, CODEC_TIMEOUT_US)) {
          MediaCodec.INFO_TRY_AGAIN_LATER -> Unit
          MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
            check(!muxerStarted) { "The AAC encoder changed format more than once." }
            trackIndex = muxer.addTrack(codec.outputFormat)
            muxer.start()
            muxerStarted = true
          }
          else -> if (outputIndex >= 0) {
            val output = codec.getOutputBuffer(outputIndex)
              ?: error("The AAC encoder output buffer is unavailable.")
            if (bufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0) bufferInfo.size = 0
            if (bufferInfo.size > 0) {
              check(muxerStarted && trackIndex >= 0) { "The M4A muxer did not receive an AAC output format." }
              output.position(bufferInfo.offset)
              output.limit(bufferInfo.offset + bufferInfo.size)
              muxer.writeSampleData(trackIndex, output, bufferInfo)
            }
            outputEnded = bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
            codec.releaseOutputBuffer(outputIndex, false)
          }
        }
      }

      codec.stop()
      codecStarted = false
      muxer.stop()
      muxerStarted = false
      require(destination.isFile && destination.length() > 0) { "The AAC encoder produced an empty M4A file." }
      progress(1.0)
      completed = true
    } finally {
      if (codecStarted) runCatching { codec?.stop() }
      runCatching { codec?.release() }
      if (muxerStarted) runCatching { muxer?.stop() }
      runCatching { muxer?.release() }
      if (!completed) destination.delete()
    }
  }
}
