package com.oldalexhub.vocalremover.studio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.PlaybackParams
import android.os.Build
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

internal class NativeMixerEngine(
  private val stems: List<StemFile>,
  initialConfig: MixConfig,
  startMs: Long,
  private val onPosition: (positionMs: Long, durationMs: Long, playing: Boolean) -> Unit,
  private val onError: (String) -> Unit,
) {
  private val running = AtomicBoolean(true)
  private val paused = AtomicBoolean(false)
  private val config = AtomicReference(initialConfig)
  private val pendingSeek = AtomicLong(-1)
  private val thread = Thread({ playback(startMs) }, "VocalRemover-Mixer")
  @Volatile private var track: AudioTrack? = null

  fun start() = thread.start()

  fun update(next: MixConfig) {
    config.set(next)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      track?.runCatching {
        playbackParams = PlaybackParams().setSpeed(next.speed)
      }?.onFailure { onError(it.message ?: "Android could not change playback speed.") }
    }
  }

  fun pause() {
    paused.set(true)
    track?.runCatching { pause() }
      ?.onFailure { onError(it.message ?: "Android could not pause playback.") }
  }

  fun resume() {
    paused.set(false)
    track?.runCatching { play() }
      ?.onFailure { onError(it.message ?: "Android could not resume playback.") }
  }

  fun seek(positionMs: Long) {
    pendingSeek.set(positionMs.coerceAtLeast(0))
  }

  fun stop() {
    running.set(false)
    paused.set(false)
    track?.runCatching { stop() }
    if (thread.isAlive) thread.join(1_500)
  }

  private fun playback(startMs: Long) {
    val readers = stems.map { Pcm16WavReader(it.file) }
    try {
      val sampleRate = readers.first().sampleRate
      val totalFrames = readers.minOf { it.frames }
      require(readers.all { it.sampleRate == sampleRate }) { "Stem sample rates do not match." }
      val durationMs = totalFrames * 1000 / sampleRate
      val minimum = AudioTrack.getMinBufferSize(
        sampleRate,
        AudioFormat.CHANNEL_OUT_STEREO,
        AudioFormat.ENCODING_PCM_16BIT,
      ).coerceAtLeast(16_384)
      val audioTrack = AudioTrack.Builder()
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build(),
        )
        .setAudioFormat(
          AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(sampleRate)
            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
            .build(),
        )
        .setBufferSizeInBytes(minimum * 2)
        .setTransferMode(AudioTrack.MODE_STREAM)
        .build()
      track = audioTrack
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        audioTrack.playbackParams = PlaybackParams().setSpeed(config.get().speed)
      }
      var cursor = (startMs * sampleRate / 1000).coerceIn(0, totalFrames)
      readers.forEach { it.seek(cursor) }
      val buffers = readers.map { ShortArray(4096) }
      val output = ShortArray(4096)
      audioTrack.play()
      var lastEvent = 0L
      while (running.get() && cursor < totalFrames) {
        val seekMs = pendingSeek.getAndSet(-1)
        if (seekMs >= 0) {
          cursor = (seekMs * sampleRate / 1000).coerceIn(0, totalFrames)
          audioTrack.pause()
          audioTrack.flush()
          readers.forEach { it.seek(cursor) }
          if (!paused.get()) audioTrack.play()
        }
        while (paused.get() && running.get()) Thread.sleep(25)
        if (!running.get()) break
        val active = config.get()
        if (active.loopEnabled && cursor * 1000 / sampleRate >= active.loopEndMs) {
          cursor = (active.loopStartMs * sampleRate / 1000).coerceIn(0, totalFrames)
          audioTrack.pause()
          audioTrack.flush()
          readers.forEach { it.seek(cursor) }
          audioTrack.play()
        }
        val frames = minOf(2048L, totalFrames - cursor).toInt()
        readers.forEachIndexed { index, reader ->
          if (reader.readStereo(buffers[index], frames) != frames) error("A stem ended unexpectedly.")
        }
        WavTools.mixFrames(stems, buffers, active, output, frames)
        var offset = 0
        val shorts = frames * 2
        while (offset < shorts && running.get()) {
          val written = audioTrack.write(output, offset, shorts - offset, AudioTrack.WRITE_BLOCKING)
          if (written < 0) error("Android AudioTrack write failed ($written).")
          offset += written
        }
        cursor += frames
        val now = System.currentTimeMillis()
        if (now - lastEvent >= 100) {
          onPosition(cursor * 1000 / sampleRate, durationMs, true)
          lastEvent = now
        }
      }
      onPosition(cursor * 1000 / sampleRate, durationMs, false)
      audioTrack.runCatching { stop() }
      audioTrack.release()
      track = null
    } catch (error: Exception) {
      onError(error.message ?: "Native synchronized playback failed.")
      onPosition(startMs, 0, false)
    } finally {
      track?.runCatching { stop() }
      track?.runCatching { release() }
      track = null
      readers.forEach { it.close() }
    }
  }
}
