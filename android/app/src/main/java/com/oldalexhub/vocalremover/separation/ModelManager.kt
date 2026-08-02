package com.oldalexhub.vocalremover.separation

import android.content.Context
import android.os.StatFs
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

object ModelManager {
  const val PACK_ID = "spleeter-2stems-fp16"
  const val PACK_NAME = "Essential two-stem pack"
  const val RUNTIME_VERSION = "sherpa-onnx-v1.13.4"
  const val ARCHIVE_URL =
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2"
  const val ARCHIVE_BYTES = 35_271_738L
  const val ARCHIVE_SHA256 = "d54561979bd2e08a51e7dbd99ac36bb47564e089eefd403636dbca93e811bba2"
  const val VOCALS_SHA256 = "24cef84aedcd1fe87c0b743ef3370ad34dc1fabf6c9014d6128a75a538c7b668"
  const val ACCOMPANIMENT_SHA256 = "d14cea55793cc531a5875f5f4da08207d1c5ab9292e8e0099a104eecb014fcc0"
  const val VOCALS_BYTES = 19_681_017L
  const val ACCOMPANIMENT_BYTES = 19_681_024L

  private const val VOCALS_FILE = "vocals.fp16.onnx"
  private const val ACCOMPANIMENT_FILE = "accompaniment.fp16.onnx"
  private const val MARKER_FILE = "installed.json"

  data class Status(
    val installed: Boolean,
    val valid: Boolean,
    val installedBytes: Long,
    val partialBytes: Long,
    val error: String? = null,
  )

  data class Paths(val vocals: File, val accompaniment: File)

  fun status(context: Context, verifyHashes: Boolean = false): Status {
    val directory = installedDirectory(context)
    val vocals = File(directory, VOCALS_FILE)
    val accompaniment = File(directory, ACCOMPANIMENT_FILE)
    val marker = File(directory, MARKER_FILE)
    val installed = directory.isDirectory && vocals.isFile && accompaniment.isFile && marker.isFile
    val sizesValid = vocals.length() == VOCALS_BYTES && accompaniment.length() == ACCOMPANIMENT_BYTES
    val hashesValid = !verifyHashes ||
      (sha256(vocals) == VOCALS_SHA256 && sha256(accompaniment) == ACCOMPANIMENT_SHA256)
    val valid = installed && sizesValid && hashesValid
    val partialBytes = partialArchive(context).takeIf(File::isFile)?.length() ?: 0L
    val error = when {
      !installed -> null
      !sizesValid -> "Installed model files have the wrong size. Delete and download the pack again."
      !hashesValid -> "Installed model checksum verification failed. Delete and download the pack again."
      else -> null
    }
    return Status(installed, valid, vocals.length() + accompaniment.length(), partialBytes, error)
  }

  fun requireVerifiedPaths(context: Context): Paths {
    val current = status(context, verifyHashes = true)
    if (!current.valid) error(current.error ?: "The Essential two-stem model pack is not installed.")
    val directory = installedDirectory(context)
    return Paths(File(directory, VOCALS_FILE), File(directory, ACCOMPANIMENT_FILE))
  }

  fun download(
    context: Context,
    cancelled: AtomicBoolean,
    progress: (downloaded: Long, total: Long, phase: String) -> Unit,
  ) {
    cancelled.set(false)
    val modelsRoot = modelsRoot(context).apply { mkdirs() }
    val partial = partialArchive(context)
    partial.parentFile?.mkdirs()
    val required = ARCHIVE_BYTES + VOCALS_BYTES + ACCOMPANIMENT_BYTES + 64L * 1024 * 1024
    if (StatFs(modelsRoot.absolutePath).availableBytes < required - partial.length()) {
      error("At least ${formatMegabytes(required)} of free app storage is required for this pack.")
    }

    downloadArchive(partial, cancelled, progress)
    if (cancelled.get()) error("Model download was cancelled. The partial download was kept for resume.")

    progress(ARCHIVE_BYTES, ARCHIVE_BYTES, "Verifying SHA-256")
    if (partial.length() != ARCHIVE_BYTES || sha256(partial) != ARCHIVE_SHA256) {
      partial.delete()
      error("The downloaded model package failed SHA-256 verification and was removed.")
    }

    val staging = File(modelsRoot, ".$PACK_ID-install-${System.nanoTime()}")
    if (!staging.mkdirs()) error("A model staging directory could not be created.")
    try {
      progress(ARCHIVE_BYTES, ARCHIVE_BYTES, "Installing verified files")
      extractModels(partial, staging, cancelled)
      val vocals = File(staging, VOCALS_FILE)
      val accompaniment = File(staging, ACCOMPANIMENT_FILE)
      if (
        vocals.length() != VOCALS_BYTES || accompaniment.length() != ACCOMPANIMENT_BYTES ||
        sha256(vocals) != VOCALS_SHA256 || sha256(accompaniment) != ACCOMPANIMENT_SHA256
      ) {
        error("Extracted model files failed integrity verification.")
      }
      if (cancelled.get()) error("Model installation was cancelled.")

      val marker = JSONObject()
        .put("schemaVersion", 1)
        .put("packId", PACK_ID)
        .put("runtimeVersion", RUNTIME_VERSION)
        .put("archiveSha256", ARCHIVE_SHA256)
        .put("vocalsSha256", VOCALS_SHA256)
        .put("accompanimentSha256", ACCOMPANIMENT_SHA256)
      writeUtf8Atomically(File(staging, MARKER_FILE), marker.toString(2))

      val installed = installedDirectory(context)
      val backup = File(modelsRoot, ".$PACK_ID-backup-${System.nanoTime()}")
      if (installed.exists() && !installed.renameTo(backup)) {
        error("The existing model pack could not be replaced safely.")
      }
      if (!staging.renameTo(installed)) {
        if (backup.exists()) backup.renameTo(installed)
        error("The verified model pack could not be installed atomically.")
      }
      backup.deleteRecursively()
      partial.delete()
      progress(ARCHIVE_BYTES, ARCHIVE_BYTES, "Installed")
    } finally {
      staging.deleteRecursively()
    }
  }

