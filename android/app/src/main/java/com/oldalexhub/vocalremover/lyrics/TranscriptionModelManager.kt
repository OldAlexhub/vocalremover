package com.oldalexhub.vocalremover.lyrics

import android.content.Context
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

object TranscriptionModelManager {
  const val PACK_ID = "whisper-small-multilingual-int8"
  const val PACK_NAME = "High-accuracy lyrics pack"
  const val LEGACY_PACK_ID = "whisper-tiny-multilingual-int8"
  const val LEGACY_PACK_NAME = "Fast lyrics fallback"
  const val RUNTIME_VERSION = "sherpa-onnx-v1.13.4"
  const val MODEL_REVISION = "8f3c18b358db4d1f2fc1eae49d75cd20989e4309"
  const val ARCHIVE_BYTES = 375_485_327L
  const val ARCHIVE_SHA256 = "486a46afbb7ba798507190ffe02fea2dd726049af212e774537efac6afb210a6"

  private const val MODEL_ROOT_URL =
    "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-small/resolve/$MODEL_REVISION"
  private const val MARKER_FILE = "installed.json"
  private const val LEGACY_ENCODER_FILE = "tiny-encoder.int8.onnx"
  private const val LEGACY_DECODER_FILE = "tiny-decoder.int8.onnx"
  private const val LEGACY_TOKENS_FILE = "tiny-tokens.txt"
  private const val LEGACY_ENCODER_BYTES = 12_937_772L
  private const val LEGACY_DECODER_BYTES = 89_855_401L
  private const val LEGACY_TOKENS_BYTES = 816_730L
  private const val LEGACY_ENCODER_SHA256 =
    "d24fb083ae3b1041fc24e97971d60e280c9342201fbb67b0ab428a8b4a51a434"
  private const val LEGACY_DECODER_SHA256 =
    "d2fece8dd42771f1df975c6c0445770d0c292bf7547c2cae04a6c0cc57540925"
  private const val LEGACY_TOKENS_SHA256 =
    "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126"

  private data class ModelFile(
    val name: String,
    val bytes: Long,
    val sha256: String,
  ) {
    val url: String get() = "$MODEL_ROOT_URL/$name"
  }

  private val modelFiles = listOf(
    ModelFile(
      "small-encoder.int8.onnx",
      112_442_483L,
      "4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9",
    ),
    ModelFile(
      "small-decoder.int8.onnx",
      262_226_114L,
      "acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee",
    ),
    ModelFile(
      "small-tokens.txt",
      816_730L,
      LEGACY_TOKENS_SHA256,
    ),
  )

  data class Status(
    val installed: Boolean,
    val valid: Boolean,
    val installedBytes: Long,
    val partialBytes: Long,
    val activePackId: String,
    val highAccuracyValid: Boolean,
    val fallbackValid: Boolean,
    val error: String? = null,
  )

  data class Paths(
    val encoder: File,
    val decoder: File,
    val tokens: File,
    val packId: String,
  )

