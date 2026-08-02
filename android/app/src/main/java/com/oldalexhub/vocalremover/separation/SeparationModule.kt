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
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class SeparationModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), ActivityEventListener {
  companion object {
    private const val EXPORT_STEM_REQUEST = 4218
  }

  private data class PendingExport(val source: File, val promise: Promise)

  private val executor = Executors.newSingleThreadExecutor()
  private val modelCancelled = AtomicBoolean(false)
  private val separationCancelled = AtomicBoolean(false)
  private val modelBusy = AtomicBoolean(false)
  private val separationBusy = AtomicBoolean(false)
  private var pendingExport: PendingExport? = null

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
    if (!separationBusy.compareAndSet(false, true)) {
      promise.reject("SEPARATION_BUSY", "Another separation job is already running.")
      return
    }
    executor.execute {
      try {
        val result = SeparationEngine.separate(
          context,
          Uri.parse(uriValue),
          displayName,
          separationCancelled,
        ) { stage, progress, message ->
          emit("separationProgress", Arguments.createMap().apply {
            putString("stage", stage)
            putDouble("progress", progress)
            putString("message", message)
          })
        }
        promise.resolve(projectMap(result))
      } catch (error: Exception) {
        promise.reject("SEPARATION_FAILED", error.message, error)
      } finally {
        separationBusy.set(false)
      }
    }
  }

  @ReactMethod
  fun cancelSeparation() {
    separationCancelled.set(true)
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
  fun saveStem(projectId: String, stem: String, promise: Promise) {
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
      val source = projectStem(projectId, stem)
      val suggestedName = exportName(projectId, stem)
      pendingExport = PendingExport(source, promise)
      val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "audio/wav"
        putExtra(Intent.EXTRA_TITLE, suggestedName)
      }
      activity.startActivityForResult(intent, EXPORT_STEM_REQUEST)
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

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != EXPORT_STEM_REQUEST) return
    val pending = pendingExport ?: return
    pendingExport = null
    if (resultCode != Activity.RESULT_OK || data?.data == null) {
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
          putString("name", pending.source.name)
        })
      } catch (error: Exception) {
        pending.promise.reject("EXPORT_WRITE_FAILED", error.message, error)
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

  private fun projectMap(result: SeparationEngine.Result): WritableMap = Arguments.createMap().apply {
    putString("id", result.id)
    putString("name", result.name)
    putDouble("createdAt", result.createdAt.toDouble())
    putString("vocalsPath", result.vocalsPath)
    putString("instrumentalPath", result.instrumentalPath)
    putInt("sampleRate", result.sampleRate)
  }

  private fun readProject(directory: File): WritableMap? {
    val metadataFile = File(directory, "project.json")
    if (!metadataFile.isFile) return null
    return try {
      val json = JSONObject(metadataFile.readText(Charsets.UTF_8))
      val vocals = File(directory, json.getString("vocals"))
      val instrumental = File(directory, json.getString("instrumental"))
      if (!vocals.isFile || !instrumental.isFile) return null
      Arguments.createMap().apply {
        putString("id", json.getString("id"))
        putString("name", json.getString("name"))
        putDouble("createdAt", json.getLong("createdAt").toDouble())
        putString("vocalsPath", vocals.absolutePath)
        putString("instrumentalPath", instrumental.absolutePath)
        putInt("sampleRate", json.getInt("sampleRate"))
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun projectStem(projectId: String, stem: String): File {
    val normalizedId = UUID.fromString(projectId).toString()
    if (normalizedId != projectId.lowercase()) error("The project identifier is invalid.")
    val filename = when (stem) {
      "vocals" -> "vocals.wav"
      "instrumental" -> "instrumental.wav"
      else -> error("Unknown stem '$stem'.")
    }
    val projectsRoot = File(context.filesDir, "projects").canonicalFile
    val source = File(File(projectsRoot, normalizedId), filename).canonicalFile
    if (!source.path.startsWith(projectsRoot.path + File.separator) || !source.isFile) {
      error("The requested stem file is missing.")
    }
    return source
  }

  private fun exportName(projectId: String, stem: String): String {
    val metadata = JSONObject(File(File(context.filesDir, "projects/$projectId"), "project.json").readText(Charsets.UTF_8))
    val original = metadata.optString("name", "Vocal Remover")
    val base = original.substringBeforeLast('.').replace(Regex("[\\\\/:*?\"<>|\\p{Cc}]"), "_").trim().take(80)
    return "${base.ifBlank { "Vocal Remover" }}-${stemLabel(stem).lowercase()}.wav"
  }

  private fun stemLabel(stem: String): String = when (stem) {
    "vocals" -> "Vocals"
    "instrumental" -> "Instrumental"
    else -> error("Unknown stem '$stem'.")
  }
}