  fun delete(context: Context) {
    if (!installedDirectory(context).deleteRecursively()) {
      error("The model pack could not be deleted.")
    }
    partialArchive(context).delete()
  }

  private fun downloadArchive(
    partial: File,
    cancelled: AtomicBoolean,
    progress: (Long, Long, String) -> Unit,
  ) {
    var existing = partial.takeIf(File::isFile)?.length() ?: 0L
    if (existing > ARCHIVE_BYTES) {
      partial.delete()
      existing = 0L
    }
    if (existing == ARCHIVE_BYTES) return

    val connection = (URL(ARCHIVE_URL).openConnection() as HttpURLConnection).apply {
      connectTimeout = 15_000
      readTimeout = 30_000
      instanceFollowRedirects = true
      setRequestProperty("Accept-Encoding", "identity")
      setRequestProperty("User-Agent", "VocalRemover/0.1 model-installer")
      if (existing > 0) setRequestProperty("Range", "bytes=$existing-")
    }
    try {
      val code = connection.responseCode
      val append = existing > 0 && code == HttpURLConnection.HTTP_PARTIAL
      if (code !in 200..299) error("Model host returned HTTP $code.")
      if (!append) existing = 0L
      BufferedInputStream(connection.inputStream).use { input ->
        FileOutputStream(partial, append).use { fileOutput ->
          BufferedOutputStream(fileOutput).use { output ->
            val buffer = ByteArray(128 * 1024)
            var downloaded = existing
            progress(downloaded, ARCHIVE_BYTES, "Downloading")
            while (true) {
              if (cancelled.get()) return
              val read = input.read(buffer)
              if (read < 0) break
              output.write(buffer, 0, read)
              downloaded += read
              if (downloaded > ARCHIVE_BYTES) error("The model host sent more data than expected.")
              progress(downloaded, ARCHIVE_BYTES, "Downloading")
            }
          }
        }
      }
    } finally {
      connection.disconnect()
    }
  }

  private fun extractModels(archive: File, staging: File, cancelled: AtomicBoolean) {
    var foundVocals = false
    var foundAccompaniment = false
    FileInputStream(archive).use { fileInput ->
      BZip2CompressorInputStream(BufferedInputStream(fileInput)).use { compressed ->
        TarArchiveInputStream(compressed).use { tar ->
          while (true) {
            if (cancelled.get()) error("Model installation was cancelled.")
            val entry = tar.nextEntry ?: break
            if (!entry.isFile) continue
            val outputName = when {
              entry.name.endsWith("/$VOCALS_FILE") -> VOCALS_FILE
              entry.name.endsWith("/$ACCOMPANIMENT_FILE") -> ACCOMPANIMENT_FILE
              else -> continue
            }
            val output = File(staging, outputName)
            val safeRoot = staging.canonicalPath + File.separator
            if (!output.canonicalPath.startsWith(safeRoot)) error("Unsafe path in model archive.")
            FileOutputStream(output).use { tar.copyTo(it) }
            if (outputName == VOCALS_FILE) foundVocals = true else foundAccompaniment = true
          }
        }
      }
    }
    if (!foundVocals || !foundAccompaniment) error("The model archive is missing a required ONNX file.")
  }

  private fun modelsRoot(context: Context) = File(context.filesDir, "models")
  private fun installedDirectory(context: Context) = File(modelsRoot(context), PACK_ID)
  private fun partialArchive(context: Context) = File(context.cacheDir, "model-downloads/$PACK_ID.tar.bz2.partial")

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
    if (!temporary.renameTo(destination)) error("Model metadata could not be committed.")
  }

  private fun formatMegabytes(bytes: Long): String = "%.0f MB".format(Locale.ROOT, bytes / 1_048_576.0)
}