  fun status(context: Context, verifyHashes: Boolean = false): Status {
    val highDirectory = installedDirectory(context)
    val fallbackDirectory = legacyDirectory(context)
    val highFiles = modelFiles.map { File(highDirectory, it.name) }
    val fallbackFiles = listOf(
      File(fallbackDirectory, LEGACY_ENCODER_FILE),
      File(fallbackDirectory, LEGACY_DECODER_FILE),
      File(fallbackDirectory, LEGACY_TOKENS_FILE),
    )
    val highInstalled = highDirectory.isDirectory &&
      highFiles.all(File::isFile) && File(highDirectory, MARKER_FILE).isFile
    val fallbackInstalled = fallbackDirectory.isDirectory &&
      fallbackFiles.all(File::isFile) && File(fallbackDirectory, MARKER_FILE).isFile
    val highSizesValid = highFiles.zip(modelFiles).all { (file, model) ->
      file.length() == model.bytes
    }
    val fallbackSizes = listOf(
      LEGACY_ENCODER_BYTES,
      LEGACY_DECODER_BYTES,
      LEGACY_TOKENS_BYTES,
    )
    val fallbackSizesValid = fallbackFiles.zip(fallbackSizes).all { (file, bytes) ->
      file.length() == bytes
    }
    val highHashesValid = !verifyHashes || highFiles.zip(modelFiles).all { (file, model) ->
      sha256(file) == model.sha256
    }
    val fallbackHashes = listOf(
      LEGACY_ENCODER_SHA256,
      LEGACY_DECODER_SHA256,
      LEGACY_TOKENS_SHA256,
    )
    val fallbackHashesValid = !verifyHashes ||
      fallbackFiles.zip(fallbackHashes).all { (file, expected) -> sha256(file) == expected }
    val highValid = highInstalled && highSizesValid && highHashesValid
    val fallbackValid = fallbackInstalled && fallbackSizesValid && fallbackHashesValid
    val error = when {
      highInstalled && !highSizesValid ->
        "The high-accuracy lyrics files have the wrong size. Download the upgrade again."
      highInstalled && !highHashesValid ->
        "The high-accuracy lyrics checksums failed. Download the upgrade again."
      !fallbackValid && fallbackInstalled && !fallbackSizesValid ->
        "The fallback lyrics files have the wrong size. Delete the pack and download it again."
      !fallbackValid && fallbackInstalled && !fallbackHashesValid ->
        "The fallback lyrics checksums failed. Delete the pack and download it again."
      else -> null
    }
    return Status(
      installed = highInstalled || fallbackInstalled,
      valid = highValid || fallbackValid,
      installedBytes = (highFiles + fallbackFiles).filter(File::isFile).sumOf(File::length),
      partialBytes = modelFiles.sumOf { partialFile(context, it).takeIf(File::isFile)?.length() ?: 0L },
      activePackId = if (highValid) PACK_ID else if (fallbackValid) LEGACY_PACK_ID else PACK_ID,
      highAccuracyValid = highValid,
      fallbackValid = fallbackValid,
      error = error,
    )
  }

  fun requireVerifiedPaths(context: Context): Paths {
    val current = status(context, verifyHashes = true)
    if (current.highAccuracyValid) {
      val directory = installedDirectory(context)
      return Paths(
        File(directory, modelFiles[0].name),
        File(directory, modelFiles[1].name),
        File(directory, modelFiles[2].name),
        PACK_ID,
      )
    }
    if (current.fallbackValid) {
      val directory = legacyDirectory(context)
      return Paths(
        File(directory, LEGACY_ENCODER_FILE),
        File(directory, LEGACY_DECODER_FILE),
        File(directory, LEGACY_TOKENS_FILE),
        LEGACY_PACK_ID,
      )
    }
    error(current.error ?: "A verified lyrics transcription model is not installed.")
  }

  fun download(
    context: Context,
    cancelled: AtomicBoolean,
    progress: (downloaded: Long, total: Long, phase: String) -> Unit,
  ) {
    cancelled.set(false)
    val root = modelsRoot(context).apply { mkdirs() }
    partialRoot(context).mkdirs()
    val existingPartialBytes = modelFiles.sumOf {
      partialFile(context, it).takeIf(File::isFile)?.length()?.coerceAtMost(it.bytes) ?: 0L
    }
    val required = ARCHIVE_BYTES - existingPartialBytes + 192L * 1024 * 1024
    if (StatFs(root.absolutePath).availableBytes < required) {
      error("At least ${formatMegabytes(required)} of free app storage is required for high-accuracy lyrics.")
    }

    var completedBytes = 0L
    modelFiles.forEachIndexed { index, model ->
      val partial = partialFile(context, model)
      downloadFile(model, partial, completedBytes, index, cancelled, progress)
      if (cancelled.get()) error("Model download was cancelled. Completed files were kept for resume.")
      progress(completedBytes + model.bytes, ARCHIVE_BYTES, "Verifying ${model.name}")
      if (partial.length() != model.bytes || sha256(partial) != model.sha256) {
        partial.delete()
        error("${model.name} failed SHA-256 verification and was removed.")
      }
      completedBytes += model.bytes
    }

    if (cancelled.get()) error("Model installation was cancelled. Completed files were kept for resume.")
    val staging = File(root, ".$PACK_ID-install-${System.nanoTime()}")
    if (!staging.mkdirs()) error("A high-accuracy lyrics staging directory could not be created.")
    try {
      progress(ARCHIVE_BYTES, ARCHIVE_BYTES, "Installing verified high-accuracy files")
      modelFiles.forEach { model ->
        val partial = partialFile(context, model)
        val destination = File(staging, model.name)
        if (!partial.renameTo(destination)) {
          partial.inputStream().buffered().use { input ->
            destination.outputStream().buffered().use(input::copyTo)
          }
          if (!partial.delete()) error("The verified temporary model file could not be removed.")
        }
      }
      verifyHighAccuracy(staging)
      val marker = JSONObject()
        .put("schemaVersion", 1)
        .put("packId", PACK_ID)
        .put("runtimeVersion", RUNTIME_VERSION)
        .put("modelRevision", MODEL_REVISION)
      modelFiles.forEach { marker.put("${it.name}Sha256", it.sha256) }
      writeAtomically(File(staging, MARKER_FILE), marker.toString(2))

      val installed = installedDirectory(context)
      val backup = File(root, ".$PACK_ID-backup-${System.nanoTime()}")
      if (installed.exists() && !installed.renameTo(backup)) {
        error("The existing high-accuracy lyrics pack could not be replaced safely.")
      }
      if (!staging.renameTo(installed)) {
        if (backup.exists()) backup.renameTo(installed)
        error("The verified high-accuracy lyrics pack could not be installed atomically.")
      }
      backup.deleteRecursively()
      partialRoot(context).deleteRecursively()
      progress(ARCHIVE_BYTES, ARCHIVE_BYTES, "High-accuracy lyrics installed")
    } finally {
      staging.deleteRecursively()
    }
  }

