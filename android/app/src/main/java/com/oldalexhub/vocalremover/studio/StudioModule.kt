package com.oldalexhub.vocalremover.studio

import android.app.Activity
import android.content.Intent
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors

class StudioModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), ActivityEventListener {
  companion object {
    private const val EXPORT_REQUEST = 4220
  }

  private data class ProjectFiles(
    val directory: File,
    val name: String,
    val stems: List<StemFile>,
  )

  private data class PendingExport(
    val file: File,
    val name: String,
    val promise: Promise,
  )

  private val executor = Executors.newSingleThreadExecutor()
  private var mixer: NativeMixerEngine? = null
  private var pendingExport: PendingExport? = null

  init {
    context.addActivityEventListener(this)
  }

  override fun getName(): String = "StudioModule"

  @ReactMethod
  fun openProject(projectId: String, promise: Promise) {
    executor.execute {
      try {
        val project = resolveProject(projectId)
        val readers = project.stems.map { Pcm16WavReader(it.file) }
        val sampleRate: Int
        val frames: Long
        try {
          sampleRate = readers.first().sampleRate
          frames = readers.minOf { it.frames }
          if (!readers.all { it.sampleRate == sampleRate }) error("Project stems have mismatched sample rates.")
        } finally {
          readers.forEach { it.close() }
        }
        val presetFile = File(project.directory, "mix-preset.json")
        val preset = presetFile.takeIf(File::isFile)
          ?.runCatching { MixConfig.parse(readText(Charsets.UTF_8), project.stems) }
          ?.getOrNull()
          ?: MixConfig.default(project.stems)
        val stems = JSONArray()
        project.stems.forEach { stem ->
          stems.put(JSONObject()
            .put("id", stem.id)
            .put("label", stem.label)
            .put("path", stem.file.absolutePath)
            .put("waveform", cachedWaveform(stem.file)))
        }
        promise.resolve(JSONObject()
          .put("projectId", projectId)
          .put("name", project.name)
          .put("sampleRate", sampleRate)
          .put("durationMs", frames * 1000 / sampleRate)
          .put("stems", stems)
          .put("preset", preset.toJson(project.stems))
          .toString())
      } catch (error: Exception) {
        promise.reject("STUDIO_OPEN_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun startPlayback(projectId: String, configJson: String, startMs: Double, promise: Promise) {
    try {
      stopMixer()
      val project = resolveProject(projectId)
      val config = MixConfig.parse(configJson, project.stems)
      val engine = NativeMixerEngine(
        project.stems,
        config,
        startMs.toLong(),
        onPosition = { position, duration, playing ->
          emit("studioPlayback", Arguments.createMap().apply {
            putDouble("positionMs", position.toDouble())
            putDouble("durationMs", duration.toDouble())
            putBoolean("playing", playing)
          })
        },
        onError = { message ->
          emit("studioError", Arguments.createMap().apply { putString("message", message) })
        },
      )
      mixer = engine
      engine.start()
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("STUDIO_PLAYBACK_FAILED", error.message, error)
    }
  }

  // Keep these as explicit Unit/void methods. A nullable safe-call used as an
  // expression body is compiled as kotlin.Unit?, which RN's TurboModule
  // interop rejects while reflecting @ReactMethod methods.
  @ReactMethod
  fun pausePlayback() {
    mixer?.pause()
  }

  @ReactMethod
  fun resumePlayback() {
    mixer?.resume()
  }

  @ReactMethod
  fun seekPlayback(positionMs: Double) {
    mixer?.seek(positionMs.toLong())
  }

  @ReactMethod
  fun updateMix(projectId: String, configJson: String, promise: Promise) {
    try {
      val project = resolveProject(projectId)
      mixer?.update(MixConfig.parse(configJson, project.stems))
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("STUDIO_UPDATE_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun stopPlayback() {
    stopMixer()
  }

  @ReactMethod
  fun saveMixPreset(projectId: String, configJson: String, promise: Promise) {
    executor.execute {
      try {
        val project = resolveProject(projectId)
        val config = MixConfig.parse(configJson, project.stems)
        val destination = File(project.directory, "mix-preset.json")
        val temporary = File(project.directory, ".mix-preset-${System.nanoTime()}.partial")
        temporary.writeText(config.toJson(project.stems).toString(2), Charsets.UTF_8)
        if (destination.exists() && !destination.delete()) error("The previous mix preset could not be replaced.")
        if (!temporary.renameTo(destination)) error("The mix preset could not be committed atomically.")
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("STUDIO_PRESET_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun exportMix(projectId: String, configJson: String, formatValue: String, promise: Promise) {
    if (pendingExport != null) {
      promise.reject("STUDIO_EXPORT_BUSY", "Another save dialog is already open.")
      return
    }
    executor.execute {
      try {
        val project = resolveProject(projectId)
        val config = MixConfig.parse(configJson, project.stems)
        val format = AudioExportFormat.parse(formatValue)
        val output = temporaryExport("custom-mix", format.extension)
        val reportProgress: (Double) -> Unit = { progress ->
          emit("studioExportProgress", Arguments.createMap().apply {
            putDouble("progress", progress)
            putString(
              "phase",
              if (format == AudioExportFormat.M4A) "Rendering and encoding M4A" else "Rendering synchronized WAV",
            )
          })
        }
        if (format == AudioExportFormat.M4A) {
          WavTools.mixToM4a(project.stems, config, output, progress = reportProgress)
        } else {
          WavTools.mixToWav(project.stems, config, output, progress = reportProgress)
        }
        openSaveDialog(
          output,
          safeBase(project.name) + "-custom-mix.${format.extension}",
          format.mimeType,
          promise,
        )
      } catch (error: Exception) {
        promise.reject("STUDIO_EXPORT_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun exportAllZip(projectId: String, promise: Promise) {
    if (pendingExport != null) {
      promise.reject("STUDIO_EXPORT_BUSY", "Another save dialog is already open.")
      return
    }
    executor.execute {
      try {
        val project = resolveProject(projectId)
        val output = temporaryExport("all-stems", "zip")
        WavTools.zipProject(project.directory, project.stems, output)
        openSaveDialog(output, safeBase(project.name) + "-stems.zip", "application/zip", promise)
      } catch (error: Exception) {
        promise.reject("STUDIO_ZIP_FAILED", error.message, error)
      }
    }
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != EXPORT_REQUEST) return
    val pending = pendingExport ?: return
    pendingExport = null
    if (resultCode != Activity.RESULT_OK || data?.data == null) {
      pending.file.delete()
      pending.promise.resolve(null)
      return
    }
    val destination = requireNotNull(data.data)
    executor.execute {
      try {
        context.contentResolver.openOutputStream(destination, "wt")?.use { output ->
          pending.file.inputStream().buffered().use { input -> input.copyTo(output, 128 * 1024) }
        } ?: error("Android could not open the selected export destination.")
        pending.promise.resolve(Arguments.createMap().apply {
          putString("uri", destination.toString())
          putString("name", pending.name)
        })
      } catch (error: Exception) {
        pending.promise.reject("STUDIO_EXPORT_WRITE_FAILED", error.message, error)
      } finally {
        pending.file.delete()
      }
    }
  }

  override fun onNewIntent(intent: Intent) {}

  @ReactMethod
  fun addListener(eventName: String) {}

  @ReactMethod
  fun removeListeners(count: Int) {}

  override fun invalidate() {
    stopMixer()
    executor.shutdownNow()
    super.invalidate()
  }

  private fun stopMixer() {
    mixer?.stop()
    mixer = null
  }

  private fun resolveProject(projectId: String): ProjectFiles {
    val normalized = UUID.fromString(projectId).toString()
    if (normalized != projectId.lowercase(Locale.ROOT)) error("The project identifier is invalid.")
    val root = File(context.filesDir, "projects").canonicalFile
    val directory = File(root, normalized).canonicalFile
    if (!directory.path.startsWith(root.path + File.separator) || !directory.isDirectory) {
      error("The project is missing.")
    }
    val metadata = JSONObject(File(directory, "project.json").readText(Charsets.UTF_8))
    val stems = mutableListOf<StemFile>()
    val stemsJson = metadata.optJSONObject("stems")
    if (stemsJson != null) {
      stemsJson.keys().forEach { id ->
        val filename = stemsJson.getString(id)
        stems.add(StemFile(id, label(id), safeStem(directory, filename)))
      }
    } else {
      stems.add(StemFile("vocals", "Vocals", safeStem(directory, metadata.getString("vocals"))))
      stems.add(StemFile("instrumental", "Instrumental", safeStem(directory, metadata.getString("instrumental"))))
    }
    if (stems.isEmpty()) error("The project has no stems.")
    return ProjectFiles(directory, metadata.optString("name", "Vocal Remover"), stems)
  }

  private fun safeStem(directory: File, filename: String): File {
    val file = File(directory, filename).canonicalFile
    if (!file.path.startsWith(directory.path + File.separator) || !file.isFile) error("A project stem is missing.")
    return file
  }

  private fun openSaveDialog(file: File, name: String, mime: String, promise: Promise) {
    val activity = context.currentActivity ?: error("The Android activity is unavailable.")
    pendingExport = PendingExport(file, name, promise)
    activity.runOnUiThread {
      try {
        activity.startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
          addCategory(Intent.CATEGORY_OPENABLE)
          type = mime
          putExtra(Intent.EXTRA_TITLE, name)
        }, EXPORT_REQUEST)
      } catch (error: Exception) {
        pendingExport = null
        file.delete()
        promise.reject("STUDIO_EXPORT_OPEN_FAILED", error.message, error)
      }
    }
  }

  private fun temporaryExport(prefix: String, extension: String): File =
    File(context.cacheDir, "studio-exports").apply { mkdirs() }
      .resolve("$prefix-${System.nanoTime()}.$extension")

  private fun cachedWaveform(stem: File): JSONArray {
    val cacheRoot = File(context.cacheDir, "waveforms").apply { mkdirs() }
    val digest = MessageDigest.getInstance("SHA-256")
      .digest(stem.canonicalPath.toByteArray(Charsets.UTF_8))
      .joinToString("") { "%02x".format(Locale.ROOT, it.toInt() and 0xff) }
    val cacheFile = File(cacheRoot, "$digest.json")
    runCatching {
      if (cacheFile.isFile) {
        val cached = JSONObject(cacheFile.readText(Charsets.UTF_8))
        if (
          cached.optLong("length", -1) == stem.length() &&
          cached.optLong("modified", -1) == stem.lastModified()
        ) {
          cached.optJSONArray("values")?.let { return it }
        }
      }
    }
    val values = WavTools.waveform(stem)
    runCatching {
      val temporary = File(cacheRoot, ".$digest-${System.nanoTime()}.partial")
      temporary.writeText(
        JSONObject()
          .put("schemaVersion", 1)
          .put("length", stem.length())
          .put("modified", stem.lastModified())
          .put("values", values)
          .toString(),
        Charsets.UTF_8,
      )
      if (cacheFile.exists()) cacheFile.delete()
      if (!temporary.renameTo(cacheFile)) temporary.delete()
    }
    return values
  }

  private fun safeBase(value: String): String = value.substringBeforeLast('.')
    .replace(Regex("[\\\\/:*?\"<>|\\p{Cc}]"), "_")
    .trim().take(80).ifBlank { "Vocal-Remover" }

  private fun label(id: String): String = when (id) {
    "vocals" -> "Vocals"
    "instrumental" -> "Instrumental"
    "drums" -> "Drums"
    "bass" -> "Bass"
    "guitar" -> "Guitar"
    "piano" -> "Piano"
    "other" -> "Other"
    else -> id.replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale.ROOT) else it.toString() }
  }

  private fun emit(name: String, payload: com.facebook.react.bridge.WritableMap) {
    context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(name, payload)
  }
}
