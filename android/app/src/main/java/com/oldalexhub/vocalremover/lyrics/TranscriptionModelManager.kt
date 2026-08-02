package com.oldalexhub.vocalremover.lyrics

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

object TranscriptionModelManager {
  const val PACK_ID = "whisper-tiny-multilingual-int8"
  const val PACK_NAME = "Lyrics transcription pack"
  const val RUNTIME_VERSION = "sherpa-onnx-v1.13.4"
  const val ARCHIVE_URL =
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-tiny.tar.bz2"
  const val ARCHIVE_BYTES = 116_204_861L
  const val ARCHIVE_SHA256 = "c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1"
  const val ENCODER_BYTES = 12_937_772L
  const val ENCODER_SHA256 = "d24fb083ae3b1041fc24e97971d60e280c9342201fbb67b0ab428a8b4a51a434"
  const val DECODER_BYTES = 89_855_401L
  const val DECODER_SHA256 = "d2fece8dd42771f1df975c6c0445770d0c292bf7547c2cae04a6c0cc57540925"
  const val TOKENS_BYTES = 816_730L
  const val TOKENS_SHA256 = "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126"

  private const val ENCODER_FILE = "tiny-encoder.int8.onnx"
  private const val DECODER_FILE = "tiny-decoder.int8.onnx"
  private const val TOKENS_FILE = "tiny-tokens.txt"
  private const val MARKER_FILE = "installed.json"

  data class Status(
    val installed: Boolean,
    val valid: Boolean,
    val installedBytes: Long,
    val partialBytes: Long,
    val error: String? = null,
  )

  data class Paths(val encoder: File, val decoder: File, val tokens: File)

  fun status(context: Context, verifyHashes: Boolean = false): Status {
    val directory = installedDirectory(context)
    val encoder = File(directory, ENCODER_FILE)
    val decoder = File(directory, DECODER_FILE)
    val tokens = File(directory, TOKENS_FILE)
    val marker = File(directory, MARKER_FILE)
    val installed = directory.isDirectory && encoder.isFile && decoder.isFile && tokens.isFile && marker.isFile
    val sizesValid = encoder.length() == ENCODER_BYTES &&
      decoder.length() == DECODER_BYTES && tokens.length() == TOKENS_BYTES
    val hashesValid = !verifyHashes || (
      sha256(encoder) == ENCODER_SHA256 &&
        sha256(decoder) == DECODER_SHA256 &&
        sha256(tokens) == TOKENS_SHA256
      )
    val valid = installed && sizesValid && hashesValid
    val error = when {
      !installed -> null
      !sizesValid -> "Installed Whisper files have the wrong size. Delete and download the pack again."
      !hashesValid -> "Installed Whisper checksums failed. Delete and download the pack again."
      else -> null
    }
    return Status(
      installed,
      valid,
      encoder.length() + decoder.length() + tokens.length(),
      partialArchive(context).takeIf(File::isFile)?.length() ?: 0L,
      error,
    )
  }

  fun requireVerifiedPaths(context: Context): Paths {
    val current = status(context, verifyHashes = true)
    if (!current.valid) error(current.error ?: "The Lyrics transcription model pack is not installed.")
    val directory = installedDirectory(context)
    return Paths(
      File(directory, ENCODER_FILE),
      File(directory, DECODER_FILE),
      File(directory, TOKENS_FILE),
    )
  }

