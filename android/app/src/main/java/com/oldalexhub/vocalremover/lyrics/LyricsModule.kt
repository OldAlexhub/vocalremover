package com.oldalexhub.vocalremover.lyrics

import android.app.Activity
import android.content.Intent
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class LyricsModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), ActivityEventListener {
  companion object {
    private const val EXPORT_LYRICS_REQUEST = 4219
    private const val MAX_EXPORT_BYTES = 5 * 1024 * 1024
  }

  private data class PendingExport(val bytes: ByteArray, val name: String, val promise: Promise)

  private val executor = Executors.newSingleThreadExecutor()
  private val modelCancelled = AtomicBoolean(false)
  private val transcriptionCancelled = AtomicBoolean(false)
  private val modelBusy = AtomicBoolean(false)
  private val transcriptionBusy = AtomicBoolean(false)
  private val mainHandler = Handler(Looper.getMainLooper())
  private var pendingExport: PendingExport? = null
  private var player: MediaPlayer? = null
  private var playbackGeneration = 0
  private var playbackEnded = false

  init {
    context.addActivityEventListener(this)
  }

  override fun getName(): String = "LyricsModule"

  @ReactMethod
  fun getLyricsModelStatus(promise: Promise) {
    executor.execute {
      try {
        promise.resolve(statusMap(TranscriptionModelManager.status(context)))
      } catch (error: Exception) {
        promise.reject("LYRICS_MODEL_STATUS_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun downloadLyricsModel(promise: Promise) {
    if (!modelBusy.compareAndSet(false, true)) {
      promise.reject("LYRICS_MODEL_BUSY", "A lyrics model operation is already running.")
      return
    }
    executor.execute {
      try {
        TranscriptionModelManager.download(context, modelCancelled) { downloaded, total, phase ->
          emit("lyricsModelDownloadProgress", Arguments.createMap().apply {
            putDouble("downloadedBytes", downloaded.toDouble())
            putDouble("totalBytes", total.toDouble())
            putDouble("progress", if (total > 0) downloaded.toDouble() / total else 0.0)
            putString("phase", phase)
          })
        }
        promise.resolve(statusMap(TranscriptionModelManager.status(context, verifyHashes = true)))
      } catch (error: Exception) {
        promise.reject("LYRICS_MODEL_DOWNLOAD_FAILED", error.message, error)
      } finally {
        modelBusy.set(false)
      }
    }
  }

  @ReactMethod
  fun cancelLyricsModelDownload() {
    modelCancelled.set(true)
  }

  @ReactMethod
  fun deleteLyricsModel(promise: Promise) {
    if (modelBusy.get() || transcriptionBusy.get()) {
      promise.reject("LYRICS_ENGINE_BUSY", "Wait for the current lyrics operation to finish.")
      return
    }
    executor.execute {
      try {
        TranscriptionModelManager.delete(context)
        promise.resolve(statusMap(TranscriptionModelManager.status(context)))
      } catch (error: Exception) {
        promise.reject("LYRICS_MODEL_DELETE_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun transcribeLyrics(projectId: String, languageCode: String, promise: Promise) {
    if (!transcriptionBusy.compareAndSet(false, true)) {
      promise.reject("TRANSCRIPTION_BUSY", "Another lyrics transcription is already running.")
      return
    }
    executor.execute {
      try {
        val result = LyricsEngine.transcribe(
          context,
          projectId,
          languageCode,
          transcriptionCancelled,
        ) { progress ->
          emit("lyricsTranscriptionProgress", Arguments.createMap().apply {
            putDouble("progress", progress)
            putString("phase", "Transcribing isolated vocals")
          })
        }
        promise.resolve(result.toString())
      } catch (error: Exception) {
        promise.reject("TRANSCRIPTION_FAILED", error.message, error)
      } finally {
        transcriptionBusy.set(false)
      }
    }
  }

  @ReactMethod
  fun cancelLyricsTranscription() {
    transcriptionCancelled.set(true)
  }

  @ReactMethod
  fun getLyrics(projectId: String, promise: Promise) {
    executor.execute {
      try {
        promise.resolve(LyricsEngine.get(context, projectId)?.toString())
      } catch (error: Exception) {
        promise.reject("LYRICS_READ_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun saveLyrics(projectId: String, documentJson: String, promise: Promise) {
    executor.execute {
      try {
        promise.resolve(LyricsEngine.save(context, projectId, documentJson).toString())
      } catch (error: Exception) {
        promise.reject("LYRICS_SAVE_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun exportLyrics(projectId: String, formatValue: String, content: String, promise: Promise) {
    val activity = context.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The Android activity is unavailable.")
      return
    }
    if (pendingExport != null) {
      promise.reject("LYRICS_EXPORT_BUSY", "Another lyrics save dialog is already open.")
      return
    }
    try {
      val document = LyricsEngine.get(context, projectId)
        ?: error("Save the generated lyrics before exporting them.")
      val format = formatValue.lowercase(Locale.ROOT)
      val mime = when (format) {
        "txt", "lrc" -> "text/plain"
        "srt" -> "application/x-subrip"
        else -> error("Unsupported lyrics format: $formatValue")
      }
      val bytes = content.toByteArray(Charsets.UTF_8)
      if (bytes.isEmpty() || bytes.size > MAX_EXPORT_BYTES) error("The lyrics export has an invalid size.")
      val safeTitle = document.optString("title", "lyrics")
        .replace(Regex("[\\\\/:*?\"<>|]"), "_")
        .trim()
        .ifBlank { "lyrics" }
        .take(100)
      val name = "$safeTitle.$format"
      pendingExport = PendingExport(bytes, name, promise)
      activity.startActivityForResult(
        Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
          addCategory(Intent.CATEGORY_OPENABLE)
          type = mime
          putExtra(Intent.EXTRA_TITLE, name)
        },
        EXPORT_LYRICS_REQUEST,
      )
    } catch (error: Exception) {
      pendingExport = null
      promise.reject("LYRICS_EXPORT_OPEN_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun playLyricsLine(
    projectId: String,
    startMsValue: Double,
    endMsValue: Double,
    speedValue: Double,
    loop: Boolean,
    promise: Promise,
  ) {
    executor.execute {
      try {
        val source = LyricsEngine.vocalsFile(context, projectId)
        val startMs = startMsValue.toLong().coerceAtLeast(0)
        val endMs = endMsValue.toLong()
        val speed = speedValue.toFloat().coerceIn(0.5f, 1.5f)
        if (endMs <= startMs) error("The selected lyric line has an invalid playback range.")
        context.runOnUiQueueThread {
          startPlayback(source.absolutePath, startMs, endMs, speed, loop, promise)
        }
      } catch (error: Exception) {
        promise.reject("LYRICS_PLAYBACK_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun playLyricsTimeline(
    projectId: String,
    startMsValue: Double,
    speedValue: Double,
    promise: Promise,
  ) {
    executor.execute {
      try {
        val source = LyricsEngine.vocalsFile(context, projectId)
        val startMs = startMsValue.toLong().coerceAtLeast(0)
        val speed = speedValue.toFloat().coerceIn(0.5f, 1.5f)
        context.runOnUiQueueThread {
          startPlayback(source.absolutePath, startMs, Long.MAX_VALUE, speed, false, promise)
        }
      } catch (error: Exception) {
        promise.reject("LYRICS_PLAYBACK_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun pauseLyricsPlayback() {
    mainHandler.post {
      playbackEnded = false
      player?.takeIf { it.isPlaying }?.pause()
      emitPlaybackState()
    }
  }

  @ReactMethod
  fun resumeLyricsPlayback() {
    mainHandler.post {
      playbackEnded = false
      player?.start()
      emitPlaybackState()
    }
  }

  @ReactMethod
  fun seekLyricsPlayback(positionMs: Double) {
    mainHandler.post {
      val active = player ?: return@post
      playbackEnded = false
      val position = positionMs.toLong().coerceIn(0, active.duration.toLong())
      seekPlayer(active, position)
      emitPlaybackState()
    }
  }

  @ReactMethod
  fun stopLyricsPlayback() {
    mainHandler.post { releasePlayback() }
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != EXPORT_LYRICS_REQUEST) return
    val pending = pendingExport ?: return
    pendingExport = null
    if (resultCode != Activity.RESULT_OK || data?.data == null) {
      pending.promise.resolve(null)
      return
    }
    val destination = requireNotNull(data.data)
    executor.execute {
      try {
        context.contentResolver.openOutputStream(destination, "wt")?.use { it.write(pending.bytes) }
          ?: error("Android could not open the selected lyrics destination.")
        pending.promise.resolve(Arguments.createMap().apply {
          putString("uri", destination.toString())
          putString("name", pending.name)
        })
      } catch (error: Exception) {
        pending.promise.reject("LYRICS_EXPORT_WRITE_FAILED", error.message, error)
      }
    }
  }

  override fun onNewIntent(intent: Intent) = Unit

  @ReactMethod fun addListener(eventName: String) = Unit
  @ReactMethod fun removeListeners(count: Int) = Unit

  private fun startPlayback(
    path: String,
    requestedStartMs: Long,
    requestedEndMs: Long,
    speed: Float,
    loop: Boolean,
    promise: Promise,
  ) {
    releasePlayback()
    playbackEnded = false
    val generation = ++playbackGeneration
    val mediaPlayer = MediaPlayer()
    player = mediaPlayer
    var promiseSettled = false
    mediaPlayer.setOnErrorListener { _, what, extra ->
      if (!promiseSettled) {
        promiseSettled = true
        promise.reject("LYRICS_PLAYBACK_FAILED", "Android playback failed ($what/$extra).")
      }
      releasePlayback()
      true
    }
    mediaPlayer.setOnCompletionListener {
      if (generation == playbackGeneration) {
        playbackEnded = true
        emitPlaybackState()
      }
    }
    mediaPlayer.setOnPreparedListener { prepared ->
      if (generation != playbackGeneration) return@setOnPreparedListener
      val startMs = requestedStartMs.coerceAtMost((prepared.duration - 1).coerceAtLeast(0).toLong())
      val endMs = requestedEndMs.coerceIn(startMs + 1, prepared.duration.toLong())
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        prepared.playbackParams = PlaybackParams().setSpeed(speed)
      }
      fun playRange() {
        if (generation != playbackGeneration) return
        seekPlayer(prepared, startMs)
        prepared.start()
        emitPlaybackState()
      }
      playRange()
      schedulePlaybackUpdates(prepared, generation, startMs, endMs, loop)
      promiseSettled = true
      promise.resolve(null)
    }
    try {
      mediaPlayer.setDataSource(path)
      mediaPlayer.prepareAsync()
    } catch (error: Exception) {
      releasePlayback()
      if (!promiseSettled) promise.reject("LYRICS_PLAYBACK_FAILED", error.message, error)
    }
  }

  private fun releasePlayback() {
    playbackGeneration += 1
    player?.runCatching { stop() }
    player?.release()
    player = null
    playbackEnded = false
  }

  private fun seekPlayer(mediaPlayer: MediaPlayer, positionMs: Long) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      mediaPlayer.seekTo(positionMs, MediaPlayer.SEEK_CLOSEST)
    } else {
      @Suppress("DEPRECATION")
      mediaPlayer.seekTo(positionMs.toInt())
    }
  }

  private fun schedulePlaybackUpdates(
    mediaPlayer: MediaPlayer,
    generation: Int,
    startMs: Long,
    endMs: Long,
    loop: Boolean,
  ) {
    mainHandler.post(object : Runnable {
      override fun run() {
        if (generation != playbackGeneration || player !== mediaPlayer) return
        val position = mediaPlayer.currentPosition.toLong()
        if (position >= endMs - 20) {
          if (loop) {
            seekPlayer(mediaPlayer, startMs)
            mediaPlayer.start()
          } else {
            mediaPlayer.pause()
            playbackEnded = true
            emitPlaybackState()
            return
          }
        }
        emitPlaybackState()
        if (generation == playbackGeneration && player === mediaPlayer) {
          mainHandler.postDelayed(this, 80)
        }
      }
    })
  }

  private fun emitPlaybackState() {
    val active = player
    emit("lyricsPlayback", Arguments.createMap().apply {
      putDouble("positionMs", (active?.currentPosition ?: 0).toDouble())
      putDouble("durationMs", (active?.duration ?: 0).toDouble())
      putBoolean("playing", active?.isPlaying == true)
      putBoolean(
        "paused",
        active != null && active.isPlaying.not() && !playbackEnded,
      )
    })
  }

  private fun statusMap(status: TranscriptionModelManager.Status) = Arguments.createMap().apply {
    putString("id", status.activePackId)
    putString(
      "name",
      if (status.highAccuracyValid) {
        TranscriptionModelManager.PACK_NAME
      } else if (status.fallbackValid) {
        TranscriptionModelManager.LEGACY_PACK_NAME
      } else {
        TranscriptionModelManager.PACK_NAME
      },
    )
    putBoolean("installed", status.installed)
    putBoolean("valid", status.valid)
    putDouble("downloadBytes", TranscriptionModelManager.ARCHIVE_BYTES.toDouble())
    putDouble("installedBytes", status.installedBytes.toDouble())
    putDouble("partialBytes", status.partialBytes.toDouble())
    putString("archiveSha256", TranscriptionModelManager.ARCHIVE_SHA256)
    putString("runtimeVersion", TranscriptionModelManager.RUNTIME_VERSION)
    putString("error", status.error)
    putString(
      "capabilityMessage",
      when {
        status.highAccuracyValid -> "Whisper Small high-accuracy transcription is active."
        status.fallbackValid -> "Whisper Tiny fallback is active while the high-accuracy upgrade downloads."
        else -> "Download Whisper Small for high-accuracy local lyrics."
      },
    )
  }

  private fun emit(name: String, payload: com.facebook.react.bridge.WritableMap) {
    context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(name, payload)
  }
}
