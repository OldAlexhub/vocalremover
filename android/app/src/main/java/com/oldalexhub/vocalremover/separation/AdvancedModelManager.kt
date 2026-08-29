package com.oldalexhub.vocalremover.separation

import android.app.ActivityManager
import android.content.Context
import android.os.Process
import android.os.StatFs
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

object AdvancedModelManager {
  const val PACK_ID = "htdemucs-6s-onnx-fp16"
  const val PACK_NAME = "Advanced four/six-stem pack"
  const val RUNTIME_VERSION = "onnxruntime-1.27.0"
  const val MODEL_URL =
    "https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/49df9b6989cf2150840ea65b0bef77a2e471b678/htdemucs_6s_fp16weights.onnx?download=true"
  const val MODEL_BYTES = 136_428_532L
  const val MODEL_SHA256 = "7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869"
  const val MODEL_REVISION = "49df9b6989cf2150840ea65b0bef77a2e471b678"

  private const val MODEL_FILE = "htdemucs_6s_fp16weights.onnx"
  private const val MARKER_FILE = "installed.json"

  data class Status(
    val installed: Boolean,
    val valid: Boolean,
    val installedBytes: Long,
    val partialBytes: Long,
    val capable: Boolean,
    val capabilityMessage: String,
    val error: String? = null,
  )

  fun status(context: Context, verifyHash: Boolean = false): Status {
    val directory = installedDirectory(context)
    val model = File(directory, MODEL_FILE)
    val marker = File(directory, MARKER_FILE)
    val installed = directory.isDirectory && model.isFile && marker.isFile
    val sizeValid = model.length() == MODEL_BYTES
    val hashValid = !verifyHash || sha256(model) == MODEL_SHA256
    val capability = capability(context)
    val error = when {
      !installed -> null
      !sizeValid -> "The installed Advanced model has the wrong size. Delete and download it again."
      !hashValid -> "The installed Advanced model failed SHA-256 verification. Delete and download it again."
      else -> null
    }
    return Status(
      installed = installed,
      valid = installed && sizeValid && hashValid,
      installedBytes = model.takeIf(File::isFile)?.length() ?: 0L,
      partialBytes = partialModel(context).takeIf(File::isFile)?.length() ?: 0L,
      capable = capability.first,
      capabilityMessage = capability.second,
      error = error,
    )
  }

  fun requireVerifiedModel(context: Context): File {
    val current = status(context, verifyHash = true)
    if (!current.valid) error(current.error ?: "The Advanced four/six-stem model pack is not installed.")
    if (!current.capable) error(current.capabilityMessage)
    return File(installedDirectory(context), MODEL_FILE)
  }

  fun download(
    context: Context,
    cancelled: AtomicBoolean,
    progress: (downloaded: Long, total: Long, phase: String) -> Unit,
  ) {
    cancelled.set(false)
    val modelsRoot = modelsRoot(context).apply { mkdirs() }
    val partial = partialModel(context).apply { parentFile?.mkdirs() }
    val required = MODEL_BYTES * 2 + 128L * 1024 * 1024
    if (StatFs(modelsRoot.absolutePath).availableBytes < required - partial.length()) {
      error("At least ${formatMegabytes(required)} of free app storage is required to install the Advanced pack safely.")
    }
    downloadModel(partial, cancelled, progress)
    if (cancelled.get()) error("Advanced model download was cancelled. The partial file was kept for resume.")
    progress(MODEL_BYTES, MODEL_BYTES, "Verifying SHA-256")
    if (partial.length() != MODEL_BYTES || sha256(partial) != MODEL_SHA256) {
      partial.delete()
      error("The Advanced model failed SHA-256 verification and was removed.")
    }

    val staging = File(modelsRoot, ".$PACK_ID-install-${System.nanoTime()}")
    if (!staging.mkdirs()) error("An Advanced model staging directory could not be created.")
    try {
      val stagedModel = File(staging, MODEL_FILE)
      if (!partial.renameTo(stagedModel)) {
        partial.inputStream().buffered().use { input ->
          FileOutputStream(stagedModel).buffered().use { output -> input.copyTo(output, 128 * 1024) }
        }
        if (!partial.delete()) error("The verified partial model could not be cleaned up.")
      }
      val marker = JSONObject()
        .put("schemaVersion", 1)
        .put("packId", PACK_ID)
        .put("runtimeVersion", RUNTIME_VERSION)
        .put("modelRevision", MODEL_REVISION)
        .put("modelSha256", MODEL_SHA256)
      writeUtf8Atomically(File(staging, MARKER_FILE), marker.toString(2))

      val installed = installedDirectory(context)
      val backup = File(modelsRoot, ".$PACK_ID-backup-${System.nanoTime()}")
      if (installed.exists() && !installed.renameTo(backup)) {
        error("The current Advanced model could not be replaced safely.")
      }
      if (!staging.renameTo(installed)) {
        if (backup.exists()) backup.renameTo(installed)
        error("The verified Advanced model could not be installed atomically.")
      }
      backup.deleteRecursively()
      progress(MODEL_BYTES, MODEL_BYTES, "Installed")
    } finally {
      staging.deleteRecursively()
    }
  }