  fun download(
    context: Context,
    cancelled: AtomicBoolean,
    progress: (downloaded: Long, total: Long, phase: String) -> Unit,
  ) {
    cancelled.set(false)
    val root = modelsRoot(context).apply { mkdirs() }
    val partial = partialArchive(context).also { it.parentFile?.mkdirs() }
    val installedBytes = ENCODER_BYTES + DECODER_BYTES + TOKENS_BYTES
    val required = ARCHIVE_BYTES + installedBytes + 128L * 1024 * 1024
    if (StatFs(root.absolutePath).availableBytes < required - partial.length()) {
      error("At least ${formatMegabytes(required)} of free app storage is required for the lyrics pack.")
    }

    downloadArchive(partial, cancelled, progress)
    if (cancelled.get()) error("Model download was cancelled. The partial download was kept for resume.")
    progress(ARCHIVE_BYTES, ARCHIVE_BYTES, "Verifying SHA-256")
    if (partial.length() != ARCHIVE_BYTES || sha256(partial) != ARCHIVE_SHA256) {
      partial.delete()
      error("The downloaded lyrics model failed SHA-256 verification and was removed.")
    }

    val staging = File(root, ".$PACK_ID-install-${System.nanoTime()}")
    if (!staging.mkdirs()) error("A lyrics model staging directory could not be created.")
    try {
      progress(ARCHIVE_BYTES, ARCHIVE_BYTES, "Installing verified files")
      extractRequiredFiles(partial, staging, cancelled)
      verifyStaging(staging)
      if (cancelled.get()) error("Model installation was cancelled.")
      val marker = JSONObject()
        .put("schemaVersion", 1)
        .put("packId", PACK_ID)
        .put("runtimeVersion", RUNTIME_VERSION)
        .put("archiveSha256", ARCHIVE_SHA256)
        .put("encoderSha256", ENCODER_SHA256)
        .put("decoderSha256", DECODER_SHA256)
        .put("tokensSha256", TOKENS_SHA256)
      writeAtomically(File(staging, MARKER_FILE), marker.toString(2))

      val installed = installedDirectory(context)
      val backup = File(root, ".$PACK_ID-backup-${System.nanoTime()}")
      if (installed.exists() && !installed.renameTo(backup)) {
        error("The existing lyrics model could not be replaced safely.")
      }
      if (!staging.renameTo(installed)) {
        if (backup.exists()) backup.renameTo(installed)
        error("The verified lyrics model could not be installed atomically.")
      }
      backup.deleteRecursively()
      partial.delete()
      progress(ARCHIVE_BYTES, ARCHIVE_BYTES, "Installed")
    } finally {
      staging.deleteRecursively()
    }
  }

  fun delete(context: Context) {
    val installed = installedDirectory(context)
    if (installed.exists() && !installed.deleteRecursively()) {
      error("The lyrics model pack could not be deleted.")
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
      existing = 0
    }
    if (existing == ARCHIVE_BYTES) return
    val connection = (URL(ARCHIVE_URL).openConnection() as HttpURLConnection).apply {
      connectTimeout = 15_000
      readTimeout = 30_000
      instanceFollowRedirects = true
      setRequestProperty("Accept-Encoding", "identity")
      setRequestProperty("User-Agent", "VocalRemover/1.0 model-installer")
      if (existing > 0) setRequestProperty("Range", "bytes=$existing-")
    }
    try {
      val code = connection.responseCode
      val append = existing > 0 && code == HttpURLConnection.HTTP_PARTIAL
      if (code !in 200..299) error("Model host returned HTTP $code.")
      if (!append) existing = 0
      BufferedInputStream(connection.inputStream).use { input ->
        BufferedOutputStream(FileOutputStream(partial, append)).use { output ->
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
    } finally {
      connection.disconnect()
    }
  }

  private fun extractRequiredFiles(archive: File, staging: File, cancelled: AtomicBoolean) {
    val required = mutableSetOf(ENCODER_FILE, DECODER_FILE, TOKENS_FILE)
    FileInputStream(archive).use { fileInput ->
      BZip2CompressorInputStream(BufferedInputStream(fileInput)).use { compressed ->
        TarArchiveInputStream(compressed).use { tar ->
          while (required.isNotEmpty()) {
            if (cancelled.get()) error("Model installation was cancelled.")
            val entry = tar.nextEntry ?: break
            if (!entry.isFile) continue
            val outputName = required.firstOrNull { entry.name.endsWith("/$it") } ?: continue
            val output = File(staging, outputName)
            if (!output.canonicalPath.startsWith(staging.canonicalPath + File.separator)) {
              error("Unsafe path in lyrics model archive.")
            }
            FileOutputStream(output).use { tar.copyTo(it) }
            required.remove(outputName)
          }
        }
      }
    }
    if (required.isNotEmpty()) error("The lyrics model archive is missing: ${required.joinToString()}.")
  }

  private fun verifyStaging(staging: File) {
    val encoder = File(staging, ENCODER_FILE)
    val decoder = File(staging, DECODER_FILE)
    val tokens = File(staging, TOKENS_FILE)
    if (
      encoder.length() != ENCODER_BYTES || sha256(encoder) != ENCODER_SHA256 ||
      decoder.length() != DECODER_BYTES || sha256(decoder) != DECODER_SHA256 ||
      tokens.length() != TOKENS_BYTES || sha256(tokens) != TOKENS_SHA256
    ) error("Extracted lyrics model files failed integrity verification.")
  }

  private fun modelsRoot(context: Context) = File(context.filesDir, "models")
  private fun installedDirectory(context: Context) = File(modelsRoot(context), PACK_ID)
  private fun partialArchive(context: Context) =
    File(context.cacheDir, "model-downloads/$PACK_ID.tar.bz2.partial")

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
    if (!partial.renameTo(destination)) error("Lyrics model metadata could not be committed.")
  }

  private fun formatMegabytes(bytes: Long) =
    "%.0f MB".format(Locale.ROOT, bytes / 1_048_576.0)
}