  fun delete(context: Context) {
    listOf(installedDirectory(context), legacyDirectory(context)).forEach { directory ->
      if (directory.exists() && !directory.deleteRecursively()) {
        error("The lyrics model pack could not be deleted.")
      }
    }
    partialRoot(context).deleteRecursively()
  }

  private fun downloadFile(
    model: ModelFile,
    partial: File,
    completedBytes: Long,
    index: Int,
    cancelled: AtomicBoolean,
    progress: (Long, Long, String) -> Unit,
  ) {
    var existing = partial.takeIf(File::isFile)?.length() ?: 0L
    if (existing > model.bytes) {
      partial.delete()
      existing = 0
    }
    if (existing == model.bytes) return
    val connection = (URL(model.url).openConnection() as HttpURLConnection).apply {
      connectTimeout = 20_000
      readTimeout = 30_000
      instanceFollowRedirects = true
      setRequestProperty("Accept-Encoding", "identity")
      setRequestProperty("User-Agent", "VocalRemover/1.2 high-accuracy-model-installer")
      if (existing > 0) setRequestProperty("Range", "bytes=$existing-")
    }
    try {
      val code = connection.responseCode
      val append = existing > 0 && code == HttpURLConnection.HTTP_PARTIAL
      if (code !in 200..299) error("The high-accuracy model host returned HTTP $code.")
      if (!append) existing = 0
      BufferedInputStream(connection.inputStream).use { input ->
        BufferedOutputStream(FileOutputStream(partial, append)).use { output ->
          val buffer = ByteArray(128 * 1024)
          var downloaded = existing
          val phase = "Downloading high-accuracy lyrics ${index + 1}/${modelFiles.size}"
          progress(completedBytes + downloaded, ARCHIVE_BYTES, phase)
          while (true) {
            if (cancelled.get()) return
            val read = input.read(buffer)
            if (read < 0) break
            output.write(buffer, 0, read)
            downloaded += read
            if (downloaded > model.bytes) error("The model host sent more data than expected.")
            progress(completedBytes + downloaded, ARCHIVE_BYTES, phase)
          }
        }
      }
    } finally {
      connection.disconnect()
    }
  }

  private fun verifyHighAccuracy(directory: File) {
    modelFiles.forEach { model ->
      val file = File(directory, model.name)
      if (file.length() != model.bytes || sha256(file) != model.sha256) {
        error("Installed ${model.name} failed integrity verification.")
      }
    }
  }

  private fun modelsRoot(context: Context) = File(context.filesDir, "models")
  private fun installedDirectory(context: Context) = File(modelsRoot(context), PACK_ID)
  private fun legacyDirectory(context: Context) = File(modelsRoot(context), LEGACY_PACK_ID)
  private fun partialRoot(context: Context) = File(context.cacheDir, "model-downloads/$PACK_ID")
  private fun partialFile(context: Context, model: ModelFile) =
    File(partialRoot(context), "${model.name}.partial")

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

  private fun writeAtomically(destination: File, contents: String) {
    val partial = File(destination.parentFile, "${destination.name}.partial")
    partial.writeText(contents, Charsets.UTF_8)
    if (!partial.renameTo(destination)) error("Lyrics model metadata could not be committed atomically.")
  }

  private fun formatMegabytes(bytes: Long) =
    "%.0f MB".format(Locale.ROOT, bytes / 1_048_576.0)
}