  fun delete(context: Context) {
    if (installedDirectory(context).exists() && !installedDirectory(context).deleteRecursively()) {
      error("The Advanced model pack could not be deleted.")
    }
    partialModel(context).delete()
  }

  private fun capability(context: Context): Pair<Boolean, String> {
    if (!Process.is64Bit()) {
      return false to "Four/six-stem separation requires a 64-bit Android device. Use two-stem mode on this device."
    }
    val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val memory = ActivityManager.MemoryInfo().also(manager::getMemoryInfo)
    if (manager.isLowRamDevice || memory.totalMem < 4L * 1024 * 1024 * 1024) {
      return false to "This device has less than the recommended 4 GB RAM for the Advanced model. Use two-stem mode to avoid a crash."
    }
    if (memory.availMem < 1_500L * 1024 * 1024) {
      return false to "At least 1.5 GB of currently available memory is required for the Advanced model. Close other apps or use two-stem mode."
    }
    return true to "This 64-bit device meets the Advanced pack's conservative memory check. Six-stem inference still uses about 1.1 GB and can be slow."
  }

  private fun downloadModel(
    partial: File,
    cancelled: AtomicBoolean,
    progress: (Long, Long, String) -> Unit,
  ) {
    var existing = partial.takeIf(File::isFile)?.length() ?: 0L
    if (existing > MODEL_BYTES) {
      partial.delete()
      existing = 0L
    }
    if (existing == MODEL_BYTES) return
    val connection = (URL(MODEL_URL).openConnection() as HttpURLConnection).apply {
      connectTimeout = 20_000
      readTimeout = 45_000
      instanceFollowRedirects = true
      setRequestProperty("Accept-Encoding", "identity")
      setRequestProperty("User-Agent", "VocalRemover/1.0 model-installer")
      if (existing > 0) setRequestProperty("Range", "bytes=$existing-")
    }
    try {
      val code = connection.responseCode
      val append = existing > 0 && code == HttpURLConnection.HTTP_PARTIAL
      if (code !in 200..299) error("Advanced model host returned HTTP $code.")
      if (!append) existing = 0L
      BufferedInputStream(connection.inputStream).use { input ->
        BufferedOutputStream(FileOutputStream(partial, append)).use { output ->
          val buffer = ByteArray(128 * 1024)
          var downloaded = existing
          progress(downloaded, MODEL_BYTES, "Downloading")
          while (true) {
            if (cancelled.get()) return
            val read = input.read(buffer)
            if (read < 0) break
            output.write(buffer, 0, read)
            downloaded += read
            if (downloaded > MODEL_BYTES) error("The Advanced model host sent more data than expected.")
            progress(downloaded, MODEL_BYTES, "Downloading")
          }
        }
      }
    } finally {
      connection.disconnect()
    }
  }

  private fun modelsRoot(context: Context) = File(context.filesDir, "models")
  private fun installedDirectory(context: Context) = File(modelsRoot(context), PACK_ID)
  private fun partialModel(context: Context) = File(context.cacheDir, "model-downloads/$PACK_ID.onnx.partial")

  private fun sha256(file: File): String {
    if (!file.isFile) return ""
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().buffered().use { input ->
      val buffer = ByteArray(128 * 1024)
      while (true) {
        val read = input.read(buffer)
        if (read < 0) break
        digest.update(buffer, 0, read)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(Locale.ROOT, it.toInt() and 0xff) }
  }

  private fun writeUtf8Atomically(destination: File, contents: String) {
    val temporary = File(destination.parentFile, "${destination.name}.partial")
    temporary.writeText(contents, Charsets.UTF_8)
    if (!temporary.renameTo(destination)) error("Advanced model metadata could not be committed.")
  }

  private fun formatMegabytes(bytes: Long): String =
    "%.0f MB".format(Locale.ROOT, bytes / 1_048_576.0)
}
