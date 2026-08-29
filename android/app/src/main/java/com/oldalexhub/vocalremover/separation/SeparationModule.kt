package com.oldalexhub.vocalremover.separation

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.oldalexhub.vocalremover.studio.AacM4aEncoder
import com.oldalexhub.vocalremover.studio.AudioExportFormat
import org.json.JSONObject
import org.json.JSONArray
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class SeparationModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), ActivityEventListener {
  companion object {
    private const val EXPORT_STEM_REQUEST = 4218
  }

  private data class PendingExport(
    val source: File,
    val promise: Promise,
    val deleteAfter: Boolean = false,
    val name: String = source.name,
  )

  private val executor = Executors.newSingleThreadExecutor()
  private val modelCancelled = AtomicBoolean(false)
  private val separationCancelled = AtomicBoolean(false)
  private val modelBusy = AtomicBoolean(false)
  private val separationBusy = AtomicBoolean(false)
  private val separationCancelledByUser = AtomicBoolean(false)
  @Volatile private var pendingExport: PendingExport? = null

  init {
    context.addActivityEventListener(this)
  }

  override fun getName(): String = "SeparationModule"

  @ReactMethod
  fun getModelStatus(promise: Promise) {
    executor.execute {
      try {
        promise.resolve(modelStatusMap(ModelManager.status(context)))
      } catch (error: Exception) {
        promise.reject("MODEL_STATUS_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun getAdvancedModelStatus(promise: Promise) {
    executor.execute {
      try {
        promise.resolve(advancedModelStatusMap(AdvancedModelManager.status(context)))
      } catch (error: Exception) {
        promise.reject("ADVANCED_MODEL_STATUS_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun downloadEssentialModel(promise: Promise) {
    if (!modelBusy.compareAndSet(false, true)) {
      promise.reject("MODEL_BUSY", "A model operation is already running.")
      return
    }
    executor.execute {
      try {
        ModelManager.download(context, modelCancelled) { downloaded, total, phase ->
          emit("modelDownloadProgress", Arguments.createMap().apply {
            putDouble("downloadedBytes", downloaded.toDouble())
            putDouble("totalBytes", total.toDouble())
            putDouble("progress", if (total > 0) downloaded.toDouble() / total else 0.0)
            putString("phase", phase)
          })
        }
        promise.resolve(modelStatusMap(ModelManager.status(context, verifyHashes = true)))
      } catch (error: Exception) {
        promise.reject("MODEL_DOWNLOAD_FAILED", error.message, error)
      } finally {
        modelBusy.set(false)
      }
    }
  }

  @ReactMethod
  fun cancelModelDownload() {
    modelCancelled.set(true)
  }

  @ReactMethod
  fun downloadAdvancedModel(promise: Promise) {
    if (!modelBusy.compareAndSet(false, true)) {
      promise.reject("MODEL_BUSY", "A model operation is already running.")
      return
    }
    executor.execute {
      try {
        AdvancedModelManager.download(context, modelCancelled) { downloaded, total, phase ->
          emit("advancedModelDownloadProgress", Arguments.createMap().apply {
            putDouble("downloadedBytes", downloaded.toDouble())
            putDouble("totalBytes", total.toDouble())
            putDouble("progress", if (total > 0) downloaded.toDouble() / total else 0.0)
            putString("phase", phase)
          })
        }
        promise.resolve(advancedModelStatusMap(AdvancedModelManager.status(context, verifyHash = true)))
      } catch (error: Exception) {
        promise.reject("ADVANCED_MODEL_DOWNLOAD_FAILED", error.message, error)
      } finally {
        modelBusy.set(false)
      }
    }
  }

  @ReactMethod
  fun deleteAdvancedModel(promise: Promise) {
    if (modelBusy.get() || separationBusy.get()) {
      promise.reject("ENGINE_BUSY", "Wait for the current model or separation job to finish.")
      return
    }
    executor.execute {
      try {
        AdvancedModelManager.delete(context)
        promise.resolve(advancedModelStatusMap(AdvancedModelManager.status(context)))
      } catch (error: Exception) {
        promise.reject("ADVANCED_MODEL_DELETE_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun deleteEssentialModel(promise: Promise) {
    if (modelBusy.get() || separationBusy.get()) {
      promise.reject("ENGINE_BUSY", "Wait for the current model or separation job to finish.")
      return
    }
    executor.execute {
      try {
        ModelManager.delete(context)
        promise.resolve(modelStatusMap(ModelManager.status(context)))
      } catch (error: Exception) {
        promise.reject("MODEL_DELETE_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun startTwoStem(uriValue: String, displayName: String, promise: Promise) {
    startSeparation(uriValue, displayName, "2-stem", promise)
  }

  @ReactMethod
  fun startSeparation(uriValue: String, displayName: String, mode: String, promise: Promise) {
    if (mode !in setOf("2-stem", "4-stem", "6-stem")) {
      promise.reject("INVALID_MODE", "Unknown separation mode '$mode'.")
      return
    }
    if (!separationBusy.compareAndSet(false, true)) {
      promise.reject("SEPARATION_BUSY", "Another separation job is already running.")
      return
    }
    try {
      separationCancelled.set(false)
      separationCancelledByUser.set(false)
      ProcessingJobRuntime.cancellation = separationCancelled
      ProcessingJobRuntime.timedOut = false
      ProcessingJobStore.cleanStagingProjects(context)
      ProcessingJobStore.start(context, uriValue, displayName, mode)
      ProcessingForegroundService.start(context, displayName, mode)
    } catch (error: Exception) {
      ProcessingJobRuntime.cancellation = null
      separationBusy.set(false)
      runCatching { ProcessingJobStore.clear(context) }
      promise.reject("SEPARATION_START_FAILED", error.message, error)
      return
    }
    executor.execute {
      try {
        var lastStoredAt = 0L
        var lastStoredPercent = -1
        var lastStoredStage = ""
        val callback: (String, Double, String) -> Unit = { stage, progress, message ->
          emit("separationProgress", Arguments.createMap().apply {
            putString("stage", stage)
            putDouble("progress", progress)
            putString("message", message)
          })
          val now = System.currentTimeMillis()
          val percent = (progress.coerceIn(0.0, 1.0) * 100).toInt()
          if (!separationCancelledByUser.get() &&
            (stage != lastStoredStage || percent != lastStoredPercent && now - lastStoredAt >= 750L)) {
            ProcessingJobStore.update(context, stage, progress, message)
            ProcessingForegroundService.update(context, progress, message)
            lastStoredAt = now
            lastStoredPercent = percent
            lastStoredStage = stage
          }
        }
        val result = when (mode) {
          "2-stem" -> SeparationEngine.separate(
            context, Uri.parse(uriValue), displayName, separationCancelled, callback,
          )
          "4-stem" -> AdvancedSeparationEngine.separate(
            context, Uri.parse(uriValue), displayName, 4, separationCancelled, callback,
          )
          "6-stem" -> AdvancedSeparationEngine.separate(
            context, Uri.parse(uriValue), displayName, 6, separationCancelled, callback,
          )
          else -> error("Unknown separation mode '$mode'.")
        }
        ProcessingJobStore.clear(context)
        promise.resolve(projectMap(result))
      } catch (error: Exception) {
        when {
          separationCancelledByUser.get() -> runCatching { ProcessingJobStore.clear(context) }
          ProcessingJobRuntime.timedOut -> Unit
          else -> runCatching {
            ProcessingJobStore.fail(context, error.message ?: "On-device separation failed.")
          }
        }
        promise.reject("SEPARATION_FAILED", error.message, error)
      } finally {
        ProcessingForegroundService.stop(context)
        ProcessingJobRuntime.cancellation = null
        separationBusy.set(false)
      }
    }
  }

  @ReactMethod
  fun cancelSeparation() {
    separationCancelledByUser.set(true)
    separationCancelled.set(true)
  }

  @ReactMethod
  fun getRecoverableJob(promise: Promise) {
    if (separationBusy.get()) {
      promise.resolve(null)
      return
    }
    executor.execute {
      try {
        val job = ProcessingJobStore.recoverable(context)
        promise.resolve(job?.let(::recoverableJobMap))
      } catch (error: Exception) {
        promise.reject("JOB_RECOVERY_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun discardRecoverableJob(promise: Promise) {
    if (separationBusy.get()) {
      promise.reject("SEPARATION_BUSY", "Wait for the current separation job to finish.")
      return
    }
    executor.execute {
      try {
        ProcessingJobStore.cleanStagingProjects(context)
        ProcessingJobStore.clear(context)
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("JOB_DISCARD_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun listProjects(promise: Promise) {
    executor.execute {
      try {
        val result = Arguments.createArray()
        val root = File(context.filesDir, "projects")
        root.listFiles()?.filter { it.isDirectory && !it.name.startsWith(".") }
          ?.mapNotNull { directory -> readProject(directory) }
          ?.sortedByDescending { it.getDouble("createdAt") }
          ?.forEach(result::pushMap)
        promise.resolve(result)
      } catch (error: Exception) {
        promise.reject("PROJECT_LIST_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun saveStem(projectId: String, stem: String, formatValue: String, promise: Promise) {
    val activity = context.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The Android activity is unavailable.")
      return
    }
    if (pendingExport != null) {
      promise.reject("EXPORT_BUSY", "Another Android save dialog is already open.")
      return
    }
    try {
      val format = AudioExportFormat.parse(formatValue)
      val source = projectStem(projectId, stem)
      val suggestedName = exportName(projectId, stem, format.extension)
      if (format == AudioExportFormat.WAV) {
        pendingExport = PendingExport(source, promise, name = suggestedName)
        openSaveDialog(activity, suggestedName, format.mimeType)
      } else {
        val output = File(context.cacheDir, "audio-exports").apply { mkdirs() }
          .resolve("${stem}-${System.nanoTime()}.${format.extension}")
        val pending = PendingExport(output, promise, deleteAfter = true, name = suggestedName)
        pendingExport = pending
        executor.execute {
          try {
            AacM4aEncoder.encodeWav(source, output)
            activity.runOnUiThread {
              try {
                if (pendingExport !== pending) {
                  output.delete()
                  return@runOnUiThread
                }
                openSaveDialog(activity, suggestedName, format.mimeType)
              } catch (error: Exception) {
                if (pendingExport === pending) pendingExport = null
                output.delete()
                promise.reject("EXPORT_OPEN_FAILED", error.message, error)
              }
            }
          } catch (error: Exception) {
            if (pendingExport === pending) pendingExport = null
            output.delete()
            promise.reject("M4A_EXPORT_FAILED", error.message, error)
          }
        }
      }
    } catch (error: Exception) {
      pendingExport = null
      promise.reject("EXPORT_OPEN_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun shareStem(projectId: String, stem: String, promise: Promise) {
    try {
      val activity = context.currentActivity ?: error("The Android activity is unavailable.")
      val source = projectStem(projectId, stem)
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", source)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "audio/wav"
        putExtra(Intent.EXTRA_STREAM, uri)
        clipData = ClipData.newRawUri(source.name, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(send, "Share ${stemLabel(stem)} WAV"))
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("SHARE_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun deleteProject(projectId: String, promise: Promise) {
    if (separationBusy.get()) {
      promise.reject("SEPARATION_BUSY", "Wait for the current separation job to finish.")
      return
    }
    executor.execute {
      try {
        val directory = projectDirectory(projectId)
        if (!directory.deleteRecursively()) error("The project could not be deleted.")
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("PROJECT_DELETE_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun deleteAllProjects(promise: Promise) {
    if (separationBusy.get()) {
      promise.reject("SEPARATION_BUSY", "Wait for the current separation job to finish.")
      return
    }
    executor.execute {
      try {
        val root = File(context.filesDir, "projects")
        var count = 0
        root.listFiles()?.filter { it.isDirectory && !it.name.startsWith(".") }?.forEach { directory ->
          if (!directory.deleteRecursively()) error("Project '${directory.name}' could not be deleted.")
          count += 1
        }
        promise.resolve(count)
      } catch (error: Exception) {
        promise.reject("PROJECTS_DELETE_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun getStorageSummary(promise: Promise) {
    executor.execute {
      try {
        val projects = File(context.filesDir, "projects")
        val models = File(context.filesDir, "models")
        val temporary = listOf(
          File(context.cacheDir, "studio-exports"),
          File(context.cacheDir, "audio-exports"),
        )
        val waveforms = File(context.cacheDir, "waveforms")
        promise.resolve(Arguments.createMap().apply {
          putDouble("projectsBytes", directoryBytes(projects).toDouble())
          putDouble("modelsBytes", directoryBytes(models).toDouble())
          putDouble("temporaryBytes", temporary.sumOf(::directoryBytes).toDouble())
          putDouble("waveformBytes", directoryBytes(waveforms).toDouble())
          putInt("projectCount", projects.listFiles()?.count { it.isDirectory && !it.name.startsWith(".") } ?: 0)
        })
      } catch (error: Exception) {
        promise.reject("STORAGE_STATUS_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun clearTemporaryFiles(promise: Promise) {
    if (separationBusy.get()) {
      promise.reject("SEPARATION_BUSY", "Wait for the current separation job to finish.")
      return
    }
    executor.execute {
      try {
        val targets = listOf(
          File(context.cacheDir, "studio-exports"),
          File(context.cacheDir, "audio-exports"),
          File(context.cacheDir, "media-temporary"),
        )
        val bytes = targets.sumOf(::directoryBytes)
        targets.forEach { if (it.exists() && !it.deleteRecursively()) error("A temporary directory could not be cleared.") }
        promise.resolve(bytes.toDouble())
      } catch (error: Exception) {
        promise.reject("TEMP_CLEAR_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun clearWaveformCache(promise: Promise) {
    executor.execute {
      try {
        val waveforms = File(context.cacheDir, "waveforms")
        val bytes = directoryBytes(waveforms)
        if (waveforms.exists() && !waveforms.deleteRecursively()) error("The waveform cache could not be cleared.")
        promise.resolve(bytes.toDouble())
      } catch (error: Exception) {
        promise.reject("WAVEFORM_CLEAR_FAILED", error.message, error)
      }
    }
  }

  @ReactMethod
  fun resetPreferences(promise: Promise) {
    try {
      context.getSharedPreferences("vocalremover_preferences", 0).edit().clear().apply()
      context.getSharedPreferences("admob", 0).edit().clear().apply()
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("PREFERENCES_RESET_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun exportProjectMetadata(promise: Promise) {
    val activity = context.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The Android activity is unavailable.")
      return
    }
    if (pendingExport != null) {
      promise.reject("EXPORT_BUSY", "Another Android save dialog is already open.")
      return
    }
    executor.execute {
      try {
        val projects = JSONArray()
        val root = File(context.filesDir, "projects")
        root.listFiles()?.filter { it.isDirectory && !it.name.startsWith(".") }
          ?.sortedBy { it.name }
          ?.forEach { directory ->
            val metadata = File(directory, "project.json")
            if (metadata.isFile) {
              runCatching { projects.put(JSONObject(metadata.readText(Charsets.UTF_8))) }
            }
          }
        val export = File(context.cacheDir, "metadata-exports").apply { mkdirs() }
          .resolve("vocal-remover-project-metadata-${System.currentTimeMillis()}.json")
        export.writeText(JSONObject()
          .put("schemaVersion", 1)
          .put("exportedAt", System.currentTimeMillis())
          .put("packageName", context.packageName)
          .put("projects", projects)
          .toString(2), Charsets.UTF_8)
        pendingExport = PendingExport(export, promise, deleteAfter = true)
        activity.runOnUiThread { openSaveDialog(activity, "vocal-remover-project-metadata.json", "application/json") }
      } catch (error: Exception) {
        pendingExport = null
        promise.reject("METADATA_EXPORT_FAILED", error.message, error)
      }
    }
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != EXPORT_STEM_REQUEST) return
    val pending = pendingExport ?: return
    pendingExport = null
    if (resultCode != Activity.RESULT_OK || data?.data == null) {
      if (pending.deleteAfter) pending.source.delete()
      pending.promise.resolve(null)
      return
    }
    val destination = requireNotNull(data.data)
    executor.execute {
      try {
        context.contentResolver.openOutputStream(destination, "wt")?.use { output ->
          pending.source.inputStream().buffered().use { input -> input.copyTo(output, 128 * 1024) }
        } ?: error("Android could not open the selected export destination.")
        pending.promise.resolve(Arguments.createMap().apply {
          putString("uri", destination.toString())
          putString("name", pending.name)
        })
      } catch (error: Exception) {
        pending.promise.reject("EXPORT_WRITE_FAILED", error.message, error)
      } finally {
        if (pending.deleteAfter) pending.source.delete()
      }
    }
  }

  override fun onNewIntent(intent: Intent) = Unit

  @ReactMethod fun addListener(eventName: String) = Unit
  @ReactMethod fun removeListeners(count: Int) = Unit

  private fun emit(name: String, payload: WritableMap) {
    context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(name, payload)
  }

  private fun modelStatusMap(status: ModelManager.Status): WritableMap = Arguments.createMap().apply {
    putString("id", ModelManager.PACK_ID)
    putString("name", ModelManager.PACK_NAME)
    putBoolean("installed", status.installed)
    putBoolean("valid", status.valid)
    putDouble("downloadBytes", ModelManager.ARCHIVE_BYTES.toDouble())
    putDouble("installedBytes", status.installedBytes.toDouble())
    putDouble("partialBytes", status.partialBytes.toDouble())
    putString("archiveSha256", ModelManager.ARCHIVE_SHA256)
    putString("runtimeVersion", ModelManager.RUNTIME_VERSION)
    putString("error", status.error)
  }

  private fun advancedModelStatusMap(status: AdvancedModelManager.Status): WritableMap = Arguments.createMap().apply {
    putString("id", AdvancedModelManager.PACK_ID)
    putString("name", AdvancedModelManager.PACK_NAME)
    putBoolean("installed", status.installed)
    putBoolean("valid", status.valid)
    putDouble("downloadBytes", AdvancedModelManager.MODEL_BYTES.toDouble())
    putDouble("installedBytes", status.installedBytes.toDouble())
    putDouble("partialBytes", status.partialBytes.toDouble())
    putString("archiveSha256", AdvancedModelManager.MODEL_SHA256)
    putString("runtimeVersion", AdvancedModelManager.RUNTIME_VERSION)
    putString("error", status.error)
    putBoolean("capable", status.capable)
    putString("capabilityMessage", status.capabilityMessage)
  }

  private fun projectMap(result: SeparationEngine.Result): WritableMap = Arguments.createMap().apply {
    putString("id", result.id)
    putString("name", result.name)
    putDouble("createdAt", result.createdAt.toDouble())
    putString("mode", result.mode)
    putMap("stems", Arguments.createMap().apply {
      result.stems.forEach { (stem, path) -> putString(stem, path) }
    })
    putString("vocalsPath", result.vocalsPath)
    putString("instrumentalPath", result.instrumentalPath)
    putInt("sampleRate", result.sampleRate)
  }

  private fun recoverableJobMap(job: ProcessingJobStore.Job): WritableMap = Arguments.createMap().apply {
    putString("sourceUri", job.sourceUri)
    putString("displayName", job.displayName)
    putString("mode", job.mode)
    putString("status", job.status)
    putString("stage", job.stage)
    putDouble("progress", job.progress)
    putString("message", job.message)
    putDouble("startedAt", job.startedAt.toDouble())
    putDouble("updatedAt", job.updatedAt.toDouble())
    putString("error", job.error)
  }

  private fun readProject(directory: File): WritableMap? {
    val metadataFile = File(directory, "project.json")
    if (!metadataFile.isFile) return null
    return try {
      val json = JSONObject(metadataFile.readText(Charsets.UTF_8))
      val stems = resolveStemFiles(directory, json)
      if (stems.isEmpty() || stems["vocals"]?.isFile != true) return null
      Arguments.createMap().apply {
        putString("id", json.getString("id"))
        putString("name", json.getString("name"))
        putDouble("createdAt", json.getLong("createdAt").toDouble())
        putString("mode", json.optString("mode", if (stems.size == 2) "2-stem" else "${stems.size}-stem"))
        putMap("stems", Arguments.createMap().apply {
          stems.forEach { (stem, file) -> putString(stem, file.absolutePath) }
        })
        putString("vocalsPath", stems.getValue("vocals").absolutePath)
        putString("instrumentalPath", stems["instrumental"]?.absolutePath)
        putInt("sampleRate", json.getInt("sampleRate"))
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun projectStem(projectId: String, stem: String): File {
    val directory = projectDirectory(projectId)
    val metadata = JSONObject(File(directory, "project.json").readText(Charsets.UTF_8))
    val source = resolveStemFiles(directory, metadata)[stem]?.canonicalFile
      ?: error("Unknown stem '$stem'.")
    if (!source.path.startsWith(directory.path + File.separator) || !source.isFile) {
      error("The requested stem file is missing.")
    }
    return source
  }

  private fun exportName(projectId: String, stem: String, extension: String): String {
    val metadata = JSONObject(File(File(context.filesDir, "projects/$projectId"), "project.json").readText(Charsets.UTF_8))
    val original = metadata.optString("name", "Vocal Remover")
    val base = original.substringBeforeLast('.').replace(Regex("[\\\\/:*?\"<>|\\p{Cc}]"), "_").trim().take(80)
    return "${base.ifBlank { "Vocal Remover" }}-${stemLabel(stem).lowercase(java.util.Locale.ROOT)}.$extension"
  }

  private fun stemLabel(stem: String): String = when (stem) {
    "vocals" -> "Vocals"
    "instrumental" -> "Instrumental"
    "drums" -> "Drums"
    "bass" -> "Bass"
    "guitar" -> "Guitar"
    "piano" -> "Piano"
    "other" -> "Other"
    else -> error("Unknown stem '$stem'.")
  }

  private fun projectDirectory(projectId: String): File {
    val normalizedId = UUID.fromString(projectId).toString()
    if (normalizedId != projectId.lowercase()) error("The project identifier is invalid.")
    val root = File(context.filesDir, "projects").canonicalFile
    val directory = File(root, normalizedId).canonicalFile
    if (!directory.path.startsWith(root.path + File.separator) || !directory.isDirectory) {
      error("The project is missing.")
    }
    return directory
  }

  private fun openSaveDialog(activity: Activity, suggestedName: String, mimeType: String) {
    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = mimeType
      putExtra(Intent.EXTRA_TITLE, suggestedName)
    }
    activity.startActivityForResult(intent, EXPORT_STEM_REQUEST)
  }

  private fun directoryBytes(file: File): Long {
    if (!file.exists()) return 0L
    if (file.isFile) return file.length()
    return file.listFiles()?.sumOf(::directoryBytes) ?: 0L
  }

  private fun resolveStemFiles(directory: File, metadata: JSONObject): LinkedHashMap<String, File> {
    val result = linkedMapOf<String, File>()
    val stems = metadata.optJSONObject("stems")
    if (stems != null) {
      stems.keys().forEach { stem ->
        if (stem !in setOf("vocals", "instrumental", "drums", "bass", "guitar", "piano", "other")) return@forEach
        val file = File(directory, stems.getString(stem)).canonicalFile
        if (file.path.startsWith(directory.canonicalPath + File.separator) && file.isFile) result[stem] = file
      }
    } else {
      listOf("vocals", "instrumental").forEach { stem ->
        if (metadata.has(stem)) {
          val file = File(directory, metadata.getString(stem)).canonicalFile
          if (file.path.startsWith(directory.canonicalPath + File.separator) && file.isFile) result[stem] = file
        }
      }
    }
    return result
  }
}
